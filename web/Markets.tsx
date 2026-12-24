import { useEffect, useState } from 'react'
import { CircleDot, Crosshair, Flag, Footprints, Goal, Timer, Trophy, Zap } from 'lucide-react'
import { teams, type Ball, type Entry, type Session } from '../shared/cricket.ts'
import {
  choices,
  markets,
  notPlayed,
  prompt,
  type Special,
  type Market,
  type PracticeTopic,
} from '../shared/markets.ts'
import { api, room } from './live.ts'
import { LockButton } from './LockButton.tsx'
import './markets.css'

const practiceLabels = {
  six: ['Big hits', Zap],
  dots: ['Dot balls', CircleDot],
  four: ['Fours', Goal],
  extras: ['Extras', Crosshair],
  singles: ['Singles', Footprints],
  opener: ['First delivery', Timer],
  boundaries: ['Boundaries', Goal],
  lastBoundary: ['Final boundary', Goal],
  lastSingle: ['Final single', Footprints],
} as const satisfies Record<PracticeTopic, readonly [string, typeof Flag]>

function outcome(pick: Special) {
  if (pick.result === null) return 'Pending'
  if (pick.result === notPlayed) return 'Not played'
  return pick.result === pick.choice ? 'Correct' : 'Missed'
}

type Props = {
  session: Session | null
  signIn: () => void
  online: boolean
  balls: Ball[]
  standings: Entry[]
  showBoard: () => void
}
type CardProps = {
  question: Market
  saved?: Special
  save: (question: Market, choice: number) => Promise<boolean>
  online: boolean
  loading: boolean
  member: boolean
}

function Question({ question, saved, save, online, loading, member }: CardProps) {
  const [choice, select] = useState<number>()
  const [busy, wait] = useState(false)
  const [error, setError] = useState('')
  const q = saved?.question ?? question
  const locked = Boolean(saved)
  const unavailable = busy || !online || locked || loading
  const milestone = q.kind === 'milestone'
  const topicPick = q.kind === 'practice'
  const [heading, Icon] = topicPick
    ? practiceLabels[q.topic]
    : milestone
      ? (['Batter milestone', Flag] as const)
      : (['Next wicket', Crosshair] as const)
  const style = topicPick ? 'practiceCard' : milestone ? 'milestone' : 'wicketPick'
  const label = prompt(q)
  function action() {
    if (saved) return saved.result === null ? 'Locked' : outcome(saved)
    if (busy) return 'Saving…'
    if (!online) return 'Offline'
    if (loading) return 'Loading picks…'
    if (!member) return 'Sign in to lock'
    if (topicPick) return 'Lock practice pick'
    return milestone ? 'Lock milestone' : 'Lock wicket pick'
  }
  async function submit() {
    if (unavailable || choice === undefined) return false
    wait(true)
    setError('')
    try {
      return await save(q, choice)
    } catch (e) {
      setError((e as Error).message)
      return false
    } finally {
      wait(false)
    }
  }
  return (
    <section className={'panel specialCard ' + style} aria-label={label}>
      <div className="specialLabel">
        <Icon aria-hidden />
        {heading}
        <span className="practiceTag">Practice</span>
      </div>
      <h3>{label}</h3>
      <div role="group" className="specialAnswers" aria-label={label}>
        {choices(q).map((text, index) => (
          <button
            key={text}
            aria-pressed={(saved?.choice ?? choice) === index}
            disabled={unavailable}
            onClick={() => {
              select(index)
              setError('')
            }}
          >
            {text}
          </button>
        ))}
      </div>
      <LockButton
        locked={locked}
        busy={busy}
        disabled={!online || loading || choice === undefined}
        onLock={submit}
      >
        {action()}
      </LockButton>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

export function Markets(props: Props) {
  // Discard private picks immediately if another account signs in on the same device.
  return <Specials key={props.session?.user.id ?? 'guest'} {...props} />
}

function Specials({ session, signIn, online, balls, standings, showBoard }: Props) {
  const [picks, update] = useState<Special[]>([])
  const [ready, setReady] = useState(!session)
  const [revision, refresh] = useState(0)
  const [error, fail] = useState('')
  const last = balls.at(-1)!
  const { game, innings } = last
  const boundary = balls.findLast((b) => b.endOver)?.seq
  useEffect(() => {
    if (!session || !online) return
    let active = true
    api<{ picks: Special[] }>(room + '/specials', undefined, session)
      .then((data) => {
        if (!active) return
        update(data.picks)
        setReady(true)
        fail('')
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, [session, online, game, boundary, standings, revision])
  // Keep batting-order positions stable when a single changes the striker.
  const order = teams[innings - 1].players
  const available = markets(balls).sort((a, b) =>
    a.kind === 'milestone' && b.kind === 'milestone'
      ? order.indexOf(a.batter) - order.indexOf(b.batter)
      : 0,
  )
  const current = (p: Special) => p.game === game && p.innings === innings
  const previous = picks.filter((p) => !current(p) || !available.some((q) => q.id === p.question.id))
  const practice = picks.filter((p) => p.result !== null && p.result !== notPlayed).slice(0, 20)
  const correct = practice.filter((p) => p.choice === p.result).length
  async function save(q: Market, choice: number) {
    if (!session) {
      signIn()
      return false
    }
    try {
      const saved = await api<Special>(
        room + '/specials',
        { game, innings, id: q.id, choice, over: q.kind === 'milestone' ? undefined : q.over },
        session,
      )
      update((old) => [saved, ...old.filter((p) => !current(p) || p.question.id !== q.id)])
      return true
    } finally {
      // Refresh even on a conflict, e.g. a second tab already locked this pick.
      refresh((n) => n + 1)
    }
  }
  return (
    <>
      <div className="specials">
        <div className="specialIntro">
          <h2>Live challenges</h2>
          <p>
            Practice only. These results update after each over. Only next-over run ranges count toward
            the leaderboard.
          </p>
          {!!practice.length && (
            <p className="practiceRecord">
              <Goal size={16} aria-hidden /> Practice accuracy · {correct}/{practice.length} correct
            </p>
          )}
        </div>
        {error && (
          <div className="specialError" role="alert">
            {error} <button onClick={() => refresh((n) => n + 1)}>Retry</button>
          </div>
        )}
        {!available.length && <p>New questions open with the next innings.</p>}
        <div className="specialGrid">
          {available.map((q) => {
            const saved = picks.find((p) => current(p) && p.question.id === q.id)
            const displayed = saved?.question ?? q
            const scope = displayed.kind === 'wicket' ? displayed.over : ''
            return (
              <Question
                key={[game, innings, q.id, scope].join(':')}
                question={q}
                saved={saved}
                save={save}
                online={online}
                loading={!ready}
                member={!!session}
              />
            )
          })}
        </div>
      </div>
      {!!previous.length && (
        <section className="panel recentPicks" aria-label="Recent challenges">
          <div className="sectionTitle">
            <h3>Recent challenges</h3>
            <button onClick={showBoard}>
              <Trophy size={16} />
              Standings
            </button>
          </div>
          <ol>
            {previous.slice(0, 8).map((p) => {
              const options = choices(p.question)
              return (
                <li key={[p.game, p.innings, p.question.id].join(':')}>
                  <div>
                    <b>{prompt(p.question)}</b>
                    <small>
                      Practice · {teams[p.innings - 1].code} · Match {p.game} · You chose{' '}
                      {options[p.choice]}
                      {p.result !== null &&
                        p.result !== notPlayed &&
                        p.result !== p.choice &&
                        ' · Answer was ' + options[p.result]}
                    </small>
                  </div>
                  <span className={p.choice === p.result ? 'won' : ''}>{outcome(p)}</span>
                </li>
              )
            })}
          </ol>
        </section>
      )}
    </>
  )
}
