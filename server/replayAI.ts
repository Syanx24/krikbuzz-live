import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { commentary, geminiModel, type Complete } from './ai.ts'
import type { Ball } from '../shared/cricket.ts'
import { replayChoices } from './schema.ts'
import type { Store } from './store.ts'

const batchInstruction =
  'For each cricket ball independently, combine a punchy lead and finish using only its own options. Avoid repetition. Return a JSON array in input order with one string per ball, each containing two zero-based indices, e.g. ["2,0","0,1"].'
type Item = { data: unknown; resolve: (value?: string) => void }
const batchSize = 16

// A restart can interrupt a batch. Restore only exact cached model choices
// from the three most recent games, without spending quota or emitting
// historical live events. A cache miss must leave the local line intact.
export async function restoreCommentary(store: Store, head: Ball) {
  const cached = replayAI(store, async () => undefined, 0)
  try {
    // Older games can already be compacted. Leave archives immutable.
    for (const game of [head.game, head.game - 1, head.game - 2]) {
      if (game < 1) continue
      for (const ball of await store.game(game)) {
        if (ball.seq > head.seq || ball.source !== 'local' || ball.fixture !== head.fixture) continue
        const line = await commentary(ball, cached.complete)
        if (line) await store.setCommentary(ball, line)
      }
    }
  } finally {
    cached.close()
  }
}

// Only records for committed deliveries enter the queue. One invalid or
// missing slot must never shift another ball's commentary into its place.
export function batchCommentary(model: Complete, waitMs = 35_000) {
  let queue: Item[] = []
  let timer: NodeJS.Timeout | undefined
  async function flush() {
    clearTimeout(timer)
    timer = undefined
    const items = queue
    queue = []
    if (!items.length) return
    try {
      const raw = await model(
        batchInstruction,
        items.map((entry) => entry.data),
        'commentary',
      )
      const choices: unknown = raw && JSON.parse(raw)
      if (Array.isArray(choices) && choices.length === items.length) {
        for (const [i, entry] of items.entries()) {
          const code = choices[i]
          entry.resolve(typeof code === 'string' && /^[0-2],[0-2]$/.test(code) ? code : undefined)
        }
        return
      }
    } catch {
      // Fail closed on an incomplete model response. Keep the factual line.
    }
    for (const entry of items) entry.resolve()
  }
  return {
    add(data: unknown) {
      return new Promise<string | undefined>((resolve) => {
        queue.push({ data, resolve })
        if (queue.length >= batchSize) void flush()
        else if (!timer) {
          timer = setTimeout(() => void flush(), waitMs)
          timer.unref()
        }
      })
    },
    flush,
    close() {
      clearTimeout(timer)
      for (const entry of queue.splice(0)) entry.resolve()
    },
  }
}

// A repeated replay can reuse a Gemini choice only for the exact same prompt
// and ordered clauses. Never persist questions, chat, or a fallback decision.
export function replayAI(store: Store, model: Complete, waitMs = 35_000) {
  const hot = new Map<string, string>()
  const pending = new Map<string, ReturnType<Complete>>()
  const batch = batchCommentary(model, waitMs)
  let closed = false
  const complete: Complete = async (instruction, data, task, signal) => {
    if (closed) return
    if (task !== 'commentary' && task !== 'recap') return model(instruction, data, task, signal)
    const digest = createHash('sha256')
      .update(
        JSON.stringify([
          geminiModel,
          task,
          instruction,
          task === 'commentary' ? batchInstruction : '',
          data,
        ]),
      )
      .digest('hex')
    if (hot.has(digest)) return hot.get(digest)
    if (pending.has(digest)) return pending.get(digest)
    const valid = (value: string) =>
      task === 'commentary'
        ? /^[0-2],[0-2]$/.test(value)
        : /^[0-4],[0-4]$/.test(value) && value[0] !== value[2]
    const request = (async () => {
      const [saved] = await store.db.select().from(replayChoices).where(eq(replayChoices.digest, digest))
      if (closed) return
      let token = saved?.token
      if (!token || !valid(token)) {
        const choice =
          task === 'commentary' && waitMs > 0
            ? await batch.add(data)
            : await model(instruction, data, task)
        if (!choice || !valid(choice) || closed) return
        token = choice
        await store.db.insert(replayChoices).values({ digest, token }).onConflictDoNothing()
      }
      if (hot.size >= 512) hot.delete(hot.keys().next().value!)
      hot.set(digest, token)
      return token
    })()
    pending.set(digest, request)
    try {
      return await request
    } finally {
      pending.delete(digest)
    }
  }
  return {
    complete,
    close() {
      closed = true
      batch.close()
    },
  }
}
