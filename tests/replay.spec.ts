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
    const section = async (name: string) => {
      const button = page.locator('.matchTabs').getByRole('button', { name, exact: true })
      await button.evaluate((el) =>
        el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' }),
      )
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await expect
        .poll(() =>
          button.evaluate((el) => {
            const marker = el.querySelector('.tabMarker')!.getBoundingClientRect()
            const label = document.createRange()
            // Measure only the text, excluding the underline and padded touch target.
            label.selectNodeContents(el.querySelector('.tabLabel')!.firstChild!)
            const bounds = label.getBoundingClientRect()
            return (
              Math.abs(marker.left - bounds.left) < 1 &&
              Math.abs(marker.right - bounds.right) < 1 &&
              Math.abs(marker.width - bounds.width) < 1
            )
          }),
        )
        .toBe(true)
    }
    const recaps = page.locator('.summaryGrid section')
    const award = page.getByRole('article', { name: 'Man of the Match' })
    await section('Info')
    await expect(page.locator('.infoGrid section')).toHaveCount(2)
    await expect(page.locator('.infoGrid')).not.toContainText('Reading this replay')
    for (const name of ['Scorecard', 'Predictions', 'Overs', 'Points table']) await section(name)
    await section('Highlights')
    await expect(recaps).toHaveCount(1)
    await expect(recaps.first()).toContainText('Pakistan')
    await expect(recaps.first()).toContainText('159/8')
    await expect(award).toHaveCount(0)
    await section('Live')
    const outlook = page.locator('.outlook')
    await expect(outlook).toHaveText('India need 16 runs from 6 balls')
    await expect(page.locator('.opponent')).toContainText('159/8')
    await expect(page.locator('.tokens .token-6').first()).toHaveCSS(
      'background-color',
      'rgb(255, 139, 36)',
    )
    const rates = page.locator('.rates')
    await expect(rates.locator('b')).toHaveText(['7.58', '16.00', '160'])
    await expect(rates.locator('abbr')).toHaveText(['CRR', 'RR'])
    await expect(rates).toContainText('Target')
    await expect(rates).not.toContainText('NRR')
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
    await expect(rates.locator('b')).toHaveText(['8.00', '—', '160'])
    await page.setViewportSize({ width: 390, height: 844 })
    await section('Graphs')
    const activeType = page.locator('.graphs [aria-label="Graph type"] [aria-pressed=true]')
    await expect(activeType).toHaveCSS('background-color', 'rgb(19, 94, 117)')
    const chart = (name: string) =>
      page.locator('.graphs').getByRole('button', { name, exact: true }).click()
    const value = page.locator('.axisRead')
    await expect(value).toContainText('IND 160/6')
    await expect(page.getByRole('slider')).toHaveCount(0)
    const plot = page.locator('.plot')
    await plot.press('ArrowLeft')
    await expect(value).toContainText('Over 19')
    await plot.press('Home')
    await expect(value).toContainText('Over 1')
    await plot.press('End')
    await expect(value).toContainText('Over 20')
    await chart('Run rate')
    await expect(value).toContainText('IND 8.00')
    await chart('Overs')
    await chart('IND')
    await expect(activeType).toHaveCSS('background-color', 'rgb(30, 86, 190)')
    await expect(page.locator('.plot rect')).toHaveCount(20)
    await expect(value).toContainText('Over 20')
    await expect(value).toContainText('IND 16 runs')
    await chart('Win probability')
    const areas = plot.locator('path.probabilityArea')
    const lines = plot.locator('path.probabilityLine')
    const wickets = plot.locator('circle.wicketPoint')
    await expect(areas).toHaveCount(1)
    await expect(wickets).toHaveCount(14)
    await chart('Line')
    await expect(value).toContainText('IND 100%')
    await expect(lines).toHaveCount(1)
    await plot.press('ArrowLeft')
    await chart('Both')
    await expect(value).toContainText('Over 19')
    await expect(areas).toHaveCount(0)
    await expect(lines).toHaveCount(2)
    await expect(wickets).toHaveCount(14)
    await chart('Area')
    await expect(value).toContainText('Over 19')
    await expect(areas).toHaveCount(2)
    await expect(wickets).toHaveCount(14)
    // Both fills follow the same probability boundary, then close to opposite edges.
    const [pak, ind] = await areas.evaluateAll((paths) =>
      paths.map((path) => path.getAttribute('d')!.split('V')),
    )
    expect(pak[0]).toBe(ind[0])
    expect(pak[1]).not.toBe(ind[1])
    await chart('Latest')
    await expect(value).toContainText('PAK 0%')
    await expect(value).toContainText('IND 100%')
    await chart('IND')
    await chart('Partnerships')
    await expect(page.locator('.stands')).toContainText('113 (78)')
    const pair = page.locator('.stands button').filter({ hasText: '113 (78)' })
    await pair.click()
    await expect(pair).toHaveAttribute('aria-expanded', 'true')
    await expect(pair).toContainText('Hardik Pandya')
    await expect(pair).toContainText('Virat Kohli')
    await chart('Wagon wheel')
    const rays = page.locator('.wheel .ray')
    const position = page.locator('.positionTotals strong')
    const checkShots = async (counts: Record<string, number>) => {
      for (const [kind, count] of Object.entries(counts)) {
        await chart(kind)
        await expect(rays).toHaveCount(count)
      }
    }
    await expect(rays).toHaveCount(75)
    await expect(position).toHaveText('Mid-off')
    await page
      .locator('.fieldLabel text')
      .filter({ hasText: /^Long-off$/ })
      .click()
    await expect(position).toHaveText('Long-off')
    await expect(page.locator('.positionTotals b')).toHaveText('3 runs')
    await checkShots({ '1s': 45, All: 75 })
    await expect(position).toHaveText('Mid-off')
    await checkShots({ '2s': 13, '3s': 2, Boundaries: 15 })
    await expect(page.getByRole('slider')).toHaveCount(0)
    const shot = page.locator('#shotValue p').first()
    const latestShot = await shot.innerText()
    await page.locator('.wheel svg').press('ArrowLeft')
    await expect(shot).not.toHaveText(latestShot)
    await chart('PAK')
    await expect(activeType).toHaveCSS('background-color', 'rgb(7, 116, 81)')
    await checkShots({ All: 62, '1s': 29, '2s': 11, '3s': 4, Boundaries: 18 })
    const batterFilter = page.getByLabel('Choose batter')
    const pointLabel = page.locator('.fieldLabel text').filter({ hasText: /^Point$/ })
    const originalAngles = await rays.evaluateAll((rows) => rows.map((r) => r.getAttribute('transform')))
    await batterFilter.selectOption('Shan Masood')
    await expect(pointLabel).toHaveAttribute('text-anchor', 'start')
    await expect(rays).toHaveCount(5)
    await expect(rays.nth(1)).toHaveAttribute('transform', 'rotate(90 162 162)')
    await page.locator('.wheel svg').press('Home')
    await page.locator('.wheel svg').press('ArrowRight')
    await expect(page.locator('.fieldLabel[data-active] text')).toHaveText('Point')
    await batterFilter.selectOption('Mohammad Rizwan')
    await expect(pointLabel).toHaveAttribute('text-anchor', 'end')
    await expect(rays).toHaveCount(1)
    await batterFilter.selectOption('All batters')
    expect(await rays.evaluateAll((rows) => rows.map((r) => r.getAttribute('transform')))).toEqual(
      originalAngles,
    )
    await chart('6s')
    await expect(page.locator('.ray')).toHaveCount(6)
    await section('Squads')
    const groups = page.locator('.squadGroup')
    for (const [i, size] of [22, 8, 2].entries())
      await expect(groups.nth(i).locator('.squadMember')).toHaveCount(size)
    await expect(groups.nth(1)).toContainText('Rishabh Pant')
    await expect(groups.nth(1)).toContainText('Fakhar Zaman')
    await section('News')
    await expect(page.locator('.news')).toHaveText('No news right now.')
    await section('Full commentary')
    const feed = page.locator('.deliveries')
    await expect(feed.locator('li')).toHaveCount(251)
    await expect(feed).toHaveCSS('overflow-y', 'auto')
    await feed.evaluate((el) => {
      el.scrollTop = 200
    })
    expect(await feed.evaluate((el) => el.scrollTop)).toBe(200)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    const gap = await feed.evaluate(
      (el) =>
        document.querySelector('nav')!.getBoundingClientRect().top - el.getBoundingClientRect().bottom,
    )
    expect(gap).toBeGreaterThanOrEqual(0)
    expect(gap).toBeLessThan(24)
    await section('Highlights')
    await expect(recaps).toHaveCount(2)
    await expect(recaps.nth(0)).toContainText('Pakistan')
    await expect(recaps.nth(1)).toContainText('India won by 4 wickets')
    for (const item of await recaps.all()) await expect(item.locator('li')).toHaveCount(3)
    await expect(award).toContainText('Virat Kohli')
    await expect(award.locator('dd')).toHaveText(['82* not out', '53', '6', '4', '154.72'])
    await expect
      .poll(() => award.locator('img').evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0)
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      expect(
        await award.evaluate(
          (el) =>
            el.getBoundingClientRect().top >=
            document.querySelector('.summaryGrid')!.getBoundingClientRect().bottom,
        ),
      ).toBe(true)
    }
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
    await expect(rates).toContainText('Projected score')
    await expect(rates.locator('b')).toHaveText(['0.00', '0'])
    await expect(page.locator('.batter')).toHaveAttribute('src', '/drive.svg#pak')
    await expect(page.locator('.cardTable')).toContainText('Mohammad Rizwan')

    await section('Highlights')
    await expect(recaps).toHaveCount(0)
    await expect(award).toHaveCount(0)
    await page.getByRole('button', { name: 'Last result' }).click()
    await expect(page.getByRole('dialog').locator('.matchAward')).toContainText('Virat Kohli')
    await page.keyboard.press('Escape')
    await page.reload()
    await expect(page.locator('.live')).toHaveText('Live')
    await expect(recaps).toHaveCount(0)
    await expect(award).toHaveCount(0)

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

    // Inspect an empty sector through a wide and two dots. The next two
    // runs off the bat return the wheel to Fine leg without another tap.
    for (let i = 0; i < 12; i++) await app.tick()
    await section('Graphs')
    await chart('Wagon wheel')
    await expect(position).toHaveText('Fine leg')
    await page.getByRole('button', { name: 'Long-off', exact: true }).press('Enter')
    await expect(position).toHaveText('Long-off')
    await expect(page.locator('.positionTotals b')).toHaveText('0 runs')
    await expect(page.locator('.latestShot')).toContainText('Fine leg +4')
    for (let i = 0; i < 3; i++) await app.tick()
    await expect(page.locator('.miniScore b')).toHaveText('PAK 7/1')
    await expect(position).toHaveText('Long-off')
    await app.tick()
    await expect(position).toHaveText('Fine leg')
    await expect(page.locator('.positionTotals b')).toHaveText('6 runs')
    await expect(page.locator('.positionTotals dd')).toHaveText(['0', '1', '0', '1', '0'])
  } finally {
    await context.close()
    await app.close()
    await pg.stop()
  }
})
