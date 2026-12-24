import test from 'node:test'
import assert from 'node:assert/strict'
import { fork, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { WebSocket } from 'ws'
import { postgres } from '../scripts/postgres.ts'
import { createApp } from '../server/app.ts'

// Run two independent Node processes. Both have simulator permission and compete
// for each due delivery under the same PostgreSQL lock.
if (process.env.KRIKBUZZ_GATEWAY_TEST === 'child' && process.send) {
  const app = await createApp({
    url: process.env.TEST_GATEWAY_DB!,
    redis: process.env.TEST_REDIS_URL!,
    model: async () => undefined,
  })
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const address = app.server.address()
  assert(address && typeof address === 'object')
  process.send(address.port)
  process.once('disconnect', () => void app.close())
} else {
  test(
    'a separate gateway continues the sequence when the first process exits',
    {
      skip: !process.env.TEST_REDIS_URL,
      timeout: 90000,
    },
    async (t) => {
      const pg = await postgres()
      const prefix = 'failover-' + randomUUID()
      const children: ChildProcess[] = []
      const sockets: WebSocket[] = []
      t.after(async () => {
        for (const socket of sockets) socket.terminate()
        await Promise.all(
          children.map(async (child) => {
            if (child.exitCode !== null || child.signalCode) return
            const exiting = once(child, 'exit')
            child.kill()
            await exiting
          }),
        )
        await pg.stop()
      })
      const gateway = async () => {
        const env = { ...process.env }
        delete env.NODE_TEST_CONTEXT
        const child = fork(new URL(import.meta.url), [], {
          execArgv: [],
          env: {
            ...env,
            KRIKBUZZ_GATEWAY_TEST: 'child',
            TEST_GATEWAY_DB: pg.url,
            REDIS_PREFIX: prefix,
            GEMINI_API_KEY: '',
            VAPID_PRIVATE_KEY: '',
          },
        })
        children.push(child)
        const [port] = await Promise.race([
          once(child, 'message'),
          once(child, 'exit').then(() => {
            throw Error('Gateway exited before readiness')
          }),
        ])
        return { child, address: '127.0.0.1:' + port }
      }

      const first = await gateway()
      const second = await gateway()
      const stream = async (address: string, seq: number) => {
        const ws = new WebSocket('ws://' + address + '/ws?matchId=demo&since=' + seq)
        sockets.push(ws)
        const received: number[] = []
        ws.on('message', (raw) => {
          const ball = JSON.parse(raw.toString())
          if (ball.type === 'ball') received.push(ball.seq)
        })
        await once(ws, 'open')
        return { ws, received }
      }
      const head = async () =>
        (await (await fetch('http://' + second.address + '/api/matches')).json()).matches[0].seq
      const start = await head()
      const [a, b] = await Promise.all([stream(first.address, start), stream(second.address, start)])
      const next = async (client: typeof a, count: number) => {
        const signal = AbortSignal.timeout(12000)
        while (client.received.length < count) await once(client.ws, 'message', { signal })
        assert.deepEqual(
          client.received.slice(0, count),
          Array.from({ length: count }, (_, i) => start + i + 1),
        )
      }
      await Promise.all([next(a, 2), next(b, 2)])
      const exited = once(first.child, 'exit')
      first.child.kill()
      await exited
      await next(b, 5)
      assert.equal(b.ws.readyState, WebSocket.OPEN)
      const replay = await (
        await fetch('http://' + second.address + '/api/matches/demo/balls?since=' + start)
      ).json()
      assert.deepEqual(
        replay.balls.slice(0, 5).map((ball: { seq: number }) => ball.seq),
        b.received.slice(0, 5),
      )
      assert((await head()) >= start + 5)
    },
  )
}
