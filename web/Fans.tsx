import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Check,
  Trash2,
  CircleHelp,
  LockKeyhole,
  MessageCircle,
  MessagesSquare,
  Send,
  Target,
  Trophy,
} from 'lucide-react'
import {
  buckets,
  nextOver,
  teams,
  type Session,
  type Pick,
  type Ball,
  type Bucket,
  type Message,
  type Entry,
} from '../shared/cricket.ts'
import { api, room } from './live.ts'

export type FanProps = { session: Session | null; signIn: () => void; online: boolean }

export function Prediction({
  last,
  session,
  signIn,
  online,
  showBoard,
}: FanProps & { last: Ball; showBoard: () => void }) {
  const goal = nextOver(last)
  const key = [goal.game, goal.innings, goal.over].join('-')
  const [choice, choose] = useState<Bucket>()
  const [picks, setPicks] = useState<Pick[]>([])
  const [help, setHelp] = useState(false)
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const match = picks.find(
    (p) => p.game === goal.game && p.innings === goal.innings && p.over === goal.over,
  )
  const graded = picks.find((p) => p.points !== null)
  const pending = picks.find((p) => p.points === null && p.game === last.game && p !== match)
  useEffect(() => {
    choose(undefined)
    fail('')
  }, [key])
  useEffect(() => {
    let active = true
    if (!session) setPicks([])
    else if (online)
      api<{ predictions: Pick[] }>(room + '/predictions', undefined, session)
        .then((r) => {
          if (active) setPicks(r.predictions)
        })
        .catch((e) => {
          if (active) fail(e.message)
        })
    return () => {
      active = false
    }
  }, [session, key, last.endOver, online])
  async function lock() {
    if (!session) {
      signIn()
      return
    }
    if (!choice) {
      fail('Select a run range first.')
      return
    }
    setBusy(true)
    fail('')
    try {
      const p = await api<Pick>(room + '/predictions', { ...goal, bucket: choice }, session)
      setPicks((old) => [p, ...old])
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel predict" aria-label="Over prediction">
      <div className="sectionTitle">
        <h2>
          <Target />
          Predict the next over
        </h2>
        <button
          className="icon"
          aria-label="Scoring rules"
          aria-expanded={help}
          onClick={() => setHelp(!help)}
        >
          <CircleHelp />
        </button>
      </div>
      {help && (
        <p className="rules">
          One pick before the first delivery. Earn 10 points for an exact range, 3 for a neighbouring
          range and 0 otherwise. Extras count.
        </p>
      )}
      <p>
        How many runs will {teams[goal.innings - 1].code} score in <b>over {goal.over}</b>?
      </p>
      {!online && <p className="offline">Predictions resume when reconnected.</p>}
      <div className="ranges" role="group" aria-label="Predicted runs">
        {buckets.map((bucket) => (
          <button
            key={bucket}
            disabled={!!match || !online || busy}
            aria-pressed={(match?.bucket ?? choice) === bucket}
            onClick={() => {
              choose(bucket)
              fail('')
            }}
          >
            {bucket.replace('-', '–')}
          </button>
        ))}
      </div>
      <button
        className={'primary full' + (match ? ' locked' : '')}
        onClick={lock}
        disabled={!!match || busy || !online}
      >
        {match ? <Check /> : <LockKeyhole />}
        {match ? 'Prediction locked' : busy ? 'Saving…' : 'Lock prediction'}
      </button>
      {error && <p role="alert">{error}</p>}
      {(pending || graded) && (
        <button className={'points' + (pending ? ' pending' : ' scored')} onClick={showBoard}>
          <Trophy size={15} />
          {pending
            ? 'Over ' + pending.over + ' in play · ' + pending.bucket + ' runs'
            : 'Over ' + graded!.over + ' · +' + graded!.points + ' points'}
          <span>Standings</span>
        </button>
      )}
    </section>
  )
}

const colors = [
  '#ffe191',
  '#ffa69c',
  '#b0e0ff',
  '#a4efce',
  '#e4baff',
  '#ffb784',
  '#f5a9cc',
  '#cdf593',
  '#b6c2ff',
  '#f8f1af',
  '#7be0de',
  '#f2cfbf',
  '#b9e595',
  '#c6e0eb',
  '#efc4f5',
]
export function fanColor(id: number) {
  return colors[Math.abs(Math.imul(id, 7)) % colors.length]
}

export function Chat({
  messages,
  entries,
  session,
  signIn,
  online,
  text,
  update,
}: FanProps & {
  messages: Message[]
  entries: Entry[]
  text: string
  update: React.Dispatch<React.SetStateAction<string>>
}) {
  const [confirm, setConfirm] = useState<number>()
  const [deleting, setDeleting] = useState(false)
  const ranks = new Map(entries.slice(0, 10).map((fan, i) => [fan.id, i + 1]))
  async function remove(id: number) {
    if (!session || deleting || id !== confirm) return
    setDeleting(true)
    fail('')
    try {
      await api(room + '/chat/' + id, undefined, session, 'DELETE')
      setConfirm(undefined)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setDeleting(false)
    }
  }
  const [error, fail] = useState('')
  const [sending, setSending] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  useEffect(() => {
    if (log.current && stick.current) log.current.scrollTop = log.current.scrollHeight
  }, [messages])
  async function submit() {
    if (!session) {
      signIn()
      return
    }
    if (!text.trim() || sending) return
    fail('')
    setSending(true)
    try {
      await api(room + '/chat', { text }, session)
      update((draft) => (draft === text ? '' : draft))
      stick.current = true
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setSending(false)
    }
  }
  return (
    <section className="panel chat" id="chat" tabIndex={-1} aria-label="Fan chat">
      <div className="sectionTitle">
        <h2>
          <MessageCircle />
          Fan chat
        </h2>
        {!online && <span className="offline">Offline</span>}
        {online && (
          <span className="chatLive">
            <i />
            Live
          </span>
        )}
      </div>
      <div
        ref={log}
        className="messages"
        role="log"
        aria-label="Match chat"
        onScroll={(e) => {
          const d = e.currentTarget
          stick.current = d.scrollHeight - d.clientHeight - d.scrollTop < 35
        }}
      >
        {!messages.length && (
          <div className="noMessages">
            <MessagesSquare />
            <b>Start the conversation</b>
            <span>Be the first to react to this match.</span>
          </div>
        )}
        {messages.map((m) => (
          <div className="message" key={m.id}>
            <div className="avatar" style={{ background: fanColor(m.userId ?? 0) }} aria-hidden>
              {Array.from(m.name)[0]?.toUpperCase()}
            </div>
            <div className="chatCopy">
              <b title={m.name}>{m.name}</b>
              <time>
                {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </time>
              {m.userId && ranks.has(m.userId) && (
                <small className="chatRank">
                  <Trophy size={13} /> Rank #{ranks.get(m.userId)}
                </small>
              )}
              <p className={m.deleted ? 'removed' : ''}>{m.text}</p>
              {session && m.userId === session.user.id && !m.deleted && confirm === m.id && (
                <div className="deleteConfirm">
                  Delete this message?
                  <button disabled={deleting || !online} onClick={() => void remove(m.id)}>
                    Delete
                  </button>
                  <button disabled={deleting} onClick={() => setConfirm(undefined)}>
                    Cancel
                  </button>
                </div>
              )}
            </div>
            {session && m.userId === session.user.id && !m.deleted && (
              <button
                className="icon removeMessage"
                disabled={!online}
                aria-label="Delete message"
                onClick={() => setConfirm(m.id)}
              >
                <Trash2 size={17} />
              </button>
            )}
          </div>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <input
          aria-label="Chat message"
          maxLength={280}
          value={text}
          readOnly={!online}
          onChange={(e) => update(e.target.value)}
          placeholder="Write a message…"
        />
        <button className="icon" aria-label="Send message" disabled={sending || !online}>
          <Send />
        </button>
      </form>
    </section>
  )
}

export function Board({ entries, session }: { entries: Entry[]; session: Session | null }) {
  const rows = useRef<HTMLTableSectionElement>(null)
  const positions = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const next = new Map<string, number>()
    const animate = !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches
    for (const row of Array.from(rows.current?.rows ?? [])) {
      const id = row.dataset.fan!
      const top = row.offsetTop
      next.set(id, top)
      const prior = positions.current.get(id)
      if (animate && prior !== undefined && prior !== top) {
        row.getAnimations().forEach((a) => a.cancel())
        row.animate(
          [{ transform: 'translateY(' + (prior - top) + 'px)' }, { transform: 'translateY(0)' }],
          { duration: 250, easing: 'ease-out' },
        )
      }
    }
    positions.current = next
  }, [entries])
  return (
    <>
      <p>All replays · Exact range +10, adjacent +3, special pick +5.</p>
      {!entries.length ? (
        <div className="noMessages">
          <Trophy />
          <b>No scores yet</b>
          <span>Standings update when a predicted over ends.</span>
        </div>
      ) : (
        <table className="rankings">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Fan</th>
              <th>Picks</th>
              <th>Exact</th>
              <th>Points</th>
            </tr>
          </thead>
          <tbody ref={rows}>
            {entries.map((entry, i) => (
              <tr
                key={entry.id}
                data-fan={entry.id}
                className={entry.id === session?.user.id ? 'you' : ''}
              >
                <td>{i + 1}</td>
                <td>
                  <div className="fanName">
                    <span
                      className="initials"
                      style={{ background: fanColor(entry.id), color: 'var(--ink)' }}
                      aria-hidden
                    >
                      {entry.name
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((part) => Array.from(part)[0])
                        .join('')
                        .toUpperCase()}
                    </span>
                    <span className="rankName" title={entry.name}>
                      {entry.name}
                    </span>
                    {entry.id === session?.user.id && <span className="sr-only"> (you)</span>}
                  </div>
                </td>
                <td>{entry.played}</td>
                <td>{entry.exact}</td>
                <td>
                  <b title={entry.bonus ? entry.bonus + ' special points included' : undefined}>
                    {entry.points}
                  </b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}
