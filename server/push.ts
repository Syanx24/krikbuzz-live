import { eq } from 'drizzle-orm'
import { push } from './schema.ts'
import * as webpush from 'web-push'
import type { PushSubscription } from 'web-push'
import { HttpError, type Store } from './store.ts'
import type { Ball } from '../shared/cricket.ts'
const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT: subject } = process.env
export const publicKey = pub && priv && subject ? pub : null
if (pub && priv && subject) webpush.setVapidDetails(subject, pub, priv)

export async function subscribe(db: Store, sub: PushSubscription, remove = false) {
  if (!publicKey) throw new HttpError(503, 'Push notifications are not configured.')
  if (
    !sub ||
    typeof sub.endpoint !== 'string' ||
    sub.endpoint.length > 2000 ||
    !/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\//.test(
      sub.endpoint,
    ) ||
    typeof sub.keys?.auth !== 'string' ||
    typeof sub.keys?.p256dh !== 'string'
  )
    throw new HttpError(400, 'Invalid push subscription.')
  if (remove) await db.db.delete(push).where(eq(push.endpoint, sub.endpoint))
  else
    await db.db
      .insert(push)
      .values({ endpoint: sub.endpoint, subscription: sub })
      .onConflictDoUpdate({ target: push.endpoint, set: { subscription: sub } })
}

export async function notify(db: Store, b: Ball) {
  if (!publicKey || !b.wicket) return
  const subs = await db.db.select().from(push)
  for (let i = 0; i < subs.length; i += 10) {
    await Promise.all(
      subs.slice(i, i + 10).map(async (row) => {
        const sub = row.subscription
        try {
          await webpush.sendNotification(
            sub,
            JSON.stringify({ title: 'Wicket! ' + b.batter + ' is out', body: b.commentary }),
            { TTL: 30, timeout: 5000 },
          )
        } catch (error) {
          if ([404, 410].includes((error as { statusCode: number }).statusCode))
            await db.db.delete(push).where(eq(push.endpoint, sub.endpoint))
        }
      }),
    )
  }
}
