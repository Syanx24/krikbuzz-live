import { eq } from 'drizzle-orm'
import { push } from './schema.ts'
import * as webpush from 'web-push'
import type { PushSubscription } from 'web-push'
import { HttpError, type Store } from './store.ts'
import { teams, type Ball } from '../shared/cricket.ts'
const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT: subject } = process.env
export const publicKey = pub && priv && subject ? pub : null
if (pub && priv && subject) webpush.setVapidDetails(subject, pub, priv)

function validate(sub: PushSubscription) {
  if (!publicKey) throw new HttpError(503, 'Push notifications are not configured.')
  if (
    !sub ||
    typeof sub.endpoint !== 'string' ||
    sub.endpoint.length > 2000 ||
    !/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\//.test(
      sub.endpoint,
    ) ||
    typeof sub.keys?.auth !== 'string' ||
    !/^[A-Za-z0-9_-]{22}$/.test(sub.keys.auth) ||
    typeof sub.keys?.p256dh !== 'string' ||
    !/^[A-Za-z0-9_-]{87}$/.test(sub.keys.p256dh)
  )
    throw new HttpError(400, 'Invalid push subscription.')
}

// Only the browser holding the full saved subscription can test or remove it.
async function registered(db: Store, sub: PushSubscription) {
  validate(sub)
  const [row] = await db.db.select().from(push).where(eq(push.endpoint, sub.endpoint))
  if (
    !row ||
    row.subscription.keys.p256dh !== sub.keys.p256dh ||
    row.subscription.keys.auth !== sub.keys.auth
  )
    return null
  return row.subscription
}

export async function subscribe(db: Store, sub: PushSubscription, remove = false) {
  validate(sub)
  if (remove) {
    if (await registered(db, sub)) await db.db.delete(push).where(eq(push.endpoint, sub.endpoint))
  } else
    await db.db
      .insert(push)
      .values({ endpoint: sub.endpoint, subscription: sub })
      .onConflictDoUpdate({ target: push.endpoint, set: { subscription: sub } })
}

type Alert = { title: string; body: string; seq?: number; testId?: string }

async function deliver(db: Store, sub: PushSubscription, alert: Alert) {
  try {
    const response = await webpush.sendNotification(sub, JSON.stringify(alert), {
      TTL: 45,
      timeout: 8000,
      urgency: 'high',
    })
    return response.statusCode
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode
    if (status === 404 || status === 410) {
      await db.db.delete(push).where(eq(push.endpoint, sub.endpoint))
    }
    // Never log provider response bodies, private endpoints or subscription keys.
    console.warn('Web Push declined', status || 'network or encryption error')
    return status ?? 0
  }
}

export async function testAlert(db: Store, sub: PushSubscription, testId: unknown) {
  if (typeof testId !== 'string' || !/^[0-9a-f-]{36}$/.test(testId))
    throw new HttpError(400, 'Invalid notification test.')
  const target = await registered(db, sub)
  if (!target) throw new HttpError(410, 'Alerts need to be enabled again on this browser.')
  const status = await deliver(db, target, {
    title: 'Krikbuzz Live · Test alert',
    body: 'Wicket notifications are working on this browser.',
    testId,
  })
  if (status === 404 || status === 410)
    throw new HttpError(410, 'This subscription expired. Turn alerts off and enable them again.')
  if (status === 401 || status === 403)
    throw new HttpError(
      502,
      'The push service rejected the server credentials. Reconnect alerts or check the server keys.',
    )
  if (status < 200 || status >= 300)
    throw new HttpError(503, 'The push service is unavailable. Try again shortly.')
  return { accepted: true }
}

export async function notify(db: Store, b: Ball) {
  if (!publicKey || !b.wicket) return
  const subs = await db.db.select().from(push)
  const alert = {
    title: 'Wicket! ' + b.batter + ' is out',
    body:
      teams[b.innings - 1].code +
      ' ' +
      b.score.runs +
      '/' +
      b.score.wickets +
      ' · ' +
      b.score.overs +
      ' ov · ' +
      (b.dismissal === 'run out' ? 'Run out' : b.bowler + ' strikes'),
    seq: b.seq,
  }
  let accepted = 0
  for (let i = 0; i < subs.length; i += 10) {
    const results = await Promise.all(
      subs.slice(i, i + 10).map(({ subscription }) => deliver(db, subscription, alert)),
    )
    accepted += results.filter((status) => status >= 200 && status < 300).length
  }
  if (subs.length)
    console.info('Wicket ' + b.seq + ' · push service accepted ' + accepted + '/' + subs.length)
}
