import { test } from 'node:test'
import assert from 'node:assert/strict'
import { delivery } from '../server/simulator.ts'
import type { Ball } from '../shared/cricket.ts'
import { bearings, chanceIndia, overEnd, partnerships, shots } from '../web/matchMath.ts'

test('graphs reconcile with the scorecard and show only recorded boundary sectors', () => {
  const replay: Ball[] = []
  for (let n = 0; n < 251; n++) replay.push(delivery(replay.at(-1)))
  for (const team of [1, 2]) {
    const history = replay.filter((b) => b.innings === team)
    const { runs, legalBalls } = history.at(-1)!.score
    const stands = partnerships(history)
    const overs = overEnd(history)
    assert.equal(overs.length, 20)
    assert.equal(
      overs.reduce((total, b) => total + b.overRuns, 0),
      runs,
    )
    assert.equal(
      stands.reduce((total, s) => total + s.runs, 0),
      runs,
    )
    assert.equal(
      stands.reduce((total, s) => total + s.legal, 0),
      legalBalls,
    )
    for (const stand of stands) {
      assert.equal(
        Object.values(stand.bat).reduce((a, b) => a + b, stand.extras),
        stand.runs,
      )
    }
  }
  const boundaries = replay.filter((b) => b.batRuns >= 4)
  assert.deepEqual(
    boundaries.map((b) => b.deliveryIndex),
    Object.keys(shots).map(Number),
  )
  for (const b of boundaries) assert.ok(Number.isFinite(bearings[shots[b.deliveryIndex]]))
  for (const b of replay.slice(0, -1)) {
    const estimate = chanceIndia(b)
    assert.ok(estimate > 0 && estimate < 100)
  }
  assert.equal(chanceIndia(replay.at(-1)!), 100)
})
