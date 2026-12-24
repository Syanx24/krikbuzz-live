import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Trash2,
  CircleHelp,
  MessageCircle,
  MessagesSquare,
  Send,
  Target,
  Trophy,
  UserRound,
} from 'lucide-react'
import {
  buckets,
  leaderboardLimit,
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
import { LockButton } from './LockButton.tsx'
import { avatarFor, FanAvatar } from './FanAvatar.tsx'

export type FanProps = { session: Session | null; signIn: () => void; online: boolean }

export function Prediction({ last, session, signIn, online }: FanProps & { last: Ball }) {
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
      return false
    }
    if (!choice) {
      fail('Select a run range first.')
      return false
    }
    setBusy(true)
    fail('')
    try {
      const p = await api<Pick>(room + '/predictions', { ...goal, bucket: choice }, session)
      setPicks((old) => [p, ...old])
      return true
    } catch (e) {
      fail((e as Error).message)
      return false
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
      <LockButton target={key} locked={!!match} busy={busy} disabled={!online} onLock={lock}>
        {match ? 'Prediction locked' : busy ? 'Saving…' : 'Lock prediction'}
      </LockButton>
      {error && <p role="alert">{error}</p>}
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
  'var(--aqua)',
  '#f2cfbf',
  '#b9e595',
  '#c6e0eb',
  '#efc4f5',
]
export function fanColor(id: number) {
  return colors[Math.abs(Math.imul(id, 7)) % colors.length]
}

type BadgeProps = { userId: Message['userId']; avatar: Message['avatar']; session: Session | null }

function FanBadge({ userId, avatar, session }: BadgeProps) {
  if (!userId)
    return (
      <span className="avatar anonymousFan" aria-hidden>
        <UserRound size={18} />
      </span>
    )
  const viewer = session?.user
  const fan = viewer?.id === userId && viewer.profile ? viewer : { id: userId, avatar }
  return (
    <span className="avatar" style={{ background: fanColor(userId) }} aria-hidden>
      <FanAvatar id={avatarFor(fan)} />
    </span>
  )
}

export function Chat({
  messages,
  entries,
  session,
  signIn,
  online,
  text,
  update,
  embedded,
}: FanProps & {
  embedded: boolean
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
  const canSend = online && !sending && text.trim().length > 0
  const log = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  useEffect(() => {
    if (log.current && stick.current) log.current.scrollTop = log.current.scrollHeight
  }, [messages])
  useEffect(() => {
    const list = log.current
    if (!list || embedded) return
    // Keep the newest message in view as the keyboard opens, unless reading older messages.
    const observer = new ResizeObserver(() => {
      if (stick.current) list.scrollTop = list.scrollHeight
    })
    observer.observe(list)
    return () => observer.disconnect()
  }, [embedded])
  async function submit() {
    if (!canSend) return
    if (!session) {
      signIn()
      return
    }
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
    <section
      className="panel chat"
      id={embedded ? undefined : 'chat'}
      tabIndex={-1}
      aria-label="Fan chat"
    >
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
            <FanBadge userId={m.userId} avatar={m.avatar} session={session} />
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
        <button className="icon" aria-label="Send message" disabled={!canSend}>
          <Send />
        </button>
      </form>
    </section>
  )
}

type Standing = Entry & { rank: number }

export function Board({ entries, session }: { entries: Entry[]; session: Session | null }) {
  const viewer = session?.user.id
  const needsLookup = entries.length === leaderboardLimit && !entries.some((e) => e.id === viewer)
  const [personal, setPersonal] = useState<Standing | null>(null)
  const [lookupFailed, setLookupFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!session || !needsLookup) return
    let active = true
    setLookupFailed(false)
    void api<{ entry: Standing | null }>(room + '/leaderboard/me', undefined, session)
      .then(({ entry }) => {
        if (active) setPersonal(entry)
      })
      .catch(() => {
        if (active) setLookupFailed(true)
      })
    return () => {
      active = false
    }
  }, [entries, session, needsLookup, attempt])

  const standings = useMemo(() => {
    // Assign official ranks first. Move only a copy of the viewer's row for display.
    const list: Standing[] = entries.map((entry, i) => ({ ...entry, rank: i + 1 }))
    const index = list.findIndex((entry) => entry.id === viewer)
    if (index > 3) {
      const [mine] = list.splice(index, 1)
      list.splice(3, 0, mine)
    } else if (needsLookup && personal && personal.id === viewer && personal.rank > entries.length) {
      list.splice(3, 0, personal)
    }
    return list
  }, [entries, viewer, needsLookup, personal])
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
  }, [standings])
  return (
    <>
      <p className="scoreSystem">
        Score system : Exact<span> range</span> <strong>+10</strong>, adjacent <strong>+3</strong>, miss
        0
      </p>
      {session && needsLookup && lookupFailed && (
        <p role="alert">
          Couldn’t refresh your rank. <button onClick={() => retry((n) => n + 1)}>Retry</button>
        </p>
      )}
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
            {standings.map((entry) => (
              <tr
                key={entry.id}
                data-fan={entry.id}
                data-rank={entry.rank}
                className={entry.id === session?.user.id ? 'you' : ''}
              >
                <td>{entry.rank}</td>
                <td>
                  <div className="fanName">
                    <FanBadge userId={entry.id} avatar={entry.avatar} session={session} />
                    <span className="rankName" title={entry.name}>
                      {entry.name}
                    </span>
                    {entry.id === session?.user.id && <span className="sr-only"> (you)</span>}
                  </div>
                </td>
                <td>{entry.played}</td>
                <td>{entry.exact}</td>
                <td>
                  <b>{entry.points}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}
