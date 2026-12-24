import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { postgres } from '../scripts/postgres.ts'
import { createApp } from '../server/app.ts'

test('wickets alert once during live play and stay quiet on replay or when muted', async ({
  page,
  context,
}) => {
  test.setTimeout(100000)
  const pg = await postgres()
  const app = await createApp({ url: pg.url, simulate: false, model: async () => undefined })
  try {
    await app.tick('W')
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const addr = app.server.address()
    if (!addr || typeof addr === 'string') throw Error('Missing test port')
    const origin = 'http://127.0.0.1:' + addr.port
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto(origin)
    await page.bringToFront()
    const banner = page.locator('.wicketToast')
    const live = page.locator('.live')
    await expect(live).toHaveText('Live')
    await expect(banner).toHaveCount(0)
    await app.tick(1)
    await expect(banner).toHaveCount(0)
    for (let i = 0; i < 2; i++) {
      const ball = (await app.tick('W'))!
      await expect(banner).toHaveAttribute('data-seq', String(ball.seq))
      await expect(banner).toContainText(ball.batter + ' is out')
      await expect(banner).toContainText(ball.score.runs + '/' + ball.score.wickets)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
    await page.getByRole('button', { name: 'Dismiss wicket alert' }).click()
    await expect(banner).toHaveCount(0)
    await context.setOffline(true)
    await expect(live).toHaveText('Offline')
    const missed = (await app.tick('W'))!
    await context.setOffline(false)
    await expect(live).toHaveText('Live', { timeout: 12000 })
    await expect(page.locator('.activeTeam strong')).toHaveText(
      missed.score.runs + '/' + missed.score.wickets,
    )
    await expect(banner).toHaveCount(0)
    await page.getByRole('button', { name: 'Wicket alerts' }).click()
    const toggle = page.getByRole('checkbox', { name: 'Show a banner during live play' })
    await expect(toggle).toBeChecked()
    await toggle.uncheck()
    await page.keyboard.press('Escape')
    const muted = (await app.tick('W'))!
    await expect(page.locator('.activeTeam strong')).toHaveText(
      muted.score.runs + '/' + muted.score.wickets,
    )
    await expect(banner).toHaveCount(0)
    await page.reload()
    await expect(live).toHaveText('Live')
    await page.getByRole('button', { name: 'Wicket alerts' }).click()
    await expect(toggle).not.toBeChecked()
    await toggle.check()
    await page.keyboard.press('Escape')
    await app.tick('W')
    await expect(banner).toBeVisible()
  } finally {
    await context.close()
    await app.close()
    await pg.stop()
  }
})
