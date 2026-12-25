import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { postgres } from '../scripts/postgres.ts'
import { createApp } from '../server/app.ts'

test('a signed-in fan sees the settled pick and only events from the gap', async ({ page, context }) => {
  test.setTimeout(100000)
  const pg = await postgres()
  const app = await createApp({ url: pg.url, simulate: false, model: async () => undefined })
  try {
    for (let seq = 2; seq <= 55; seq++) await app.db.append()
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const addr = app.server.address()
    if (!addr || typeof addr === 'string') throw Error('Missing test address')
    const origin = 'http://127.0.0.1:' + addr.port
    const signup = await page.request.post(origin + '/api/auth/signup', {
      data: { name: 'Ira', email: 'ira@example.test', password: 'a-test-only-password' },
    })
    expect(signup.ok()).toBe(true)
    const session = await signup.json()
    const pick = await page.request.post(origin + '/api/matches/demo/predictions', {
      headers: { Authorization: 'Bearer ' + session.token },
      data: { innings: 1, over: 10, bucket: '6-10' },
    })
    expect(pick.ok()).toBe(true)
    await page.addInitScript((s) => localStorage.setItem('session', JSON.stringify(s)), session)
    await page.goto(origin)
    await expect(page.locator('.live')).toHaveText('Live')
    await context.setOffline(true)
    await expect(page.locator('.live')).toHaveText('Offline')
    for (let i = 0; i < 16; i++) await app.tick()
    // Simulate a slow settlement outlasting the two automatic refreshes.
    const endpoint = '**/api/matches/demo/predictions'
    await page.route(endpoint, (route) =>
      route.fulfill({
        json: { predictions: [{ game: 1, innings: 1, over: 10, bucket: '6-10', points: null }] },
      }),
    )
    await context.setOffline(false)
    const recap = page.getByRole('region', { name: 'What did I miss?' })
    await expect(recap).toBeVisible({ timeout: 12000 })
    for (const stat of [
      'PAK 48/2',
      '8.4 ov',
      'PAK 76/2',
      '11.2 ov',
      '16 deliveries',
      '+28 runs',
      '1 four',
      '2 sixes',
      '0 wickets',
      'Iftikhar Ahmed reached 25 runs',
    ])
      await expect(recap).toContainText(stat)
    await expect(recap.locator('.catchPick')).toContainText('PAK over 10 · You picked 6–10 · 10 runs')
    await expect(recap.locator('.catchPick b')).toHaveText('Pending')
    const refresh = recap.getByRole('button', { name: 'Refresh pending results' })
    await expect(refresh).toBeVisible({ timeout: 10000 })
    await page.unroute(endpoint)
    await refresh.click()
    await expect(recap.locator('.catchPick b')).toHaveText('+10 pts')
    await expect(refresh).toHaveCount(0)
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 })
      expect(await recap.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await recap.getByRole('button', { name: 'View missed commentary' }).click()
    const ids = await page
      .locator('.catchList li')
      .evaluateAll((rows) => rows.map((el) => Number(el.dataset.seq)))
    expect(ids).toEqual(Array.from({ length: 16 }, (_, i) => i + 56))
    await page.keyboard.press('Escape')
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('expired', {
          detail: JSON.parse(localStorage.getItem('session')!).token,
        }),
      ),
    )
    await expect(recap.locator('.catchPick')).toHaveCount(0)
    await expect(recap).toContainText('16 deliveries')

    // A reconnect while typing with a phone keyboard open must not move the
    // composer offscreen. Keep the recovered card available after blur.
    await recap.getByRole('button', { name: 'Dismiss recap' }).click()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('link', { name: 'Chat', exact: true }).click()
    const chat = page.getByLabel('Chat message')
    await chat.fill('Draft during reconnect')
    await page.setViewportSize({ width: 390, height: 430 })
    await context.setOffline(true)
    await expect(chat).toHaveAttribute('readonly', '')
    await app.tick()
    await context.setOffline(false)
    await expect(chat).toBeEditable({ timeout: 12000 })
    await expect(page.locator('.catchUp')).toBeAttached()
    await expect(page.locator('.catchUp')).toBeHidden()
    await expect(chat).toBeFocused()
    await expect(chat).toHaveValue('Draft during reconnect')
    await expect(page.locator('#chat form')).toBeInViewport({ ratio: 1 })
    await chat.blur()
    await expect(recap).toBeVisible()
    await expect(recap).toContainText('1 delivery')
  } finally {
    await context.close()
    await app.close()
    await pg.stop()
  }
})

test('reconnect recap follows replay order and stays separate from the live score', async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(120000)
  const pg = await postgres()
  const app = await createApp({ url: pg.url, simulate: false, model: async () => undefined })
  try {
    for (let i = 1; i < 242; i++) await app.db.append()
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const addr = app.server.address()
    if (!addr || typeof addr === 'string') throw Error('Missing test address')
    const sockets: number[] = []
    page.on('websocket', (ws) => sockets.push(Number(new URL(ws.url()).searchParams.get('since'))))
    const errors: Error[] = []
    page.on('pageerror', (err) => errors.push(err))
    await page.setViewportSize({ width: 390, height: 844 })
    const origin = 'http://127.0.0.1:' + addr.port
    await page.goto(origin)
    const live = page.locator('.live')
    const score = page.locator('.activeTeam strong')
    const recap = page.getByRole('region', { name: 'What did I miss?' })
    const details = page.getByRole('dialog', { name: 'Missed commentary' })
    const view = recap.getByRole('button', { name: 'View missed commentary' })
    const checkFinalOver = async () => {
      for (const stat of [
        '8 deliveries',
        '+15 runs',
        '2 wickets',
        '1 six',
        '0 fours',
        '144/4',
        '159/6',
        '19.0 ov',
        '19.5 ov',
      ])
        await expect(recap).toContainText(stat)
    }
    const offline = async () => {
      await context.setOffline(true)
      await expect(live).toHaveText('Offline')
    }
    const online = async () => {
      await context.setOffline(false)
      await expect(live).toHaveText('Live', { timeout: 12000 })
    }
    await expect(live).toHaveText('Live')
    await expect(recap).toHaveCount(0)
    await offline()
    await online()
    await expect(recap).toHaveCount(0)
    await expect(score).toHaveText('144/4')

    await offline()
    for (let i = 0; i < 8; i++) await app.tick()
    await online()
    await checkFinalOver()
    await expect(recap).toContainText('Virat Kohli reached 75 runs')
    await expect(recap).not.toContainText('Dinesh Karthik stumped')
    await expect(recap).not.toContainText('Hardik Pandya caught')
    await expect(score).toHaveText('159/6')
    await expect(page.locator('.wicketToast')).toHaveCount(0)
    expect(sockets).toEqual([242, 242, 242])
    await view.focus()
    await page.keyboard.press('Enter')
    await expect(details).toContainText('India need 1 run from 1 ball')
    const rows = details.getByRole('listitem')
    await expect(rows).toHaveCount(8)
    expect(await rows.evaluateAll((els) => els.map((el) => Number(el.dataset.seq)))).toEqual([
      243, 244, 245, 246, 247, 248, 249, 250,
    ])
    await expect(details.getByRole('img', { name: 'Six off a no-ball' })).toBeVisible()
    await expect(details).toContainText('Hardik Pandya caught')
    await expect(details).toContainText('Dinesh Karthik stumped')
    await expect(details).toContainText('Six off a no-ball!')
    // A second fan misses the win and the first ball of the next match.
    const other = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await other.goto(origin)
    await expect(other.locator('.live')).toHaveText('Live')
    await other.context().setOffline(true)
    await expect(other.locator('.live')).toHaveText('Offline')
    await app.tick()
    await expect(score).toHaveText('160/6')
    await expect(rows).toHaveCount(8)
    await expect(details).toContainText('IND 159/6')
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 })
      expect(await details.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await page.keyboard.press('Escape')
    await expect(view).toBeFocused()
    await checkFinalOver()
    await recap.getByRole('button', { name: 'Dismiss recap' }).click()
    await expect(recap).toHaveCount(0)
    await app.tick()
    await expect(score).toHaveText('0/0')
    await expect(recap).toHaveCount(0)
    await other.context().setOffline(false)
    await expect(other.locator('.live')).toHaveText('Live', { timeout: 12000 })
    await expect(other.locator('.catchUp')).toContainText('Previous replay · India won by 4 wickets')
    await other.getByRole('button', { name: 'View missed commentary' }).click()
    await expect(other.locator('.catchList h3')).toHaveText([
      'India · 2nd innings',
      'New replay · Pakistan · 1st innings',
    ])
    await expect(other.locator('.catchRow > b')).toHaveText(['160/6', '0/0'])
    await other.close()

    await offline()
    await app.tick('Wd')
    await online()
    for (const stat of ['1 delivery', '+1 run', '0 wickets']) await expect(recap).toContainText(stat)
    await view.click()
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toHaveAttribute('data-seq', '253')
    await details.getByRole('button', { name: 'Close' }).click()
    await page.reload()
    await expect(live).toHaveText('Live')
    await expect(recap).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await context.close()
    await app.close()
    await pg.stop()
  }
})
