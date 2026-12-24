import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { eq } from 'drizzle-orm'
import { postgres } from '../scripts/postgres.ts'
import { createApp } from '../server/app.ts'
import { replay } from '../server/mcg2022.ts'
import { delivery } from '../server/simulator.ts'
import { specials } from '../server/schema.ts'
import { choices, markets, notPlayed, resolveMarket, type Special } from '../shared/markets.ts'
import type { Ball } from '../shared/cricket.ts'

test('milestones follow bat runs only, roll to 50, and close on dismissal or a chase', () => {
  const history: Ball[] = []
  for (const outcome of ['Nb6', '3B', 6, 6, 6, 1] as const)
    history.push(delivery(history.at(-1), outcome))
  const [wicket, first] = markets(history.slice(0, 1))
  assert.equal(first.kind, 'milestone')
  assert.equal(first.runs, 25)
  assert.equal(resolveMarket(first, history), null)
  const extra = delivery(history[0], 'Nb6')
  const scored = [history[0], extra]
  for (const outcome of [6, 6, 2] as const) scored.push(delivery(scored.at(-1), outcome))
  assert.equal(resolveMarket(first, scored), 0)
  const [, next] = markets(scored)
  assert.equal(next.kind, 'milestone')
  assert.equal(next.runs, 50)
  scored.push(delivery(scored.at(-1), 'W'))
  assert.equal(resolveMarket(next, scored), 1)
  assert.equal(resolveMarket(wicket, scored), 0)
  assert.equal(markets(scored)[0].id, 'w2')
  const finish = { ...history[0], endOver: true, endInnings: true }
  assert.deepEqual(markets([finish]), [])
  assert.equal(resolveMarket(first, [finish]), 1)
  assert.equal(resolveMarket(wicket, [finish]), 2)
  const final = { ...history[0], over: 20, score: { ...history[0].score, legalBalls: 119 } }
  assert.deepEqual(choices(markets([final])[0]), ['Over 20', 'No more'])
  assert.equal(markets([final]).filter((q) => q.kind !== 'practice').length, 1)
  assert.equal(markets([final]).length, 3)
})

test('live cards stay unique, narrow at the finish and reset for each innings and replay', () => {
  const history: Ball[] = []
  for (let i = 0; i <= replay.length; i++) {
    const b = delivery(history.at(-1))
    history.push(b)
    const open = markets(history)
    const late = b.over === 20 || (b.target !== null && b.target - b.score.runs <= 6)
    assert.equal(open.length, b.endInnings ? 0 : late ? 3 : 8, 'delivery ' + b.seq)
    assert.equal(new Set(open.map((q) => q.id)).size, open.length)
    for (const q of open) {
      if (q.kind !== 'practice') continue
      assert.deepEqual(choices(q), ['Yes', 'No'])
      assert.equal(q.over, late ? 20 : b.over + 1)
    }
  }
  assert.equal(history.at(-1)!.game, 2)
})

test('practice uses only the target over and handles the nine-delivery finish', () => {
  const innings: Ball[] = []
  let last: Ball | undefined
  for (const _ of replay) {
    last = delivery(last)
    if (last.innings === 2) innings.push(last)
  }
  const prior = innings.filter((b) => b.over < 20)
  const open = markets(prior).filter((q) => q.kind === 'practice')
  const results = Object.fromEntries(open.map((q) => [q.topic, resolveMarket(q, innings)]))
  assert.equal(results.six, 0) // Six off a no-ball
  assert.equal(results.four, 1) // No four in the final over
  assert.equal(results.extras, 0)
  assert.equal(results.dots, 1) // Two wickets, no dot balls
  assert.equal(results.singles, 0)
  const cancelled = [...prior.slice(0, -1), { ...prior.at(-1)!, endInnings: true }]
  for (const q of open) {
    assert.equal(resolveMarket(q, prior), null)
    assert.equal(resolveMarket(q, cancelled), notPlayed)
  }
  const finish = markets(innings.slice(0, -1)).filter((q) => q.kind === 'practice')
  assert.deepEqual(Object.fromEntries(finish.map((q) => [q.topic, resolveMarket(q, innings)])), {
    lastBoundary: 1,
    lastSingle: 0,
  })
})

test('all practice picks lock and settle privately, including legacy picks with bonus points', async (t) => {
  const pg = await postgres()
  const app = await createApp({ url: pg.url, simulate: false, model: async () => undefined }).catch(
    async (err) => {
      await pg.stop()
      throw err
    },
  )
  t.after(async () => {
    try {
      await app.close()
    } finally {
      await pg.stop()
    }
  })
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const addr = app.server.address()
  assert(addr && typeof addr !== 'string')
  const base = 'http://127.0.0.1:' + addr.port + '/api/'
  const room = 'matches/demo/'
  async function request(path: string, body?: object, token?: string) {
    const reply = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    })
    return { status: reply.status, data: await reply.json() }
  }
  const auth = await request('auth/signup', {
    email: 'market@example.test',
    password: 'test-markets-user',
    name: 'Akash',
  })
  assert.equal(auth.status, 201)
  const token = auth.data.token
  const submit = (body: object) => request(room + 'specials', body, token)
  const get = async (): Promise<Special[]> =>
    (await request(room + 'specials', undefined, token)).data.picks
  assert.equal((await request(room + 'specials')).status, 401)
  const wicket = { game: 1, innings: 1, id: 'w1', over: 1, choice: 0, points: 500 }
  assert.equal((await request(room + 'specials', wicket)).status, 401)
  assert.equal((await submit({ ...wicket, choice: 3 })).status, 400)
  assert.equal((await submit({ ...wicket, over: 2 })).status, 409)
  assert.equal((await submit({ ...wicket, game: 2 })).status, 409)
  assert.equal((await submit({ ...wicket, id: 'Unknown-25' })).status, 409)
  const picks = await Promise.all([submit(wicket), submit(wicket)])
  assert.deepEqual(picks.map((p) => p.status).sort(), [201, 409])
  assert.equal(picks.find((p) => p.status === 201)!.data.points, null)
  const batter = { game: 1, innings: 1, id: 'Mohammad Rizwan-25', choice: 1 }
  assert.equal((await submit(batter)).status, 201)
  assert.equal(
    (await request(room + 'predictions', { innings: 1, over: 2, bucket: '0-5' }, token)).status,
    201,
  )
  await app.tick('W')
  assert.equal((await submit(wicket)).status, 409)
  assert.equal((await submit(batter)).status, 409)
  assert((await get()).every((p) => p.points === null && p.result === null))
  for (let i = 0; i < 4; i++) await app.tick(0)
  const settled = await get()
  assert.equal(settled.length, 2)
  assert(settled.every((p) => p.result === p.choice && p.points === null))
  const stored = await app.db.db.select().from(specials)
  assert(stored.every((p) => p.result === p.choice && p.points === null))
  // Simulate a previous installation in this disposable database. Keep the old
  // rows intact, while suppressing their points in both public and private APIs.
  await app.db.db.update(specials).set({ points: 5 }).where(eq(specials.market, 'w1'))
  await app.db.db.update(specials).set({ points: 0 }).where(eq(specials.market, batter.id))
  assert.deepEqual(await get(), settled)
  assert.deepEqual((await request(room + 'leaderboard')).data.leaderboard, [])
  const personal = async () => (await request(room + 'leaderboard/me', undefined, token)).data.entry
  assert.equal(await personal(), null)
  assert.equal((await submit({ ...wicket, id: 'w2' })).status, 409)
  assert.equal((await submit({ ...wicket, id: 'w2', over: 2, choice: 2 })).status, 201)
  for (let i = 0; i < 12; i++) await app.tick(0)
  const stats = (await request(room + 'leaderboard')).data.leaderboard[0]
  assert.deepEqual([stats.points, stats.played, stats.exact], [10, 1, 1])
  assert.equal('bonus' in stats, false)
  assert.deepEqual(await personal(), { ...stats, rank: 1 })
  assert.equal((await submit({ ...wicket, id: 'w2', over: 4 })).status, 409)
  const history = await get()
  assert.equal(history.length, 3)
  assert.equal(history[0].result, 2)
  assert(history.every((p) => p.points === null))

  // A correct practice pick must never affect the fan's rank, points or tie-breaks.
  const open = markets(await app.db.game(1)).filter((q) => q.kind === 'practice')
  const dots = open.find((q) => q.topic === 'dots')!
  const pick = { game: 1, innings: 1, over: dots.over, id: dots.id, choice: 0, points: 500 }
  assert.equal((await submit(pick)).status, 201)
  assert.equal((await submit(pick)).status, 409)
  await app.tick('Wd')
  const stale = open.find((q) => q.topic === 'six')!
  assert.equal((await submit({ ...pick, id: stale.id })).status, 409)
  for (let i = 0; i < 6; i++) await app.tick(0)
  const practice = (await get()).find((p) => p.question.id === dots.id)!
  assert.equal(practice.result, 0)
  assert.equal(practice.points, null)
  assert.deepEqual((await request(room + 'leaderboard')).data.leaderboard[0], stats)
  assert.deepEqual(await personal(), { ...stats, rank: 1 })
  const [legacy] = await app.db.db.select().from(specials).where(eq(specials.market, 'w1'))
  assert.equal(legacy.points, 5)
})
