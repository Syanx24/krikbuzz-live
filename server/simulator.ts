import { teams, overs, maxOvers, onStrike, type Ball, type Outcome } from '../shared/cricket.ts'

const deck: Outcome[] = [
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  2,
  2,
  2,
  2,
  3,
  4,
  4,
  4,
  4,
  6,
  6,
  'W',
  'W',
  'Wd',
  'Nb',
]

export function delivery(
  last?: Ball,
  outcome = deck[Math.floor(Math.random() * deck.length)],
  timestamp = Date.now(),
): Ball {
  const fresh = !last || last.endInnings
  const innings = fresh ? (last?.innings === 1 ? 2 : 1) : last.innings
  const game = !last ? 1 : last.game + Number(fresh && innings === 1)
  const target = innings === 1 ? null : fresh ? last!.score.runs + 1 : last.target
  const before = fresh ? { runs: 0, wickets: 0, legalBalls: 0 } : last.score
  const over = Math.floor(before.legalBalls / 6) + 1
  const ball = (before.legalBalls % 6) + 1
  const batting = teams[innings - 1].players
  const { batter, partner } = fresh ? { batter: batting[0], partner: batting[1] } : onStrike(last)
  const bowler = teams[2 - innings].players[10 - ((over - 1) % 5)]
  const legal = outcome !== 'Wd' && outcome !== 'Nb'
  const wicket = outcome === 'W'
  const runs = typeof outcome === 'number' ? outcome : wicket ? 0 : 1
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
  const commentary = {
    0: 'No run. The score stays at ' + total + ' for ' + wickets + '.',
    1: 'A single for ' + batter + ' brings the total to ' + total + '.',
    2: 'Two more for ' + batter + '. That makes ' + overRuns + ' from the over.',
    3: 'Three runs and the batters swap ends.',
    4: 'Four! ' + batter + ' finds the boundary.',
    6: 'Six! ' + batter + ' clears the rope.',
    W: 'Out! ' + bowler + ' removes ' + batter + ' with the score on ' + total + '.',
    Wd: endInnings
      ? 'Wide. The extra run wins the match for Australia.'
      : 'Wide. An extra run and another ball to come.',
    Nb: 'No-ball. One extra, with the legal ball count unchanged.',
  }[outcome]
  return {
    type: 'ball',
    matchId: 'demo',
    seq: (last?.seq ?? 0) + 1,
    timestamp,
    game,
    innings,
    over,
    ball,
    outcome,
    runs,
    legal,
    wicket,
    batter,
    partner,
    bowler,
    score,
    target,
    overRuns,
    endInnings,
    endOver,
    commentary,
    source: 'local',
  }
}
