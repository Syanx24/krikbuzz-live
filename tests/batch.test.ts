import { test } from 'node:test'
import assert from 'node:assert/strict'
import { batchCommentary } from '../server/replayAI.ts'
import { commentary } from '../server/ai.ts'
import { delivery } from '../server/simulator.ts'
import type { Ball } from '../shared/cricket.ts'

test('a whole replay uses at most 16 complete or partial commentary batches with one line per ball', async () => {
  const history: Ball[] = []
  for (let i = 0; i < 251; i++) history.push(delivery(history.at(-1)))
  let calls = 0
  const batch = batchCommentary(async (_, records, task) => {
    calls++
    assert.equal(task, 'commentary')
    assert.ok(Array.isArray(records) && records.length <= 16)
    return JSON.stringify(records.map(() => '1,0'))
  })
  const lines = history.map((b) => commentary(b, (_, data) => batch.add(data)))
  await batch.flush()
  assert.equal(calls, 16)
  for (const [i, b] of history.entries()) {
    const expected = await commentary(b, async () => '1,0')
    assert.ok(expected)
    assert.equal(await lines[i], expected)
  }
})

test('partial batches flush on timeout and invalid choices cannot move between deliveries', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const results = ['["2,0","1,999"]', '["0,0"]', 'not json', undefined]
  const batch = batchCommentary(async () => results.shift())
  for (const expected of [
    ['2,0', undefined],
    [undefined, undefined],
    [undefined, undefined],
    [undefined, undefined],
  ]) {
    const group = Promise.all([batch.add({}), batch.add({})])
    t.mock.timers.tick(35_000)
    assert.deepEqual(await group, expected)
  }
  const pending = batch.add({})
  batch.close()
  assert.equal(await pending, undefined)
})
