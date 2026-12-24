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
import { deletedAccount } from '../shared/profile.ts'
import { hub, cursor } from './hub.ts'
import { ask, commentary, moderate, summarize, type Complete } from './ai.ts'
import { subscribe, publicKey, notify, testAlert } from './push.ts'
import { fixture, teams, nextOver, type Outcome } from '../shared/cricket.ts'

type Options = {
  url: string
  simulate?: boolean
  redis?: string
  dev?: boolean
  model?: Complete
  interactiveOnly?: boolean
  admin?: { email: string; password: string }
}

export async function createApp(options: Options) {
  // A local preview may opt out of continuous provider calls without
  // weakening the stricter moderation policy for on-demand chat.
  const backgroundModel: Complete | undefined = options.interactiveOnly
    ? async () => undefined
    : options.model
  const db = new Store(options.url)
  await db.migrate()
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
    if (b.endInnings && b.innings === 2 && process.env.ARCHIVE_GAMES === 'true')
      defer(db.archiveCompletedGame(b.game - 2))
    if (b.endOver)
      defer(events.leaderboard(b.seq).then((leaderboard) => send({ type: 'leaderboard', leaderboard })))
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
    if (b.wicket) defer(notify(db, b))
    return b
  }
  if ((await db.last())?.fixture !== fixture.id) await tick(undefined, 2400)
  let timer: ReturnType<typeof setTimeout>
  async function pump() {
    if (closed) return
    let delay = 500
    try {
      const last = (await tick(undefined, 2400)) ?? (await db.current())
      delay = Math.max(50, 2450 - (Date.now() - last.timestamp))
    } catch {
      console.warn('Simulator retrying after storage error')
    }
    if (!closed) timer = setTimeout(() => void pump(), delay)
  }
  if (options.simulate !== false) void pump()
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
  function changedProfile(userId: number, name: string, deleted = false) {
    send({ type: 'profile', userId, name, deleted })
    defer(db.leaderboard().then((leaderboard) => send({ type: 'leaderboard', leaderboard })))
  }
  app.patch('/api/auth/me', limit(15), async (req, res) => {
    const current = await authorize(db, req)
    const user = await updateProfile(db, current, req.body ?? {})
    if (user.name !== current.name) changedProfile(user.id, user.name)
    res.json({ user })
  })
  app.delete('/api/auth/me', limit(6), async (req, res) => {
    const current = await authorize(db, req)
    await deleteAccount(db, current, req.body?.password)
    changedProfile(current.id, deletedAccount, true)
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
      db.game(b.game),
      db.chats(),
      events.leaderboard(b.seq),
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
    res.json(await tick())
  })
  app.post(base + '/predictions', async (req, res) => {
    res.status(201).json(await db.predict((await authorize(db, req)).id, req.body ?? {}))
  })
  app.get(base + '/predictions', async (req, res) => {
    res.json({ predictions: await db.picks((await authorize(db, req)).id) })
  })
  app.get(base + '/leaderboard', async (_, res) => {
    res.json({ leaderboard: await events.leaderboard((await db.current()).seq) })
  })
  app.get(base + '/chat', async (_, res) => {
    res.json({ chat: await db.chats() })
  })
  app.post(base + '/chat', async (req, res) => {
    const user = await authorize(db, req)
    const text = field(req.body?.text, 280)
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
    res.json(
      await ask(field(req.body?.question, 300), await db.game((await db.current()).game), options.model),
    )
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
      clearTimeout(timer)
      events.close()
      await vite?.close()
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
      await Promise.allSettled(tasks)
      await db.close()
    },
  }
}
