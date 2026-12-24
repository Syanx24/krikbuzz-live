import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, MapPin, Pause, Play, Radio, Sparkles, WifiOff } from 'lucide-react'
import {
  card,
  describe,
  teams,
  result,
  fixture,
  maxOvers,
  overs,
  onStrike,
  type Ball,
  type Snapshot,
  type Outcome,
} from '../shared/cricket.ts'
import type { Connection } from './live.ts'

function Flag({ india }: { india: boolean }) {
  return india ? (
    <svg className="flag" aria-hidden viewBox="0 0 36 24">
      <path fill="#ff9933" d="M0 0h36v24H0z" />
      <path fill="white" d="M0 8h36v16H0z" />
      <path fill="#138808" d="M0 16h36v8H0z" />
      <circle cx="18" cy="12" r="3.4" fill="none" stroke="#000080" strokeWidth=".6" />
      {Array.from({ length: 12 }, (_, i) => (
        <path
          key={i}
          transform={'rotate(' + i * 15 + ' 18 12)'}
          stroke="#000080"
          strokeWidth=".19"
          d="M18 8.6v6.8"
        />
      ))}
    </svg>
  ) : (
    <svg className="flag" aria-hidden viewBox="0 0 36 24">
      <path fill="#fff" d="M0 0h36v24H0z" />
      <path fill="#01411c" d="M9 0h27v24H9z" />
      <circle cx="22" cy="12" r="7.2" fill="#fff" />
      <circle cx="23.7" cy="10.4" r="6.6" fill="#01411c" />
      <path fill="#fff" d="M26 5.1l.8 2.5h2.6l-2.1 1.5.8 2.5-2.1-1.5-2.1 1.5.8-2.5-2.1-1.5h2.6z" />
    </svg>
  )
}

function Token({ outcome }: { outcome?: Outcome }) {
  return (
    <span
      role="img"
      aria-label={outcome === undefined ? 'Ball remaining' : describe(outcome)}
      className={'token token-' + (outcome ?? 'empty')}
    >
      {outcome}
    </span>
  )
}

function outlook(b: Ball) {
  const { runs, legalBalls } = b.score
  if (!b.target)
    return b.endInnings
      ? 'India need ' + (runs + 1) + ' to win'
      : 'Pakistan batting first · India chose to field'
  const remaining = b.target - runs
  if (b.endInnings) return result(b)
  const left = maxOvers * 6 - legalBalls
  return (
    'India need ' +
    remaining +
    (remaining === 1 ? ' run' : ' runs') +
    ' from ' +
    left +
    (left === 1 ? ' ball' : ' balls')
  )
}

function motionAllowed() {
  return !document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// The DOM always holds the latest score. No intermediate scores or replayed digits.
function Score({ ball, liveSeq }: { ball: Ball; liveSeq?: number }) {
  const ref = useRef<HTMLElement>(null)
  const value = ball.score.runs + '/' + ball.score.wickets
  const prior = useRef(value)
  useLayoutEffect(() => {
    const old = prior.current
    prior.current = value
    if (liveSeq !== ball.seq || value === old || !motionAllowed()) return
    const digits = Array.from(ref.current!.children)
    digits.forEach((digit, i) => {
      if (value[i] === old.at(i - value.length) || value[i] === '/') return
      digit.getAnimations().forEach((a) => a.cancel())
      digit.animate(
        [
          { transform: 'translateY(16%)', opacity: 0.6 },
          { transform: 'translateY(0)', opacity: 1 },
        ],
        { duration: 180, easing: 'ease-out' },
      )
    })
  }, [value, liveSeq, ball.seq])
  return (
    <strong ref={ref}>
      {Array.from(value, (c, i) => (
        <span key={value.length - i}>{c}</span>
      ))}
    </strong>
  )
}

export function Scoreboard({
  balls,
  status,
  liveSeq,
}: {
  balls: Ball[]
  status: Connection
  liveSeq?: number
}) {
  const b = balls.at(-1)!
  const current = balls.filter((x) => x.innings === b.innings && x.over === b.over)
  const required =
    b.target && !b.endInnings
      ? ((b.target - b.score.runs) * 6) / (maxOvers * 6 - b.score.legalBalls)
      : null
  const other = b.innings === 1 ? null : balls.findLast((x) => x.innings === 1)
  return (
    <section className="scoreboard panel" aria-label="Live scoreboard">
      <div className="stadium">
        <img className="batter" src="/drive.svg" fetchPriority="high" alt="" />
        <div className="fixture">
          <span className={'live ' + (status === 'Live' ? '' : 'waiting')}>
            {status === 'Live' ? <i /> : <WifiOff size={13} />}
            {status}
          </span>
          <span>T20 World Cup · Super 12</span>
          <span className="replay">Replay</span>
          <span className="venue">
            <MapPin size={15} /> {fixture.venue} · 23 Oct 2022
          </span>
        </div>
        <div className="teams" aria-live="polite" aria-atomic="true">
          <div className="team activeTeam">
            <Flag india={b.innings === 2} />
            <b>{teams[b.innings - 1].code}</b>
            <Score ball={b} liveSeq={liveSeq} />
            <span>({b.score.overs} ov)</span>
          </div>
          <div className="team opponent">
            <Flag india={b.innings === 1} />
            <b>{teams[2 - b.innings].code}</b>
            {other ? (
              <>
                <strong>
                  {other.score.runs}/{other.score.wickets}
                </strong>
                <span>({other.score.overs} ov)</span>
              </>
            ) : (
              <span>Yet to bat</span>
            )}
          </div>
        </div>
        <div className="outlook">{outlook(b)}</div>
      </div>
      <div className="overStrip">
        <div className="overBalls">
          <b>This over</b>
          <div
            className={
              'tokens' + (current.length - current.filter((x) => x.legal).length >= 2 ? ' many' : '')
            }
          >
            {current.map((x) => (
              <Token key={x.seq} outcome={x.outcome} />
            ))}
            {Array.from({ length: 6 - current.filter((x) => x.legal).length }, (_, i) => (
              <Token key={'empty' + i} />
            ))}
          </div>
          <span className="overTotal">
            {b.overRuns} {b.overRuns === 1 ? 'run' : 'runs'}
          </span>
        </div>
        <div className="rates">
          <span>
            <abbr title="Current run rate">CRR</abbr> <b>{b.score.runRate.toFixed(2)}</b>
          </span>
          {required !== null ? (
            <span>
              <abbr title="Required run rate">RRR</abbr> <b>{required.toFixed(2)}</b>
            </span>
          ) : (
            <span>
              {b.endInnings ? 'Final score' : 'Projected'}{' '}
              <b>
                {b.endInnings
                  ? b.score.runs
                  : b.score.legalBalls
                    ? Math.round((b.score.runs * 120) / b.score.legalBalls)
                    : '–'}
              </b>
            </span>
          )}
        </div>
      </div>
    </section>
  )
}

function Scorecard({ balls }: { balls: Ball[] }) {
  const [selected, select] = useState<number>()
  const innings = selected ?? balls.at(-1)!.innings
  const data = balls.filter((b) => b.innings === innings)
  const last = data.at(-1)!
  const stats = card(data)
  const striker = onStrike(last).batter
  return (
    <div className="cardTable">
      <div className="inningsChoice">
        {teams.map((t, i) => (
          <button
            key={t.code}
            disabled={i + 1 > balls.at(-1)!.innings}
            aria-pressed={innings === i + 1}
            onClick={() => select(i + 1)}
          >
            {t.name}
          </button>
        ))}
      </div>
      <table>
        <thead>
          <tr>
            <th>Batting</th>
            <th>R</th>
            <th>B</th>
            <th>4s</th>
            <th>6s</th>
            <th>SR</th>
          </tr>
        </thead>
        <tbody>
          {stats.batters.map((p) => (
            <tr key={p.name}>
              <td>
                {p.name}
                {p.out ? <small>out</small> : p.name === striker && !last.endInnings ? ' *' : ''}
              </td>
              <td>
                <b>{p.runs}</b>
              </td>
              <td>{p.balls}</td>
              <td>{p.fours}</td>
              <td>{p.sixes}</td>
              <td>{p.balls ? ((100 * p.runs) / p.balls).toFixed(1) : '–'}</td>
            </tr>
          ))}
          <tr>
            <td>Extras</td>
            <td>{stats.extras}</td>
            <td colSpan={4} />
          </tr>
          <tr>
            <td>
              <b>Total</b>
            </td>
            <td colSpan={5}>
              <b>
                {last.score.runs}/{last.score.wickets} ({last.score.overs} ov)
              </b>
            </td>
          </tr>
        </tbody>
      </table>
      <table>
        <thead>
          <tr>
            <th>Bowling</th>
            <th>O</th>
            <th>R</th>
            <th>W</th>
            <th>Econ</th>
          </tr>
        </thead>
        <tbody>
          {stats.bowlers.map((p) => (
            <tr key={p.name}>
              <td>{p.name}</td>
              <td>{overs(p.balls)}</td>
              <td>{p.runs}</td>
              <td>
                <b>{p.wickets}</b>
              </td>
              <td>{p.balls ? ((6 * p.runs) / p.balls).toFixed(2) : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Analysis({ feed }: { feed: Snapshot }) {
  const b = feed.balls.at(-1)!
  const overs = feed.balls.filter((x) => x.innings === b.innings && (x.endOver || x === b))
  const max = Math.max(10, ...overs.map((x) => x.overRuns))
  return (
    <div className="analysis">
      <h3>Runs per over · {teams[b.innings - 1].code}</h3>
      <div className="chart">
        {overs.map((x) => (
          <div
            key={b.game + '-' + b.innings + '-' + x.over}
            role="img"
            aria-label={
              'Over ' +
              x.over +
              ', ' +
              x.overRuns +
              (x.overRuns === 1 ? ' run' : ' runs') +
              (x.endOver ? '' : ', in progress')
            }
          >
            <b>{x.overRuns}</b>
            <i style={{ transform: 'scaleY(' + Math.max(0.015, x.overRuns / max) + ')' }} />
            <span>{x.over}</span>
          </div>
        ))}
      </div>
      <p className="axis">Over number{!b.endOver && ' · Last over in progress'}</p>
      <h3>Innings highlights</h3>
      {!feed.summaries.length && <p>Three highlights will appear after the first innings.</p>}
      {feed.summaries.map((s) => (
        <section key={s.game + '-' + s.innings}>
          <b>
            {teams[s.innings - 1].name} · {s.game === b.game ? 'This match' : 'Previous match'}{' '}
            {s.source === 'ai' ? ' · AI recap' : ' · Scorecard recap'}
          </b>
          <ul>
            {s.highlights.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      ))}
      <p className="matchCredit">
        23 October 2022 · Melbourne Cricket Ground
        <br />
        Delivery data adapted from{' '}
        <a href="https://cricsheet.org/downloads/" target="_blank" rel="noreferrer">
          Cricsheet
        </a>{' '}
        ·{' '}
        <a href="https://opendatacommons.org/licenses/by/1-0/" target="_blank" rel="noreferrer">
          ODC-By 1.0
        </a>
      </p>
    </div>
  )
}

export function MatchFeed({
  feed,
  offline,
  liveSeq,
}: {
  feed: Snapshot
  offline: boolean
  liveSeq?: number
}) {
  const [view, change] = useState(offline ? 'Scorecard' : 'Commentary')
  const [filter, setFilter] = useState('All balls')
  const [paused, pause] = useState<Ball[]>()
  const list = useRef<HTMLOListElement>(null)
  useLayoutEffect(() => {
    const row = list.current?.firstElementChild
    if (!liveSeq || row?.getAttribute('data-seq') !== String(liveSeq) || !motionAllowed()) return
    row.animate(
      [
        { transform: 'translateY(-5px)', opacity: 0.65 },
        { transform: 'translateY(0)', opacity: 1 },
      ],
      { duration: 220, easing: 'ease-out' },
    )
    row
      .querySelector('.token-4,.token-6,.token-Nb6')
      ?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.15)' }, { transform: 'scale(1)' }], {
        duration: 280,
      })
  }, [liveSeq])
  const [limit, setLimit] = useState(15)
  const balls = (paused ?? feed.balls)
    .filter((b) => filter === 'All balls' || (filter === 'Wickets' ? b.wicket : b.batRuns >= 4))
    .reverse()
  return (
    <section className="panel matchFeed" aria-label="Match details">
      <div className="tabs">
        {['Commentary', 'Scorecard', 'Analysis'].map((name) => (
          <button key={name} aria-pressed={view === name} onClick={() => change(name)}>
            {name}
          </button>
        ))}
        {view === 'Commentary' && (
          <button
            className="icon pause"
            title={paused ? 'Resume commentary' : 'Pause commentary'}
            aria-label={paused ? 'Resume commentary' : 'Pause commentary'}
            onClick={() => pause(paused ? undefined : feed.balls)}
          >
            {paused ? <Play /> : <Pause />}
          </button>
        )}
      </div>
      {view === 'Commentary' ? (
        <>
          <div className="feedHeading">
            <h2>
              <Radio /> Ball by ball
            </h2>
            <label className="select">
              <select
                aria-label="Filter commentary"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option>All balls</option>
                <option>Boundaries</option>
                <option>Wickets</option>
              </select>
              <ChevronDown size={15} />
            </label>
          </div>
          {paused && (
            <button className="resume" onClick={() => pause(undefined)}>
              Commentary paused · Resume
            </button>
          )}
          <ol ref={list} className="deliveries" tabIndex={0} aria-label="Ball-by-ball commentary">
            {balls.slice(0, limit).map((b) => (
              <li key={b.seq} data-seq={b.seq}>
                <span className="time" aria-label={'Over ' + b.over + ', delivery ' + b.ball}>
                  {b.over - 1}.{b.ball}
                </span>
                <Token outcome={b.outcome} />
                <div>
                  <b>
                    {b.bowler} to {b.batter}
                  </b>
                  <p>
                    {b.commentary}
                    {b.source === 'ai' ? (
                      <Sparkles aria-label="AI commentary" size={13} />
                    ) : (
                      <span className="sr-only"> Scorecard commentary</span>
                    )}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          {!balls.length && <p className="empty">No matching deliveries yet.</p>}
          {balls.length > limit && (
            <button className="more" onClick={() => setLimit(limit + 20)}>
              Show older balls <ChevronDown size={16} />
            </button>
          )}
        </>
      ) : view === 'Scorecard' ? (
        <Scorecard key={feed.balls[0].game} balls={feed.balls} />
      ) : (
        <Analysis feed={feed} />
      )}
    </section>
  )
}
