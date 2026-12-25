import { test } from 'node:test'
import assert from 'node:assert/strict'
import { delivery } from '../server/simulator.ts'
import { missedPicks, recordMissed, startRecap, turningPoint } from '../web/missed.ts'
import type { Ball } from '../shared/cricket.ts'

test('recap counts actual runs and all deliveries, including extras and wickets', () => {
  const recap = startRecap()
  let last: Ball | undefined
  for (const outcome of ['Wd', 4, 'Nb6', '3B'] as const) {
    last = delivery(last, outcome)
    recordMissed(recap, last)
  }
  assert.equal(recap.total, 4)
  assert.equal(recap.runs, 15)
  assert.equal(recap.wickets, 0)
  assert.equal(recap.sixes, 1)
  assert.equal(recap.fours, 1)
  assert.equal(turningPoint(recap), 'Mohammad Rizwan hit 2 boundaries.')
  const wicket = delivery(last, 'W')
  recordMissed(recap, wicket)
  assert.equal(recap.wickets, 1)
  assert.equal(turningPoint(recap), wicket.batter + ' was dismissed.')
})

test('long gaps keep totals through innings and replay changes while bounding detail memory', () => {
  const recap = startRecap()
  let last: Ball | undefined
  for (let seq = 1; seq <= 252; seq++) {
    last = delivery(last)
    recordMissed(recap, last)
    if (seq === 126) assert.equal(turningPoint(recap), 'Pakistan finished on 159/8.')
  }
  assert.equal(recap.total, 252)
  assert.equal(recap.runs, 319)
  assert.equal(recap.wickets, 14)
  assert.equal(recap.fours, 21)
  assert.equal(recap.sixes, 12)
  assert.ok(recap.notes.size <= 60)
  assert.equal(turningPoint(recap), 'Previous replay · India won by 4 wickets on the final ball')
  assert.deepEqual(
    recap.recent.map((b) => b.seq),
    Array.from({ length: 60 }, (_, i) => 193 + i),
  )
})

test('milestones, dismissals, innings changes and results use the same replay window', () => {
  const balls: Ball[] = []
  for (let i = 0; i < 252; i++) balls.push(delivery(balls.at(-1)))
  function gap(from: number, to: number) {
    const recap = startRecap(balls.slice(0, from))
    for (const b of balls.slice(from, to)) recordMissed(recap, b)
    assert.equal(recap.before?.seq, from)
    return [...recap.notes.values()]
      .flat()
      .map((n) => n.text)
      .join(' · ')
  }
  assert.match(gap(66, 77), /Iftikhar Ahmed reached 25 runs.*reached 50 runs.*lbw off .* for 51/)
  assert.doesNotMatch(gap(68, 77), /reached 25/)
  assert.match(gap(124, 127), /Pakistan finished on 159\/8.*India began the chase for 160/)
  assert.match(gap(162, 163), /Axar Patel run out for 2/)
  assert.match(gap(250, 252), /India won by 4 wickets on the final ball.*New replay/)
})

test('personal results match only missed over endings, keeping zero and pending distinct', () => {
  const recap = startRecap()
  let last: Ball | undefined
  for (let i = 0; i < 14; i++) {
    last = delivery(last)
    recordMissed(recap, last)
  }
  const p = { game: 1, innings: 1, over: 1, bucket: '11+' as const, points: 0 }
  const picks = missedPicks(recap, [
    { ...p, game: 2, points: 10 },
    { ...p, innings: 2, points: 3 },
    { ...p, over: 3 },
    { ...p, over: 2, points: null },
    p,
  ])
  assert.deepEqual(
    picks.map(({ ball, pick }) => [ball.over, ball.overRuns, pick.points]),
    [
      [1, 1, 0],
      [2, 5, null],
    ],
  )
})
