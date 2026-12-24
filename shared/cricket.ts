import type { AvatarId, Preferences } from './profile.ts'
export const fixture = {
  id: 'mcg-2022-10-23',
  date: '2022-10-23',
  venue: 'Melbourne Cricket Ground',
  competition: "ICC Men's T20 World Cup",
  stage: 'Super 12',
  time: '1:30 PM IST · 8:00 AM GMT',
  toss: 'India won the toss and chose to field',
  umpires: 'Marais Erasmus and Rod Tucker',
  thirdUmpire: 'Richard Kettleborough',
  referee: 'Ranjan Madugalle',
} as const
export const teams = [
  {
    name: 'Pakistan',
    code: 'PAK',
    players: [
      'Mohammad Rizwan',
      'Babar Azam',
      'Shan Masood',
      'Iftikhar Ahmed',
      'Shadab Khan',
      'Haider Ali',
      'Mohammad Nawaz',
      'Asif Ali',
      'Shaheen Shah Afridi',
      'Haris Rauf',
      'Naseem Shah',
    ],
  },
  {
    name: 'India',
    code: 'IND',
    players: [
      'KL Rahul',
      'Rohit Sharma',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Axar Patel',
      'Hardik Pandya',
      'Dinesh Karthik',
      'Ravichandran Ashwin',
      'Mohammed Shami',
      'Bhuvneshwar Kumar',
      'Arshdeep Singh',
    ],
  },
]
export const buckets = ['0-5', '6-10', '11+'] as const
export type Bucket = (typeof buckets)[number]
export const maxOvers = 20
export type Dismissal = 'caught' | 'lbw' | 'bowled' | 'run out' | 'caught and bowled' | 'stumped'
export type Outcome = 0 | 1 | 2 | 3 | 4 | 6 | 'W' | 'Wd' | 'Nb' | '3Wd' | 'Nb6' | 'Lb' | '2B' | '3B'
export type Score = { runs: number; wickets: number; legalBalls: number; overs: string; runRate: number }
export type Ball = {
  type: 'ball'
  matchId: 'demo'
  fixture: string
  deliveryIndex: number
  batRuns: number
  dismissal?: Dismissal
  freeHit: boolean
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
export type Fan = {
  id: number
  name: string
  email: string
  role: 'fan' | 'admin'
  profile?: Preferences
}
export type Session = { user: Fan; token: string }
export type Message = {
  type: 'chat'
  id: number
  userId?: number | null
  avatar?: AvatarId | null
  deleted?: boolean
  name: string
  text: string
  timestamp: number
}
export const leaderboardLimit = 100
export type Entry = {
  id: number
  name: string
  avatar?: AvatarId | null
  points: number
  played: number
  exact: number
}
export type Pick = { game: number; innings: number; over: number; bucket: Bucket; points: number | null }
export type Summary = {
  type: 'summary'
  fixture: string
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
    case '3Wd':
      return 'Three wides'
    case 'Nb6':
      return 'Six off a no-ball'
    case 'Lb':
      return 'Leg bye'
    case '2B':
      return 'Two byes'
    case '3B':
      return 'Three byes'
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
    bat.runs += b.batRuns
    extras += b.runs - b.batRuns
    if (b.outcome !== 'Wd' && b.outcome !== '3Wd') bat.balls++
    if (b.batRuns === 4) bat.fours++
    if (b.batRuns === 6) bat.sixes++
    if (b.wicket) bat.out = true
    const bowl = bowlers.get(b.bowler) ?? { name: b.bowler, runs: 0, balls: 0, wickets: 0 }
    if (b.outcome !== 'Lb' && b.outcome !== '2B' && b.outcome !== '3B') bowl.runs += b.runs
    bowl.balls += Number(b.legal)
    bowl.wickets += Number(b.wicket && b.dismissal !== 'run out')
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

export function result(b: Ball) {
  if (!b.target || !b.endInnings) return
  const margin = b.target - 1 - b.score.runs
  if (margin === 0) return 'Match tied'
  const finalBall = b.score.legalBalls === maxOvers * 6 ? ' on the final ball' : ''
  return margin < 0
    ? 'India won by ' + (10 - b.score.wickets) + ' wickets' + finalBall
    : 'Pakistan won by ' + margin + (margin === 1 ? ' run' : ' runs')
}
