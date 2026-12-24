import { useState } from 'react'
import { BarChart3, ChevronsRight } from 'lucide-react'
import { teams, type Ball } from '../shared/cricket.ts'
import { overEnd, partnerships, chanceIndia, shots, bearings } from './matchMath.ts'

const types = ['Worm', 'Run rate', 'Overs', 'Win probability', 'Partnerships', 'Wagon wheel'] as const
type Graph = (typeof types)[number]
const colors = ['#077451', '#1e56be']
function Switch({
  items,
  selected,
  onSelect,
  label,
}: {
  items: string[]
  selected: string
  onSelect: (item: string) => void
  label: string
}) {
  return (
    <div className="switch" role="group" aria-label={label}>
      {items.map((item) => (
        <button key={item} onClick={() => onSelect(item)} aria-pressed={item === selected}>
          {item}
        </button>
      ))}
    </div>
  )
}
export function Graphs({ balls, preferred }: { balls: Ball[]; preferred?: string }) {
  const [type, setType] = useState<Graph>('Worm')
  const [side, choose] = useState('Both')
  const [picked, pick] = useState<number>()
  const current = balls.at(-1)!
  const detail = type === 'Partnerships' || type === 'Wagon wheel'
  const idx =
    picked ?? (preferred?.toLowerCase() === teams[0].name.toLowerCase() ? 0 : current.innings - 1)
  const available = type === 'Win probability' ? teams : teams.slice(0, current.innings)
  const i = idx >= current.innings ? 0 : idx
  const team = teams[i]
  const chosen = balls.filter((b) => b.innings === i + 1)
  const focus = available.some((t) => t.code === side) ? side : 'Both'
  return (
    <section className="panel paper graphs">
      <div className="graphHead">
        <h2>
          <BarChart3 />
          Match graphs
        </h2>
        {available.length === 1 ? (
          <strong style={{ color: colors[0] }}>Pakistan</strong>
        ) : (
          <Switch
            label="Chart team"
            items={[...(detail ? [] : ['Both']), ...available.map((t) => t.code)]}
            selected={detail ? team.code : focus}
            onSelect={(item) => {
              if (detail) pick(teams.findIndex((t) => t.code === item))
              else choose(item)
            }}
          />
        )}
      </div>
      <Switch
        label="Graph type"
        items={[...types]}
        selected={type}
        onSelect={(t) => setType(t as Graph)}
      />
      {type === 'Wagon wheel' ? (
        <Wheel key={current.game + '-' + i} balls={chosen} team={i} />
      ) : type === 'Partnerships' ? (
        <Stands key={current.game + '-' + i} balls={chosen} team={i} />
      ) : (
        <Trend key={type + current.game + focus} balls={balls} type={type} side={focus} />
      )}
    </section>
  )
}

function Trend({ balls, type, side }: { balls: Ball[]; type: Graph; side: string }) {
  const [selected, select] = useState<number>()
  const [area, fill] = useState(true)
  const prob = type === 'Win probability',
    bars = type === 'Overs',
    rate = type === 'Run rate'
  const points = overEnd(balls)
  const home = points.filter((b) => b.innings === 1)
  const away = points.filter((b) => b.innings === 2)
  const series = [home, away]
    .map((inn, i) =>
      (prob ? points : inn).map((b) => ({
        x: prob ? (b.innings - 1) * 20 + b.over : b.over,
        y: prob
          ? i === 1
            ? chanceIndia(b)
            : 100 - chanceIndia(b)
          : rate
            ? b.score.runRate
            : bars
              ? b.overRuns
              : b.score.runs,
        wickets: balls.filter((o) => o.innings === b.innings && o.over === b.over && o.wicket).length,
        b,
      })),
    )
    .map((points, i) => ({ points, i }))
    .filter(({ points, i }) => points.length && (side === 'Both' || side === teams[i].code))
  const high = Math.max(1, ...series.map((s) => s.points.at(-1)!.x))
  const at = selected ?? (side === 'Both' && !prob ? balls.at(-1)!.over : high)
  const values = series.flatMap((s) => s.points.map((p) => p.y))
  const top = prob ? 100 : Math.max(4, Math.ceil(Math.max(...values) / 4) * 4)
  const max = prob ? 40 : 20,
    dx = 520 / max,
    X = (n: number) => 48 + dx * n,
    Y = (n: number) => 242 - (212 * n) / top
  const id = 'overSelect'
  return (
    <>
      <div className="legend">
        {series.map(({ i }) => (
          <b key={i} style={{ color: colors[i] }}>
            ● {teams[i].name}
          </b>
        ))}
        <span>• Wicket</span>
        {prob && (
          <Switch
            label="Chart style"
            items={['Area', 'Line']}
            selected={area ? 'Area' : 'Line'}
            onSelect={(s) => fill(s === 'Area')}
          />
        )}
      </div>
      <svg
        className="plot"
        viewBox="-26 0 626 285"
        role="img"
        aria-label={type + ' by over. Use the over control for values.'}
        onPointerDown={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          select(
            Math.min(
              high,
              Math.max(1, Math.round((((e.clientX - box.left) * 626) / box.width - 74) / dx)),
            ),
          )
        }}
      >
        {[0, 1, 2, 3, 4].map((m) => (
          <g key={m}>
            <path d={'M48 ' + Y((top * m) / 4) + 'H580'} stroke="#cacbbb" strokeDasharray="5 5" />
            <text x={37} y={Y((top * m) / 4) + 5} textAnchor="end">
              {(top * m) / 4}
              {prob ? '%' : ''}
            </text>
          </g>
        ))}
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <text key={n} x={X((n * max) / 5)} y={270} textAnchor="middle">
            {(n * max) / 5}
          </text>
        ))}
        {prob && <path d="M308 28V242" stroke="#7d807d" strokeDasharray="5 3" />}
        {series.map(({ points, i }) => {
          const path =
            'M48 ' + Y(prob ? 50 : 0) + points.map((p) => ' L' + X(p.x) + ' ' + Y(p.y)).join('')
          const offset = series.length === 2 ? (i ? 5 : -5) : 0
          return (
            <g key={i}>
              {prob && area && (
                <path
                  d={path + ' V' + Y(series.length === 2 && i === 0 ? 100 : 0) + ' H48Z'}
                  fill={colors[i]}
                  opacity=".15"
                />
              )}
              {!bars && (
                <path d={path} stroke={colors[i]} strokeWidth="3.4" fill="none" strokeLinejoin="round" />
              )}
              {points.map((p) => (
                <g key={p.x}>
                  {bars ? (
                    <rect
                      x={X(p.x) - 4.5 + offset}
                      y={Y(p.y)}
                      width="9"
                      height={Math.max(1, 242 - Y(p.y))}
                      rx="3"
                      fill={colors[i]}
                    />
                  ) : (
                    <circle cx={X(p.x)} cy={Y(p.y)} r={p.x === at ? 5 : 2.6} fill={colors[i]} />
                  )}
                  {Array.from({ length: p.wickets }, (_, j) => (
                    <circle
                      key={j}
                      cx={X(p.x) + (bars ? offset : 0)}
                      cy={Y(p.y) - (bars ? 6 : 0) - j * 9}
                      r="4"
                      fill="#101b21"
                      stroke="#fff8e8"
                    />
                  ))}
                </g>
              ))}
            </g>
          )
        })}
        <path d={'M' + X(at) + ' 22V246'} stroke="#152830" opacity=".72" strokeWidth="1.5" />
      </svg>
      <div className="axisRead">
        <label htmlFor={id}>
          {prob ? teams[at > 20 ? 1 : 0].code + ' · ' : ''}Over {((at - 1) % 20) + 1}
        </label>
        {series.map(({ points, i }) => {
          const p = points.find((item) => item.x === at)
          return (
            <b key={i} style={{ color: colors[i] }}>
              {teams[i].code}{' '}
              {p
                ? prob
                  ? p.y + '%'
                  : bars
                    ? p.y + ' runs'
                    : rate
                      ? p.y.toFixed(2)
                      : p.y + '/' + p.b.score.wickets
                : '—'}
            </b>
          )
        })}
        <button disabled={selected === undefined} onClick={() => select(undefined)}>
          Latest <ChevronsRight size={16} />
        </button>
      </div>
      <input
        type="range"
        id={id}
        min="1"
        max={high}
        value={at}
        onChange={(e) => select(+e.target.value)}
        aria-label="Inspect over"
      />
      <p className="hint">
        {prob
          ? 'Illustrative estimate using eight runs per over as par, wickets lost and balls remaining. The first 20 overs are Pakistan’s innings.'
          : rate
            ? 'Runs per six legal deliveries at each over.'
            : bars
              ? 'Runs scored in each over, including extras.'
              : 'Cumulative runs at the end of each over.'}{' '}
        The latest over includes balls played so far.
      </p>
    </>
  )
}

function Stands({ balls, team }: { balls: Ball[]; team: number }) {
  const rows = partnerships(balls)
  const max = Math.max(...rows.map((p) => p.runs), 1)
  const [active, set] = useState<number>()
  return (
    <div className="stands">
      {rows.map((p) => (
        <button
          key={p.number}
          aria-expanded={(active ?? rows.length) === p.number}
          onClick={() => set((active ?? rows.length) === p.number ? 0 : p.number)}
        >
          <span>
            {p.number}. {p.names.join(' & ')}
          </span>
          <b>
            {p.runs} ({p.legal})
          </b>
          <i>
            <span style={{ background: colors[team], transform: 'scaleX(' + p.runs / max + ')' }} />
          </i>
          {(active ?? rows.length) === p.number && (
            <small>
              {p.names.map((name) => name + ' ' + p.bat[name]).join(' · ')} · Extras {p.extras}
              {!p.ended ? ' · In play' : ''}
            </small>
          )}
        </button>
      ))}
    </div>
  )
}

function Wheel({ balls, team }: { balls: Ball[]; team: number }) {
  const all = balls.filter((b) => b.batRuns >= 4 && shots[b.deliveryIndex])
  const [player, set] = useState('All batters')
  const [kind, filter] = useState('All')
  const [selected, pick] = useState<number>()
  const shown = all.filter(
    (b) =>
      (player === 'All batters' || b.batter === player) &&
      (kind === 'All' || b.batRuns === parseInt(kind)),
  )
  const current = shown.find((b) => b.seq === selected) ?? shown.at(-1)
  return (
    <>
      <div className="legend">
        <select value={player} aria-label="Choose batter" onChange={(e) => set(e.target.value)}>
          <option>All batters</option>
          {[...new Set(all.map((b) => b.batter))].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <Switch label="Shot type" items={['All', '4s', '6s']} selected={kind} onSelect={filter} />
      </div>
      <div className="wheel">
        <svg
          viewBox="-18 -12 360 354"
          role="img"
          aria-label="Approximate scoring sectors for boundaries"
        >
          <circle cx="162" cy="162" r="144" fill={colors[team]} opacity=".1" />
          {[98, 131, 144].map((r) => (
            <circle
              key={r}
              cx="162"
              cy="162"
              r={r}
              fill="none"
              stroke={colors[team]}
              strokeDasharray={r === 98 ? '4 4' : ''}
            />
          ))}
          <rect x="154" y="129" width="16" height="54" rx="4" fill="#cfb081" />
          {shown.map((b, i) => {
            const sector = shots[b.deliveryIndex]
            const offset = all.filter((o) => shots[o.deliveryIndex] === sector && o.seq < b.seq).length
            const angle = bearings[sector] + offset * 5
            const y = b.batRuns === 4 ? 32 : 18
            return (
              <g
                key={i}
                transform={'rotate(' + angle + ' 162 162)'}
                onClick={() => pick(b.seq)}
                className="ray"
              >
                <path
                  d={'M162 162V' + y}
                  stroke={colors[team]}
                  strokeWidth={current === b ? 4 : 2}
                  opacity={current === b ? 1 : 0.6}
                />
                <circle
                  cx="162"
                  cy={y}
                  r="6"
                  stroke="#18212b"
                  fill={b.batRuns === 4 ? '#ffd528' : '#ff862e'}
                />
                <path d={'M162 162V' + y} strokeWidth={10} stroke="transparent" />
              </g>
            )
          })}
          <text x="162" y="4" textAnchor="middle">
            Straight
          </text>
          <text x="-14" y="169">
            Off
          </text>
          <text x="338" y="169" textAnchor="end">
            Leg
          </text>
        </svg>
        <div>
          <h3>
            {shown.length} {shown.length === 1 ? 'boundary' : 'boundaries'}
          </h3>
          {current ? (
            <>
              <p>
                {current.batter} · {current.over - 1}.{current.ball}
              </p>
              <b>
                {current.batRuns} runs · {shots[current.deliveryIndex]}
              </b>
              <input
                aria-label="Inspect boundary"
                aria-valuetext={
                  current.batter + ', ' + current.batRuns + ' runs to ' + shots[current.deliveryIndex]
                }
                type="range"
                min="0"
                max={shown.length - 1}
                value={shown.indexOf(current)}
                onChange={(e) => pick(shown[+e.target.value].seq)}
              />
            </>
          ) : (
            <p>No matching boundaries yet.</p>
          )}
          <p className="hint">
            Approximate sectors relative to the batter, with off side on the left. Only recorded fours
            and sixes are shown.
          </p>
          <a
            href={
              team === 0
                ? 'https://www.indiatoday.in/sports/cricket/story/india-vs-pakistan-live-score-ind-pak-updates-t20-world-cup-super-12-rohit-babar-kohli-2288631-2022-10-23'
                : 'https://sports.ndtv.com/cricket/live-commentary/ind-vs-pak-super-12-match-4-melbourne-inpk10232022209250'
            }
            target="_blank"
            rel="noreferrer"
          >
            Source · {team === 0 ? 'India Today' : 'NDTV Sports'}
          </a>
        </div>
      </div>
    </>
  )
}
