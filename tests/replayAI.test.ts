import { test } from 'node:test'
import assert from 'node:assert/strict'
import { postgres } from '../scripts/postgres.ts'
import { commentary, summarize } from '../server/ai.ts'
import { replayAI } from '../server/replayAI.ts'
import { delivery } from '../server/simulator.ts'
import { Store } from '../server/store.ts'

test('replay cache persists only exact Gemini choices across restarts', async (t) => {
  const pg = await postgres()
  const store = new Store(pg.url)
  t.after(async () => {
    await store.close()
    await pg.stop()
  })
  await store.migrate()
  let calls = 0
  const model = async () => [undefined, '2,9', '1,0', '4,4', '2,4', '1,1'][calls++]
  const first = replayAI(store, model, 0)
  const ball = delivery(undefined, 6)
  assert.equal(await commentary(ball, first.complete), undefined)
  assert.equal(await commentary(ball, first.complete), undefined)
  const [line, duplicate] = await Promise.all([
    commentary(ball, first.complete),
    commentary(ball, first.complete),
  ])
  assert.ok(line)
  assert.equal(duplicate, line)
  assert.equal((await summarize([ball], first.complete)).source, 'local')
  const recap = await summarize([ball], first.complete)
  assert.equal(recap.source, 'ai')
  assert.equal(calls, 5)
  first.close()
  const next = replayAI(store, model, 0)
  assert.equal(await commentary({ ...ball, seq: 252, game: 2 }, next.complete), line)
  assert.deepEqual(await summarize([ball], next.complete), recap)
  assert.equal(calls, 5)
  assert.ok(await commentary(delivery(ball, 4), next.complete))
  assert.equal(calls, 6)
  next.close()
})
