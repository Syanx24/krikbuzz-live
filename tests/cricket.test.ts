import { test } from 'node:test'
import assert from 'node:assert/strict'
import { delivery } from '../server/simulator.ts'
import { card, nextOver, points, type Outcome, type Ball } from '../shared/cricket.ts'

function play(outcomes: Outcome[], previous?: Ball) {
  return outcomes.map((outcome) => (previous = delivery(previous, outcome)))
}

test('extras consume a sequence number but do not advance overs', () => {
  const balls = play(['Wd', 'Nb', 1, 2, 0, 4, 6, 'W'])
  const last = balls.at(-1)!
  assert.equal(last.seq, 8)
  assert.deepEqual(last.score, { runs: 15, wickets: 1, legalBalls: 6, overs: '1.0', runRate: 15 })
  assert.equal(last.overRuns, 15)
  assert.equal(last.endOver, true)
  assert.equal(balls[1].score.runRate, 0)
  assert.equal(balls[3].batter, balls[0].partner)
  const stats = card(balls)
  assert.equal(stats.extras, 2)
  assert.equal(stats.batters[1].out, true)
  assert.equal(stats.bowlers[0].wickets, 1)
  const next = delivery(last, 'Wd')
  assert.equal(next.overRuns, 1)
  assert.equal(next.over, 2)
  assert.equal(nextOver(next).over, 3)
  assert.equal(next.batter, balls[0].batter)
})

test('all out, successful chase on an extra and rollover preserve seq', () => {
  const allOut = play(Array(10).fill('W')).at(-1)!
  assert.equal(allOut.endInnings, true)
  const win = delivery(allOut, 'Wd')
  assert.equal(win.target, 1)
  assert.equal(win.endInnings, true)
  const restart = delivery(win, 1)
  assert.equal(restart.game, 2)
  assert.equal(restart.innings, 1)
  assert.equal(restart.seq, 12)
  assert.equal(restart.target, null)
})

test('a wicket introduces the next batter at zero immediately, except when all out', () => {
  const balls = play(Array(10).fill('W'))
  const stats = card(balls.slice(0, 1))
  assert.equal(stats.batters.length, 3)
  assert.equal(stats.batters[2].balls, 0)
  assert.equal(stats.batters[2].name, balls[1].batter)
  assert.equal(card(balls).batters.length, 11)
})

test('twenty overs and a tied result', () => {
  const balls = play(Array(240).fill(1))
  assert.deepEqual(nextOver(balls[119]), { game: 1, innings: 2, over: 1 })
  assert.equal(balls[239].endInnings, true)
  assert.equal(balls[239].score.runs, balls[239].target! - 1)
})

test('inclusive boundaries, adjacent and opposite predictions', () => {
  assert.deepEqual(
    [0, 5, 6, 10, 11, 36].map((n) => points('0-5', n)),
    [10, 10, 3, 3, 0, 0],
  )
  assert.deepEqual(
    [5, 6, 10, 11].map((n) => points('6-10', n)),
    [3, 10, 10, 3],
  )
  assert.deepEqual(
    [5, 6, 10, 11].map((n) => points('11+', n)),
    [0, 3, 3, 10],
  )
})
