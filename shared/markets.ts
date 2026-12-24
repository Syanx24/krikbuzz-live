import { card, maxOvers, onStrike, type Ball } from './cricket.ts'

const overTopics = ['six', 'dots', 'four', 'extras', 'singles', 'opener', 'boundaries'] as const
const finishTopics = ['lastBoundary', 'lastSingle'] as const
export type PracticeTopic = (typeof overTopics)[number] | (typeof finishTopics)[number]

// A question ID is unique within one innings. Wickets keep the same ID across
// overs, while practice questions about a specific over include it in the ID.
export type Market =
  | { kind: 'wicket'; id: string; wicket: number; over: number }
  | { kind: 'milestone'; id: string; batter: string; runs: number }
  | { kind: 'practice'; id: string; topic: PracticeTopic; over: number }

export type Special = {
  game: number
  innings: number
  seq: number
  question: Market
  choice: number
  result: number | null
  points: null
}
export const notPlayed = -1

export function choices(q: Market) {
  if (q.kind !== 'wicket') return ['Yes', 'No']
  const labels = ['Over ' + q.over]
  if (q.over < maxOvers) labels.push('Over ' + (q.over + 1))
  labels.push(q.over + 1 >= maxOvers ? 'No more' : 'Later or none')
  return labels
}

export function prompt(q: Market) {
  if (q.kind === 'milestone') return 'Will ' + q.batter + ' reach ' + q.runs + ' runs?'
  if (q.kind === 'wicket') return 'When will wicket ' + q.wicket + ' fall?'
  const over = 'over ' + q.over
  switch (q.topic) {
    case 'six':
      return 'Will anyone hit a six in ' + over + '?'
    case 'dots':
      return 'Will there be at least two dot balls in ' + over + '?'
    case 'four':
      return 'Will a batter hit a four in ' + over + '?'
    case 'extras':
      return 'Will there be any extras in ' + over + '?'
    case 'singles':
      return 'Will the batters score two or more singles in ' + over + '?'
    case 'opener':
      return 'Will the first delivery of ' + over + ' add any runs?'
    case 'boundaries':
      return 'Will there be at least two boundaries in ' + over + '?'
    case 'lastBoundary':
      return 'Will the innings end with a four or six?'
    case 'lastSingle':
      return 'Will the innings end with a single off the bat?'
  }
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
  // A full over to choose, even if the first delivery of the next one is a wide.
  // At the finish, avoid offering an over that might never start.
  const finishing = b.over === maxOvers || (b.target !== null && b.target - b.score.runs <= 6)
  const topics = finishing ? finishTopics : overTopics
  const count = finishing ? 3 : 8
  const targetOver = finishing ? maxOvers : b.over + 1
  for (const topic of topics.slice(0, count - open.length)) {
    open.push({ kind: 'practice', topic, over: targetOver, id: 'practice-' + targetOver + '-' + topic })
  }
  return open
}

function boundary(b: Ball) {
  return b.batRuns === 4 || b.batRuns === 6
}

function practiceResult(q: Extract<Market, { kind: 'practice' }>, innings: Ball[]) {
  const last = innings.at(-1)!
  if (q.topic === 'lastBoundary' || q.topic === 'lastSingle') {
    if (!last.endInnings) return null
    const yes = q.topic === 'lastBoundary' ? boundary(last) : last.batRuns === 1
    return yes ? 0 : 1
  }
  if (!last.endInnings && (last.over < q.over || (last.over === q.over && !last.endOver))) return null
  const balls = innings.filter((b) => b.over === q.over)
  if (!balls.length) return notPlayed
  const yes = () => {
    switch (q.topic) {
      case 'six':
        return balls.some((b) => b.batRuns === 6)
      case 'dots':
        return balls.filter((b) => b.legal && !b.wicket && b.runs === 0).length >= 2
      case 'four':
        return balls.some((b) => b.batRuns === 4)
      case 'extras':
        return balls.some((b) => b.runs > b.batRuns)
      case 'singles':
        return balls.filter((b) => b.batRuns === 1).length >= 2
      case 'opener':
        return balls[0].runs > 0
      case 'boundaries':
        return balls.filter(boundary).length >= 2
    }
  }
  return yes() ? 0 : 1
}

// Results are indices into the original answer set. "No more" and "Later or
// none" both cover an innings ending early, including a successful chase.
export function resolveMarket(q: Market, innings: Ball[]): number | null {
  const last = innings.at(-1)
  if (!last) return null
  if (q.kind === 'practice') return practiceResult(q, innings)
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
