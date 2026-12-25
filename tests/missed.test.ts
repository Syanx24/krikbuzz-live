import { test } from 'node:test'
import assert from 'node:assert/strict'
import { delivery } from '../server/simulator.ts'
import { recordMissed, startRecap, turningPoint } from '../web/missed.ts'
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
  assert.equal(turningPoint(recap), 'Previous replay · India won by 4 wickets on the final ball')
  assert.deepEqual(
    recap.recent.map((b) => b.seq),
    Array.from({ length: 60 }, (_, i) => 193 + i),
  )
})
