import type { Server } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { randomUUID } from 'node:crypto'
import type { Store } from './store.ts'
import { HttpError } from './store.ts'

export function cursor(raw: unknown, fallback = 0) {
  if (raw === undefined || raw === null) return fallback
  if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(+raw))
    throw new HttpError(400, 'Invalid sequence number.')
  return +raw
}

type DeliveryStore = Pick<Store, 'last' | 'current' | 'since' | 'leaderboard' | 'withCurrentFans'>

// Each socket advances independently. Concurrent readers may share an in-flight
// PostgreSQL query, but the next reconnect always sees freshly committed data.
export async function hub(server: Server, db: DeliveryStore, url?: string) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false })
  const clients = new Map<
    WebSocket,
    { seq: number; alive: boolean; reading: boolean; heartbeat: boolean }
  >()
  let high = (await db.last())?.seq ?? 0
  const origin = randomUUID()
  let relay: (data: string) => void = () => {}
  let stopRedis = () => {}
  let cachedBoard: (seq: number, refresh?: boolean) => ReturnType<Store['leaderboard']> = () =>
    db.leaderboard()
  let checking: ReturnType<Store['current']> | undefined
  function currentHead() {
    checking ??= db.current().finally(() => {
      checking = undefined
    })
    return checking
  }
  const pages = new Map<number, Promise<{ seq: number; data: string }[]>>()
  function replayPage(after: number) {
    const pending = pages.get(after)
    if (pending) return pending
    // Share serialization as well as the read. If high advances meanwhile,
    // catchUp reads the next page before handing the socket back to live fan-out.
    const page = db
      .since(after, high)
      .then((rows) => rows.map((b) => ({ seq: b.seq, data: JSON.stringify(b) })))
      .finally(() => pages.delete(after))
    pages.set(after, page)
    return page
  }
  async function catchUp(ws: WebSocket) {
    const state = clients.get(ws)
    if (!state || state.reading || state.seq >= high || ws.readyState !== WebSocket.OPEN) return
    state.reading = true
    try {
      while (state.seq < high && ws.readyState === WebSocket.OPEN) {
        if (ws.bufferedAmount > 512 * 1024) {
          await new Promise((resolve) => setTimeout(resolve, 20))
          continue
        }
        const batch = await replayPage(state.seq)
        if (ws.readyState !== WebSocket.OPEN) return
        if (!batch.length) throw new Error('Missing sequence')
        for (const b of batch) {
          if (b.seq !== state.seq + 1) throw new Error('Non-contiguous history')
          ws.send(b.data)
          state.seq = b.seq
        }
      }
    } catch {
      ws.close(1011, 'Replay interrupted')
    } finally {
      state.reading = false
    }
  }
  function receive(data: string) {
    const event = JSON.parse(data)
    if (event.type === 'ball') high = Math.max(high, event.seq)
    for (const [ws, state] of clients) {
      if (ws.readyState !== WebSocket.OPEN) continue
      if (ws.bufferedAmount > 2 * 1024 * 1024) {
        ws.terminate()
        continue
      }
      if (event.type === 'ball') {
        if (event.seq <= state.seq) continue
        if (event.seq !== state.seq + 1 || state.reading) {
          catchUp(ws)
          continue
        }
        state.seq = event.seq
      } else if (event.type === 'commentary' && state.seq < event.seq) continue
      ws.send(data)
    }
  }
  if (url) {
    const { createClient } = await import('redis')
    const pub = createClient({ url, disableOfflineQueue: true, socket: { connectTimeout: 3500 } })
    const sub = pub.duplicate()
    for (const client of [pub, sub])
      client.on('error', () => console.warn('Redis connection interrupted'))
    // An unavailable Redis must not prevent a gateway from serving durable balls.
    // The client retries in the background, restoring Pub/Sub when it connects.
    const connecting = Promise.all([pub.connect(), sub.connect()])
    const channel = (process.env.REDIS_PREFIX || 'krikbuzz') + ':demo'
    cachedBoard = async (seq, refresh) => {
      const key = channel + ':board:m4:' + seq
      const value = refresh ? null : await pub.get(key).catch(() => null)
      if (value) return db.withCurrentFans(JSON.parse(value))
      const entries = await db.leaderboard()
      const scores = entries.map(({ name, avatar, ...score }) => score)
      await pub.setEx(key, 10, JSON.stringify(scores)).catch(() => {})
      return entries
    }
    const subscription = connecting
      .then(async () => {
        if (!sub.isOpen) return
        await sub.subscribe(channel, (raw) => {
          const msg = JSON.parse(raw)
          if (msg.origin !== origin) receive(msg.data)
        })
      })
      .catch(() => console.warn('Redis relay unavailable. Using the PostgreSQL delivery log.'))
    let timeout: ReturnType<typeof setTimeout>
    await Promise.race([
      subscription,
      new Promise<void>((resolve) => {
        timeout = setTimeout(resolve, 4000)
      }),
    ])
    clearTimeout(timeout!)
    relay = (data) => {
      void pub.publish(channel, JSON.stringify({ origin, data })).catch(() => {})
    }
    stopRedis = () => {
      if (pub.isOpen) pub.destroy()
      if (sub.isOpen) sub.destroy()
    }
  }
  server.on('upgrade', async (req, socket, head) => {
    try {
      const target = new URL(req.url!, 'http://localhost')
      if (target.pathname !== '/ws') {
        if (req.headers['sec-websocket-protocol'] === 'vite-hmr') return
        socket.destroy()
        return
      }
      if (target.searchParams.get('matchId') !== 'demo') throw new Error()
      const sharedCheck = Boolean(checking)
      const current = await currentHead()
      high = Math.max(high, current.seq)
      const seq = cursor(target.searchParams.get('since'), high)
      // The shared read may have begun before a different gateway acknowledged
      // this client's last ball. Confirm once before rejecting a future cursor.
      if (seq > high && sharedCheck) {
        const confirmed = await currentHead()
        high = Math.max(high, confirmed.seq)
      }
      if (seq > high) throw new Error()
      wss.handleUpgrade(req, socket, head, (ws) => {
        clients.set(ws, {
          seq,
          alive: true,
          reading: false,
          heartbeat: target.searchParams.get('heartbeat') === '1',
        })
        ws.on('pong', () => {
          const state = clients.get(ws)
          if (state) state.alive = true
        })
        ws.on('error', () => ws.terminate())
        ws.on('close', () => clients.delete(ws))
        catchUp(ws)
      })
    } catch {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
    }
  })
  const heartbeat = setInterval(() => {
    for (const [ws, state] of clients) {
      if (!state.alive) ws.terminate()
      else {
        state.alive = false
        ws.ping()
      }
    }
  }, 20000)
  // Browser JS cannot observe ws.ping(). Confirm an unchanged durable head
  // during a pause, only to clients that requested an application heartbeat.
  let lastCheck = Date.now()
  let checkedSeq = high
  let repairing = false
  const repair = setInterval(async () => {
    if (!clients.size || repairing) return
    repairing = true
    try {
      const current = await currentHead()
      high = Math.max(high, current.seq)
      const now = Date.now()
      const idle = checkedSeq === high && now - lastCheck >= 4000
      if (idle || checkedSeq !== high) {
        lastCheck = now
        checkedSeq = high
      }
      for (const [ws, state] of clients) {
        void catchUp(ws)
        if (
          idle &&
          state.heartbeat &&
          ws.readyState === WebSocket.OPEN &&
          state.seq === high &&
          !ws.bufferedAmount
        )
          ws.send(JSON.stringify({ type: 'heartbeat', head: high }))
      }
    } catch {
      /* Retry the durable cursor on the next tick. */
    } finally {
      repairing = false
    }
  }, 450)
  return {
    leaderboard: cachedBoard,
    broadcast(event: object) {
      const body = JSON.stringify(event)
      receive(body)
      relay(body)
    },
    close() {
      clearInterval(heartbeat)
      clearInterval(repair)
      for (const ws of clients.keys()) ws.terminate()
      wss.close()
      stopRedis()
    },
  }
}
