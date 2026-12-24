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
    for (let i = 0; i < 8; i++) await app.tick()
    await expect(outlook).toHaveText('India need 1 run from 1 ball')
    await app.tick()
    await expect(outlook).toHaveText('India won by 4 wickets on the final ball')
    await expect(page.locator('.activeTeam strong')).toHaveText('160/6')
    await expect(page.locator('.tokens .token')).toHaveCount(9)
    await expect(page.locator('.deliveries li').first()).toContainText('Ashwin')
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await page.getByRole('button', { name: 'Scorecard' }).click()
    const kohli = page.getByRole('row').filter({ hasText: 'Virat Kohli' })
    await expect(kohli.locator('td').nth(1)).toHaveText('82')
    await expect(kohli.locator('td').nth(2)).toHaveText('53')
    await app.tick()
    await expect(outlook).toContainText('Pakistan batting first')
    await expect(page.locator('.activeTeam strong')).toHaveText('0/0')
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
