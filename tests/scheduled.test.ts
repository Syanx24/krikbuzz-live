import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { postgres } from '../scripts/postgres.ts'
import { createApp } from '../server/app.ts'
import { balls } from '../server/schema.ts'
import { buckets, points, type Ball, type Entry, type Session } from '../shared/cricket.ts'

test(
  'scheduled replay hides future balls and locks and scores picks on the actual over boundaries',
  { timeout: 75000 },
  async (t) => {
    const pg = await postgres()
    const app = await createApp({ url: pg.url, model: async () => undefined }).catch(async (error) => {
      await pg.stop()
      throw error
    })
    const { db, server } = app
    let socket: WebSocket | undefined
    t.after(async () => {
      socket?.terminate()
      await app.close().finally(pg.stop)
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    assert(address && typeof address === 'object')
    const host = '127.0.0.1:' + address.port
    const room = 'matches/demo/'
    async function request(path: string, body?: object, token?: string, expected = body ? 201 : 200) {
      const response = await fetch('http://' + host + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(token && { Authorization: 'Bearer ' + token }),
        },
        body: JSON.stringify(body),
      })
      assert.equal(response.status, expected, path)
      return response.json()
    }
    async function until(ready: () => boolean | Promise<boolean>, ms: number, label: string) {
      const deadline = Date.now() + ms
      while (!(await ready())) {
        assert(Date.now() < deadline, 'Timed out waiting for ' + label)
        await delay(25)
      }
    }

    const stream: { ball: Ball; at: number }[] = []
    const standings: { rows: Entry[]; at: number }[] = []
    socket = new WebSocket('ws://' + host + '/ws?matchId=demo&since=0')
    socket.on('message', (data) => {
      const at = Date.now()
      const event = JSON.parse(data.toString())
      if (event.type === 'ball') stream.push({ ball: event, at })
      if (event.type === 'leaderboard' && event.leaderboard.length)
        standings.push({ rows: event.leaderboard, at })
    })
    await once(socket, 'open')

    // Inspect the raw table first so the visibility assertions cannot pass on an empty queue.
    let staged: Ball[] = []
    await until(
      async () => {
        staged = (await db.db.select().from(balls).orderBy(balls.seq)).map((row) => row.payload)
        return staged.some((b) => b.timestamp > Date.now() + 500)
      },
      5000,
      'a committed future delivery',
    )
    const head = await db.current()
    assert.equal(await db.hasSchedule(), true)
    assert.equal(await db.append(), undefined, 'Compatibility writer must respect a staged tail')
    assert.equal(await db.awaitingScores(head.seq), false)
    const [matches, snapshot, replay, direct, game] = await Promise.all([
      request('matches'),
      request(room + 'snapshot'),
      request(room + 'balls?since=0'),
      db.since(0, 10000),
      db.game(head.game),
    ])
    const now = Date.now()
    const future = staged.find((b) => b.timestamp > now)
    assert(future, 'The checks must run while at least one committed ball is still hidden')
    assert(head.timestamp <= now && matches.matches[0].seq >= head.seq)
    assert(matches.matches[0].seq < future.seq)
    assert.deepEqual(matches.matches[0].nextOver, { game: 1, innings: 1, over: 2 })
    for (const rows of [snapshot.balls, replay.balls, direct, game] as Ball[][]) {
      assert(rows.length >= head.seq && rows.length < future.seq)
      assert(rows.every((b, i) => b.seq === i + 1 && b.timestamp <= now))
    }

    const fans: Session[] = await Promise.all(
      ['Asha', 'Ravi', 'Sana', 'Dev'].map((name) =>
        request('auth/signup', { name, email: name + '@example.test', password: 'test-only-fan' }),
      ),
    )
    const pick = { innings: 1, over: 2 }
    for (const [i, bucket] of buckets.entries()) {
      const saved = await request(room + 'predictions', { ...pick, bucket }, fans[i].token)
      assert.equal(saved.points, null)
    }
    const second = () => stream.filter(({ ball }) => ball.over === 2)
    await until(() => second().length > 0, 25000, 'the first ball of over two')
    // A fourth fan has no previous pick, so a 409 here can only be the over lock.
    await request(room + 'predictions', { ...pick, bucket: buckets[0] }, fans[3].token, 409)
    await until(() => second().some(({ ball }) => ball.ball === 5), 16000, 'the fifth ball')
    for (const fan of fans.slice(0, 3)) assert.equal((await db.picks(fan.user.id))[0].points, null)
    assert.deepEqual((await request(room + 'leaderboard')).leaderboard, [])
    assert.equal(standings.length, 0)

    await until(() => second().some(({ ball }) => ball.endOver), 5000, 'the end of over two')
    const end = second().find(({ ball }) => ball.endOver)!.ball
    await until(() => standings.length > 0, 4000, 'live settlement')
    assert(standings[0].at >= end.timestamp)
    for (const [i, { ball, at }] of stream.entries()) {
      assert.equal(ball.seq, i + 1)
      assert(at >= ball.timestamp, 'Early WebSocket delivery ' + ball.seq)
      if (staged[i]) assert.equal(ball.timestamp, staged[i].timestamp)
    }
    const expected = buckets.map((bucket) => points(bucket, end.overRuns))
    const ranked = end.overRuns >= 6 && end.overRuns <= 10 ? [10, 3, 3] : [10, 3, 0]
    const published: Entry[] = (await request(room + 'leaderboard')).leaderboard
    assert.equal(await db.awaitingScores(end.seq), false)
    for (const board of [standings[0].rows, published]) {
      assert.equal(board.length, 3)
      assert.deepEqual(
        board.map((entry) => entry.points),
        ranked,
      )
      for (const [i, value] of expected.entries()) {
        const row = board.find((entry) => entry.id === fans[i].user.id)
        assert(row)
        assert.equal(row.points, value)
        assert.equal(row.played, 1)
      }
    }
  },
)
