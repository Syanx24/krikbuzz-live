import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Pause, Play, Radio, Sparkles, WifiOff } from 'lucide-react'
import {
  card,
  describe,
  teams,
  result,
  maxOvers,
  overs,
  onStrike,
  type Ball,
  type Snapshot,
  type Outcome,
} from '../shared/cricket.ts'
import type { Connection } from './live.ts'

export function Flag({ india }: { india: boolean }) {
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

export function Token({ outcome }: { outcome?: Outcome }) {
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

export function Portrait({
  name,
  india,
  bowler = false,
}: {
  name: string
  india: boolean
  bowler?: boolean
}) {
  const seed = Array.from(name).reduce((n, c) => n + c.charCodeAt(0), 0)
  const skin = ['#f4ae81', '#d98655', '#b86946', '#e8996c'][seed % 4]
  const kit = india ? '#2162ce' : '#07804c'
  const dark = india ? '#12295e' : '#034833'
  const trim = india ? '#ff9a4c' : '#dfef68'
  return (
    <svg aria-hidden className="portrait" data-kit={india ? 'IND' : 'PAK'} viewBox="0 0 48 48">
      <rect width="48" height="48" rx="24" fill={india ? '#c8e0ff' : '#b3efd1'} />
      <path fill={kit} d="M4 37Q8 32 19 31H29Q40 32 44 37Q25 59 4 37" />
      <path fill={dark} d="M14 32L24 43 34 32 27 30H21Z" />
      <path stroke={trim} d="M6 36L13 33M42 36L35 33" strokeWidth="2" />
      <path fill={skin} d="M20 27H28V33L24 38L20 33Z" />
      <rect x="13" y="9" width="22" height="23" rx="11" fill={skin} />
      <path d="M13 18Q11 6 24 5Q36 4 35 19L31 13Q25 16 17 13Z" fill="#1b2633" />
      <path
        fill={dark}
        d={
          bowler ? 'M11 14Q13 3 24 3T36 14Z' : 'M10 20V15Q10 2 24 2Q38 2 38 15V20L34 22L32 14H16L14 22Z'
        }
      />
      <path d="M11 14Q22 9 37 14L39 16H10Z" fill={kit} />
      <circle cx="24" cy="8" r="2.3" fill={trim} />
      <g fill="#202332">
        <circle cx="20" cy="20" r="1.25" />
        <circle cx="28" cy="20" r="1.25" />
        {seed % 3 !== 0 && <path d="M14 21L18 25Q24 23 30 25L34 21Q33 33 24 33T14 21" />}
      </g>
      <path
        d="M21 26Q24 28 27 26"
        fill="none"
        stroke="#fff5d9"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {!bowler && (
        <path d="M12 18L16 31H32L36 18M14 23H34" stroke="#14293e" strokeWidth="1.25" fill="none" />
      )}
    </svg>
  )
}

function Players({ balls }: { balls: Ball[] }) {
  const b = balls.at(-1)!
  const stats = card(balls.filter((x) => x.innings === b.innings))
  const facing = onStrike(b)
  const names = b.wicket || b.endInnings ? [b.batter, b.partner] : [facing.batter, facing.partner]
  const bowler = stats.bowlers.find((p) => p.name === b.bowler)!
  const short = (name: string) => name.split(' ').at(-1)
  return (
    <div className="players" aria-label="Current players">
      {names.map((name) => {
        const p = stats.batters.find((player) => player.name === name)!
        const active = !b.endInnings && !p.out && name === facing.batter
        return (
          <div key={name} title={name} className={p.out ? 'isOut' : ''}>
            <Portrait name={name} india={b.innings === 2} />
            <div>
              <b>
                <span>{short(name)}</span>
                {active && <em aria-label="On strike">*</em>}
              </b>
              <small>
                {p.runs} ({p.balls}){p.out && ' · Out'}
              </small>
            </div>
          </div>
        )
      })}
      <div className={b.endOver ? 'isOut' : ''} title={b.bowler}>
        <Portrait name={b.bowler} india={b.innings === 1} bowler />
        <div>
          <b>
            <span>{short(b.bowler)}</span>
          </b>
          <small>
            {bowler.wickets}/{bowler.runs} ({overs(bowler.balls)})
          </small>
        </div>
      </div>
    </div>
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
  const nrr =
    other && b.score.legalBalls
      ? (6 * b.score.runs) / b.score.legalBalls - (6 * other.score.runs) / other.score.legalBalls
      : null
  return (
    <section className="scoreboard panel" aria-label="Live scoreboard">
      <div className="stadium">
        <img
          className="batter"
          src={b.innings === 1 ? '/drive.svg#pak' : '/drive.svg'}
          fetchPriority="high"
          alt=""
        />
        <div className="fixture">
          <span className={'live ' + (status === 'Live' ? '' : 'waiting')}>
            {status === 'Live' ? <i /> : <WifiOff size={13} />}
            {status}
          </span>
          <span>T20 World Cup · Super 12</span>
          <span className="replay">Replay</span>
          <span className="replay inningsLabel">{b.innings === 1 ? '1st innings' : '2nd innings'}</span>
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
          <span title="Batting side’s provisional net run rate for this match">
            <abbr title="Match net run rate">NRR</abbr>
            <b>{nrr === null ? '—' : (nrr > 0 ? '+' : '') + nrr.toFixed(2)}</b>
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
      <Players balls={balls} />
    </section>
  )
}

export function Scorecard({ balls }: { balls: Ball[] }) {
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

export function Recaps({ feed }: { feed: Snapshot }) {
  const b = feed.balls.at(-1)!
  const events = feed.balls.filter((x) => x.wicket || x.batRuns >= 4).reverse()
  return (
    <div className="analysis panel matchFeed">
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

      <h3 className="keyMoments">Wickets and boundaries</h3>
      {events.length === 0 && <p>No big moments yet.</p>}
      {events.map((x) => (
        <div className="moment" key={x.seq}>
          <small>
            {teams[x.innings - 1].code} {x.over - 1}.{x.ball}
          </small>
          <Token outcome={x.outcome} />
          <span>{x.commentary}</span>
        </div>
      ))}
    </div>
  )
}

export function MatchFeed({ feed, full, liveSeq }: { feed: Snapshot; full: boolean; liveSeq?: number }) {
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
      <div className="feedHeading">
        <h2>
          <Radio />
          {full ? 'Full commentary' : 'Ball by ball'}
        </h2>
        <button
          className="icon pause"
          aria-label={paused ? 'Resume commentary' : 'Pause commentary'}
          title={paused ? 'Resume commentary' : 'Pause commentary'}
          onClick={() => pause(paused ? undefined : feed.balls)}
        >
          {paused ? <Play /> : <Pause />}
        </button>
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
        {balls.slice(0, full ? balls.length : limit).map((b) => (
          <li key={b.seq} data-seq={b.seq}>
            <span className="time" aria-label={'Over ' + b.over + ', delivery ' + b.ball}>
              {full && <small>{teams[b.innings - 1].code} </small>}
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
      {!full && balls.length > limit && (
        <button className="more" onClick={() => setLimit(limit + 20)}>
          Show older balls <ChevronDown size={16} />
        </button>
      )}
    </section>
  )
}
