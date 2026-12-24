import type { Ball } from '../shared/cricket.ts'
import { HttpError, type Store } from './store.ts'

// The queue contains only committed rows. Refilling it and settling released
// overs are independent of the release timer, including during a slow COMMIT.
export function replayClock(
  db: Pick<Store, 'schedule' | 'finishDue'>,
  head: Ball,
  broadcast: (b: Ball) => void,
  afterSettlement: (b: Ball) => void,
) {
  let cursor = head.seq
  let queue: Ball[] = []
  let closed = false
  let timer: NodeJS.Timeout | undefined
  let retry: NodeJS.Timeout | undefined
  let workRetry: NodeJS.Timeout | undefined
  let filling: Promise<void> | undefined
  let settling: Promise<void> | undefined
  const waiters = new Set<(b?: Ball) => void>()

  // A second gateway may also be awake. PostgreSQL selects one owner for
  // scoring, commentary and push. Recover unprocessed rows on startup.
  function settle() {
    if (closed || settling || workRetry) return
    settling = (async () => {
      while (!closed) {
        const through = cursor
        const ball = await db.finishDue(through)
        if (ball) afterSettlement(ball)
        else if (through === cursor) return
      }
    })()
      .catch(() => {
        if (closed) return
        console.warn('Retrying released delivery work')
        workRetry = setTimeout(() => {
          workRetry = undefined
          settle()
        }, 300)
      })
      .finally(() => {
        settling = undefined
      })
  }

  function refill() {
    if (closed || filling || retry || queue.length > 3) return
    const after = cursor
    const started = Date.now()
    filling = db
      .schedule(after)
      .then((rows) => {
        if (closed) return
        if (!rows.length || rows.some((b, i) => b.seq !== after + i + 1)) throw Error('Invalid schedule')
        // Existing timers may have fired while the next batch was committing.
        queue = rows.filter((b) => b.seq > cursor)
        const elapsed = Date.now() - started
        if (elapsed >= 500) console.warn('Slow replay refill (ms)', elapsed, 'after seq', after)
      })
      .catch(() => {
        if (closed) return
        console.warn('Retrying replay refill after storage error')
        retry = setTimeout(() => {
          retry = undefined
          refill()
        }, 250)
      })
      .finally(() => {
        filling = undefined
        dispatch()
      })
  }

  function dispatch() {
    if (closed) return
    clearTimeout(timer)
    while (queue.length && queue[0].timestamp <= Date.now()) {
      const b = queue.shift()!
      cursor = b.seq
      broadcast(b)
      const lag = Date.now() - b.timestamp
      if (lag >= 250) console.warn('Slow replay release (ms)', lag, 'seq', b.seq)
      for (const resolve of waiters) resolve(b)
      settle()
    }
    if (queue.length) timer = setTimeout(dispatch, Math.max(0, queue[0].timestamp - Date.now()))
    refill()
  }

  settle()
  refill()
  return {
    // Admin requests join the next simulator tick. They cannot reveal or
    // replace a committed future delivery or rewind the public clock.
    next: () =>
      new Promise<Ball>((resolve, reject) => {
        const finish = (b?: Ball) => {
          waiters.delete(finish)
          clearTimeout(timeout)
          if (b) resolve(b)
          else reject(new HttpError(503, 'Simulator unavailable. Retry shortly.'))
        }
        const timeout = setTimeout(finish, 5000)
        waiters.add(finish)
      }),
    async close() {
      closed = true
      clearTimeout(timer)
      clearTimeout(retry)
      clearTimeout(workRetry)
      for (const resolve of waiters) resolve()
      await Promise.allSettled([filling, settling])
    },
  }
}
