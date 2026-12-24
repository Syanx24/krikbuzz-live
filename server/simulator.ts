import {
  fixture,
  teams,
  overs,
  maxOvers,
  onStrike,
  result,
  type Ball,
  type Outcome,
  type Dismissal,
} from '../shared/cricket.ts'
import { replay } from './mcg2022.ts'

// Leave 1.1 s of headroom for scheduler and storage jitter. Start the next
// transaction up to 100 ms early to cover the observed wait for the match lock.
export const targetMs = 1900
export const minimumSpacingMs = 1800

export function nextDeliveryDelay(timestamp: number, now: number, started = timestamp) {
  const lead = Math.min(targetMs - minimumSpacingMs, Math.max(0, timestamp - started))
  return Math.min(targetMs, Math.max(0, timestamp + targetMs - lead - now))
}

const extras = { Wd: 1, '3Wd': 3, Nb: 1, Nb6: 1, Lb: 1, '2B': 2, '3B': 3 }
const dismissals = new Set<Dismissal>([
  'caught',
  'caught and bowled',
  'bowled',
  'lbw',
  'stumped',
  'run out',
])

// The committed delivery index survives restarts. Sequence numbers never wrap.
// Explicit outcomes are for controlled test fixtures only.
export function delivery(last?: Ball, forced?: Outcome, timestamp = Date.now()): Ball {
  const start = !last || last.fixture !== fixture.id || (last.endInnings && last.innings === 2)
  const fresh = start || last.endInnings
  const innings = start ? 1 : fresh ? 2 : last.innings
  const game = !last ? 1 : last.game + Number(start)
  const deliveryIndex = start ? 0 : last.deliveryIndex + 1
  const step = replay[deliveryIndex]
  const event = forced ?? step.event
  const dismissal = dismissals.has(event as Dismissal) ? (event as Dismissal) : undefined
  const outcome = (dismissal ? 'W' : event) as Outcome
  const target = !last || innings === 1 ? null : fresh ? last.score.runs + 1 : last.target
  const before = fresh ? { runs: 0, wickets: 0, legalBalls: 0 } : last.score
  const over = Math.floor(before.legalBalls / 6) + 1
  const ball = (before.legalBalls % 6) + 1
  const batting = teams[innings - 1].players
  const { batter, partner } = fresh ? { batter: batting[0], partner: batting[1] } : onStrike(last)
  const bowler = forced === undefined ? step.bowler : teams[2 - innings].players[10 - ((over - 1) % 5)]
  const legal = !['Wd', '3Wd', 'Nb', 'Nb6'].includes(String(outcome))
  const freeHit =
    !fresh && (last.outcome === 'Nb' || last.outcome === 'Nb6' || (last.freeHit && !last.legal))
  const wicket = outcome === 'W'
  const batRuns = typeof outcome === 'number' ? outcome : outcome === 'Nb6' ? 6 : 0
  const runs = batRuns + (typeof outcome === 'number' || outcome === 'W' ? 0 : extras[outcome])
  const wickets = before.wickets + Number(wicket)
  const legalBalls = before.legalBalls + Number(legal)
  const total = before.runs + runs
  const score = {
    runs: total,
    wickets,
    legalBalls,
    overs: overs(legalBalls),
    runRate: legalBalls ? +((total * 6) / legalBalls).toFixed(2) : 0,
  }
  const endInnings = wickets >= 10 || legalBalls >= maxOvers * 6 || (target !== null && total >= target)
  const endOver = endInnings || (legal && ball === 6)
  const overRuns = (fresh || last.endOver ? 0 : last.overRuns) + runs
  const b: Ball = {
    type: 'ball',
    matchId: 'demo',
    fixture: fixture.id,
    deliveryIndex,
    seq: (last?.seq ?? 0) + 1,
    timestamp,
    game,
    innings,
    over,
    ball,
    outcome,
    runs,
    batRuns,
    legal,
    freeHit,
    wicket,
    dismissal,
    batter,
    partner,
    bowler,
    score,
    target,
    overRuns,
    endInnings,
    endOver,
    commentary: '',
    source: 'local',
  }
  b.commentary = {
    0: 'No run. The score stays at ' + total + ' for ' + wickets + '.',
    1: 'A single for ' + batter + ' brings the total to ' + total + '.',
    2: 'Two more for ' + batter + '. That makes ' + overRuns + ' from the over.',
    3: 'Three runs and the batters swap ends.',
    4: 'Four! ' + batter + ' finds the boundary.',
    6: 'Six! ' + batter + ' clears the rope.',
    W:
      dismissal === 'run out'
        ? batter + ' is run out.'
        : 'Out! ' +
          batter +
          (dismissal ? ' is ' + dismissal : ' falls') +
          '. ' +
          total +
          ' for ' +
          wickets +
          '.',
    Wd: endInnings
      ? 'Wide. The extra run wins it for India.'
      : 'Wide. An extra run and another ball to come.',
    '3Wd': 'Three wides. The over continues.',
    Nb: 'No-ball. One extra and a free hit to come.',
    Nb6: 'Six off a no-ball! ' + batter + ' adds six and India get an extra run and a free hit.',
    Lb: 'A leg bye adds one to the total.',
    '2B': 'Two byes to finish the over.',
    '3B': (freeHit ? 'Free hit! ' : '') + 'Three byes. The batters swap ends.',
  }[outcome]
  if (endInnings && target && total >= target && outcome === 1)
    b.commentary = batter + ' takes the winning single! ' + result(b) + '.'
  return b
}
