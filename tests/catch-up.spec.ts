import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { postgres } from '../scripts/postgres.ts'
import { createApp } from '../server/app.ts'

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
    const details = page.getByRole('dialog', { name: 'Missed deliveries' })
    const view = recap.getByRole('button', { name: 'View missed deliveries' })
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
    await expect(recap).toContainText('8 deliveries · 15 runs · 2 wickets')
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
    await expect(recap).toContainText('8 deliveries · 15 runs · 2 wickets')
    await recap.getByRole('button', { name: 'Dismiss recap' }).click()
    await expect(recap).toHaveCount(0)
    await app.tick()
    await expect(score).toHaveText('0/0')
    await expect(recap).toHaveCount(0)
    await other.context().setOffline(false)
    await expect(other.locator('.live')).toHaveText('Live', { timeout: 12000 })
    await expect(other.locator('.catchUp')).toContainText('Previous replay · India won by 4 wickets')
    await other.getByRole('button', { name: 'View missed deliveries' }).click()
    await expect(other.locator('.catchList h3')).toHaveText([
      'India · 2nd innings',
      'New replay · Pakistan · 1st innings',
    ])
    await expect(other.locator('.catchRow > b')).toHaveText(['160/6', '0/0'])
    await other.close()

    await offline()
    await app.tick('Wd')
    await online()
    await expect(recap).toContainText('1 delivery · 1 run · 0 wickets')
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
