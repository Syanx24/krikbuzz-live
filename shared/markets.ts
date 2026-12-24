import { card, maxOvers, onStrike, type Ball } from './cricket.ts'

// One wager-free pick per wicket or batting milestone, per fan and innings.
// Changing overs never gives the same fan a second try at a wicket.
export type Market =
  | { kind: 'wicket'; id: string; wicket: number; over: number }
  | { kind: 'milestone'; id: string; batter: string; runs: number }

export type Special = {
  game: number
  innings: number
  seq: number
  question: Market
  choice: number
  result: number | null
  points: number | null
}
export const reward = 5

export function choices(q: Market) {
  if (q.kind === 'milestone') return ['Yes', 'No']
  const labels = ['Over ' + q.over]
  if (q.over < maxOvers) labels.push('Over ' + (q.over + 1))
  labels.push(q.over + 1 >= maxOvers ? 'No more' : 'Later or none')
  return labels
}

export function prompt(q: Market) {
  return q.kind === 'milestone'
    ? 'Will ' + q.batter + ' reach ' + q.runs + ' runs?'
    : 'When will wicket ' + q.wicket + ' fall?'
}

// Only committed deliveries are used. The same calculations run on the client
// for display and under the server's match lock for authorisation.
export function markets(history: Ball[]): Market[] {
  const b = history.at(-1)
  if (!b || b.endInnings) return []
  const wicket = b.score.wickets + 1
  const over = b.over + Number(b.endOver)
  const open: Market[] = [{ kind: 'wicket', id: 'w' + wicket, wicket, over }]
  const { batter, partner } = onStrike(b)
  const { batters } = card(history.filter((x) => x.game === b.game && x.innings === b.innings))
  const ballsLeft = maxOvers * 6 - b.score.legalBalls
  // Suppress implausible new targets late in a chase. A winning six can
  // overshoot the team target by at most five runs.
  const reach = Math.min(ballsLeft * 6, b.target === null ? Infinity : b.target - b.score.runs + 5)
  for (const name of [batter, partner]) {
    const score = batters.find((p) => p.name === name)?.runs ?? 0
    const runs = 25 * (1 + Math.floor(score / 25))
    if (runs - score <= reach)
      open.push({ kind: 'milestone', id: name + '-' + runs, batter: name, runs })
  }
  return open
}

// Results are indices into the original answer set. "No more" and "Later or
// none" both cover an innings ending early, including a successful chase.
export function resolveMarket(q: Market, innings: Ball[]): number | null {
  const last = innings.at(-1)
  if (!last) return null
  if (q.kind === 'wicket') {
    const wicket = innings.find((b) => b.wicket && b.score.wickets === q.wicket)
    const later = choices(q).length - 1
    if (wicket) return Math.min(later, wicket.over - q.over)
    if (last.endInnings || (last.endOver && last.over >= q.over + 1)) return later
    return null
  }
  let runs = 0
  for (const b of innings) {
    if (b.batter !== q.batter) continue
    runs += b.batRuns
    if (runs >= q.runs) return 0
    if (b.wicket) return 1
  }
  return last.endInnings ? 1 : null
}
