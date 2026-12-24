import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { postgres } from '../scripts/postgres.ts'
import { register } from '../server/auth.ts'
import { WebSocket } from 'ws'
import { createApp } from '../server/app.ts'
import { Store } from '../server/store.ts'
import { delivery } from '../server/simulator.ts'
import { ask, commentary, moderate, summarize, type Complete } from '../server/ai.ts'
import type { Ball } from '../shared/cricket.ts'

let cluster: Awaited<ReturnType<typeof postgres>>
before(async () => {
  cluster = await postgres()
})
after(async () => {
  await cluster?.stop()
})
const local = async () => undefined
async function fixture(model: Complete = local) {
  const service = await createApp({
    url: await cluster.fresh(),
    simulate: false,
    model,
    admin: { email: 'admin@example.test', password: 'test-only-admin' },
  })
  service.server.listen(0, '127.0.0.1')
  await once(service.server, 'listening')
  const address = service.server.address()
  assert(address && typeof address !== 'string')
  const base = 'http://127.0.0.1:' + address.port
  const request = async (path: string, body?: object, token?: string) => {
    const res = await fetch(base + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    })
    const data = res.status === 204 ? null : await res.json()
    return { status: res.status, data }
  }
  const socket = (seq: number) =>
    new WebSocket(base.replace('http', 'ws') + '/ws?matchId=demo&since=' + seq)
  return { ...service, request, socket }
}

const fan = { name: 'Asha', email: 'fan@example.test', password: 'test-only-fan', role: 'admin' }
const room = 'matches/demo/'

test('health, session lifecycle, role enforcement and contract paths', async (t) => {
  const { request, close } = await fixture()
  t.after(close)
  assert.deepEqual((await request('health')).data, { status: 'ok' })
  assert.equal((await request('matches')).data.matches[0].id, 'demo')
  assert.equal((await request('matches/missing/balls')).status, 404)
  assert.equal((await request(room + 'balls?since=-1')).status, 400)
  const { user, token } = (await request('auth/signup', fan)).data
  assert.equal(user.role, 'fan')
  assert(!user.hash)
  assert.equal((await request('auth/signup', fan)).status, 409)
  assert.equal((await request('auth/login', { ...fan, password: 'incorrect' })).status, 401)
  assert.equal((await request('auth/login', fan)).data.user.id, user.id)
  assert.equal((await request(room + 'simulate', {})).status, 401)
  assert.equal((await request(room + 'simulate', {}, token)).status, 403)
  const admin = await request('auth/login', { email: 'admin@example.test', password: 'test-only-admin' })
  assert.equal((await request(room + 'simulate', {}, admin.data.token)).data.seq, 2)
  assert.equal((await request(room + 'balls?since=1')).data.balls.length, 1)
  assert.equal((await request('auth/logout', {}, token)).status, 204)
  assert.equal((await request(room + 'chat', { text: 'Hi' }, token)).status, 401)
})

test(
  'racing predictions, wide locks, exact score and live leaderboard',
  { timeout: 30000 },
  async (t) => {
    const { request, socket, tick, db, close } = await fixture()
    t.after(close)
    const { token } = (await request('auth/signup', fan)).data
    const pick = { innings: 1, over: 2, bucket: '6-10' }
    const make = () => request(room + 'predictions', pick, token)
    const adjacent = (
      await request('auth/signup', { ...fan, name: 'Meera', email: 'adjacent@example.test' })
    ).data
    assert.equal(
      (await request(room + 'predictions', { ...pick, bucket: '11+' }, adjacent.token)).status,
      201,
    )
    assert.equal((await request(room + 'predictions', { ...pick, bucket: '9' }, token)).status, 400)
    assert.deepEqual((await Promise.all([make(), make()])).map((r) => r.status).sort(), [201, 409])
    while (!(await db.current()).endOver) await tick(0)
    await tick('Wd')
    assert.equal((await make()).status, 409)
    const ws = socket((await db.current()).seq)
    const board = new Promise<number>((resolve) =>
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString())
        if (msg.type === 'leaderboard' && msg.leaderboard.length) resolve(msg.leaderboard[0].points)
      }),
    )
    await once(ws, 'open')
    for (let i = 0; i < 6; i++) await tick(1)
    assert.equal(await board, 10)
    const rows = (await request(room + 'leaderboard')).data.leaderboard
    assert.deepEqual(
      rows.map((x: { points: number }) => x.points),
      [10, 3],
    )
    assert.equal(
      (await request(room + 'predictions', { innings: 1, over: 3, bucket: '11+' }, adjacent.token))
        .status,
      201,
    )
    for (let i = 0; i < 6; i++) await tick(0)
    assert.equal((await request(room + 'leaderboard')).data.leaderboard[0].points, 10)
    const misses = await request(room + 'predictions', undefined, adjacent.token)
    assert.equal(misses.data.predictions[0].points, 0)
  },
)

test('chat fan-out, abuse 422 and rolling quota', async (t) => {
  const { request, socket, close } = await fixture()
  t.after(close)
  const { token } = (await request('auth/signup', fan)).data
  const ws = socket(1)
  await once(ws, 'open')
  const first = once(ws, 'message')
  const post = () => request(room + 'chat', { text: 'What a match!' }, token)
  for (let i = 0; i < 5; i++) assert.equal((await post()).status, 201)
  assert.equal(JSON.parse((await first)[0].toString()).type, 'chat')
  assert.equal((await post()).status, 429)
  assert.equal((await request(room + 'chat', { text: 'you idiot' }, token)).status, 422)
  const other = (await request('auth/signup', { ...fan, email: 'other@example.test' })).data.token
  assert.equal((await request(room + 'chat', { text: 'you idiot' }, other)).status, 422)
  assert.equal((await request(room + 'chat')).data.chat.length, 5)
})

test(
  'replay across batches continues into live deliveries and matches REST',
  { timeout: 30000 },
  async (t) => {
    const { socket, tick, request, close } = await fixture()
    t.after(close)
    for (let i = 0; i < 300; i++) await tick(1)
    const values: number[] = []
    const ws = socket(4)
    const done = new Promise<void>((resolve) =>
      ws.on('message', (raw) => {
        const event = JSON.parse(raw.toString())
        if (event.type === 'ball') values.push(event.seq)
        if (event.seq === 302) resolve()
      }),
    )
    await once(ws, 'open')
    await tick(4)
    await done
    assert.deepEqual(
      values,
      (await request(room + 'balls?since=4')).data.balls.map((b: Ball) => b.seq),
    )
    assert.deepEqual(
      values,
      Array.from({ length: 298 }, (_, i) => i + 5),
    )
    assert.equal((await request(room + 'snapshot')).data.summaries[0].highlights.length, 3)
    assert.match(
      (await request(room + 'ask', { question: 'Who is the top scorer?' })).data.answer,
      /runs/,
    )
  },
)

test(
  'lossless archive keeps REST and socket replay contiguous across games',
  { timeout: 60000 },
  async (t) => {
    const { db, request, close, socket } = await fixture()
    t.after(close)
    for (let i = 0; i < 42; i++) await db.append('W')
    const head = await db.current()
    assert(head.game >= 3)
    const old = (await request(room + 'balls?since=2')).data.balls
    const before = await db.game(1)
    await db.archiveCompletedGame(1)
    assert.deepEqual(await db.game(1), before)
    assert.deepEqual((await request(room + 'balls?since=2')).data.balls, old)
    const ids: number[] = []
    const ws = socket(2)
    await new Promise<void>((resolve) =>
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString())
        if (msg.type === 'ball') ids.push(msg.seq)
        if (msg.seq === head.seq) resolve()
      }),
    )
    assert.deepEqual(
      ids,
      old.map((b: Ball) => b.seq),
    )
  },
)

test(
  'REST and socket replay cross an archived game between regular rows',
  { timeout: 60000 },
  async (t) => {
    const { db, request, close, socket } = await fixture()
    t.after(close)
    for (let i = 0; i < 62; i++) await db.append('W')
    const head = await db.current()
    assert(head.game >= 4)
    const first = await db.game(1)
    const since = first.at(-1)!.seq - 2
    const path = room + 'balls?since=' + since
    const before: Ball[] = (await request(path)).data.balls
    await db.archiveCompletedGame(2)
    assert.deepEqual(await db.since(since, head.seq), first.slice(-2))
    assert.deepEqual((await request(path)).data.balls, before)

    const ids: number[] = []
    const ws = socket(since)
    await new Promise<void>((resolve, reject) => {
      ws.once('error', reject)
      ws.once('close', () => reject(new Error('Socket closed before replay completed')))
      ws.on('message', (raw) => {
        const event = JSON.parse(raw.toString())
        if (event.type !== 'ball') return
        ids.push(event.seq)
        if (event.seq === head.seq) resolve()
      })
    })
    assert.deepEqual(
      ids,
      Array.from({ length: head.seq - since }, (_, i) => since + i + 1),
    )
  },
)

test('restart preserves scores, picks and accounts', async () => {
  const url = await cluster.fresh()
  const db = new Store(url)
  await db.migrate()
  const user = await register(db, fan)
  await db.append(4)
  await db.predict(user.id, { innings: 1, over: 2, bucket: '0-5' })
  await db.close()
  const reopen = new Store(url)
  try {
    assert.equal((await reopen.append(2))!.score.runs, 6)
    assert.equal((await reopen.picks(user.id))[0].bucket, '0-5')
  } finally {
    await reopen.close()
  }
})

test('two producers share the same PostgreSQL lock and only one wins a due tick', async () => {
  const url = await cluster.fresh()
  const a = new Store(url),
    b = new Store(url)
  try {
    await Promise.all([a.migrate(), b.migrate()])
    const writes = await Promise.all([a.append(1, 2400), b.append(2, 2400)])
    assert.equal(writes.filter(Boolean).length, 1)
    assert.equal((await b.current()).seq, 1)
  } finally {
    await Promise.all([a.close(), b.close()])
  }
})

test(
  'slow commentary never delays a delivery; a later patch updates only its own row',
  { timeout: 30000 },
  async (t) => {
    let release!: (line: string) => void
    const delayed = new Promise<string>((resolve) => {
      release = resolve
    })
    const { db, request, socket, tick, close } = await fixture(async (_instruction, _data, task) => {
      if (task === 'moderation') return 'BLOCK'
      if (task === 'commentary') return delayed
    })
    t.after(async () => {
      release('2,0')
      await close()
    })
    const ws = socket(1)
    await once(ws, 'open')
    const first = once(ws, 'message', { signal: AbortSignal.timeout(1500) })
    await tick(6)
    const ball = JSON.parse((await first)[0].toString())
    assert.equal(ball.type, 'ball')
    assert.equal(ball.seq, 2)
    assert.equal(ball.source, 'local')
    const patch = new Promise<void>((resolve) =>
      ws.on('message', (raw) => {
        const event = JSON.parse(raw.toString())
        if (event.type === 'commentary' && event.seq === 2) resolve()
      }),
    )
    release('2,0')
    await patch
    assert.equal((await db.current()).source, 'ai')
    assert.match((await db.current()).commentary, /six/i)
    const { token } = (await request('auth/signup', fan)).data
    const blocked = await request(room + 'chat', { text: 'Message requiring a model decision' }, token)
    assert.equal(blocked.status, 422)
    assert.deepEqual(await db.chats(), [])
  },
)

test('constrained AI accepts only supported facts, indices and moderation verdicts', async () => {
  const b = delivery(undefined, 6)
  const bad = async () => 'They scored 999!'
  assert.equal(await commentary(b, bad), undefined)
  assert.match((await commentary(b, async () => '2,0'))!, /six/i)
  assert.match((await ask('Who is the top scorer?', [b], bad)).answer, /6 runs/)
  assert.match((await ask('Who will win tomorrow?', [b], async () => 'score')).answer, /can’t/)
  assert.match((await ask('How many runs are needed?', [b], local)).answer, /can’t/)
  assert.equal((await ask('name the leading batter', [b], async () => 'top')).source, 'ai')
  assert.equal((await summarize([b], async () => '0,2')).highlights.length, 3)
  assert.equal((await summarize([b], async () => '1,1')).source, 'local')
  await assert.rejects(
    moderate('abusive phrase', async () => 'BLOCK'),
    { status: 422 },
  )
})
