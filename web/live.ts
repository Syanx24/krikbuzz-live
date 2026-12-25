import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { fixture, type Ball, type Snapshot, type Session } from '../shared/cricket.ts'
import { startRecap, recordMissed, type Recap } from './missed.ts'

export const room = '/api/matches/demo'
export async function api<T>(
  url: string,
  body?: object,
  session?: Session | null,
  method?: 'POST' | 'PATCH' | 'DELETE',
  signal?: AbortSignal,
): Promise<T> {
  const timeout = AbortSignal.timeout(12000)
  const res = await fetch(url, {
    method: method ?? (body ? 'POST' : 'GET'),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: {
      'Content-Type': 'application/json',
      ...(session ? { Authorization: 'Bearer ' + session.token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 204) return undefined as T
  const data = await res.json()
  if (!res.ok) {
    if (session && res.status === 401)
      window.dispatchEvent(new CustomEvent('expired', { detail: session.token }))
    throw new Error(data.error || 'Unable to complete request.')
  }
  return data
}
export function read<T>(key: string, otherwise: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? otherwise
  } catch {
    return otherwise
  }
}
export function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* Storage can be disabled. */
  }
}
export type Connection = 'Live' | 'Connecting' | 'Reconnecting' | 'Offline'

export function wicketBannersEnabled() {
  try {
    const preference = localStorage.getItem('krikbuzz:wicket-banners')
    return preference !== 'off' && preference !== '"off"'
  } catch {
    return true
  }
}

export function mergeChat(rows: Snapshot['chat'], incoming: Snapshot['chat']) {
  const messages = new Map(rows.map((m) => [m.id, m]))
  for (const m of incoming) {
    const old = messages.get(m.id)
    if (old?.deleted && (!m.deleted || old.userId === null)) continue
    messages.set(m.id, m)
  }
  return Array.from(messages.values())
    .sort((a, b) => a.id - b.id)
    .slice(-60)
}

export function useLive() {
  const [feed, setFeed] = useState<Snapshot>(() => ({
    balls: read<Ball[]>('scorecard', []).filter((b) => b.fixture === fixture.id),
    chat: [],
    leaderboard: [],
    summaries: [],
  }))
  const [status, setStatus] = useState<Connection>('Connecting')
  const [attempt, setAttempt] = useState(0)
  const [liveSeq, setLiveSeq] = useState<number>()
  const [wicket, setWicket] = useState<Ball | null>(null)
  const [recap, setRecap] = useState<Recap>()
  const gap = useRef<Recap | null>(null)
  const displayed = useRef(feed.balls)
  useLayoutEffect(() => {
    displayed.current = feed.balls
  }, [feed.balls])
  useEffect(() => {
    if (!wicket) return
    const dismiss = () => setWicket(null)
    const timeout = window.setTimeout(dismiss, 5500)
    document.addEventListener('visibilitychange', dismiss)
    return () => {
      window.clearTimeout(timeout)
      document.removeEventListener('visibilitychange', dismiss)
    }
  }, [wicket])
  // A reconnect, a manual retry and an offline reload must resume at the same
  // cursor. Only a contiguous ball (or the first snapshot) may advance it.
  const cursor = useRef(feed.balls.at(-1)?.seq ?? 0)
  useEffect(() => {
    let stopped = false,
      tries = 0,
      ws: WebSocket | undefined
    let retry: number | undefined, watchdog: number | undefined
    function disconnected(knownStart = true) {
      // Preserve a partial replay across retries. An ordinary page load with
      // a cached score is not an interruption.
      if (cursor.current) {
        gap.current ??= startRecap(displayed.current, knownStart ? performance.now() : undefined)
        // An online signal can precede another failed attempt. Keep the start
        // and the accepted frames, but measure again on successful recovery.
        gap.current.seconds = undefined
      }
      setRecap(undefined)
    }
    function measureGap() {
      const recap = gap.current
      if (recap?.disconnectedAt !== undefined)
        recap.seconds ??= Math.max(1, Math.round((performance.now() - recap.disconnectedAt) / 1000))
    }
    function schedule() {
      if (stopped) return
      disconnected()
      setWicket(null)
      setStatus(!navigator.onLine || tries > 1 ? 'Offline' : 'Reconnecting')
      window.clearTimeout(retry)
      retry = window.setTimeout(connect, Math.min(8000, 500 * 2 ** tries++))
    }
    async function connect() {
      try {
        const snap = await api<Snapshot>(room + '/snapshot')
        if (stopped) return
        const head = snap.balls.at(-1)!
        const newest = head.seq
        const receivedAt = performance.now()
        if (!cursor.current || newest < cursor.current) {
          gap.current = null
          cursor.current = newest
          setFeed(snap)
        } else {
          // The snapshot sets the replay target, not the position of the fan.
          // Refresh already-applied commentary without jumping past missed balls.
          const updates = new Map(snap.balls.map((b) => [b.seq, b]))
          setFeed((old) => ({
            ...snap,
            balls: old.balls.map((b) => (b.source === 'ai' ? b : (updates.get(b.seq) ?? b))),
          }))
        }
        const socket = new WebSocket(
          (location.protocol === 'https:' ? 'wss://' : 'ws://') +
            location.host +
            '/ws?matchId=demo&since=' +
            cursor.current +
            '&heartbeat=1',
        )
        ws = socket
        let replaying = cursor.current < newest
        let boardChanged = false
        let namesChanged = false
        let summariesChanged = false
        const isCurrent = () => !stopped && ws === socket && socket.readyState === WebSocket.OPEN
        const resetWatchdog = () => {
          window.clearTimeout(watchdog)
          watchdog = window.setTimeout(() => socket.close(), 9000)
        }
        resetWatchdog()
        socket.onopen = () => {
          if (!isCurrent()) return
          if (!replaying) gap.current = null
          else measureGap()
          resetWatchdog()
          tries = 0
          setStatus(replaying ? 'Reconnecting' : 'Live')
          // Close the gap between the initial HTTP read and the WebSocket
          // upgrade. A later socket event always wins over an in-flight read.
          void api<Snapshot>(room + '/snapshot')
            .then((fresh) => {
              if (!isCurrent()) return
              const updates = new Map(fresh.balls.map((b) => [b.seq, b]))
              const keepBoard = boardChanged
              const keepNames = namesChanged
              const keepSummaries = summariesChanged
              setFeed((old) => ({
                ...old,
                chat: keepNames ? mergeChat(fresh.chat, old.chat) : mergeChat(old.chat, fresh.chat),
                leaderboard: keepBoard ? old.leaderboard : fresh.leaderboard,
                summaries: keepSummaries ? old.summaries : fresh.summaries,
                balls: old.balls.map((b) => (b.source === 'ai' ? b : (updates.get(b.seq) ?? b))),
              }))
            })
            .catch(() => {})
        }
        socket.onclose = () => {
          window.clearTimeout(watchdog)
          schedule()
        }
        socket.onmessage = ({ data }) => {
          if (!isCurrent()) return
          const e = JSON.parse(data)
          if (e.type === 'heartbeat' && e.head === cursor.current) resetWatchdog()
          if (e.type === 'ball') {
            resetWatchdog()
            if (e.seq <= cursor.current) return
            if (e.seq !== cursor.current + 1) {
              socket.close()
              return
            }
            cursor.current = e.seq
            // A restored scorecard, historical replay and late commentary must
            // never trigger a wicket alert. Compare elapsed time on each clock
            // independently so the fan's device clock can differ from ours.
            const fresh =
              !replaying &&
              e.seq > newest &&
              !document.hidden &&
              performance.now() - receivedAt - (e.timestamp - head.timestamp) < 5000
            setLiveSeq(fresh ? e.seq : undefined)
            if (fresh && e.wicket && wicketBannersEnabled()) setWicket(e)
            // Observe only accepted replay balls. Never move the cursor, wait
            // for another response or issue a React update per recap entry.
            if (replaying && gap.current) recordMissed(gap.current, e)
            if (replaying && cursor.current >= newest) {
              replaying = false
              setStatus('Live')
              if (gap.current) {
                setRecap(gap.current)
                gap.current = null
              }
            }
            setFeed((old) => ({
              ...old,
              balls: old.balls.at(-1)?.game === e.game ? [...old.balls, e] : [e],
            }))
          }
          if (e.type === 'commentary')
            setFeed((old) => ({
              ...old,
              balls: old.balls.map((b) =>
                b.seq === e.seq ? { ...b, source: 'ai', commentary: e.commentary } : b,
              ),
            }))
          if (e.type === 'chat')
            setFeed((old) => ({
              ...old,
              chat: mergeChat(old.chat, [e]),
            }))
          if (e.type === 'profile') {
            namesChanged = true
            boardChanged = true
            window.dispatchEvent(new CustomEvent('fan-profile', { detail: e }))
            setFeed((old) => ({
              ...old,
              chat: old.chat.map((m) =>
                m.userId !== e.userId
                  ? m
                  : e.deleted
                    ? {
                        ...m,
                        name: e.name,
                        avatar: null,
                        userId: null,
                        deleted: true,
                        text: 'This user deleted this message.',
                      }
                    : { ...m, name: e.name, avatar: e.avatar },
              ),
              leaderboard: e.deleted
                ? old.leaderboard.filter((a) => a.id !== e.userId)
                : old.leaderboard.map((a) =>
                    a.id === e.userId ? { ...a, name: e.name, avatar: e.avatar } : a,
                  ),
            }))
          }
          if (e.type === 'summary') {
            summariesChanged = true
            setFeed((old) => ({
              ...old,
              summaries: [
                e,
                ...old.summaries.filter((s) => s.game !== e.game || s.innings !== e.innings),
              ].slice(0, 2),
            }))
          }
          if (e.type === 'leaderboard') {
            boardChanged = true
            setFeed((old) => ({ ...old, leaderboard: e.leaderboard }))
          }
        }
      } catch {
        schedule()
      }
    }
    const offline = () => {
      disconnected()
      ws?.close()
      setWicket(null)
      setStatus('Offline')
    }
    const online = () => {
      measureGap()
      setAttempt((n) => n + 1)
    }
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    // An offline reload retains the scorecard, but loses the original start time.
    if (!navigator.onLine) disconnected(false)
    void connect()
    return () => {
      stopped = true
      window.clearTimeout(watchdog)
      window.clearTimeout(retry)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
      ws?.close()
    }
  }, [attempt])
  useEffect(() => {
    if (feed.balls.length) save('scorecard', feed.balls)
  }, [feed.balls])
  return {
    feed,
    recap,
    dismissRecap: () => setRecap(undefined),
    liveSeq,
    status,
    retry: () => setAttempt((n) => n + 1),
    wicket,
    dismissWicket: () => setWicket(null),
  }
}
