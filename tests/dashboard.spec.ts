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
  let pauseNextAsk = false
  let pending: AbortSignal | undefined
  const app = await createApp({
    url: pg.url,
    simulate: false,
    model: async (_, data, task, signal) => {
      if (task === 'ask' && (data as { question?: string })?.question === 'Who is the top scorer?')
        return 'top'
      if (pauseNextAsk && task === 'ask' && signal) {
        pauseNextAsk = false
        pending = signal
        await once(signal, 'abort')
      }
      return undefined
    },
  })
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
    const askButton = nav.getByRole('button', { name: 'Ask the match', exact: true })
    await expect(askButton).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    expect(await askButton.evaluate((button) => button.scrollWidth <= button.clientWidth)).toBe(true)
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
    await sections.getByRole('button', { name: 'Points table' }).click()
    const table = page.locator('.groupTable')
    await expect(table.getByRole('columnheader', { name: 'Rank' })).toBeVisible()
    await expect(table.locator('tbody td:first-child')).toHaveText(['1', '2', '3', '4', '5', '6'])
    await expect(table.getByRole('rowheader').first()).toHaveText('India')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    const predictions = sections.getByRole('button', { name: 'Predictions', exact: true })
    await predictions.evaluate((el) => el.scrollIntoView({ block: 'nearest', inline: 'center' }))
    await predictions.click()
    await expect(predictions).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.specialCard .practiceTag')).toHaveCount(8)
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
    const feedHeight = (await page.locator('.commentary').boundingBox())!.height
    expect((await page.locator('.deliveries').boundingBox())!.height).toBeGreaterThanOrEqual(225)
    const filter = page.getByLabel('Filter commentary')
    await filter.selectOption('Boundaries')
    await page.getByRole('button', { name: 'Pause commentary' }).click()
    const panel = page.getByRole('radiogroup', { name: 'Live panel' })
    const chatTab = panel.getByRole('radio', { name: 'Chat' })
    const commentaryTab = panel.getByRole('radio', { name: 'Commentary' })
    await expect(commentaryTab).toBeChecked()
    await chatTab.click()
    await expect(chatTab).toBeFocused()
    await expect(chatTab).toBeChecked()
    await expect(filter).toBeHidden()
    expect((await page.locator('.pulseRail .chat').boundingBox())!.height).toBe(feedHeight)
    expect((await page.getByRole('log').boundingBox())!.height).toBeGreaterThanOrEqual(165)
    await expect(page.locator('.chat form')).toBeInViewport({ ratio: 1 })
    expect(
      await page
        .locator('.chat form')
        .evaluate(
          (el) =>
            el.getBoundingClientRect().bottom <=
            document.querySelector('nav')!.getBoundingClientRect().top,
        ),
    ).toBe(true)
    const draft = page.getByLabel('Chat message')
    const send = page.getByRole('button', { name: 'Send message' })
    await expect(send).toBeDisabled()
    await expect(send).toHaveCSS('border-radius', '50%')
    await expect(page.getByRole('log')).toHaveCSS('margin-bottom', '12px')
    await draft.fill('   ')
    await expect(send).toBeDisabled()
    await draft.fill('Inline draft')
    await expect(send).toBeEnabled()
    for (const width of [768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(draft).toBeFocused()
      await expect(draft).toHaveValue('Inline draft')
      await expect(page.getByRole('log')).toHaveCount(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await chatTab.press('ArrowLeft')
    await expect(commentaryTab).toBeFocused()
    await expect(commentaryTab).toBeChecked()
    await expect(filter).toHaveValue('Boundaries')
    await expect(page.getByRole('button', { name: 'Resume commentary', exact: true })).toBeVisible()
    await nav.getByRole('link', { name: 'Chat' }).click()
    await expect(nav.locator('[aria-current]')).toHaveText('Chat')
    const input = page.getByLabel('Chat message')
    await expect(input).toHaveValue('Inline draft')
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
      const card = (await page.locator('#chat').boundingBox())!
      const score = (await page.locator('.miniScore').boundingBox())!
      const panelGap = await page.evaluate(() =>
        parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')),
      )
      expect(card.y - score.y - score.height).toBeCloseTo(panelGap)
      if (width <= 740) {
        const gap = (await nav.boundingBox())!.y - card.y - card.height
        expect(gap).toBeGreaterThanOrEqual(0)
        expect(gap).toBeLessThanOrEqual(16)
      }
      for (const item of await nav.locator('a,button').all()) {
        expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      }
    }
    await page.setViewportSize({ width: 390, height: 430 })
    await expect(page.locator('#chat form')).toBeInViewport({ ratio: 1 })
    const compactChat = (await page.locator('#chat').boundingBox())!
    expect(Math.abs(430 - compactChat.y - compactChat.height)).toBeLessThanOrEqual(16)
    await input.scrollIntoViewIfNeeded()
    await expect(input).toBeInViewport({ ratio: 0.95 })
    await page.setViewportSize({ width: 390, height: 844 })
    await input.press('Enter')
    await expect(page.getByRole('log')).toContainText('A draft during an over')
    await expect(input).toHaveValue('')
    await expect(send).toBeDisabled()
    await nav.getByRole('link', { name: 'Match centre' }).click()
    await expect(page.locator('.activeTeam strong')).toHaveText('4/0')
    await expect(filter).toHaveValue('Boundaries')
    await page.getByRole('button', { name: 'Resume commentary', exact: true }).click()
    await expect(page.locator('.deliveries li')).toHaveCount(1)
    await rankings.click()
    // Rizwan falls in over one. Both practice picks are correct, but only the
    // scoreless second over contributes to points, pick count and exact hits.
    await app.tick('W')
    for (let i = 0; i < 9; i++) await app.tick(0)
    await expect(dialog.locator('tr.you td:nth-child(n+3)')).toHaveText(['1', '1', '10'])
    await expect(dialog.locator('.scoreSystem strong')).toHaveText(['+10', '+3'])
    await expect(dialog.locator('tr.you')).toContainText(name + ' (you)')
    await page.setViewportSize({ width: 320, height: 740 })
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    await page.keyboard.press('Escape')
    await expect(rankings).toBeFocused()
    await predictions.evaluate((el) => el.scrollIntoView({ block: 'nearest', inline: 'center' }))
    await predictions.click()
    await expect(page.locator('.practiceRecord')).toContainText('2/2 correct')
    await expect(page.locator('.recentPicks .won')).toHaveText(['Correct', 'Correct'])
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
    const shortcut = page.getByRole('button', { name: 'Open Ask the match' })
    await expect(shortcut).toHaveText('Ask the match')
    await shortcut.click()
    await expect(dialog).toHaveAccessibleName('Ask the match')
    await expect(dialog.locator('.questions button')).toHaveCount(4)
    await dialog.getByLabel('Match question').fill('Who will win tomorrow?')
    await dialog.getByRole('button', { name: 'Ask', exact: true }).click()
    await expect(dialog.locator('.questions')).toHaveCount(0)
    await expect(dialog.getByRole('status')).toContainText('recorded deliveries')
    await expect(dialog.getByRole('status')).toContainText('Scorecard lookup')
    await dialog.getByLabel('Match question').fill('Who is the top scorer?')
    const response = page.waitForResponse('**/api/matches/demo/ask')
    await dialog.getByLabel('Match question').press('Enter')
    const reply = await (await response).json()
    expect(reply).toMatchObject({ source: 'ai', seq: (await app.db.current()).seq })
    expect(reply.answer).toContain('runs')
    await expect(dialog.getByRole('status')).toHaveText(reply.answer)
    await expect(dialog.getByRole('status')).not.toHaveAccessibleDescription(/Delivery #/)
    await expect(dialog.locator('.aiPrompt')).toHaveText([
      'Who will win tomorrow?',
      'Who is the top scorer?',
    ])
    pauseNextAsk = true
    const question = dialog.getByLabel('Match question')
    await question.fill('How many sixes?')
    await question.press('Enter')
    await expect.poll(() => pending?.aborted).toBe(false)
    await question.fill('What happened last ball?')
    await dialog.getByRole('button', { name: 'Stop response' }).click()
    await expect(dialog.getByRole('status')).toHaveText('Response stopped.')
    await expect(question).toHaveValue('What happened last ball?')
    await expect.poll(() => pending?.aborted).toBe(true)
    await dialog.getByRole('button', { name: 'Ask', exact: true }).click()
    await expect(dialog.getByRole('status')).toContainText('Scorecard lookup')
    await expect(dialog.locator('.aiThread')).not.toContainText('Delivery #')
    await expect(dialog.locator('.aiPrompt')).toHaveCount(3)
    await expect(dialog.locator('.aiPrompt').last()).toHaveText('What happened last ball?')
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
