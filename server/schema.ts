import {
  pgTable,
  serial,
  text,
  integer,
  bigint,
  boolean,
  jsonb,
  primaryKey,
  index,
  check,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import type { Ball, Bucket, Fan, Summary } from '../shared/cricket.ts'
import type { PushSubscription } from 'web-push'
import type { Preferences } from '../shared/profile.ts'

const millis = (name: string) => bigint(name, { mode: 'number' }).notNull()
export const replayChoices = pgTable('replay_choices', {
  digest: text('digest').primaryKey(),
  token: text('token').notNull(),
})
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    hash: text('hash').notNull(),
    role: text('role').$type<Fan['role']>().notNull(),
    profile: jsonb('profile').$type<Preferences>().notNull().default({}),
  },
  (t) => [check('valid_role', sql`${t.role} in ('admin','fan')`)],
)
export const sessions = pgTable(
  'sessions',
  {
    digest: text('digest').primaryKey(),
    user: integer('user_id')
      .notNull()
      .references(() => users.id),
    expires: millis('expires'),
  },
  (t) => [index('session_expiry').on(t.expires)],
)
export const balls = pgTable(
  'balls',
  {
    seq: integer('seq').primaryKey(),
    game: integer('game').notNull(),
    payload: jsonb('payload').$type<Ball>().notNull(),
    pending: boolean('pending').notNull().default(false),
  },
  (t) => [
    index('game_history').on(t.game, t.seq),
    index('pending_delivery').on(t.seq).where(sql`${t.pending}`),
  ],
)
// One lossless, compressed JSON array per archived game. Keep the original
// integer range indexed so a fan can replay from inside any old innings.
export const archives = pgTable('ball_archives', {
  game: integer('game').primaryKey(),
  first: integer('first_seq').notNull(),
  last: integer('last_seq').notNull().unique(),
  payload: text('gzip_base64').notNull(),
})
export const predictions = pgTable(
  'predictions',
  {
    user: integer('user_id')
      .notNull()
      .references(() => users.id),
    game: integer('game').notNull(),
    innings: integer('innings').notNull(),
    over: integer('over').notNull(),
    bucket: text('bucket').$type<Bucket>().notNull(),
    points: integer('points'),
  },
  (t) => [
    primaryKey({ columns: [t.user, t.game, t.innings, t.over] }),
    check('valid_bucket', sql`${t.bucket} in ('0-5','6-10','11+')`),
    index('outstanding')
      .on(t.game, t.innings, t.over)
      .where(sql`${t.points} is null`),
  ],
)
export const specials = pgTable(
  'specials',
  {
    user: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    game: integer('game').notNull(),
    innings: integer('innings').notNull(),
    market: text('market').notNull(),
    seq: integer('seq').notNull(),
    question: jsonb('question').$type<import('../shared/markets.ts').Market>().notNull(),
    choice: integer('choice').notNull(),
    result: integer('result'),
    points: integer('points'),
  },
  (t) => [
    primaryKey({ columns: [t.user, t.game, t.innings, t.market] }),
    index('specials_open')
      .on(t.game, t.innings)
      .where(sql`${t.points} is null`),
  ],
)
export const chat = pgTable(
  'chat',
  {
    id: serial('id').primaryKey(),
    user: integer('user_id').references(() => users.id),
    text: text('text').notNull(),
    deleted: boolean('deleted').notNull().default(false),
    timestamp: millis('timestamp'),
  },
  (t) => [index('chat_owner').on(t.user)],
)
export const quota = pgTable('quota', { user: integer('user_id').notNull(), at: millis('at') }, (t) => [
  index('quota_expiry').on(t.at),
])
export const summaries = pgTable(
  'summaries',
  {
    game: integer('game').notNull(),
    innings: integer('innings').notNull(),
    payload: jsonb('payload').$type<Summary>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.game, t.innings] })],
)
export const push = pgTable('push', {
  endpoint: text('endpoint').primaryKey(),
  subscription: jsonb('subscription').$type<PushSubscription>().notNull(),
})
