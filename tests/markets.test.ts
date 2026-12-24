import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { postgres } from '../scripts/postgres.ts'
import { createApp } from '../server/app.ts'
import { delivery } from '../server/simulator.ts'
import { choices, markets, resolveMarket, type Special } from '../shared/markets.ts'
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
  assert.equal(markets([final]).length, 1)
})

test('bonus picks lock under the match transaction, settle once and add to regular points', async (t) => {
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
  const batter = { game: 1, innings: 1, id: 'Mohammad Rizwan-25', choice: 1 }
  assert.equal((await submit(batter)).status, 201)
  assert.equal(
    (await request(room + 'predictions', { innings: 1, over: 2, bucket: '0-5' }, token)).status,
    201,
  )
  await app.tick('W')
  assert.equal((await submit(wicket)).status, 409)
  assert.equal((await submit(batter)).status, 409)
  assert((await get()).every((p) => p.points === null))
  for (let i = 0; i < 4; i++) await app.tick(0)
  assert.deepEqual(
    (await get()).map((p) => p.points),
    [5, 5],
  )
  assert.equal((await submit({ ...wicket, id: 'w2' })).status, 409)
  assert.equal((await submit({ ...wicket, id: 'w2', over: 2, choice: 2 })).status, 201)
  for (let i = 0; i < 12; i++) await app.tick(0)
  const stats = (await request(room + 'leaderboard')).data.leaderboard[0]
  assert.deepEqual([stats.points, stats.played, stats.exact, stats.bonus], [25, 4, 4, 15])
  assert.equal((await submit({ ...wicket, id: 'w2', over: 4 })).status, 409)
  const history = await get()
  assert.equal(history.length, 3)
  assert.equal(history[0].result, 2)
})
