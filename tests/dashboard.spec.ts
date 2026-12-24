import { once } from 'node:events'
import { test, expect } from '@playwright/test'
import { postgres } from '../scripts/postgres.ts'
import { createApp } from '../server/app.ts'

test('a responsive dashboard keeps one feed, focus, drafts and real standings across resizes', async ({
  page,
  context,
}) => {
  test.setTimeout(150000)
  const pg = await postgres()
  const app = await createApp({ url: pg.url, simulate: false, model: async () => undefined })
  try {
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const address = app.server.address()
    if (!address || typeof address === 'string') throw new Error('No address')
    const origin = 'http://127.0.0.1:' + address.port
    const name = 'AbcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN'
    const email = 'user@example.test'
    const password = 'only-for-this-test'
    let sockets = 0
    let idleChecks = 0
    page.on('websocket', (socket) => {
      if (new URL(socket.url()).pathname === '/ws') {
        sockets++
        socket.on('framereceived', ({ payload }) => {
          if (JSON.parse(String(payload)).type === 'heartbeat') idleChecks++
        })
      }
    })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 320, height: 740 })
    await page.goto(origin)
    await expect(page.locator('.live')).toHaveText('Live')
    const nav = page.getByRole('navigation', { name: 'Main' })
    const sections = page.getByRole('group', { name: 'Match sections' })
    const dialog = page.getByRole('dialog')
    const rankings = nav.getByRole('button', { name: 'Leaderboard' })
    await rankings.click()
    await expect(dialog).toContainText('No scores yet')
    await page.keyboard.press('Escape')
    await expect(rankings).toBeFocused()
    const signIn = page.getByRole('button', { name: 'Sign in', exact: true })
    await signIn.click()
    await page.keyboard.press('Shift+Tab')
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    await expect(dialog.getByText('New here? Create account')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()
    await dialog.getByText('New here? Create account').click()
    await dialog.getByLabel('Username').fill(name)
    await dialog.getByLabel('Email').fill(email)
    await dialog.getByLabel('Password').fill(password)
    const [signup] = await Promise.all([
      page.waitForResponse('**/api/auth/signup'),
      dialog.getByRole('button', { name: 'Create account' }).click(),
    ])
    expect(signup.ok()).toBe(true)
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.signin')).toHaveText(name)
    const predictions = sections.getByRole('button', { name: 'Predictions', exact: true })
    await predictions.evaluate((el) => el.scrollIntoView({ block: 'nearest', inline: 'center' }))
    await predictions.click()
    await expect(predictions).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: '0–5' }).click()
    await page.getByRole('button', { name: 'Lock prediction' }).click()
    await expect(page.getByRole('button', { name: 'Prediction locked' })).toBeDisabled()
    const wicket = page.getByRole('region', { name: 'When will wicket 1 fall?' })
    await wicket.getByRole('button', { name: 'Over 1', exact: true }).click()
    await wicket.getByRole('button', { name: 'Lock wicket pick' }).click()
    await expect(wicket.getByRole('button', { name: 'Locked', exact: true })).toBeDisabled()
    const batter = page.getByRole('region', { name: 'Will Mohammad Rizwan reach 25 runs?' })
    await batter.getByRole('button', { name: 'No', exact: true }).click()
    await batter.getByRole('button', { name: 'Lock milestone' }).click()
    await expect(batter.getByRole('button', { name: 'Locked', exact: true })).toBeDisabled()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    await sections.getByRole('button', { name: 'Live', exact: true }).click()
    const filter = page.getByLabel('Filter commentary')
    await filter.selectOption('Boundaries')
    await page.getByRole('button', { name: 'Pause commentary' }).click()
    await nav.getByRole('link', { name: 'Chat' }).click()
    await expect(nav.locator('[aria-current]')).toHaveText('Chat')
    const input = page.getByLabel('Chat message')
    await input.fill('A draft during an over')
    await app.tick(4)
    await expect(page.locator('.miniScore b')).toHaveText('PAK 4/0')
    await expect(sections).toBeHidden()
    await expect(page.locator('.deliveries li')).toHaveCount(0)
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
    for (const width of [320, 390, 768, 1024, 1440, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(input).toHaveValue('A draft during an over')
      await expect(input).toBeFocused()
      await expect(filter).toHaveValue('Boundaries')
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      expect(await nav.evaluate((el) => getComputedStyle(el).position === 'fixed')).toBe(width <= 740)
      for (const item of await nav.locator('a,button').all()) {
        expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      }
    }
    await page.setViewportSize({ width: 390, height: 430 })
    await input.scrollIntoViewIfNeeded()
    await expect(input).toBeInViewport({ ratio: 0.95 })
    await page.setViewportSize({ width: 390, height: 844 })
    await input.press('Enter')
    await expect(page.getByRole('log')).toContainText('A draft during an over')
    await nav.getByRole('link', { name: 'Match centre' }).click()
    await expect(page.locator('.activeTeam strong')).toHaveText('4/0')
    await expect(filter).toHaveValue('Boundaries')
    await page.getByRole('button', { name: 'Resume commentary', exact: true }).click()
    await expect(page.locator('.deliveries li')).toHaveCount(1)
    await rankings.click()
    // Rizwan falls in over one. The two challenges score five each, and
    // the scoreless second over adds the normal ten points.
    await app.tick('W')
    for (let i = 0; i < 9; i++) await app.tick(0)
    await expect(dialog.locator('tbody td:last-child')).toHaveText('20')
    await expect(dialog.locator('tr.you td:last-child b')).toHaveAttribute(
      'title',
      '10 special points included',
    )
    await expect(dialog.locator('tr.you')).toContainText(name + ' (you)')
    await page.setViewportSize({ width: 320, height: 740 })
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    await page.keyboard.press('Escape')
    await expect(rankings).toBeFocused()
    await nav.getByRole('link', { name: 'Chat' }).click()
    await expect(page.getByRole('log').locator('.chatRank')).toHaveText('Rank #1')
    await nav.getByRole('link', { name: 'Match centre' }).click()
    await page.locator('.signin').click()
    await dialog.getByRole('button', { name: 'Sign out' }).click()
    await signIn.click()
    await dialog.getByLabel('Email').fill(email)
    await dialog.getByLabel('Password').fill(password)
    const [login] = await Promise.all([
      page.waitForResponse('**/api/auth/login'),
      dialog.getByRole('button', { name: 'Sign in', exact: true }).click(),
    ])
    expect(login.ok()).toBe(true)
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.signin')).toHaveText(name)
    await page.setViewportSize({ width: 1024, height: 800 })
    const shortcut = page.getByRole('button', { name: 'Open match questions' })
    await shortcut.click()
    await dialog.getByLabel('Match question').fill('Who will win tomorrow?')
    await dialog.getByRole('button', { name: 'Ask', exact: true }).click()
    await expect(dialog.getByRole('status')).toContainText('recorded deliveries')
    await expect(dialog.getByRole('status')).toContainText('Scorecard lookup')
    await page.keyboard.press('Escape')
    await expect(shortcut).toBeFocused()
    // A quiet, deliberately paused fixture must keep the same connection.
    const previous = idleChecks
    await expect.poll(() => idleChecks, { timeout: 18000 }).toBeGreaterThan(previous + 1)
    expect(sockets).toBe(1)
  } finally {
    await context.close()
    await app.close()
    await pg.stop()
  }
})
