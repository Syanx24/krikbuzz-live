import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { createClient } from 'redis'
import { postgres } from '../scripts/postgres.ts'
import { createApp } from '../server/app.ts'

const redis = process.env.TEST_REDIS_URL
test(
  'independent gateways relay accepted chat and balls, share session state and cache standings',
  { skip: !redis, timeout: 90000 },
  async (t) => {
    process.env.REDIS_PREFIX = 'test-' + randomUUID()
    const pg = await postgres()
    const options = { url: pg.url, redis, model: async () => undefined, simulate: false }
    const a = await createApp(options)
    const b = await createApp(options)
    const client = createClient({ url: redis })
    await client.connect()
    t.after(async () => {
      client.destroy()
      await Promise.all([a.close(), b.close()])
      await pg.stop()
    })
    const hosts = await Promise.all(
      [a, b].map(async (app) => {
        app.server.listen(0, '127.0.0.1')
        await once(app.server, 'listening')
        const addr = app.server.address()
        assert(addr && typeof addr === 'object')
        return '127.0.0.1:' + addr.port
      }),
    )
    const ws = new WebSocket('ws://' + hosts[1] + '/ws?matchId=demo&since=1')
    await once(ws, 'open')
    const post = async (path: string, data: object, token?: string) => {
      const response = await fetch('http://' + hosts[0] + '/api/' + path, {
        method: 'POST',
        body: JSON.stringify(data),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      })
      assert(response.ok)
      return response.json()
    }
    const { token } = await post('auth/signup', {
      name: 'Fan',
      email: 'fan@example.test',
      password: 'test-chat-only',
    })
    const chat = once(ws, 'message')
    await post('matches/demo/chat', { text: 'Across two gateways' }, token)
    assert.equal(JSON.parse((await chat)[0].toString()).text, 'Across two gateways')
    const next = once(ws, 'message')
    await a.tick(4)
    assert.equal(JSON.parse((await next)[0].toString()).seq, 2)
    const response = await fetch('http://' + hosts[1] + '/api/auth/me', {
      headers: { Authorization: 'Bearer ' + token },
    })
    assert(response.ok)
    const board = await fetch('http://' + hosts[1] + '/api/matches/demo/leaderboard')
    assert(board.ok)
    assert.equal(await client.get(process.env.REDIS_PREFIX + ':demo:board:m4:2'), '[]')
  },
)
