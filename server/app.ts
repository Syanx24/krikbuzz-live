import { eq } from 'drizzle-orm'
import { users } from './schema.ts'
import express from 'express'
import helmet from 'helmet'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { HttpError, Store } from './store.ts'
import {
  authorize,
  deleteAccount,
  field,
  login,
  logout,
  register,
  session,
  updateProfile,
} from './auth.ts'
import { specialRoutes } from './markets.ts'
import { minimumSpacingMs, nextDeliveryDelay } from './simulator.ts'
import { replayClock } from './replayClock.ts'
import { deletedAccount, type AvatarId } from '../shared/profile.ts'
import { hub, cursor } from './hub.ts'
import { aiEnabled, ask, commentary, complete, moderate, summarize, type Complete } from './ai.ts'
import { replayAI, restoreCommentary } from './replayAI.ts'
import { abusive } from './abuse.ts'
import { subscribe, publicKey, notify, testAlert } from './push.ts'
import { fixture, teams, nextOver, type Ball, type Outcome } from '../shared/cricket.ts'

type Options = {
  url: string
  simulate?: boolean
  buffered?: boolean
  redis?: string
  dev?: boolean
  model?: Complete
  interactiveOnly?: boolean
  admin?: { email: string; password: string }
}

export async function createApp(options: Options) {
  const db = new Store(options.url)
  await db.migrate()
  const replay =
    aiEnabled && !options.interactiveOnly && !options.model ? replayAI(db, complete) : undefined
  // A local preview may opt out of continuous provider calls without
  // weakening the stricter moderation policy for on-demand chat.
  const backgroundModel: Complete | undefined = options.interactiveOnly
    ? async () => undefined
    : (options.model ?? replay?.complete)
  if (options.admin) {
    const [existing] = await db.db
      .select()
      .from(users)
      .where(eq(users.email, options.admin.email.toLowerCase()))
    if (existing && existing.role !== 'admin') throw new Error('Admin email already registered as fan.')
    if (!existing) {
      try {
        await register(db, { ...options.admin, name: 'Match admin' }, 'admin')
      } catch (error) {
        const [created] = await db.db
          .select()
          .from(users)
          .where(eq(users.email, options.admin.email.toLowerCase()))
        if (created?.role !== 'admin') throw error
      }
    }
  }
  const app = express()
  const server = createServer(app)
  const events = await hub(server, db, options.redis)
  const send = events.broadcast
  const previous = await db.last()
  async function standings(seq: number) {
    // Never fill a Redis key with pre-settlement scores, even if the next
    // delivery has already gone live during a slow scoring transaction.
    if (options.redis && (await db.awaitingScores(seq))) return db.leaderboard()
    return events.leaderboard(seq)
  }
  let closed = false
  const tasks = new Set<Promise<void>>()
  function defer(task: Promise<void>) {
    tasks.add(task)
    void task.catch(() => console.warn('Background enrichment failed')).finally(() => tasks.delete(task))
  }
  async function tick(outcome?: Outcome, interval = 0) {
    const b = await db.append(outcome, interval)
    if (!b) return
    send(b)
    enrich(b)
    return b
  }
  function enrich(b: Ball) {
    if (b.endInnings && b.innings === 2 && process.env.ARCHIVE_GAMES === 'true')
      defer(db.archiveCompletedGame(b.game - 2))
    if (b.endOver)
      defer(
        events
          .leaderboard(b.seq, true)
          .then((leaderboard) => send({ type: 'leaderboard', leaderboard })),
      )
    defer(
      commentary(b, backgroundModel).then(async (line) => {
        if (!line || closed) return
        await db.setCommentary(b, line)
        send({ type: 'commentary', seq: b.seq, commentary: line })
      }),
    )
    if (b.endInnings)
      defer(
        db
          .game(b.game)
          .then((balls) =>
            summarize(
              balls.filter((x) => x.seq <= b.seq),
              backgroundModel,
            ),
          )
          .then(async (summary) => {
            if (!closed) {
              await db.summary(summary)
              send(summary)
            }
          }),
      )
    if (b.wicket && b.seq > (previous?.seq ?? 0)) defer(notify(db, b))
  }
  if (previous && replay) defer(restoreCommentary(db, previous))
  const initial = previous?.fixture === fixture.id ? previous : await tick(undefined, minimumSpacingMs)
  let timer: ReturnType<typeof setTimeout>
  let retryMs = 100
  async function pump() {
    if (closed) return
    const started = Date.now()
    let delay: number
    try {
      const issued = await tick(undefined, minimumSpacingMs)
      const head = issued ?? (await db.current())
      // Schedule from the actual durable delivery, never from transaction
      // completion. A competing producer or admin may have moved the clock.
      delay = Math.max(
        issued ? 0 : 100,
        nextDeliveryDelay(head.timestamp, Date.now(), issued ? started : undefined),
      )
      retryMs = 100
    } catch {
      // Recover a transient error promptly without polling a prolonged outage.
      delay = retryMs
      retryMs = Math.min(retryMs * 2, 1600)
      console.warn('Simulator retrying after storage error')
    }
    if (!closed) timer = setTimeout(() => void pump(), delay)
  }
  const clock =
    options.simulate !== false && (options.buffered !== false || (await db.hasSchedule()))
      ? replayClock(db, initial ?? (await db.current()), send, enrich)
      : undefined
  if (options.simulate !== false && !clock)
    timer = setTimeout(() => void pump(), initial ? nextDeliveryDelay(initial.timestamp, Date.now()) : 0)
  app.disable('x-powered-by')
  if (process.env.TRUST_PROXY_HOPS) app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS))
  app.use(
    helmet({
      contentSecurityPolicy: options.dev
        ? false
        : {
            directives: {
              'connect-src': ["'self'", 'ws:', 'wss:'],
              'upgrade-insecure-requests': null,
            },
          },
    }),
  )
  app.use(express.json({ limit: '8kb' }))
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  app.get('/api/health', (_, res) => {
    res.json({ status: 'ok' })
  })

  // Limit bursts before hashing passwords or spending provider quota.
  function limit(max: number) {
    const counters = new Map<string, { until: number; n: number }>()
    return (req: express.Request, _: express.Response, next: express.NextFunction) => {
      const now = Date.now()
      const ip = req.ip ?? 'local'
      const entry = counters.get(ip)
      if (!entry || entry.until <= now) {
        for (const [id, c] of counters) if (c.until <= now) counters.delete(id)
        counters.set(ip, { until: now + 60000, n: 1 })
      } else if (++entry.n > max) throw new HttpError(429, 'Too many requests. Try again in a minute.')
      next()
    }
  }
  app.use('/api/auth', limit(60))
  app.post('/api/auth/signup', async (req, res) => {
    res.status(201).json(await session(db, await register(db, req.body ?? {})))
  })
  app.post('/api/auth/login', async (req, res) => {
    res.json(await session(db, await login(db, req.body ?? {})))
  })
  app.post('/api/auth/logout', async (req, res) => {
    await logout(db, req)
    res.sendStatus(204)
  })
  app.get('/api/auth/me', async (req, res) => {
    res.json({ user: await authorize(db, req) })
  })
  function changedProfile(userId: number, name: string, avatar: AvatarId | null, deleted = false) {
    send({ type: 'profile', userId, name, avatar, deleted })
    defer(db.leaderboard().then((leaderboard) => send({ type: 'leaderboard', leaderboard })))
  }
  app.patch('/api/auth/me', limit(15), async (req, res) => {
    const current = await authorize(db, req)
    const user = await updateProfile(db, current, req.body ?? {})
    if (user.name !== current.name || user.profile.avatar !== current.profile.avatar)
      changedProfile(user.id, user.name, user.profile.avatar ?? null)
    res.json({ user })
  })
  app.delete('/api/auth/me', limit(6), async (req, res) => {
    const current = await authorize(db, req)
    await deleteAccount(db, current, req.body?.password)
    changedProfile(current.id, deletedAccount, null, true)
    res.sendStatus(204)
  })
  app.get('/api/matches', async (_, res) => {
    const b = await db.current()
    res.json({
      matches: [
        {
          id: 'demo',
          teams: teams.map((team) => team.name),
          fixture,
          status: 'live',
          seq: b.seq,
          game: b.game,
          innings: b.innings,
          over: b.over,
          score: b.score,
          nextOver: nextOver(b),
          target: b.target,
        },
      ],
    })
  })
  const base = '/api/matches/:id'
  app.param('id', (_req, _res, next, id) => {
    if (id !== 'demo') throw new HttpError(404, 'Match not found.')
    next()
  })
  specialRoutes(app, base, db, limit(40))
  app.get(base + '/snapshot', async (_, res) => {
    const b = await db.current()
    const [balls, chat, leaderboard, summaries] = await Promise.all([
      db.game(b.game, b.seq),
      db.chats(),
      standings(b.seq),
      db.summaries(),
    ])
    res.json({ balls, chat, leaderboard, summaries: summaries.filter((s) => s.fixture === fixture.id) })
  })
  app.get(base + '/balls', async (req, res) => {
    let seq = cursor(req.query.since)
    const high = (await db.current()).seq
    res.type('json').write('{"balls":[')
    let separator = ''
    while (seq < high && !res.destroyed) {
      const rows = await db.since(seq, high)
      if (!rows.length) break
      const ok = res.write(separator + rows.map((row) => JSON.stringify(row)).join(','))
      separator = ','
      seq += rows.length
      if (!ok) {
        const abort = new AbortController()
        const cancel = () => abort.abort()
        res.once('close', cancel)
        await once(res, 'drain', { signal: abort.signal }).catch(() => {})
        res.off('close', cancel)
      }
      await new Promise((resolve) => setImmediate(resolve))
    }
    res.end(']}')
  })
  app.post(base + '/simulate', async (req, res) => {
    await authorize(db, req, true)
    const ball = await (clock ? clock.next() : tick())
    if (!ball) throw new HttpError(409, 'A delivery is already scheduled.')
    res.json(ball)
  })
  app.post(base + '/predictions', async (req, res) => {
    res.status(201).json(await db.predict((await authorize(db, req)).id, req.body ?? {}))
  })
  app.get(base + '/predictions', async (req, res) => {
    res.json({ predictions: await db.picks((await authorize(db, req)).id) })
  })
  app.get(base + '/leaderboard', async (_, res) => {
    res.json({ leaderboard: await standings((await db.current()).seq) })
  })
  app.get(base + '/leaderboard/me', limit(60), async (req, res) => {
    const user = await authorize(db, req)
    res.json({ entry: await db.personalStanding(user.id) })
  })
  app.get(base + '/chat', async (_, res) => {
    res.json({ chat: await db.chats() })
  })
  app.post(base + '/chat', async (req, res) => {
    const user = await authorize(db, req)
    const text = field(req.body?.text, 280)
    // Reject obvious abuse before it consumes a slot or a model request.
    if (abusive(text)) throw new HttpError(422, 'Message blocked. Keep the chat respectful.')
    await db.reserve(user.id)
    const moderation = await moderate(text, options.model)
    const timestamp = Date.now()
    const message = await db.insertChat(user.id, text, timestamp)
    send(message)
    res.status(201).json({ ...message, moderation })
  })
  app.delete(base + '/chat/:messageId', limit(60), async (req, res) => {
    const user = await authorize(db, req)
    const id = cursor(req.params.messageId)
    if (id < 1 || id > 2147483647) throw new HttpError(400, 'Invalid message ID.')
    const message = await db.deleteChat(user.id, id)
    send(message)
    res.json(message)
  })
  app.post(base + '/ask', limit(40), async (req, res) => {
    const controller = new AbortController()
    res.once('close', () => {
      if (!res.writableEnded) controller.abort()
    })
    const question = field(req.body?.question, 300)
    const head = await db.current()
    const balls = await db.game(head.game, head.seq)
    if (controller.signal.aborted) return
    const answer = await ask(question, balls, options.model, controller.signal)
    if (!controller.signal.aborted) res.json(answer)
  })
  app.get(base + '/push', (_, res) => {
    res.json({ publicKey })
  })
  app.post(base + '/push/test', limit(5), async (req, res) => {
    res.json(await testAlert(db, req.body?.subscription, req.body?.testId))
  })
  app.post(base + '/push', limit(15), async (req, res) => {
    await subscribe(db, req.body?.subscription, req.body?.remove === true)
    res.sendStatus(204)
  })
  app.use('/api', () => {
    throw new HttpError(404, 'Unknown endpoint.')
  })
  const vite = options.dev
    ? await (
        await import('vite')
      ).createServer({
        server: { middlewareMode: true, hmr: { server, path: '/__hmr' } },
        appType: 'spa',
      })
    : null
  app.use(vite ? vite.middlewares : express.static('dist', { index: 'index.html' }))
  app.use(
    (
      err: Error & { status?: number },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (res.headersSent) {
        res.end()
        return
      }
      const code =
        err instanceof HttpError
          ? err.status
          : err.status === 400 || err.status === 413
            ? err.status
            : 500
      if (code === 500) console.error('Request failed', err.name)
      res.status(code).json({
        error:
          err instanceof HttpError
            ? err.message
            : code === 500
              ? 'Server error. Please retry.'
              : 'Invalid request body.',
      })
    },
  )
  return {
    server,
    db,
    tick,
    async close() {
      closed = true
      await clock?.close()
      replay?.close()
      clearTimeout(timer)
      events.close()
      await vite?.close()
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
      await Promise.allSettled(tasks)
      await db.close()
    },
  }
}
