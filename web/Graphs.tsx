import { useState } from 'react'
import { BarChart3, ChevronsRight } from 'lucide-react'
import { maxOvers, teams, type Ball } from '../shared/cricket.ts'
import { Portrait } from './Match.tsx'
import {
  overEnd,
  partnerships,
  chanceIndia,
  bearings,
  wheelShots,
  runValues,
  type Shot,
} from './matchMath.ts'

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
  const current = balls.at(-1)!
  const detail = type === 'Partnerships' || type === 'Wagon wheel'
  const available = type === 'Win probability' ? teams : teams.slice(0, current.innings)
  const preferredIndex = teams.findIndex((t) => t.name.toLowerCase() === preferred?.toLowerCase())
  const selectedIndex = teams.findIndex((t) => t.code === side)
  const i = Math.min(
    current.innings - 1,
    selectedIndex >= 0 ? selectedIndex : preferredIndex >= 0 ? preferredIndex : current.innings - 1,
  )
  const team = teams[i]
  const chosen = balls.filter((b) => b.innings === i + 1)
  const focus = detail || available.length === 1 ? team.code : side
  return (
    <section className="panel paper graphs" data-team={focus}>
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
            selected={focus}
            onSelect={choose}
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
      ) : type === 'Win probability' ? (
        <WinProbability key={current.game} balls={balls} side={focus} />
      ) : (
        <Trend key={type + current.game + focus} balls={balls} type={type} side={focus} />
      )}
    </section>
  )
}

// Keep graph inspection available to keyboard users without separate range inputs.
function inspect(
  event: React.KeyboardEvent<SVGSVGElement>,
  index: number,
  last: number,
  choose: (i: number) => void,
) {
  if (last < 0) return
  const steps: Record<string, number> = {
    ArrowLeft: index - 1,
    ArrowRight: index + 1,
    Home: 0,
    End: last,
  }
  if (!Object.hasOwn(steps, event.key)) return
  event.preventDefault()
  choose(Math.max(0, Math.min(last, steps[event.key])))
}

function Legend({ indices, children }: { indices: number[]; children?: React.ReactNode }) {
  return (
    <div className="legend">
      {indices.map((i) => (
        <b className="legendKey" key={i} style={{ color: colors[i] }}>
          {teams[i].name}
        </b>
      ))}
      <span className="legendKey">Wicket</span>
      {children}
    </div>
  )
}

function WinProbability({ balls, side }: { balls: Ball[]; side: string }) {
  const [selected, select] = useState<number>()
  const [area, fill] = useState(true)
  const indices = [0, 1].filter((i) => side === 'Both' || teams[i].code === side)
  const stacked = area && indices.length === 2
  const points = overEnd(balls).map((b, i, overs) => {
    const india = chanceIndia(b)
    const previous = overs[i - 1]
    const lost = previous?.innings === b.innings ? previous.score.wickets : 0
    return { b, chances: [100 - india, india], wickets: b.score.wickets - lost }
  })
  const latest = points.length - 1
  const at = selected ?? latest
  const current = points[at]
  const width = 620,
    left = 68,
    right = 598,
    top = 20,
    bottom = 266
  const limit = 5 * Math.ceil(points.length / 5)
  const step = limit === 5 ? 1 : limit === 10 ? 2 : 5
  const dx = (right - left) / limit
  const X = (over: number) => left + dx * over
  const Y = (percent: number) => bottom - ((bottom - top) * percent) / 100
  const curve = (i: number) =>
    'M' + left + ' ' + Y(50) + points.map((p, n) => ' L' + X(n + 1) + ' ' + Y(p.chances[i])).join('')
  // The upper team's share is the distance from the lower curve to 100%.
  // Both fills must close on the same edge, including when the lead changes.
  const boundary = curve(indices[0])
  const inspectAt = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - box.left) * width) / box.width
    select(Math.min(latest, Math.max(0, Math.round((x - left) / dx) - 1)))
  }
  return (
    <>
      <Legend indices={indices}>
        <Switch
          label="Chart style"
          items={['Area', 'Line']}
          selected={area ? 'Area' : 'Line'}
          onSelect={(s) => fill(s === 'Area')}
        />
      </Legend>
      <svg
        className="plot probability"
        viewBox={`0 0 ${width} 340`}
        role="img"
        tabIndex={0}
        aria-label={`Win probability by over, ${stacked ? 'stacked area' : area ? 'area' : 'line'}. Tap, drag or use left and right arrows to inspect an over.`}
        aria-describedby="overValue"
        onKeyDown={(event) => inspect(event, at, latest, select)}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          inspectAt(event)
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) inspectAt(event)
        }}
      >
        {area &&
          indices.map((i) => (
            <path
              key={i}
              className="probabilityArea"
              d={boundary + ' V' + (stacked && i === 1 ? top : bottom) + ' H' + left + ' Z'}
              fill={colors[i]}
              fillOpacity={stacked ? 0.72 : 0.35}
            />
          ))}
        {[0, 25, 50, 75, 100].map((percent) => (
          <g key={percent}>
            <path
              d={'M' + left + ' ' + Y(percent) + 'H' + right}
              stroke="#546866"
              opacity=".34"
              strokeDasharray="5 5"
            />
            <text x={left - 10} y={Y(percent)} dominantBaseline="middle" textAnchor="end">
              {percent}%
            </text>
          </g>
        ))}
        {Array.from({ length: limit / step + 1 }, (_, i) => {
          const over = i * step
          return (
            <text key={over} x={X(over)} y={bottom + 26} textAnchor="middle">
              {over > maxOvers ? over - maxOvers : over}
            </text>
          )
        })}
        {limit > maxOvers && (
          <path
            d={`M${X(maxOvers)} ${top}V${bottom + 4}`}
            stroke="#121b20"
            strokeWidth="2"
            strokeDasharray="5 5"
          />
        )}
        {teams.map((team, i) => {
          const start = i * maxOvers
          const end = Math.min(limit, start + maxOvers)
          if (end <= start) return null
          return (
            <text
              key={team.code}
              x={X((start + end) / 2)}
              y={bottom + 58}
              textAnchor="middle"
              fontWeight="700"
              style={{ fill: colors[i] }}
            >
              {team.code}
              {end - start >= 10 || limit <= maxOvers ? ' batting' : ''}
            </text>
          )
        })}
        <path d={`M${X(at + 1)} ${top}V${bottom}`} stroke="#152830" opacity=".68" strokeWidth="1.8" />
        {stacked ? (
          <path d={boundary} fill="none" stroke="#fff8e8" strokeWidth="3.5" strokeLinejoin="round" />
        ) : (
          indices.map((i) => (
            <path
              key={i}
              className="probabilityLine"
              d={curve(i)}
              stroke={colors[i]}
              fill="none"
              strokeWidth="3.8"
              strokeLinejoin="round"
            />
          ))
        )}
        {(stacked ? [0] : indices).map((i) => (
          <circle
            key={i}
            cx={X(at + 1)}
            cy={Y(current.chances[i])}
            r="6"
            stroke="#fff8e8"
            strokeWidth="2"
            fill={colors[i]}
          />
        ))}
        {points.map((p, n) => {
          // Each fall belongs to the batting side. Keep stacked dots inside the plot.
          const i = stacked || indices.length === 1 ? indices[0] : p.b.innings - 1
          const chance = p.chances[i]
          return Array.from({ length: p.wickets }, (_, j) => (
            <circle
              key={n + '-' + j}
              className="wicketPoint"
              cx={X(n + 1)}
              cy={Y(chance) + j * (chance > 50 ? 11 : -11)}
              r="5"
              fill="#101b21"
              stroke="#fff8e8"
              strokeWidth="1.5"
            />
          ))
        })}
      </svg>
      <div className="axisRead" id="overValue" aria-live="polite">
        <span>
          {teams[current.b.innings - 1].code} · Over {current.b.over}
        </span>
        {indices.map((i) => (
          <b key={i} style={{ color: colors[i] }}>
            {teams[i].code} {current.chances[i]}%
          </b>
        ))}
        <button disabled={selected === undefined} onClick={() => select(undefined)}>
          Latest <ChevronsRight size={16} />
        </button>
      </div>
      <p className="hint">
        Estimated from an eight-run par over, wickets lost and balls remaining. The latest over includes
        balls played so far.
      </p>
    </>
  )
}

function Trend({ balls, type, side }: { balls: Ball[]; type: Graph; side: string }) {
  const [selected, select] = useState<number>()
  const bars = type === 'Overs',
    rate = type === 'Run rate'
  const points = overEnd(balls)
  const home = points.filter((b) => b.innings === 1)
  const away = points.filter((b) => b.innings === 2)
  const series = [home, away]
    .map((inn) =>
      inn.map((b) => ({
        x: b.over,
        y: rate ? b.score.runRate : bars ? b.overRuns : b.score.runs,
        wickets: balls.filter((o) => o.innings === b.innings && o.over === b.over && o.wicket).length,
        b,
      })),
    )
    .map((points, i) => ({ points, i }))
    .filter(({ points, i }) => points.length && (side === 'Both' || side === teams[i].code))
  const high = Math.max(1, ...series.map((s) => s.points.at(-1)!.x))
  const at = selected ?? (side === 'Both' ? balls.at(-1)!.over : high)
  const values = series.flatMap((s) => s.points.map((p) => p.y))
  const top = Math.max(4, Math.ceil(Math.max(...values) / 4) * 4)
  const max = maxOvers,
    dx = 520 / max,
    X = (n: number) => 48 + dx * n,
    Y = (n: number) => 242 - (212 * n) / top
  return (
    <>
      <Legend indices={series.map(({ i }) => i)} />
      <svg
        className="plot"
        viewBox="-26 0 626 285"
        role="img"
        tabIndex={0}
        aria-label={type + ' by over. Tap or use left and right arrows to inspect an over.'}
        aria-describedby="overValue"
        onKeyDown={(event) => inspect(event, at - 1, high - 1, (index) => select(index + 1))}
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
            </text>
          </g>
        ))}
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <text key={n} x={X((n * max) / 5)} y={270} textAnchor="middle">
            {(n * max) / 5}
          </text>
        ))}
        {series.map(({ points, i }) => {
          const path = 'M48 ' + Y(0) + points.map((p) => ' L' + X(p.x) + ' ' + Y(p.y)).join('')
          const offset = series.length === 2 ? (i ? 5 : -5) : 0
          return (
            <g key={i}>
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
      <div className="axisRead" id="overValue" aria-live="polite">
        <span>Over {at}</span>
        {series.map(({ points, i }) => {
          const p = points.find((item) => item.x === at)
          return (
            <b key={i} style={{ color: colors[i] }}>
              {teams[i].code}{' '}
              {p ? (bars ? p.y + ' runs' : rate ? p.y.toFixed(2) : p.y + '/' + p.b.score.wickets) : '—'}
            </b>
          )
        })}
        <button disabled={selected === undefined} onClick={() => select(undefined)}>
          Latest <ChevronsRight size={16} />
        </button>
      </div>
      <p className="hint">
        {rate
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
      {rows.map((p) => {
        const expanded = active === p.number
        const batter = (name: string) => (
          <span className="standBatter" title={name}>
            <Portrait name={name} india={team === 1} />
            <span>
              <strong>{name.split(' ').at(-1)}</strong>
              <small>
                {p.bat[name]} ({p.faced[name]})
              </small>
            </span>
          </span>
        )
        return (
          <button
            key={p.number}
            aria-expanded={expanded}
            onClick={() => set(expanded ? undefined : p.number)}
          >
            {batter(p.names[0])}
            <span className="standTotal">
              <b>
                {p.runs} ({p.legal})
              </b>
              <span
                className={p.runs ? 'standBar scored' : 'standBar'}
                aria-hidden
                style={{ width: (100 * p.runs) / max + '%' }}
              >
                <i style={{ flexGrow: p.bat[p.names[0]] }} />
                <i style={{ flexGrow: p.extras }} />
                <i style={{ flexGrow: p.bat[p.names[1]] }} />
              </span>
            </span>
            {batter(p.names[1])}
            <span className="standDetail" aria-hidden={!expanded}>
              <span>
                {p.names.join(' & ')} · {p.extras} {p.extras === 1 ? 'extra' : 'extras'}
                {!p.ended ? ' · In play' : ''}
              </span>
            </span>
          </button>
        )
      })}
      <p className="hint">
        Tap a pair for details. The centre shows runs and legal balls. Grey marks extras.
      </p>
    </div>
  )
}

function batterLabel(name: string) {
  const [first, ...rest] = name.trim().split(/\s+/)
  const surname = rest.at(-1)
  return surname ? `${first} ${surname[0]}.` : first
}

// Batting hands for the two playing XIs in the Melbourne replay.
const leftHandedBatters = new Set([
  'Shan Masood',
  'Mohammad Nawaz',
  'Shaheen Shah Afridi',
  'Axar Patel',
  'Arshdeep Singh',
])

// Positions are relative to the pitch. Paired rows keep the names clear of the rope.
const fieldPositions = [
  ['Straight', 0, -191],
  ['Long-off', -84, -191],
  ['Long-on', 84, -191],
  ['Mid-off', -119, -154],
  ['Mid-on', 119, -154],
  ['Extra cover', -153, -113],
  ['Midwicket', 153, -113],
  ['Cover', -165, -63],
  ['Deep midwicket', 165, -63],
  ['Point', -178, 0],
  ['Square leg', 178, 0],
  ['Backward point', -161, 90],
  ['Backward square leg', 161, 90],
  ['Third man', -122, 165],
  ['Fine leg', 122, 165],
] as const

function FieldLabels({
  current,
  position,
  direction,
  choose,
}: {
  current?: Shot
  position?: string
  direction: 1 | -1
  choose: (name: string) => void
}) {
  return fieldPositions.map(([name, offsetX, y]) => {
    // Mirror the anchor and connector around the pitch, keeping the text upright.
    const x = direction * offsetX
    const active = position === name
    const degrees = direction * (active && current ? current.angle : bearings[name])
    const radians = (degrees * Math.PI) / 180
    const dx = Math.sin(radians)
    const dy = -Math.cos(radians)
    const side = Math.sign(x)
    const split = name.startsWith('Backward') || name === 'Deep midwicket' || name === 'Square leg'
    const lines = split ? [name.slice(0, name.indexOf(' ')), name.slice(name.indexOf(' ') + 1)] : [name]
    const radius = active && current ? current.radius : 144
    // Leave the rope radially, then ease into the horizontal label baseline.
    const end = side
      ? `C${dx * 156} ${dy * 156} ${x - side * 24} ${y} ${x - side * 7} ${y}`
      : `V${y + 13}`
    return (
      <g
        key={name}
        className="fieldLabel"
        role="button"
        aria-label={name}
        aria-pressed={active}
        tabIndex={0}
        data-active={active || undefined}
        onClick={() => choose(name)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          choose(name)
        }}
      >
        <rect
          x={x + (side < 0 ? -81 : side > 0 ? -7 : -36)}
          y={y - (split ? 21 : 17)}
          width={side ? 88 : 72}
          height={split ? 42 : 34}
          rx={9}
          fill="transparent"
        />
        <path d={`M${dx * radius} ${dy * radius} L${dx * 144} ${dy * 144} ${end}`} />
        {!active && <circle cx={dx * 144} cy={dy * 144} r="2.6" />}
        <text textAnchor={side === 0 ? 'middle' : side < 0 ? 'end' : 'start'}>
          {lines.map((line, i) => (
            <tspan key={line} x={x} y={y + 5.5 + (split ? i * 18 - 9 : 0)}>
              {line}
            </tspan>
          ))}
        </text>
      </g>
    )
  })
}

const shotColors: Record<number, string> = {
  1: '#69d8c3',
  2: '#80b9ff',
  3: '#c4a5fa',
  4: '#ffd528',
  6: '#ff862e',
}

function Wheel({ balls, team }: { balls: Ball[]; team: number }) {
  const all = wheelShots(balls)
  const latest = all.at(-1)
  const [player, set] = useState('All batters')
  // The combined view always uses the original batter-relative layout.
  const direction = leftHandedBatters.has(player) ? -1 : 1
  const [kind, filter] = useState('All')
  const [selection, inspectPosition] = useState<{ position: string; shot?: number; at?: number }>()
  const shown = all.filter(
    (b) =>
      (player === 'All batters' || b.batter === player) &&
      (kind === 'All' || (kind === 'Boundaries' ? b.batRuns >= 4 : b.batRuns === parseInt(kind))),
  )
  // A selection lasts through dots, extras, wickets and commentary updates.
  // A new scoring shot expires it synchronously, even after reconnecting.
  const manual = selection?.at === latest?.seq ? selection : undefined
  const position = manual?.position ?? shown.at(-1)?.sector
  const inPosition = shown.filter((s) => s.sector === position)
  const current = inPosition.find((s) => s.seq === manual?.shot) ?? inPosition.at(-1)
  const total = inPosition.reduce((sum, s) => sum + s.batRuns, 0)
  const boundaries = kind === 'Boundaries' || kind === '4s' || kind === '6s'
  const pick = (shot: Shot) =>
    inspectPosition({ position: shot.sector, shot: shot.seq, at: latest?.seq })
  function followLatest() {
    inspectPosition(undefined)
    set('All batters')
    filter('All')
  }
  return (
    <>
      <div className="legend wheelControls">
        <select
          value={player}
          aria-label="Choose batter"
          onChange={(e) => {
            set(e.target.value)
            inspectPosition(undefined)
          }}
        >
          <option>All batters</option>
          {[...new Set(all.map((b) => b.batter))].map((name) => (
            <option key={name} value={name}>
              {batterLabel(name)}
            </option>
          ))}
        </select>
        <Switch
          label="Shot type"
          items={['All', 'Boundaries', '1s', '2s', '3s', '4s', '6s']}
          selected={kind}
          onSelect={(value) => {
            filter(value)
            inspectPosition(undefined)
          }}
        />
      </div>
      <div className="wheel">
        <svg
          viewBox="-88 -53 500 405"
          role="group"
          aria-label="Wagon wheel. Select a field position or use left and right arrows to inspect shots."
          tabIndex={shown.length ? 0 : undefined}
          aria-describedby="shotValue"
          onKeyDown={(event) =>
            inspect(event, current ? shown.indexOf(current) : -1, shown.length - 1, (index) =>
              pick(shown[index]),
            )
          }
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
          <g transform="translate(162 162)">
            <FieldLabels
              current={current}
              position={position}
              direction={direction}
              choose={(name) => inspectPosition({ position: name, at: latest?.seq })}
            />
          </g>
          {shown.map((b) => {
            const angle = direction * b.angle
            const y = 162 - b.radius
            const highlight = b.sector === position
            return (
              <g
                key={b.seq}
                transform={'rotate(' + angle + ' 162 162)'}
                onClick={() => pick(b)}
                className="ray"
                data-runs={b.batRuns}
              >
                <path
                  d={'M162 162V' + y}
                  stroke={colors[team]}
                  strokeWidth={current === b ? 4 : highlight ? 2.8 : 1.8}
                  opacity={highlight ? 1 : 0.42}
                />
                <circle
                  cx="162"
                  cy={y}
                  r={b.batRuns >= 4 || current === b ? 6 : 4}
                  stroke={current === b ? colors[team] : '#18212b'}
                  strokeWidth={current === b ? 2.5 : 1}
                  fill={shotColors[b.batRuns]}
                />
                <path d={'M162 162V' + y} strokeWidth={10} stroke="transparent" />
              </g>
            )
          })}
        </svg>
        <div id="shotValue" aria-live="polite">
          <div className="shotSummary">
            <h3>
              {shown.length}{' '}
              {boundaries
                ? shown.length === 1
                  ? 'boundary'
                  : 'boundaries'
                : shown.length === 1
                  ? 'shot'
                  : 'shots'}
            </h3>
            {current && (
              <p>
                <span aria-hidden="true">·</span> Over {current.over - 1}.{current.ball}
              </p>
            )}
          </div>
          {position ? (
            <div className="positionTotals">
              <strong>{position}</strong>
              <b>
                {total} {total === 1 ? 'run' : 'runs'}
              </b>
              <dl>
                {runValues.map((runs) => (
                  <div key={runs}>
                    <dt>
                      <i style={{ background: shotColors[runs] }} />
                      {runs}s
                    </dt>
                    <dd>{inPosition.filter((s) => s.batRuns === runs).length}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : (
            <p>No matching scoring shots yet.</p>
          )}
          {latest && (
            <button
              type="button"
              className="latestShot"
              disabled={!manual && latest === current}
              onClick={followLatest}
            >
              <span>
                Latest · {latest.sector} +{latest.batRuns}
              </span>
              {(manual || latest !== current) && <span>Follow</span>}
            </button>
          )}
          <p className="hint">
            {direction === -1 ? 'Off side right, leg side left.' : 'Off side left, leg side right.'} Tap
            a position to see runs off the bat. Directions are approximate.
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
