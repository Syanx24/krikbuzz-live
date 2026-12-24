export const teams = [
  {
    name: 'India',
    code: 'IND',
    players: [
      'Y. Jaiswal',
      'S. Gill',
      'V. Kohli',
      'S. Yadav',
      'R. Pant',
      'H. Pandya',
      'R. Jadeja',
      'A. Patel',
      'K. Yadav',
      'J. Bumrah',
      'A. Singh',
    ],
  },
  {
    name: 'Australia',
    code: 'AUS',
    players: [
      'T. Head',
      'M. Marsh',
      'S. Smith',
      'G. Maxwell',
      'J. Inglis',
      'T. David',
      'M. Stoinis',
      'P. Cummins',
      'M. Starc',
      'A. Zampa',
      'J. Hazlewood',
    ],
  },
]
export const buckets = ['0-5', '6-10', '11+'] as const
export type Bucket = (typeof buckets)[number]
export const maxOvers = 20
export type Outcome = 0 | 1 | 2 | 3 | 4 | 6 | 'W' | 'Wd' | 'Nb'
export type Score = { runs: number; wickets: number; legalBalls: number; overs: string; runRate: number }
export type Ball = {
  type: 'ball'
  matchId: 'demo'
  seq: number
  timestamp: number
  game: number
  innings: number
  over: number
  ball: number
  outcome: Outcome
  runs: number
  legal: boolean
  wicket: boolean
  batter: string
  partner: string
  bowler: string
  score: Score
  target: number | null
  overRuns: number
  endOver: boolean
  endInnings: boolean
  commentary: string
  source: 'local' | 'ai'
}
export type Fan = { id: number; name: string; email: string; role: 'fan' | 'admin' }
export type Session = { user: Fan; token: string }
export type Message = { type: 'chat'; id: number; name: string; text: string; timestamp: number }
export type Entry = { id: number; name: string; points: number; played: number; exact: number }
export type Pick = { game: number; innings: number; over: number; bucket: Bucket; points: number | null }
export type Summary = {
  type: 'summary'
  game: number
  innings: number
  highlights: string[]
  source: 'local' | 'ai'
}
export type Snapshot = { balls: Ball[]; leaderboard: Entry[]; chat: Message[]; summaries: Summary[] }

export function overs(legal: number) {
  return Math.floor(legal / 6) + '.' + (legal % 6)
}

export function points(bucket: Bucket, runs: number) {
  const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2
  return [10, 3, 0][Math.abs(buckets.indexOf(bucket) - actual)]
}

export function nextOver(last: Ball) {
  if (last.endInnings || last.over === maxOvers) {
    const newGame = last.innings === 2
    return { game: last.game + Number(newGame), innings: newGame ? 1 : 2, over: 1 }
  }
  return { game: last.game, innings: last.innings, over: last.over + 1 }
}

export function describe(outcome: Outcome) {
  switch (outcome) {
    case 'W':
      return 'Wicket'
    case 'Nb':
      return 'No-ball'
    case 'Wd':
      return 'Wide'
    case 0:
      return 'Dot ball'
    case 1:
      return 'Single'
    case 4:
      return 'Four'
    case 6:
      return 'Six'
    default:
      return outcome + ' runs'
  }
}

export function card(balls: Ball[]) {
  const batters = new Map<
    string,
    { name: string; runs: number; balls: number; fours: number; sixes: number; out: boolean }
  >()
  const bowlers = new Map<string, { name: string; runs: number; balls: number; wickets: number }>()
  let extras = 0
  for (const b of balls) {
    for (const name of [b.batter, b.partner]) {
      if (!batters.has(name))
        batters.set(name, { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false })
    }
    const bat = batters.get(b.batter)!
    if (b.legal) bat.runs += b.runs
    else extras += b.runs
    if (b.outcome !== 'Wd') bat.balls++
    if (b.runs === 4) bat.fours++
    if (b.runs === 6) bat.sixes++
    if (b.wicket) bat.out = true
    const bowl = bowlers.get(b.bowler) ?? { name: b.bowler, runs: 0, balls: 0, wickets: 0 }
    bowl.runs += b.runs
    bowl.balls += Number(b.legal)
    bowl.wickets += Number(b.wicket)
    bowlers.set(b.bowler, bowl)
  }
  const last = balls.at(-1)
  if (last?.wicket && !last.endInnings) {
    const name = teams[last.innings - 1].players[last.score.wickets + 1]
    batters.set(name, { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false })
  }
  return { batters: [...batters.values()], bowlers: [...bowlers.values()], extras }
}

export function onStrike(last: Ball) {
  let { batter, partner } = last
  if (last.wicket && !last.endInnings) batter = teams[last.innings - 1].players[last.score.wickets + 1]
  if (last.legal && last.runs % 2 === 1) [batter, partner] = [partner, batter]
  if (last.endOver) [batter, partner] = [partner, batter]
  return { batter, partner }
}
