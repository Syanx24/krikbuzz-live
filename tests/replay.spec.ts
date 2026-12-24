import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { postgres } from '../scripts/postgres.ts'
import { createApp } from '../server/app.ts'

test('Melbourne final over, winning single and next loop stay on the same live page', async ({
  page,
  context,
}) => {
  test.setTimeout(120000)
  const pg = await postgres()
  const app = await createApp({ url: pg.url, simulate: false, model: async () => undefined })
  try {
    for (let i = 1; i < 242; i++) await app.db.append()
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const addr = app.server.address()
    if (!addr || typeof addr === 'string') throw Error('Missing HTTP address')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('http://127.0.0.1:' + addr.port)
    await expect(page.locator('.live')).toHaveText('Live')
    const outlook = page.locator('.outlook')
    await expect(outlook).toHaveText('India need 16 runs from 6 balls')
    await expect(page.locator('.opponent')).toContainText('159/8')
    await expect(page.locator('.tokens .token-6').first()).toHaveCSS(
      'background-color',
      'rgb(255, 139, 36)',
    )
    const height = () => page.locator('.scoreboard').evaluate((el) => el.clientHeight)
    const initialHeight = await height()
    for (let i = 0; i < 8; i++) {
      await app.tick()
      await expect(page.locator('.tokens .token:not(.token-empty)')).toHaveCount(i + 1)
      if (i === 0) await expect(page.locator('.players .isOut')).toContainText('Out')
      expect(await height()).toBe(initialHeight)
    }
    await expect(outlook).toHaveText('India need 1 run from 1 ball')
    await app.tick()
    await expect(outlook).toHaveText('India won by 4 wickets on the final ball')
    expect(await height()).toBe(initialHeight)
    await expect(page.locator('.activeTeam strong')).toHaveText('160/6')
    for (const [kind, color] of Object.entries({
      W: 'rgb(200, 32, 49)',
      Wd: 'rgb(255, 255, 255)',
      Nb6: 'rgb(240, 191, 76)',
      '3B': 'rgb(255, 255, 255)',
    })) {
      await expect(page.locator('.tokens .token-' + kind).first()).toHaveCSS('background-color', color)
    }
    await expect(page.locator('.tokens .token')).toHaveCount(9)
    await expect(page.locator('.deliveries li').first()).toContainText('Ashwin')
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      const lastToken = page.locator('.tokens .token').last()
      await expect(lastToken).toHaveText('1')
      expect(
        await lastToken.evaluate((el) => {
          const rect = el.getBoundingClientRect()
          const bounds = el.closest('.scoreboard')!.getBoundingClientRect()
          const rates = document.querySelector('.rates')!.getBoundingClientRect()
          return (
            rect.right <= bounds.right &&
            rect.bottom <= bounds.bottom &&
            (rect.right <= rates.left || rect.bottom <= rates.top)
          )
        }),
      ).toBe(true)
    }
    await expect(page.locator('.rates')).toContainText('+0.05')
    const section = (name: string) =>
      page.locator('.matchTabs').getByRole('button', { name, exact: true }).click()
    await section('Graphs')
    const chart = (name: string) =>
      page.locator('.graphs').getByRole('button', { name, exact: true }).click()
    const value = page.locator('.axisRead')
    await expect(value).toContainText('IND 160/6')
    await chart('Run rate')
    await expect(value).toContainText('IND 8.00')
    await chart('Overs')
    await chart('IND')
    await expect(page.locator('.plot rect')).toHaveCount(20)
    await expect(value).toContainText('Over 20')
    await expect(value).toContainText('IND 16 runs')
    await chart('Win probability')
    await chart('Line')
    await expect(value).toContainText('IND 100%')
    await chart('Partnerships')
    await expect(page.locator('.stands')).toContainText('113 (78)')
    await chart('Wagon wheel')
    await expect(page.locator('.ray')).toHaveCount(15)
    await chart('PAK')
    await expect(page.locator('.ray')).toHaveCount(18)
    await chart('6s')
    await expect(page.locator('.ray')).toHaveCount(6)
    await section('Highlights')
    await expect(page.locator('.analysis section').first().locator('li')).toHaveCount(3)
    await expect(page.locator('.analysis section').first()).toContainText('India won by 4 wickets')
    await page.setViewportSize({ width: 320, height: 740 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    await page.getByRole('button', { name: 'Scorecard' }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    const kohli = page.getByRole('row').filter({ hasText: 'Virat Kohli' })
    await expect(kohli.locator('td').nth(1)).toHaveText('82')
    await expect(kohli.locator('td').nth(2)).toHaveText('53')
    await app.tick()
    await expect(outlook).toContainText('Pakistan batting first')
    await expect(page.locator('.activeTeam strong')).toHaveText('0/0')
    await expect(page.locator('.batter')).toHaveAttribute('src', '/drive.svg#pak')
    await expect(page.locator('.cardTable')).toContainText('Mohammad Rizwan')

    // A fan who left the scores level must see the win before the new game.
    const replay = await page.evaluate(async () => {
      const socket = new WebSocket('/ws?matchId=demo&since=250')
      const received: number[][] = []
      return new Promise<number[][]>((resolve, reject) => {
        socket.onmessage = ({ data }) => {
          const b = JSON.parse(data)
          if (b.type !== 'ball') return
          received.push([b.seq, b.game, b.innings, b.score.runs, b.score.wickets])
          if (received.length === 2) {
            resolve(received)
            socket.close()
          }
        }
        socket.onclose = () => reject(Error('Incomplete replay across the match boundary'))
      })
    })
    expect(replay).toEqual([
      [251, 1, 2, 160, 6],
      [252, 2, 1, 0, 0],
    ])
  } finally {
    await context.close()
    await app.close()
    await pg.stop()
  }
})
