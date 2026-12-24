import { useEffect, useState } from 'react'
import { Check, LockKeyhole, Crosshair, Trophy, Flag } from 'lucide-react'
import { card, onStrike, teams, type Ball, type Session } from '../shared/cricket.ts'
import { choices, markets, prompt, reward, type Special, type Market } from '../shared/markets.ts'
import { api, room } from './live.ts'
import './markets.css'

type Props = {
  session: Session | null
  signIn: () => void
  online: boolean
  balls: Ball[]
  showBoard: () => void
}
type CardProps = {
  question: Market
  currentRuns: number
  striker: boolean
  saved?: Special
  save: (question: Market, choice: number) => Promise<void>
  online: boolean
  loading: boolean
  member: boolean
}

function Question({ question, currentRuns, striker, saved, save, online, loading, member }: CardProps) {
  const [choice, select] = useState<number>()
  const [busy, wait] = useState(false)
  const [error, setError] = useState('')
  const q = saved?.question ?? question
  const locked = Boolean(saved)
  const unavailable = busy || !online || locked || loading
  const milestone = q.kind === 'milestone'
  const label = prompt(q)
  async function submit() {
    if (unavailable || choice === undefined) return
    wait(true)
    setError('')
    try {
      await save(q, choice)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <section
      className={'panel specialCard ' + (milestone ? 'milestone' : 'wicketPick')}
      aria-label={label}
    >
      <div className="specialLabel">
        {milestone ? <Flag /> : <Crosshair />}
        {milestone ? 'Batter milestone' : 'Next wicket'}
        {milestone && (
          <span>
            {currentRuns}
            {striker ? '*' : ''} runs
          </span>
        )}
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
      <button
        type="button"
        className={'primary full' + (locked ? ' savedPick' : '')}
        onClick={submit}
        disabled={unavailable || choice === undefined}
      >
        {locked ? <Check /> : <LockKeyhole />}
        {saved
          ? saved.points === null
            ? 'Locked'
            : 'Scored · +' + saved.points + ' pts'
          : busy
            ? 'Saving…'
            : !online
              ? 'Offline'
              : loading
                ? 'Loading picks…'
                : !member
                  ? 'Sign in to lock'
                  : milestone
                    ? 'Lock milestone'
                    : 'Lock wicket pick'}
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

export function Markets(props: Props) {
  // Discard private picks immediately if another account signs in on the same device.
  return <Specials key={props.session?.user.id ?? 'guest'} {...props} />
}

function Specials({ session, signIn, online, balls, showBoard }: Props) {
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
  }, [session, online, game, boundary, revision])
  // Keep batting-order positions stable when a single changes the striker.
  const order = teams[innings - 1].players
  const available = markets(balls).sort((a, b) =>
    a.kind === 'milestone' && b.kind === 'milestone'
      ? order.indexOf(a.batter) - order.indexOf(b.batter)
      : 0,
  )
  const { batters } = card(balls.filter((b) => b.innings === innings))
  const current = (p: Special) => p.game === game && p.innings === innings
  const previous = picks.filter((p) => !current(p) || !available.some((q) => q.id === p.question.id))
  async function save(q: Market, choice: number) {
    if (!session) {
      signIn()
      return
    }
    try {
      const saved = await api<Special>(
        room + '/specials',
        { game, innings, id: q.id, choice, over: q.kind === 'wicket' ? q.over : undefined },
        session,
      )
      update((old) => [saved, ...old.filter((p) => !current(p) || p.question.id !== q.id)])
    } finally {
      // Refresh even on a conflict, e.g. a second tab already locked this pick.
      refresh((n) => n + 1)
    }
  }
  return (
    <div className="specials">
      <div className="specialIntro">
        <h2>Live challenges</h2>
        <p>
          Earn {reward} points for each correct pick. Results update at the end of the over. One pick per
          wicket or milestone. An asterisk marks the striker.
        </p>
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
          const scope = q.kind === 'wicket' && !saved ? q.over : ''
          return (
            <Question
              key={[game, innings, q.id, scope].join(':')}
              question={q}
              striker={q.kind === 'milestone' && q.batter === onStrike(last).batter}
              currentRuns={
                q.kind === 'milestone' ? (batters.find((p) => p.name === q.batter)?.runs ?? 0) : 0
              }
              saved={saved}
              save={save}
              online={online}
              loading={!ready}
              member={!!session}
            />
          )
        })}
      </div>
      {!!previous.length && (
        <section className="panel recentPicks">
          <div className="sectionTitle">
            <h3>Recent challenges</h3>
            <button onClick={showBoard}>
              <Trophy size={16} />
              Standings
            </button>
          </div>
          <ol>
            {previous.slice(0, 6).map((p) => {
              const options = choices(p.question)
              return (
                <li key={[p.game, p.innings, p.question.id].join(':')}>
                  <div>
                    <b>{prompt(p.question)}</b>
                    <small>
                      {teams[p.innings - 1].code} · Match {p.game} · You chose {options[p.choice]}
                      {p.result !== null &&
                        p.result !== p.choice &&
                        ' · Answer was ' + options[p.result]}
                    </small>
                  </div>
                  <span className={p.points ? 'won' : ''}>
                    {p.points === null ? 'Pending' : '+' + p.points + ' pts'}
                  </span>
                </li>
              )
            })}
          </ol>
        </section>
      )}
    </div>
  )
}
