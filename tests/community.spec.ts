import { once } from 'node:events'
import { expect, test, type Page } from '@playwright/test'
import { postgres } from '../scripts/postgres.ts'
import { createApp } from '../server/app.ts'
import { deletedAccount, deletedMessage } from '../shared/profile.ts'

test('private profiles, stable chat colours, live ranks and owner-only deletion across browsers', async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(180000)
  const pg = await postgres()
  const service = await createApp({ url: pg.url, simulate: false, model: async () => undefined })
  const second = await browser.newContext({ viewport: { width: 1024, height: 800 } })
  try {
    service.server.listen(0, '127.0.0.1')
    await once(service.server, 'listening')
    const address = service.server.address()
    if (!address || typeof address === 'string') throw new Error('Missing HTTP address')
    const origin = 'http://127.0.0.1:' + address.port
    const password = 'only-for-this-test'
    const peer = await second.newPage()
    await page.setViewportSize({ width: 390, height: 844 })
    async function join(fan: Page, name: string, skip: boolean) {
      await fan.goto(origin)
      await expect(fan.locator('.live')).toHaveText('Live')
      if (fan === page) {
        await expect(fan.locator('.chat')).toHaveCount(0)
        await expect(fan.getByRole('radio', { name: 'Commentary' })).toBeChecked()
      } else {
        await expect(fan.locator('.pulseRail .chat')).toBeVisible()
        await expect(fan.getByRole('log')).toHaveCount(1)
      }
      await fan.getByRole('button', { name: 'Sign in', exact: true }).click()
      const form = fan.getByRole('dialog')
      await form.getByText('New here? Create account').click()
      await form.getByLabel('Username').fill(name)
      await form.getByLabel('Email').fill(name.toLowerCase() + '@example.test')
      await form.getByLabel('Password').fill(password)
      await form.getByRole('button', { name: /Personalize your cricket/ }).click()
      await form.getByLabel('Country').fill('Ireland')
      if (skip) await form.getByRole('button', { name: 'Skip these questions' }).click()
      else {
        const team = form.getByLabel('National team')
        await team.fill('Ind')
        await team.press('ArrowDown')
        await team.press('Enter')
        await expect(team).toHaveValue('India')
        await expect(team).toHaveAttribute('aria-expanded', 'false')
        const league = form.getByLabel('Favourite league')
        await league.fill('IP')
        await form.getByRole('option', { name: 'IPL', exact: true }).click()
        await expect(league).toHaveValue('IPL')
        await form.getByLabel('Which team do you follow').fill('Private selection')
        await form.getByLabel('Age range').selectOption('25–34')
      }
      const [response] = await Promise.all([
        fan.waitForResponse('**/api/auth/signup'),
        form.getByRole('button', { name: 'Create account' }).click(),
      ])
      expect(response.status()).toBe(201)
      const { user, token } = await response.json()
      if (skip) expect(user.profile).toEqual({})
      else expect(user.profile.team).toBe('India')
      await expect(fan.locator('.signin')).toHaveText(name)
      await expect(fan.locator('.signin .fanAvatar')).toBeVisible()
      await fan.getByRole('link', { name: 'Chat', exact: true }).click()
      await expect(fan.getByLabel('Chat message')).toBeEditable()
      return token
    }
    const token = await join(page, 'Opener', false)
    await join(peer, 'Spinner', true)
    const prediction = await page.request.post(origin + '/api/matches/demo/predictions', {
      headers: { Authorization: 'Bearer ' + token },
      data: { innings: 1, over: 2, bucket: '6-10' },
    })
    expect(prediction.status()).toBe(201)
    async function post(fan: Page, text: string) {
      await fan.getByLabel('Chat message').fill(text)
      await fan.getByRole('button', { name: 'Send message' }).click()
      for (const viewer of [page, peer]) await expect(viewer.getByRole('log')).toContainText(text)
    }
    await post(page, 'Great start')
    await post(peer, 'Good timing')
    await post(page, 'Nice shot')
    const messages = (viewer: Page) => viewer.locator('.chat .message')
    const colour = (viewer: Page, index: number) =>
      messages(viewer)
        .nth(index)
        .locator('.avatar')
        .evaluate((el) => getComputedStyle(el).backgroundColor)
    const identity = await colour(page, 0)
    expect(await colour(page, 2)).toBe(identity)
    expect(await colour(peer, 0)).toBe(identity)
    expect(await colour(peer, 1)).not.toBe(identity)
    await expect(peer.getByRole('button', { name: 'Delete message' })).toHaveCount(1)
    await expect(messages(peer).first().getByRole('button', { name: 'Delete message' })).toHaveCount(0)
    await expect(peer.getByRole('log')).not.toContainText('Private selection')
    for (let i = 0; i < 11; i++) await service.tick(1)
    await expect(messages(peer).first().locator('.chatRank')).toContainText('Rank #1')
    const first = messages(page).first()
    await first.getByRole('button', { name: 'Delete message' }).click()
    await first.getByRole('button', { name: 'Delete', exact: true }).click()
    for (const viewer of [page, peer]) {
      await expect(messages(viewer).first()).toContainText(deletedMessage)
      await expect(messages(viewer)).toHaveCount(3)
      await expect(messages(viewer).last()).toContainText('Nice shot')
    }
    const settings = page.getByRole('dialog')
    await page.locator('.signin').click()
    const avatars = settings.getByRole('radio')
    await expect(avatars).toHaveCount(8)
    const selectedAvatar = page.locator('.signin .fanAvatar')
    const nextAvatar = 'glasses'
    const authorIcon = (viewer: Page) => messages(viewer).last().locator('.fanAvatar')
    const peerIcon = await peer.locator('.signin .fanAvatar').getAttribute('data-avatar')
    const openRankings = (viewer: Page) =>
      viewer.getByRole('navigation').getByRole('button', { name: 'Leaderboard' }).click()
    await openRankings(peer)
    const rankedIcon = peer.locator('.rankings tbody tr').first().locator('.fanAvatar')
    const original = await selectedAvatar.getAttribute('data-avatar')
    expect(original).toBeTruthy()
    expect([original, peerIcon]).not.toContain(nextAvatar)
    await expect(rankedIcon).toHaveAttribute('data-avatar', original!)
    await expect(authorIcon(page)).toHaveAttribute('data-avatar', original!)
    // An avatar-only edit must reach spectators even with a board already open.
    await settings.locator('input[name="avatar"][value="' + nextAvatar + '"]').check()
    await settings.getByRole('button', { name: 'Save profile' }).click()
    await expect(selectedAvatar).toHaveAttribute('data-avatar', nextAvatar)
    await expect(rankedIcon).toHaveAttribute('data-avatar', nextAvatar)
    await peer.keyboard.press('Escape')
    for (const viewer of [page, peer]) {
      await expect(authorIcon(viewer)).toHaveAttribute('data-avatar', nextAvatar)
      await expect(messages(viewer).first().locator('.fanAvatar')).toHaveAttribute(
        'data-avatar',
        nextAvatar,
      )
      await expect(messages(viewer).nth(1).locator('.fanAvatar')).toHaveAttribute(
        'data-avatar',
        peerIcon!,
      )
    }
    await openRankings(page)
    await expect(page.locator('.rankings tr.you .fanAvatar')).toHaveAttribute('data-avatar', nextAvatar)
    await page.keyboard.press('Escape')
    await page.locator('.signin').click()
    await expect(settings.getByLabel('Country')).toHaveValue('Ireland')
    await expect(settings.getByLabel('Age range')).toHaveValue('25–34')
    await settings.getByLabel('Username').fill('Skipper')
    await settings.getByLabel('National team').fill('Pakistan')
    await settings.getByRole('button', { name: 'Save profile' }).click()
    await expect(messages(peer).last()).toContainText('Skipper')
    await expect(settings).toHaveCount(0)
    await page.route(
      '**/api/auth/me',
      (route) => route.fulfill({ status: 503, json: { error: 'Unavailable' } }),
      { times: 1 },
    )
    await Promise.all([page.waitForResponse('**/api/auth/me'), page.reload()])
    await expect(page.locator('.signin')).toHaveText('Skipper')
    await expect(selectedAvatar).toHaveAttribute('data-avatar', nextAvatar)
    await expect(authorIcon(page)).toHaveAttribute('data-avatar', nextAvatar)
    await expect(messages(page)).toHaveCount(3)
    expect(await colour(page, 2)).toBe(identity)
    await expect(messages(page).first()).toContainText(deletedMessage)
    await page.locator('.signin').click()
    await expect(settings.getByRole('button', { name: 'Save profile' })).toHaveCount(0)
    await settings.getByRole('button', { name: 'Retry' }).click()
    await expect(settings.getByLabel('National team')).toHaveValue('Pakistan')
    await expect(selectedAvatar).toHaveAttribute('data-avatar', nextAvatar)
    await expect(settings.locator('input[name="avatar"]:checked')).toHaveValue(nextAvatar)
    await settings.getByRole('button', { name: 'Delete account' }).click()
    await settings.getByLabel('Confirm your password').fill(password)
    const [deleted] = await Promise.all([
      page.waitForResponse(
        (r) => r.url() === origin + '/api/auth/me' && r.request().method() === 'DELETE',
      ),
      settings.getByRole('button', { name: 'Delete permanently' }).click(),
    ])
    expect(deleted.status()).toBe(204)
    await expect(peer.getByRole('log').getByText(deletedAccount, { exact: true })).toHaveCount(2)
    await expect(messages(peer).filter({ hasText: deletedAccount }).locator('.fanAvatar')).toHaveCount(0)
    await expect(page.locator('.signin')).toHaveText('Sign in')
    await page.reload()
    await expect(page.locator('.signin')).toHaveText('Sign in')
    await expect(page.getByRole('log').getByText(deletedMessage, { exact: true })).toHaveCount(2)
    await expect(page.getByRole('log')).not.toContainText(/Opener|Skipper|Great start|Nice shot/)
    await expect(messages(page).nth(1)).toContainText('Good timing')
    await expect(peer.getByRole('button', { name: 'Delete message' })).toHaveCount(1)
  } finally {
    await second.close()
    await context.close()
    await service.close()
    await pg.stop()
  }
})
