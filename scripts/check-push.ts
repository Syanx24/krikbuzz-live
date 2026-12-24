// Opt-in end-to-end Web Push check. Uses a temporary Chrome profile, fresh
// VAPID keys and an isolated database. Never sends to a real fan's subscription.
import { chromium, expect } from '@playwright/test'
import { once } from 'node:events'
import { generateVAPIDKeys } from 'web-push'
import { postgres } from './postgres.ts'

const keys = generateVAPIDKeys()
process.env.VAPID_PUBLIC_KEY = keys.publicKey
process.env.VAPID_PRIVATE_KEY = keys.privateKey
process.env.VAPID_SUBJECT = 'https://github.com/Syanx24/krikbuzz-live'
process.env.GEMINI_API_KEY = ''
const { createApp } = await import('../server/app.ts')
const pg = await postgres()
const app = await createApp({ url: pg.url, simulate: false, model: async () => undefined })
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const addr = app.server.address()
  if (!addr || typeof addr === 'string') throw Error('No test port')
  const origin = 'http://127.0.0.1:' + addr.port
  const context = await chromium.launchPersistentContext('', {
    channel: 'chrome',
    headless: true,
    ignoreDefaultArgs: ['--disable-background-networking'],
  })
  try {
    await context.grantPermissions(['notifications'], { origin })
    const page = context.pages()[0] ?? (await context.newPage())
    page.on('pageerror', (error) => console.warn('Browser error', error.name))
    page.on('response', (response) => {
      if (response.url().startsWith(origin + '/api/matches/demo/push'))
        console.log('Push API', response.request().method(), response.status())
    })
    await page.goto(origin)
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data?.type === 'alert-shown' && event.data.seq)
          sessionStorage.setItem('receipt:' + event.data.seq, event.data.tag)
      })
    })
    await page.getByRole('button', { name: 'Wicket alerts' }).click()
    await page.getByRole('button', { name: 'Enable wicket alerts' }).click({ timeout: 12000 })
    const test = page.getByRole('button', { name: 'Send test alert' })
    const failure = page.getByRole('dialog').getByRole('alert')
    await test
      .or(failure)
      .waitFor({ timeout: 70000 })
      .catch(async () => {
        const result = await page.evaluate(async () => ({
          permission: Notification.permission,
          subscribed: !!(await (await navigator.serviceWorker.ready).pushManager.getSubscription()),
        }))
        console.log('Subscription state', result)
        throw Error('Browser did not finish registration with the push provider.')
      })
    if (await failure.isVisible()) throw new Error(await failure.innerText())
    await test.click()
    await expect(page.getByRole('dialog')).toContainText('Test received by this browser', {
      timeout: 25000,
    })
    console.log('PASS · Chrome acknowledged the device test notification')
    await page.keyboard.press('Escape')
    const other = await context.newPage()
    await other.bringToFront()
    for (let i = 0; i < 2; i++) {
      const ball = (await app.tick('W'))!
      await expect
        .poll(() => page.evaluate((seq) => sessionStorage.getItem('receipt:' + seq), ball.seq), {
          timeout: 30000,
        })
        .toBe('krikbuzz-wicket-' + ball.seq)
      console.log('PASS · Chrome acknowledged wicket', ball.seq, 'after showNotification')
    }
    await page.bringToFront()
    await page.getByRole('button', { name: 'Wicket alerts' }).click()
    await page.getByRole('button', { name: 'Turn off alerts' }).click()
    await expect(page.getByRole('dialog')).toContainText('Device alerts are off.')
  } finally {
    await context.close()
  }
} finally {
  await app.close()
  await pg.stop()
}
