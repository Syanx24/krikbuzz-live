import { test } from 'node:test'
import assert from 'node:assert/strict'
import { delivery } from '../server/simulator.ts'
import { card, result, nextOver, type Ball } from '../shared/cricket.ts'
import { ask } from '../server/ai.ts'

function replay() {
  const history: Ball[] = []
  for (let i = 0; i < 251; i++) {
    const last = history.at(-1)
    // Resume from persisted JSON just as a different producer would.
    history.push(delivery(last && JSON.parse(JSON.stringify(last))))
  }
  return history
}

test('MCG 2022 reproduces both innings, including run outs, extras and each over total', () => {
  const balls = replay()
  assert(balls.every((b, i) => b.seq === i + 1 && b.game === 1 && b.matchId === 'demo'))
  assert.deepEqual(
    balls
      .filter((b) => b.endInnings)
      .map((b) => [b.seq, b.score.runs, b.score.wickets, b.score.legalBalls]),
    [
      [126, 159, 8, 120],
      [251, 160, 6, 120],
    ],
  )
  assert.deepEqual(
    balls.filter((b) => b.endOver).map((b) => b.overRuns),
    [
      1, 5, 4, 5, 9, 8, 9, 3, 6, 10, 10, 21, 5, 2, 8, 10, 9, 10, 14, 10, 5, 2, 3, 7, 5, 9, 2, 5, 3, 4, 9,
      20, 9, 7, 10, 6, 6, 17, 15, 16,
    ],
  )
  const pakistan = card(balls.slice(0, 126))
  const india = card(balls.slice(126))
  assert.equal(pakistan.extras, 12)
  assert.equal(india.extras, 11)
  assert.equal(pakistan.batters.find((p) => p.name === 'Shan Masood')?.runs, 52)
  assert.equal(india.bowlers.find((p) => p.name === 'Shadab Khan')?.wickets, 0)
  assert.deepEqual(
    india.batters.find((p) => p.name === 'Virat Kohli'),
    { name: 'Virat Kohli', runs: 82, balls: 53, fours: 6, sixes: 4, out: false },
  )
  assert.equal(balls[126].target, 160)
  assert.equal(balls[241].score.runs, 144)
  assert.equal(balls[241].score.wickets, 4)
})

test('the last nine events consume six legal balls, then the next game begins at seq 252', async () => {
  const balls = replay()
  const over = balls.slice(-9)
  assert.deepEqual(
    over.map((b) => b.runs),
    [0, 1, 2, 7, 1, 3, 0, 1, 1],
  )
  assert.deepEqual(
    over.map((b) => b.score.legalBalls),
    [115, 116, 117, 117, 117, 118, 119, 119, 120],
  )
  assert.deepEqual(
    over.map((b) => b.freeHit),
    [false, false, false, false, true, true, false, false, false],
  )
  assert.equal(over[3].batRuns, 6)
  assert.equal(over[5].batRuns, 0)
  assert.equal(over[6].dismissal, 'stumped')
  assert.equal(over[7].score.runs, 159)
  assert.equal(over[7].endInnings, false)
  const last = over[8]
  assert.equal(last.batter, 'Ravichandran Ashwin')
  assert.equal(last.bowler, 'Mohammad Nawaz')
  assert.equal(result(last), 'India won by 4 wickets on the final ball')
  assert.deepEqual(nextOver(last), { game: 2, innings: 1, over: 1 })
  const next = delivery(last)
  assert.deepEqual(
    [next.seq, next.game, next.innings, next.over, next.ball, next.score.runs, next.batter],
    [252, 2, 1, 1, 1, 0, 'Mohammad Rizwan'],
  )
  const local = async () => undefined
  assert.match((await ask('Who won the match?', balls, local)).answer, /India won by 4 wickets/)
  assert.match((await ask('Who won the match?', balls.slice(0, -1), local)).answer, /can’t/)
  assert.match((await ask('Who is the top scorer?', balls, local)).answer, /Kohli.*82 runs.*53 balls/)
  assert.match((await ask('What was Pakistan’s total?', balls, local)).answer, /159\/8/)
})

test('upgrading an existing demo starts a clean game and preserves sequence', () => {
  const legacy = { ...delivery(), fixture: 'previous', game: 11, seq: 5201 }
  const first = delivery(legacy)
  assert.deepEqual(
    [first.seq, first.game, first.deliveryIndex, first.innings, first.target],
    [5202, 12, 0, 1, null],
  )
})
