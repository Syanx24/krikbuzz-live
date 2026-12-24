import { test } from 'node:test'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'
import { eq } from 'drizzle-orm'
import { postgres } from '../scripts/postgres.ts'
import { createApp } from '../server/app.ts'
import { chat, predictions, quota, sessions, users } from '../server/schema.ts'
import { deletedAccount, deletedMessage } from '../shared/profile.ts'

test('private preferences, owned chat deletion, reauthentication and permanent account erasure', async (t) => {
  const pg = await postgres()
  const service = await createApp({ url: pg.url, simulate: false, model: async () => undefined })
  t.after(async () => {
    await service.close()
    await pg.stop()
  })
  service.server.listen(0, '127.0.0.1')
  await once(service.server, 'listening')
  const address = service.server.address()
  assert(address && typeof address !== 'string')
  const host = '127.0.0.1:' + address.port
  const room = '/matches/demo'
  const me = '/auth/me'
  const call = async (method: string, path: string, token?: string, body?: object) => {
    const response = await fetch('http://' + host + '/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    })
    return { status: response.status, data: response.status === 204 ? null : await response.json() }
  }
  const profile = {
    avatar: 'cap',
    team: 'India',
    country: 'Ireland',
    league: 'IPL',
    leagueTeam: 'Private pick',
    ageRange: '25–34',
  }
  const personal = { name: 'Indigo', email: 'first@example.test', password: 'only-for-tests', profile }
  assert.equal(
    (await call('POST', '/auth/signup', undefined, { ...personal, profile: { ageRange: 'invalid' } }))
      .status,
    400,
  )
  assert.equal(
    (await call('POST', '/auth/signup', undefined, { ...personal, name: 'you idiot' })).status,
    422,
  )
  const account = (await call('POST', '/auth/signup', undefined, personal)).data
  const { token, user } = account
  assert.deepEqual(user.profile, profile)
  assert.equal(user.hash, undefined)
  const other = (
    await call('POST', '/auth/signup', undefined, {
      ...personal,
      email: 'second@example.test',
      name: 'Second',
      profile: undefined,
    })
  ).data
  assert.deepEqual(other.user.profile, {})
  assert.equal((await call('PATCH', me, undefined, { role: 'admin' })).status, 401)
  assert.equal((await call('PATCH', me, token, { profile: { team: [] } })).status, 400)
  assert.equal((await call('PATCH', me, token, { profile: { avatar: 'unknown' } })).status, 400)
  assert.equal((await call('PATCH', me, token, { name: 'Invalid\nname' })).status, 400)
  assert.equal((await call('PATCH', me, token, { name: 'you idiot' })).status, 422)
  const ws = new WebSocket('ws://' + host + '/ws?matchId=demo&since=1')
  await once(ws, 'open')
  const nextMessage = async () =>
    JSON.parse((await once(ws, 'message', { signal: AbortSignal.timeout(10000) }))[0].toString())
  const first = nextMessage()
  const message = (await call('POST', room + '/chat', token, { text: 'What a finish!' })).data
  const event = await first
  assert.equal(event.userId, user.id)
  assert.equal(event.avatar, 'cap')
  assert.deepEqual(Object.keys(event).sort(), [
    'avatar',
    'deleted',
    'id',
    'name',
    'text',
    'timestamp',
    'type',
    'userId',
  ])
  const path = room + '/chat/' + message.id
  assert.equal((await call('DELETE', path)).status, 401)
  assert.equal((await call('DELETE', path, other.token, { userId: user.id })).status, 404)
  const tombstone = nextMessage()
  const removed = await call('DELETE', path, token)
  assert.equal(removed.status, 200)
  assert.deepEqual(await tombstone, removed.data)
  assert.deepEqual(removed.data, { ...event, deleted: true, text: deletedMessage })
  assert.equal((await call('DELETE', path, token)).status, 404)
  const secondFrame = nextMessage()
  const second = (await call('POST', room + '/chat', token, { text: 'Great shot' })).data
  assert.equal((await secondFrame).id, second.id)
  const renamed = nextMessage()
  const modified = await call('PATCH', me, token, {
    id: other.user.id,
    email: 'other@example.test',
    role: 'admin',
    name: 'MatchFan',
    profile: { ...profile, role: 'admin' },
  })
  assert.deepEqual(modified.data.user, { ...user, name: 'MatchFan' })
  assert.deepEqual(await renamed, {
    type: 'profile',
    name: 'MatchFan',
    avatar: 'cap',
    deleted: false,
    userId: user.id,
  })
  assert.deepEqual((await call('GET', me, other.token)).data.user, other.user)
  const snapshot = (await call('GET', room + '/snapshot')).data
  assert.equal(snapshot.chat.at(-1).name, 'MatchFan')
  assert.equal(snapshot.chat.at(-1).avatar, 'cap')
  assert.equal(snapshot.chat.at(-1).id, second.id)
  assert.equal(snapshot.chat[0].text, deletedMessage)
  assert.doesNotMatch(JSON.stringify(snapshot), /Private pick|Ireland|first@example|What a finish!/)
  const cached = [{ id: user.id, points: 10, played: 1, exact: 1 }]
  assert.deepEqual(await service.db.withCurrentFans(cached), [
    { ...cached[0], name: 'MatchFan', avatar: 'cap' },
  ])
  const relogin = (await call('POST', '/auth/login', undefined, personal)).data
  assert.deepEqual(relogin.user, modified.data.user)
  const updated = await call('PATCH', me, token, { profile: { ...profile, avatar: 'shades' } })
  assert.equal(updated.status, 200)
  assert.deepEqual(await service.db.withCurrentFans(cached), [
    { ...cached[0], name: 'MatchFan', avatar: 'shades' },
  ])
  const savedChat = (await call('GET', room + '/chat')).data.chat
  assert.deepEqual(
    savedChat.map((row: { avatar: string }) => row.avatar),
    ['shades', 'shades'],
  )
  assert.equal(
    (await call('POST', room + '/predictions', token, { innings: 1, over: 2, bucket: '0-5' })).status,
    201,
  )
  assert.equal(
    (await call('DELETE', me, other.token, { id: user.id, password: 'incorrect' })).status,
    403,
  )
  assert.equal((await call('DELETE', me, token, { password: 'incorrect' })).status, 403)
  assert.equal((await call('GET', me, token)).status, 200)
  assert.equal(
    (await call('DELETE', me, token, { password: personal.password, id: other.user.id })).status,
    204,
  )
  for (const key of [token, relogin.token]) assert.equal((await call('GET', me, key)).status, 401)
  assert.equal((await call('GET', me, other.token)).status, 200)
  assert.equal((await call('POST', '/auth/login', undefined, personal)).status, 401)
  const erased = (await call('GET', room + '/chat')).data.chat
  assert.deepEqual(await service.db.withCurrentFans(cached), [])
  assert.equal(erased.length, 2)
  for (const m of erased) {
    assert.equal(m.userId, null)
    assert.equal(m.avatar, null)
    assert.equal(m.deleted, true)
    assert.equal(m.name, deletedAccount)
    assert.equal(m.text, deletedMessage)
  }
  const db = service.db.db
  for (const table of [sessions, predictions, quota]) {
    assert.deepEqual(await db.select().from(table).where(eq(table.user, user.id)), [])
  }
  assert.deepEqual(await db.select().from(users).where(eq(users.id, user.id)), [])
  for (const row of await db.select().from(chat)) assert.equal(row.text, '')
  ws.close()
})
