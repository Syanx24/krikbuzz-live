import { test } from 'node:test'
import assert from 'node:assert/strict'
import { delivery } from '../server/simulator.ts'
import { card, type Ball } from '../shared/cricket.ts'
import { bearings, chanceIndia, overEnd, partnerships, shots, wheelShots } from '../web/matchMath.ts'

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
    for (const batter of card(history).batters) {
      assert.equal(
        stands.reduce((sum, s) => sum + (s.faced[batter.name] ?? 0), 0),
        batter.balls,
      )
      assert.equal(
        stands.reduce((sum, s) => sum + (s.bat[batter.name] ?? 0), 0),
        batter.runs,
      )
    }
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

test('wagon wheel covers every scoring shot, keeps byes off the bat and preserves earlier placements', () => {
  const replay: Ball[] = []
  for (let n = 0; n < 251; n++) replay.push(delivery(replay.at(-1)))
  for (const innings of [1, 2]) {
    const history = replay.filter((b) => b.innings === innings)
    const placed = wheelShots(history)
    const runs = (position?: string) =>
      placed.reduce((sum, b) => sum + (!position || b.sector === position ? b.batRuns : 0), 0)
    assert.deepEqual(
      placed.map((b) => b.seq),
      history.filter((b) => b.batRuns > 0).map((b) => b.seq),
    )
    assert.equal(runs(), innings === 1 ? 147 : 149)
    assert.equal(
      runs(),
      card(history).batters.reduce((sum, b) => sum + b.runs, 0),
    )
    assert.ok(placed.every((b) => Number.isFinite(b.angle) && b.radius > 0 && b.radius <= 144))
    const early = wheelShots(history.slice(0, 54))
    assert.deepEqual(early, placed.slice(0, early.length))
    if (innings === 1) {
      assert.equal(placed.find((b) => b.deliveryIndex === 59)?.sector, 'Straight')
      assert.equal(placed.find((b) => b.deliveryIndex === 39)?.sector, 'Midwicket')
    } else {
      assert.equal(runs('Long-off'), 3)
      assert.equal(runs('Cover'), 27)
      assert.equal(placed.find((b) => b.deliveryIndex === 245)?.batRuns, 6)
      assert.equal(placed.at(-1)?.sector, 'Mid-off')
      assert.equal(placed.at(-1)?.batRuns, 1)
    }
  }
})
