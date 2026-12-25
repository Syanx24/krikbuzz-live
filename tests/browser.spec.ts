import { postgres } from '../scripts/postgres.ts'
import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { createApp } from '../server/app.ts'
import { users } from '../server/schema.ts'
import { nextOver } from '../shared/cricket.ts'

test('a fan signs in, predicts, chats and asks, then reloads offline', async ({ page, context }) => {
  test.setTimeout(150000)
  const pg = await postgres()
  const service = await createApp({ url: pg.url, simulate: false, model: async () => undefined })
  try {
    for (let i = 0; i < 42; i++) await service.tick(1)
    // Test-only participants use the same prediction settlement as the browser fan.
    // All earn adjacent points, so their last two names straddle the top-ten cutoff.
    const fans = await service.db.db
      .insert(users)
      .values(
        Array.from({ length: 10 }, (_, i) => ({
          name: 'Test player ' + (i + 1),
          email: 'fixture' + i + '@example.test',
          role: 'fan' as const,
          hash: 'disabled',
        })),
      )
      .returning({ id: users.id })
    fans.sort((a, b) => a.id - b.id)
    const target = nextOver(await service.db.current())
    for (const fan of fans) await service.db.predict(fan.id, { ...target, bucket: '11+' })
    await service.db.insertChat(fans[8].id, 'Just inside the top ten', Date.now())
    await service.db.insertChat(fans[9].id, 'Just outside the top ten', Date.now())
    service.server.listen(0, '127.0.0.1')
    await once(service.server, 'listening')
    const addr = service.server.address()
    if (!addr || typeof addr === 'string') throw Error('Missing HTTP address')
    const origin = 'http://127.0.0.1:' + addr.port
    const errors: Error[] = []
    page.on('pageerror', (e) => errors.push(e))
    // Simulate a returning PWA with the previous shell and an unrelated cache.
    await page.goto(origin + '/api/health')
    await page.evaluate(async () => {
      for (const key of ['krikbuzz-shell-v2', 'krikbuzz-shell-v3', 'krikbuzz-shell-v4']) {
        const old = await caches.open(key)
        await old.put('/', new Response('stale shell'))
      }
      await caches.open('independent-cache')
    })
    await page.goto(origin)
    await expect(page.locator('.live')).toHaveText('Live')
    const nav = page.getByRole('navigation', { name: 'Main' })
    const sections = page.getByRole('group', { name: 'Match sections' })
    await expect(sections.getByRole('button', { name: 'Live', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByRole('button', { name: 'Lock prediction' })).not.toBeVisible()
    await expect(page.locator('.pulseRail').getByRole('log')).toContainText('Just inside the top ten')
    for (const width of [1440, 850, 390, 320, 412]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(page.getByRole('log')).toHaveCount(width > 740 ? 1 : 0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.getByText('New here? Create account').click()
    await page.getByLabel('Username').fill('Test fan')
    await page.getByLabel('Email').fill('browser@example.test')
    await page.getByLabel('Password').fill('only-for-this-test')
    const [signup] = await Promise.all([
      page.waitForResponse('**/api/auth/signup'),
      page.getByRole('button', { name: 'Create account' }).click(),
    ])
    expect(signup.ok()).toBe(true)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.signin')).toHaveText('Test fan')
    const predictions = sections.getByRole('button', { name: 'Predictions', exact: true })
    await predictions.evaluate((el) => el.scrollIntoView({ block: 'nearest', inline: 'center' }))
    await predictions.click()
    await page.getByRole('button', { name: '6–10' }).click()
    await page.getByRole('button', { name: 'Lock prediction' }).click()
    await expect(page.getByRole('button', { name: 'Prediction locked' })).toBeDisabled()
    const over = (await service.db.current()).over + 1
    while ((await service.db.current()).over < over || !(await service.db.current()).endOver)
      await service.tick(1)
    await nav.getByRole('button', { name: 'Leaderboard' }).click()
    await expect(page.getByRole('dialog')).toContainText('Test fan (you)')
    const board = page.getByRole('dialog').locator('tbody')
    await expect(board.locator('tr')).toHaveCount(11)
    await expect(board.locator('tr.you td:last-child')).toHaveText('10')
    await expect(board.locator('tr').last().locator('td:last-child')).toHaveText('3')
    await page.keyboard.press('Escape')
    await nav.getByRole('link', { name: 'Chat' }).click()
    await expect(sections).toBeHidden()
    const room = page.getByRole('log')
    const inside = room.locator('.message').filter({ hasText: 'Just inside the top ten' })
    const outside = room.locator('.message').filter({ hasText: 'Just outside the top ten' })
    await expect(inside.locator('.chatRank')).toHaveText('Rank #10')
    await expect(outside).toBeVisible()
    await expect(outside.locator('.chatRank')).toHaveCount(0)
    await expect(inside.getByRole('button', { name: 'Delete message' })).toHaveCount(0)
    await page.getByLabel('Chat message').fill('What an over!')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(room).toContainText('What an over!')
    const mine = room.locator('.message').filter({ hasText: 'What an over!' })
    await expect(mine.locator('.chatRank')).toHaveText('Rank #1')
    const color = await mine.locator('.avatar').evaluate((el) => getComputedStyle(el).backgroundColor)
    await page.getByLabel('Chat message').fill('Keep it up!')
    await page.getByRole('button', { name: 'Send message' }).click()
    const next = room.locator('.message').filter({ hasText: 'Keep it up!' })
    await expect(next.locator('.avatar')).toHaveCSS('background-color', color)
    await next.getByRole('button', { name: 'Delete message' }).click()
    await next.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(room).toContainText('This user deleted this message.')
    await expect(room).not.toContainText('Keep it up!')
    await nav.getByRole('button', { name: 'Ask the match', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Ask the match', exact: true })).toBeVisible()
    await page.getByText('Who is the top scorer?').click()
    await expect(page.getByRole('region', { name: 'Ask the match conversation' })).toBeVisible()
    await expect(page.getByRole('dialog').getByRole('status')).toContainText(/runs/i)
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(nav.getByRole('button', { name: 'Ask the match' })).toBeFocused()
    await nav.getByRole('link', { name: 'Match centre' }).click()
    await sections.getByRole('button', { name: 'Scorecard' }).click()
    await expect(page.getByRole('columnheader', { name: 'Batting' })).toBeVisible()
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const names = await caches.keys()
          const worker = navigator.serviceWorker.controller
          if (!names.includes('krikbuzz-shell-v5')) return false
          const paths = (await (await caches.open('krikbuzz-shell-v5')).keys()).map(
            (r) => new URL(r.url).pathname,
          )
          return (
            Boolean(worker) &&
            !names.includes('krikbuzz-shell-v2') &&
            !names.includes('krikbuzz-shell-v3') &&
            !names.includes('krikbuzz-shell-v4') &&
            names.includes('independent-cache') &&
            ['/', '/drive.svg', '/ball.svg', '/manifest.webmanifest'].every((p) => paths.includes(p)) &&
            ['.woff2', '.js', '.css'].every((ext) => paths.some((p) => p.endsWith(ext))) &&
            !paths.some((p) => p.startsWith('/api/'))
          )
        }),
      )
      .toBe(true)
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
      await expect
        .poll(() => page.locator('.batter').evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBeGreaterThan(0)
      await expect
        .poll(() =>
          page.evaluate(async () => {
            await document.fonts.ready
            return Array.from(document.fonts).some((f) => f.family === 'Outfit' && f.status === 'loaded')
          }),
        )
        .toBe(true)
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
      const recap = page.getByRole('region', { name: 'What did I miss?' })
      for (const stat of ['3 deliveries', '+5 runs', '1 four', '0 sixes', '0 wickets'])
        await expect(recap).toContainText(stat)
      if (reload) await expect(recap).toContainText('Back online')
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
