import { useEffect, useState } from 'react'
import type { Ball, Snapshot, Session } from '../shared/cricket.ts'

export const room = '/api/matches/demo'
export async function api<T>(url: string, body?: object, session?: Session | null): Promise<T> {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    signal: AbortSignal.timeout(12000),
    headers: {
      'Content-Type': 'application/json',
      ...(session ? { Authorization: 'Bearer ' + session.token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 204) return undefined as T
  const data = await res.json()
  if (!res.ok) {
    if (session && res.status === 401) window.dispatchEvent(new Event('expired'))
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

export function useLive() {
  const [feed, setFeed] = useState<Snapshot>(() => ({
    balls: read<Ball[]>('scorecard', []),
    chat: [],
    leaderboard: [],
    summaries: [],
  }))
  const [status, setStatus] = useState<Connection>('Connecting')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let stopped = false,
      seq = 0,
      tries = 0,
      ws: WebSocket | undefined
    let retry: number | undefined, watchdog: number | undefined
    function schedule() {
      if (stopped) return
      setStatus(!navigator.onLine || tries > 1 ? 'Offline' : 'Reconnecting')
      window.clearTimeout(retry)
      retry = window.setTimeout(connect, Math.min(8000, 500 * 2 ** tries++))
    }
    async function connect() {
      try {
        const snap = await api<Snapshot>(room + '/snapshot')
        if (stopped) return
        const newest = snap.balls.at(-1)!.seq
        if (!seq || newest < seq) {
          seq = newest
          setFeed(snap)
        } else {
          // Keep the last applied ball for ordered socket replay; refresh other panels.
          setFeed((old) => ({
            ...snap,
            balls: old.balls.map((b) => snap.balls.find((x) => x.seq === b.seq) ?? b),
          }))
        }
        const socket = new WebSocket(
          (location.protocol === 'https:' ? 'wss://' : 'ws://') +
            location.host +
            '/ws?matchId=demo&since=' +
            seq,
        )
        ws = socket
        const resetWatchdog = () => {
          window.clearTimeout(watchdog)
          watchdog = window.setTimeout(() => socket.close(), 9000)
        }
        resetWatchdog()
        socket.onopen = () => {
          tries = 0
          setStatus('Live')
          void api<Snapshot>(room + '/snapshot')
            .then((fresh) => {
              if (stopped || socket.readyState !== WebSocket.OPEN) return
              setFeed((old) => ({
                ...old,
                chat: [
                  ...fresh.chat,
                  ...old.chat.filter((m) => m.id > (fresh.chat.at(-1)?.id ?? 0)),
                ].slice(-60),
                leaderboard: fresh.leaderboard,
                summaries: fresh.summaries,
                balls: old.balls.map((b) =>
                  b.source === 'ai' ? b : (fresh.balls.find((x) => x.seq === b.seq) ?? b),
                ),
              }))
            })
            .catch(() => {})
        }
        socket.onclose = () => {
          window.clearTimeout(watchdog)
          schedule()
        }
        socket.onmessage = ({ data }) => {
          if (stopped) return
          const e = JSON.parse(data)
          if (e.type === 'ball') {
            resetWatchdog()
            if (e.seq <= seq) return
            if (e.seq !== seq + 1) {
              socket.close()
              return
            }
            seq = e.seq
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
              chat: [...old.chat.filter((m) => m.id !== e.id), e].slice(-60),
            }))
          if (e.type === 'summary')
            setFeed((old) => ({
              ...old,
              summaries: [
                e,
                ...old.summaries.filter((s) => s.game !== e.game || s.innings !== e.innings),
              ].slice(0, 2),
            }))
          if (e.type === 'leaderboard') setFeed((old) => ({ ...old, leaderboard: e.leaderboard }))
        }
      } catch {
        schedule()
      }
    }
    const offline = () => {
      ws?.close()
      setStatus('Offline')
    }
    const online = () => setAttempt((n) => n + 1)
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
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
  return { feed, status, retry: () => setAttempt((n) => n + 1) }
}
