import { test } from 'node:test'
import assert from 'node:assert/strict'
import { postgres } from '../scripts/postgres.ts'
import { commentary, summarize } from '../server/ai.ts'
import { replayAI, restoreCommentary } from '../server/replayAI.ts'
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

  const stored = (await store.append(6))!
  const unmatched = (await store.append(0))!
  await restoreCommentary(store, unmatched)
  const history = await store.game(1)
  assert.deepEqual(history[0], JSON.parse(JSON.stringify({ ...stored, source: 'ai', commentary: line })))
  assert.deepEqual(history[1], JSON.parse(JSON.stringify(unmatched)))
  await store.setCommentary(stored, 'An outdated response')
  assert.deepEqual(await store.game(1), history)
  assert.equal(calls, 6)
})
