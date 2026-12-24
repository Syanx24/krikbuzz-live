import { postgres } from '../scripts/postgres.ts'
import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { createApp } from '../server/app.ts'

test('a fan signs in, predicts, chats and asks, then reloads offline', async ({ page, context }) => {
  test.setTimeout(100000)
  const pg = await postgres()
  const service = await createApp({ url: pg.url, simulate: false, model: async () => undefined })
  try {
    for (let i = 0; i < 42; i++) await service.tick(1)
    service.server.listen(0, '127.0.0.1')
    await once(service.server, 'listening')
    const addr = service.server.address()
    if (!addr || typeof addr === 'string') throw Error('Missing HTTP address')
    const origin = 'http://127.0.0.1:' + addr.port
    const errors: Error[] = []
    page.on('pageerror', (e) => errors.push(e))
    await page.goto(origin)
    await expect(page.locator('.live')).toHaveText('Live')
    for (const width of [1440, 850, 390, 320, 412]) {
      await page.setViewportSize({ width, height: 844 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.getByText('New here? Create account').click()
    await page.getByLabel('Display name').fill('Test fan')
    await page.getByLabel('Email').fill('browser@example.test')
    await page.getByLabel('Password').fill('only-for-this-test')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.getByRole('button', { name: '6–10' }).click()
    await page.getByRole('button', { name: 'Lock prediction' }).click()
    await expect(page.getByRole('button', { name: 'Prediction locked' })).toBeDisabled()
    const over = (await service.db.current()).over + 1
    while ((await service.db.current()).over < over || !(await service.db.current()).endOver)
      await service.tick(1)
    await page.getByRole('button', { name: 'Leaderboard' }).click()
    await expect(page.getByRole('dialog')).toContainText('Test fan (you)')
    await expect(page.getByRole('dialog').locator('tbody td:last-child')).toHaveText('10')
    await page.keyboard.press('Escape')
    await page.getByLabel('Chat message').fill('What an over!')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByRole('log')).toContainText('What an over!')
    await page.getByRole('button', { name: 'Ask the match' }).click()
    await page.getByText('Who is the top scorer?').click()
    await expect(page.getByRole('status')).toContainText(/runs/i)
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Ask the match' })).toBeFocused()
    await page.getByRole('button', { name: 'Scorecard' }).click()
    await expect(page.getByRole('columnheader', { name: 'Batting' })).toBeVisible()
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    const connections: { since: number; balls: number[] }[] = []
    page.on('websocket', (socket) => {
      const url = new URL(socket.url())
      if (url.pathname !== '/ws') return
      const connection = { since: Number(url.searchParams.get('since')), balls: [] as number[] }
      connections.push(connection)
      socket.on('framereceived', ({ payload }) => {
        const event = JSON.parse(payload.toString())
        if (event.type === 'ball') connection.balls.push(event.seq)
      })
    })
    // A refreshed snapshot alone could show the right score while skipping
    // every missed delivery. Check the actual request and frames in both paths.
    for (const reload of [false, true]) {
      const since = (await service.db.current()).seq
      await expect
        .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('scorecard')!).at(-1).seq))
        .toBe(since)
      const score = await page.locator('.activeTeam strong').innerText()
      await context.setOffline(true)
      if (reload) await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(page.locator('.activeTeam strong')).toHaveText(score)
      await expect(page.getByRole('columnheader', { name: 'Batting' })).toBeVisible()
      await expect(page.getByRole('status')).toContainText('saved scores')
      for (const runs of [4, 0, 1] as const) await service.tick(runs)
      connections.length = 0
      await context.setOffline(false)
      await expect(page.locator('.live')).toHaveText('Live', { timeout: 12000 })
      await expect
        .poll(() => connections.at(-1))
        .toEqual({
          since,
          balls: [since + 1, since + 2, since + 3],
        })
      await service.tick(2)
      await expect
        .poll(() => connections.at(-1)?.balls)
        .toEqual([since + 1, since + 2, since + 3, since + 4])
      const final = (await service.db.current()).score
      await expect(page.locator('.activeTeam strong')).toHaveText(final.runs + '/' + final.wickets)
    }
    expect(errors).toEqual([])
  } finally {
    await context.close()
    await service.close()
    await pg.stop()
  }
})
