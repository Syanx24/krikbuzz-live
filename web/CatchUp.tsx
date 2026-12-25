import { useEffect, useState } from 'react'
import { ArrowRight, History, Trophy, X } from 'lucide-react'
import { teams, type Ball, type Pick, type Session } from '../shared/cricket.ts'
import { Dialog } from './Dialogs.tsx'
import { api, room } from './live.ts'
import { outlook, Token } from './Match.tsx'
import { missedPicks, turningPoint, type Recap } from './missed.ts'
import './catchUp.css'

function ScoreStamp({ ball, label }: { ball: Ball; label: string }) {
  return (
    <div className="scoreStamp">
      <span className="sr-only">{label} </span>
      <b>
        {teams[ball.innings - 1].code} {ball.score.runs}/{ball.score.wickets}
      </b>
      <small>{ball.score.overs} ov</small>
    </div>
  )
}

function PickResults({ session, recap }: { session: Session; recap: Recap }) {
  const [results, setResults] = useState<ReturnType<typeof missedPicks>>([])
  const [refreshReason, setRefreshReason] = useState<'pending' | 'failed'>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let refresh: number | undefined
    async function readResults(retries: number) {
      try {
        const data = await api<{ predictions: Pick[] }>(
          room + '/predictions',
          undefined,
          session,
          undefined,
          controller.signal,
        )
        if (controller.signal.aborted) return
        const matches = missedPicks(recap, data.predictions)
        setResults(matches)
        // The broadcast may precede the database settlement by a moment.
        if (matches.some(({ pick }) => pick.points === null)) {
          if (retries) refresh = window.setTimeout(() => readResults(retries - 1), 1500)
          else setRefreshReason('pending')
        }
      } catch {
        if (!controller.signal.aborted) setRefreshReason('failed')
      }
    }
    setRefreshReason(undefined)
    void readResults(2)
    return () => {
      controller.abort()
      window.clearTimeout(refresh)
    }
  }, [recap, session.token, attempt])
  return (
    <>
      {results.map(({ ball, pick }) => (
        <p className="catchPick" key={ball.seq}>
          <Trophy size={15} aria-hidden />
          <span>
            {teams[ball.innings - 1].code} over {ball.over} · You picked {pick.bucket.replace('-', '–')}{' '}
            · {ball.overRuns} {ball.overRuns === 1 ? 'run' : 'runs'}
          </span>
          <b>{pick.points === null ? 'Pending' : '+' + pick.points + ' pts'}</b>
        </p>
      ))}
      {refreshReason && (
        <button className="catchRetry" onClick={() => retry(attempt + 1)}>
          {refreshReason === 'pending' ? 'Refresh pending results' : 'Retry prediction results'}
        </button>
      )}
    </>
  )
}

export function CatchUp({
  recap,
  dismiss,
  session,
}: {
  recap: Recap
  dismiss: () => void
  session: Session | null
}) {
  const [open, setOpen] = useState(false)
  const [owner] = useState(session?.user.id)
  const { before, seconds, total, runs, wickets, fours, sixes, recent, notes } = recap
  const last = recent.at(-1)!
  const events = [...notes.values()]
    .flat()
    .filter((n) => !n.detailOnly)
    .map((n) => n.text)
  const finish = recent.findLast((b) => b.endInnings && b.innings === 2)
  const moment = turningPoint(recap)
  const featured = finish && moment ? [moment] : events.slice(-2)
  return (
    <section className="catchUp" aria-label="What did I miss?">
      <div className="catchHeading">
        <History size={24} aria-hidden />
        <div>
          <h2>What did I miss?</h2>
          <p>
            {seconds === undefined
              ? 'Back online'
              : 'Away for ' + seconds + (seconds === 1 ? ' second' : ' seconds')}
          </p>
        </div>
      </div>
      <div className="catchStats" role="status" aria-atomic="true">
        <div className="catchChange">
          {before && (
            <>
              <ScoreStamp ball={before} label="Before disconnect" />
              <ArrowRight size={20} aria-hidden />
            </>
          )}
          <ScoreStamp ball={last} label="At reconnect" />
        </div>
        <div className="catchTotals">
          <b>
            +{runs} {runs === 1 ? 'run' : 'runs'}
          </b>
          <span>
            {total} {total === 1 ? 'delivery' : 'deliveries'}
          </span>
        </div>
        <div className="catchCounts">
          <span>
            {fours} {fours === 1 ? 'four' : 'fours'}
          </span>
          <span>
            {sixes} {sixes === 1 ? 'six' : 'sixes'}
          </span>
          <span>
            {wickets} {wickets === 1 ? 'wicket' : 'wickets'}
          </span>
        </div>
      </div>
      <div className="catchNotes">
        {featured.map((note, i) => (
          <p key={i}>{note}</p>
        ))}
        {session && owner === session.user.id && recent.some((b) => b.endOver) && (
          <PickResults session={session} recap={recap} />
        )}
      </div>
      <button className="catchView" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        View missed commentary <ArrowRight size={17} aria-hidden />
      </button>
      <button className="icon catchClose" aria-label="Dismiss recap" onClick={dismiss}>
        <X size={18} aria-hidden />
      </button>
      {open && (
        <Dialog title="Missed commentary" close={() => setOpen(false)}>
          <div className="catchScore">
            <small>At reconnect</small>
            <b>
              {teams[last.innings - 1].code} {last.score.runs}/{last.score.wickets} · {last.score.overs}{' '}
              ov
            </b>
            {(last.target || last.endInnings) && <p>{outlook(last)}</p>}
          </div>
          {total > recent.length && (
            <p>
              Showing the last {recent.length} of {total} deliveries.
            </p>
          )}
          <ol className="catchList" tabIndex={0} aria-label="Missed deliveries, oldest first">
            {recent.map((ball, i) => {
              const previous = recent[i - 1]
              const newGame = previous && previous.game !== ball.game
              return (
                <li key={ball.seq} data-seq={ball.seq}>
                  {(!previous || newGame || previous.innings !== ball.innings) && (
                    <h3>
                      {newGame && 'New replay · '}
                      {teams[ball.innings - 1].name} · {ball.innings === 1 ? '1st' : '2nd'} innings
                    </h3>
                  )}
                  <div className="catchRow">
                    <span>
                      {ball.over - 1}.{ball.ball}
                    </span>
                    <Token outcome={ball.outcome} />
                    <div>
                      <b>
                        {ball.bowler} to {ball.batter}
                      </b>
                      <p>{ball.commentary}</p>
                      {notes.get(ball.seq)?.map(({ text }) => (
                        <strong key={text}>{text}</strong>
                      ))}
                    </div>
                    <b>
                      {ball.score.runs}/{ball.score.wickets}
                    </b>
                  </div>
                </li>
              )
            })}
          </ol>
        </Dialog>
      )}
    </section>
  )
}
