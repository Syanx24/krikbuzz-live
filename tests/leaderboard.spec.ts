import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { postgres } from '../scripts/postgres.ts'
import { createApp } from '../server/app.ts'
import { predictions, specials, users } from '../server/schema.ts'
import { nextOver, type Bucket } from '../shared/cricket.ts'

test('live leaderboard pins only the signed-in fan and keeps official ranks through ties', async ({
  page,
}) => {
  test.setTimeout(150000)
  const pg = await postgres()
  const app = await createApp({ url: pg.url, simulate: false, model: async () => undefined })
  try {
    const fans = await app.db.db
      .insert(users)
      .values(
        Array.from({ length: 102 }, (_, i) => ({
          name: 'Fan ' + (i + 1),
          email: 'fixture' + i + '@example.test',
          role: 'fan' as const,
          hash: 'disabled',
        })),
      )
      .returning({ id: users.id })
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const address = app.server.address()
    if (!address || typeof address === 'string') throw new Error('Missing HTTP address')
    const origin = 'http://127.0.0.1:' + address.port
    const url = origin + '/api/matches/demo/leaderboard'
    expect((await page.request.get(url + '/me')).status()).toBe(401)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(origin)
    await expect(page.locator('.live')).toHaveText('Live')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByText('New here? Create account').click()
    await page.getByLabel('Username').fill('Test fan')
    await page.getByLabel('Email').fill('fan@example.test')
    await page.getByLabel('Password').fill('only-for-this-test')
    const signup = page.waitForResponse('**/api/auth/signup')
    await page.getByRole('button', { name: 'Create account' }).click()
    const { user } = await (await signup).json()
    // The viewer's obsolete five-point reward must not break an official tie
    // or lift them into the top 100 before their over predictions earn it.
    await app.db.db.insert(specials).values({
      user: user.id,
      game: 1,
      innings: 1,
      seq: 1,
      market: 'w1',
      question: { kind: 'wicket', id: 'w1', wicket: 1, over: 1 },
      choice: 2,
      result: 2,
      points: 5,
    })
    await page.getByRole('navigation').getByRole('button', { name: 'Leaderboard' }).click()
    const board = page.locator('.rankings tbody')
    const mine = board.locator('tr.you')
    async function play(bucket: Bucket, opponents: number) {
      const target = nextOver(await app.db.current())
      if (opponents)
        await app.db.db.insert(predictions).values(
          fans.slice(0, opponents).map((fan, i) => ({
            ...target,
            user: fan.id,
            bucket: (i < 6 ? '0-5' : '6-10') as Bucket,
          })),
        )
      await app.db.predict(user.id, { ...target, bucket })
      let ball = await app.db.current()
      while (ball.over < target.over || !ball.endOver) {
        await app.tick(0)
        ball = await app.db.current()
      }
    }
    async function verify(rank: number) {
      await expect(mine.locator('td').first()).toHaveText(String(rank))
      const expected = Array.from({ length: 100 }, (_, i) => i + 1).filter((i) => i !== rank)
      expected.splice(Math.min(rank - 1, 3), 0, rank)
      await expect(board.locator('td:first-child')).toHaveText(expected.map(String))
      await expect(mine).toHaveCount(1)
      if (rank > 3) await expect(mine).toHaveCSS('background-color', 'rgb(120, 184, 255)')
    }
    await play('11+', 102)
    await verify(103)
    await expect(mine.locator('td:nth-child(n+3)')).toHaveText(['1', '0', '0'])
    await expect(board.locator('tr').nth(0)).toHaveCSS('background-color', 'rgb(255, 139, 36)')
    await expect(board.locator('tr').nth(1)).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(board.locator('tr').nth(2)).toHaveCSS('background-color', 'rgb(89, 214, 140)')
    await expect(board.locator('tr').nth(4)).toHaveCSS('background-color', 'rgb(239, 238, 232)')
    await play('0-5', 3)
    await verify(7)
    const { leaderboard } = await (await page.request.get(url)).json()
    expect(leaderboard).toHaveLength(100)
    expect(leaderboard[6].id).toBe(user.id)
    await play('6-10', 0)
    await verify(4)
    await play('0-5', 0)
    await verify(1)
    await expect(mine).toHaveCSS('background-color', 'rgb(255, 139, 36)')
  } finally {
    await app.close()
    await pg.stop()
  }
})
