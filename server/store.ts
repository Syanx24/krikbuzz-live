import pg from 'pg'
import { gzip, gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { and, asc, desc, eq, gt, lte, isNull, sql, count, inArray } from 'drizzle-orm'
import { delivery } from './simulator.ts'
import { settleSpecials } from './markets.ts'
import { deletedAccount, deletedMessage, type AvatarId } from '../shared/profile.ts'
import {
  fixture,
  leaderboardLimit,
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
import { balls, archives, predictions, users, quota, summaries, chat } from './schema.ts'

// Read the public icon from the current account, never the entire private profile.
const avatar = sql<AvatarId | null>`${users.profile}->>'avatar'`.as('avatar')

async function unpack(encoded: string): Promise<Ball[]> {
  const data = await promisify(gunzip)(Buffer.from(encoded, 'base64'))
  return JSON.parse(data.toString('utf8'))
}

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
export async function latest(db: Database | Parameters<Parameters<Database['transaction']>[0]>[0]) {
  return (await db.select().from(balls).orderBy(desc(balls.seq)).limit(1))[0]?.payload as
    Ball | undefined
}

// The simulator and predictions serialize on the same logical match, including across gateways.
export const matchLock = sql`select pg_advisory_xact_lock(7201, 1)`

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
    if (seq >= through) return []
    const rows = await this.db
      .select()
      .from(balls)
      .where(and(gt(balls.seq, seq), lte(balls.seq, through)))
      .orderBy(asc(balls.seq))
      .limit(limit)
    // A missed compaction can leave regular rows on both sides of an archive.
    // Stop at its boundary so the next cursor reads the archived deliveries.
    const page: Ball[] = []
    for (const row of rows) {
      if (row.seq !== seq + page.length + 1) break
      page.push(row.payload)
    }
    if (page.length) return page
    const [archive] = await this.db
      .select()
      .from(archives)
      .where(and(gt(archives.last, seq), lte(archives.first, seq + 1)))
      .limit(1)
    if (!archive) throw new Error('Missing sequence in stored history')
    return (await unpack(archive.payload)).filter((b) => b.seq > seq && b.seq <= through).slice(0, limit)
  }
  async game(game: number) {
    const rows = await this.db.select().from(balls).where(eq(balls.game, game)).orderBy(asc(balls.seq))
    if (rows.length) return rows.map((r) => r.payload)
    const [archive] = await this.db.select().from(archives).where(eq(archives.game, game))
    return archive ? unpack(archive.payload) : []
  }
  // Never compact an active game or the immediately preceding game. Archive
  // and row removal commit together so concurrent readers always have a source.
  async archiveCompletedGame(game: number) {
    if (game < 1) return
    await this.db.transaction(async (tx) => {
      const current = await latest(tx)
      if (!current || current.game < game + 2) return
      const rows = await tx
        .select()
        .from(balls)
        .where(eq(balls.game, game))
        .orderBy(asc(balls.seq))
        .for('update')
      const last = rows.at(-1)?.payload
      if (!last?.endInnings || last.innings !== 2) return
      const first = rows[0].seq
      if (!rows.every((r, i) => r.seq === first + i && r.payload.seq === r.seq))
        throw Error('Incomplete archive')
      const raw = JSON.stringify(rows.map((r) => r.payload))
      const payload = (await promisify(gzip)(raw)).toString('base64')
      const [saved] = await tx
        .insert(archives)
        .values({ game, first, last: last.seq, payload })
        .returning()
      if (JSON.stringify(await unpack(saved.payload)) !== raw) throw Error('Archive verification failed')
      await tx.delete(balls).where(eq(balls.game, game))
    })
  }
  async append(outcome?: Outcome, interval = 0) {
    return this.db.transaction(async (tx) => {
      await tx.execute(matchLock)
      const previous = await latest(tx)
      if (previous?.fixture === fixture.id && Date.now() - previous.timestamp < interval) return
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
        await settleSpecials(tx, b)
      }
      return b
    })
  }
  async setCommentary(b: Ball, line: string) {
    // Only enrichment fields may change. Never write an old score snapshot
    // back into the event log or replace an already accepted AI response.
    await this.db
      .update(balls)
      .set({
        payload: sql`${balls.payload} || jsonb_build_object('commentary', ${line}::text, 'source', 'ai')`,
      })
      .where(and(eq(balls.seq, b.seq), sql`${balls.payload}->>'source' = 'local'`))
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
  private standings() {
    // Only completed over predictions count. This excludes practice outcomes
    // from points, pick counts and tie-breaks, including legacy bonus rows.
    const total = sql<number>`sum(${predictions.points})::int`
    const exact = sql<number>`count(*) filter (where ${predictions.points} = 10)::int`
    const totals = this.db
      .select({
        id: users.id,
        name: users.name,
        avatar,
        points: total.as('points'),
        played: count().as('played'),
        exact: exact.as('exact'),
      })
      .from(predictions)
      .innerJoin(users, eq(users.id, predictions.user))
      .where(sql`${predictions.points} is not null`)
      .groupBy(users.id)
      .as('totals')
    return { totals, order: [desc(totals.points), desc(totals.exact), asc(totals.id)] }
  }
  async leaderboard(): Promise<Entry[]> {
    const { totals, order } = this.standings()
    return this.db
      .select()
      .from(totals)
      .orderBy(...order)
      .limit(leaderboardLimit)
  }
  async personalStanding(userId: number) {
    const { totals, order } = this.standings()
    // Rank the full field before restricting the result to the authenticated fan.
    const ranked = this.db
      .select({
        id: totals.id,
        name: totals.name,
        avatar: totals.avatar,
        points: totals.points,
        played: totals.played,
        exact: totals.exact,
        rank: sql<number>`row_number() over (order by ${sql.join(order, sql`, `)})::int`.as('rank'),
      })
      .from(totals)
      .as('ranked')
    const [entry] = await this.db.select().from(ranked).where(eq(ranked.id, userId))
    return entry ?? null
  }
  // Cache only scores. Rejoin current identities so changes appear even on a cache hit.
  async withCurrentFans(entries: Omit<Entry, 'name' | 'avatar'>[]): Promise<Entry[]> {
    if (!entries.length) return []
    const rows = await this.db
      .select({ id: users.id, name: users.name, avatar })
      .from(users)
      .where(
        inArray(
          users.id,
          entries.map((e) => e.id),
        ),
      )
    const fans = new Map(rows.map((r) => [r.id, r]))
    return entries.flatMap((entry) => {
      const fan = fans.get(entry.id)
      return fan ? [{ ...entry, ...fan }] : []
    })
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
    // Moderation can take long enough for the author to delete or rename their account.
    return this.db.transaction(async (tx) => {
      const [author] = await tx
        .select({ name: users.name, avatar })
        .from(users)
        .where(eq(users.id, user))
        .for('share')
      if (!author) throw new HttpError(401, 'Sign in to continue.')
      const [message] = await tx
        .insert(chat)
        .values({ user, text, timestamp })
        .returning({ id: chat.id })
      return {
        type: 'chat' as const,
        id: message.id,
        userId: user,
        name: author.name,
        avatar: author.avatar,
        text,
        timestamp,
        deleted: false,
      }
    })
  }
  async deleteChat(user: number, id: number): Promise<Message> {
    const [row] = await this.db
      .update(chat)
      .set({ text: '', deleted: true })
      .where(and(eq(chat.id, id), eq(chat.user, user), eq(chat.deleted, false)))
      .returning({ timestamp: chat.timestamp })
    if (!row) throw new HttpError(404, 'Message unavailable or not yours.')
    const [author] = await this.db
      .select({ name: users.name, avatar })
      .from(users)
      .where(eq(users.id, user))
    return {
      type: 'chat',
      id,
      timestamp: row.timestamp,
      name: author?.name ?? deletedAccount,
      avatar: author?.avatar ?? null,
      userId: author ? user : null,
      text: deletedMessage,
      deleted: true,
    }
  }
  async chats(): Promise<Message[]> {
    const rows = await this.db
      .select({
        id: chat.id,
        userId: chat.user,
        name: users.name,
        avatar,
        text: chat.text,
        timestamp: chat.timestamp,
        deleted: chat.deleted,
      })
      .from(chat)
      .leftJoin(users, eq(users.id, chat.user))
      .orderBy(desc(chat.id))
      .limit(60)
    return rows.reverse().map((row) => ({
      ...row,
      type: 'chat',
      name: row.name ?? deletedAccount,
      text: row.deleted ? deletedMessage : row.text,
    }))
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
