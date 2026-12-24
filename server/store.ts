import pg from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { and, asc, desc, eq, gt, lte, isNull, sql, count } from 'drizzle-orm'
import { delivery } from './simulator.ts'
import {
  nextOver,
  buckets,
  points,
  type Ball,
  type Pick,
  type Entry,
  type Summary,
  type Message,
  type Outcome,
} from '../shared/cricket.ts'
import { balls, predictions, users, quota, summaries, chat } from './schema.ts'

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function database(connectionString: string) {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5000,
    statement_timeout: 8000,
  })
  pool.on('error', () => console.error('Idle PostgreSQL connection lost'))
  return drizzle(pool)
}
type Database = ReturnType<typeof database>
async function latest(db: Database | Parameters<Parameters<Database['transaction']>[0]>[0]) {
  return (await db.select().from(balls).orderBy(desc(balls.seq)).limit(1))[0]?.payload as
    Ball | undefined
}

// The simulator and predictions serialize on the same logical match, including across gateways.
const matchLock = sql`select pg_advisory_xact_lock(7201, 1)`

export class Store {
  db: Database
  constructor(url: string) {
    this.db = database(url)
  }
  async migrate() {
    const client = await this.db.$client.connect()
    try {
      await client.query('select pg_advisory_lock(7201, 0)')
      await migrate(drizzle(client), { migrationsFolder: './drizzle' })
    } finally {
      try {
        await client.query('select pg_advisory_unlock(7201, 0)')
      } finally {
        client.release(true)
      }
    }
  }
  close() {
    return this.db.$client.end()
  }
  last() {
    return latest(this.db)
  }
  async current() {
    const last = await this.last()
    if (!last) throw new HttpError(503, 'The match is starting.')
    return last
  }
  async since(seq: number, through: number, limit = 128) {
    const rows = await this.db
      .select()
      .from(balls)
      .where(and(gt(balls.seq, seq), lte(balls.seq, through)))
      .orderBy(asc(balls.seq))
      .limit(limit)
    return rows.map((r) => r.payload)
  }
  async game(game: number) {
    return (await this.db.select().from(balls).where(eq(balls.game, game)).orderBy(asc(balls.seq))).map(
      (r) => r.payload,
    )
  }
  async append(outcome?: Outcome, interval = 0) {
    return this.db.transaction(async (tx) => {
      await tx.execute(matchLock)
      const previous = await latest(tx)
      if (previous && Date.now() - previous.timestamp < interval) return
      const b = delivery(previous, outcome)
      await tx.insert(balls).values({ seq: b.seq, game: b.game, payload: b })
      if (b.endOver) {
        const where = and(
          eq(predictions.game, b.game),
          eq(predictions.innings, b.innings),
          isNull(predictions.points),
        )
        await tx
          .update(predictions)
          .set({
            points: sql`case ${predictions.bucket}
          when '0-5' then ${points('0-5', b.overRuns)}::integer
          when '6-10' then ${points('6-10', b.overRuns)}::integer
          else ${points('11+', b.overRuns)}::integer end`,
          })
          .where(and(where, eq(predictions.over, b.over)))
        if (b.endInnings) await tx.delete(predictions).where(where)
      }
      return b
    })
  }
  async setCommentary(b: Ball, line: string) {
    await this.db
      .update(balls)
      .set({ payload: { ...b, commentary: line, source: 'ai' } })
      .where(eq(balls.seq, b.seq))
  }
  predict(user: number, p: Partial<Pick>) {
    return this.db.transaction(async (tx) => {
      await tx.execute(matchLock)
      const last = (await latest(tx))!
      const { game, innings, over } = nextOver(last)
      if (
        !p.bucket ||
        !buckets.includes(p.bucket) ||
        !Number.isInteger(p.innings) ||
        !Number.isInteger(p.over)
      )
        throw new HttpError(400, 'Choose a valid innings, over and run range.')
      if (p.innings !== innings || p.over !== over || (p.game !== undefined && p.game !== game))
        throw new HttpError(409, 'That over is locked. Pick the next open over.')
      const pick = { game, innings, over, bucket: p.bucket, points: null }
      const saved = await tx
        .insert(predictions)
        .values({ ...pick, user })
        .onConflictDoNothing()
        .returning()
      if (!saved.length) throw new HttpError(409, 'You already predicted this over.')
      return pick
    })
  }
  async picks(user: number): Promise<Pick[]> {
    const p = predictions
    return this.db
      .select({ game: p.game, innings: p.innings, over: p.over, bucket: p.bucket, points: p.points })
      .from(p)
      .where(eq(p.user, user))
      .orderBy(desc(p.game), desc(p.innings), desc(p.over))
      .limit(5)
  }
  async leaderboard(): Promise<Entry[]> {
    const total = sql<number>`sum(${predictions.points})::int`
    const exact = sql<number>`count(*) filter (where ${predictions.points}=10)::int`
    return this.db
      .select({ id: users.id, name: users.name, points: total, played: count(), exact })
      .from(predictions)
      .innerJoin(users, eq(users.id, predictions.user))
      .where(sql`${predictions.points} is not null`)
      .groupBy(users.id)
      .orderBy(desc(total), desc(exact), asc(users.id))
      .limit(100)
  }
  async reserve(user: number) {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(7202,${user}::int)`)
      const now = Date.now()
      await tx.delete(quota).where(lte(quota.at, now - 10000))
      const [row] = await tx.select({ n: count() }).from(quota).where(eq(quota.user, user))
      if (row.n >= 5) throw new HttpError(429, 'Five messages per 10 seconds. Try again shortly.')
      await tx.insert(quota).values({ user, at: now })
    })
  }
  async insertChat(user: number, text: string, timestamp: number) {
    const [message] = await this.db
      .insert(chat)
      .values({ user, text, timestamp })
      .returning({ id: chat.id })
    return message.id
  }
  async chats(): Promise<Message[]> {
    const rows = await this.db
      .select({ id: chat.id, name: users.name, text: chat.text, timestamp: chat.timestamp })
      .from(chat)
      .innerJoin(users, eq(users.id, chat.user))
      .orderBy(desc(chat.id))
      .limit(60)
    return rows.reverse().map((row) => ({ ...row, type: 'chat' }))
  }
  async summary(s: Summary) {
    await this.db
      .insert(summaries)
      .values({ game: s.game, innings: s.innings, payload: s })
      .onConflictDoUpdate({ target: [summaries.game, summaries.innings], set: { payload: s } })
  }
  async summaries() {
    return (
      await this.db
        .select()
        .from(summaries)
        .orderBy(desc(summaries.game), desc(summaries.innings))
        .limit(2)
    ).map((r) => r.payload)
  }
}
