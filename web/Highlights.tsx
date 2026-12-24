import { useEffect, useState } from 'react'
import { History, Sparkles, Trophy } from 'lucide-react'
import { card, fixture, result, teams, type Ball, type Snapshot } from '../shared/cricket.ts'
import { Dialog } from './Dialogs.tsx'
import { Flag, Token } from './Match.tsx'
import portrait from './kohli.svg?inline'

type MatchRecord = Pick<Snapshot, 'balls' | 'summaries'>

// Keep a single finish in memory for fans who watched the winning ball.
// The continuous simulator must never pause while someone reads a recap.
export function useLastFinish({ balls, summaries }: Snapshot) {
  const [finish, save] = useState<MatchRecord>()
  useEffect(() => {
    const last = balls.at(-1)
    if (last?.innings === 2 && last.endInnings) save({ balls, summaries })
  }, [balls, summaries])
  return finish
}

function inningsFacts(history: Ball[], end: Ball) {
  const { batters, bowlers } = card(history)
  const best = batters.reduce((a, b) => (b.runs > a.runs ? b : a))
  const bowler = bowlers.reduce((a, b) =>
    b.wickets > a.wickets || (b.wickets === a.wickets && b.runs < a.runs) ? b : a,
  )
  const boundaries = batters.reduce((sum, p) => sum + p.fours + p.sixes, 0)
  return [
    (result(end) ?? 'Pakistan set a target of ' + (end.score.runs + 1)) + '.',
    best.name + ' scored ' + best.runs + (best.out ? '' : '*') + ' off ' + best.balls + ' balls.',
    bowler.wickets
      ? bowler.name +
        ' took ' +
        bowler.wickets +
        (bowler.wickets === 1 ? ' wicket' : ' wickets') +
        ' for ' +
        bowler.runs +
        '.'
      : teams[end.innings - 1].name +
        ' hit ' +
        boundaries +
        (boundaries === 1 ? ' boundary.' : ' boundaries.'),
  ]
}

function Award({ chase }: { chase: Ball[] }) {
  // The award is a historical fact for this fixture. All figures come from
  // the same recorded deliveries that populate the live batting scorecard.
  if (chase.at(-1)?.fixture !== fixture.id) return null
  const player = card(chase).batters.find((p) => p.name === 'Virat Kohli')
  if (!player || !player.balls) return null
  const stats = [
    ['Balls', player.balls],
    ['Fours', player.fours],
    ['Sixes', player.sixes],
    ['Strike rate', ((player.runs * 100) / player.balls).toFixed(2)],
  ]
  return (
    <article className="matchAward" aria-label="Man of the Match">
      <div className="awardLead">
        <img
          src={portrait}
          width="108"
          height="114"
          alt="Illustration of Virat Kohli in India's blue jersey"
        />
        <div>
          <h4>
            <Trophy size={17} aria-hidden />
            Man of the Match
          </h4>
          <strong>{player.name}</strong>
          <span>
            <Flag india /> India
          </span>
        </div>
      </div>
      <dl>
        <div>
          <dt>Runs</dt>
          <dd>
            {player.runs}
            {!player.out && (
              <>
                <span aria-hidden>*</span>
                <span className="sr-only"> not out</span>
              </>
            )}
          </dd>
        </div>
        {stats.map(([label, n]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{n}</dd>
          </div>
        ))}
      </dl>
    </article>
  )
}

function Completed({ record }: { record: MatchRecord }) {
  const { balls, summaries } = record
  const head = balls.at(-1)!
  const completed = balls.filter(
    (b) => b.fixture === head.fixture && b.game === head.game && b.endInnings,
  )
  if (!completed.length) return null
  return (
    <div className="finishedInnings">
      <div className="summaryGrid">
        {completed.map((end) => {
          const india = end.innings === 2
          const history = balls.filter(
            (b) =>
              b.game === end.game &&
              b.fixture === end.fixture &&
              b.innings === end.innings &&
              b.seq <= end.seq,
          )
          const summary = summaries.find(
            (s) => s.fixture === end.fixture && s.game === end.game && s.innings === end.innings,
          )
          const ai = summary?.source === 'ai'
          // A recap may arrive later than the last delivery or be absent offline.
          const lines = ai ? summary.highlights : inningsFacts(history, end)
          return (
            <section
              key={end.seq}
              className={india ? 'indiaRecap' : 'pakistanRecap'}
              aria-label={india ? '2nd innings · India' : '1st innings · Pakistan'}
            >
              <div className="recapTitle">
                <div>
                  <small>{india ? '2nd' : '1st'} innings</small>
                  <h4>
                    <Flag india={india} />
                    {teams[end.innings - 1].name}
                  </h4>
                </div>
                <div>
                  <b>
                    {end.score.runs}/{end.score.wickets}
                  </b>
                  <small>{end.score.overs} overs</small>
                </div>
              </div>
              <ul>
                {lines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              {ai && (
                <small className="recapSource">
                  <Sparkles size={14} aria-hidden />
                  AI recap by Ask the match
                </small>
              )}
            </section>
          )
        })}
      </div>
      {completed.length === 2 && completed[1].innings === 2 && (
        <Award
          chase={balls.filter(
            (b) => b.game === head.game && b.fixture === head.fixture && b.innings === 2,
          )}
        />
      )}
    </div>
  )
}

export function Recaps({ feed, finish }: { feed: Snapshot; finish?: MatchRecord }) {
  const last = feed.balls.at(-1)!
  const events = feed.balls.filter((b) => b.wicket || b.batRuns >= 4).reverse()
  const completed = last.innings === 2 || last.endInnings
  const [view, setView] = useState<MatchRecord>()
  const previous = finish?.balls.at(-1)
  const canReview = previous?.game === last.game - 1 && previous.fixture === last.fixture && !completed
  return (
    <div className="analysis panel matchFeed">
      {completed && (
        <>
          <h3>Innings highlights</h3>
          <Completed record={feed} />
        </>
      )}
      <div className="momentsTitle">
        <h3>Wickets and boundaries</h3>
        {canReview && (
          <button aria-haspopup="dialog" onClick={() => setView(finish)}>
            <History size={16} />
            Last result
          </button>
        )}
      </div>
      {events.length === 0 && <p>No wickets or boundaries yet.</p>}
      {events.map((x) => (
        <div className="moment" key={x.seq}>
          <small>
            {teams[x.innings - 1].code} {x.over - 1}.{x.ball}
          </small>
          <Token outcome={x.outcome} />
          <span>{x.commentary}</span>
        </div>
      ))}
      {view && (
        <Dialog title="Last result" close={() => setView(undefined)}>
          <Completed record={view} />
        </Dialog>
      )}
    </div>
  )
}
