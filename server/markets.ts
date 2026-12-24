import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm'
import type { Express, RequestHandler } from 'express'
import { authorize } from './auth.ts'
import { balls, specials } from './schema.ts'
import { HttpError, latest, matchLock, type Store } from './store.ts'
import { choices, markets, resolveMarket, reward, type Special } from '../shared/markets.ts'
import type { Ball } from '../shared/cricket.ts'

type Tx = Parameters<Parameters<Store['db']['transaction']>[0]>[0]

async function innings(tx: Tx, b: Ball) {
  const rows = await tx
    .select({ payload: balls.payload })
    .from(balls)
    .where(eq(balls.game, b.game))
    .orderBy(asc(balls.seq))
  return rows.map((r) => r.payload).filter((x) => x.innings === b.innings)
}

// Called inside the delivery transaction, at the same over boundary as the
// original 10/3/0 competition. Resolve each distinct question once for all fans.
export async function settleSpecials(tx: Tx, b: Ball) {
  const open = and(eq(specials.game, b.game), eq(specials.innings, b.innings), isNull(specials.points))
  const questions = await tx.selectDistinct({ question: specials.question }).from(specials).where(open)
  if (!questions.length) return
  const history = await innings(tx, b)
  for (const { question } of questions) {
    const result = resolveMarket(question, history)
    if (result === null) continue
    await tx
      .update(specials)
      .set({
        result,
        points: sql`case when ${specials.choice}=${result} then ${reward}::integer else 0 end`,
      })
      .where(and(open, eq(specials.question, question)))
  }
}

const fields = {
  game: specials.game,
  innings: specials.innings,
  seq: specials.seq,
  question: specials.question,
  choice: specials.choice,
  result: specials.result,
  points: specials.points,
}

export function specialRoutes(app: Express, base: string, db: Store, limit: RequestHandler) {
  const path = base + '/specials'
  app.get(path, async (req, res) => {
    const fan = await authorize(db, req)
    const picks: Special[] = await db.db
      .select(fields)
      .from(specials)
      .where(eq(specials.user, fan.id))
      .orderBy(desc(specials.seq), asc(specials.market))
      .limit(60)
    res.json({ picks })
  })
  app.post(path, limit, async (req, res) => {
    const fan = await authorize(db, req)
    const { game, innings: side, id, choice, over } = req.body ?? {}
    if (
      !Number.isInteger(game) ||
      !Number.isInteger(side) ||
      typeof id !== 'string' ||
      id.length > 100 ||
      !Number.isInteger(choice)
    )
      throw new HttpError(400, 'Choose a current prediction and an answer.')
    const saved = await db.db.transaction(async (tx) => {
      await tx.execute(matchLock)
      const b = await latest(tx)
      if (!b || game !== b.game || side !== b.innings || b.endInnings)
        throw new HttpError(409, 'That innings has closed.')
      const history = await innings(tx, b)
      const question = markets(history).find((q) => q.id === id)
      if (!question || (question.kind === 'wicket' && question.over !== over))
        throw new HttpError(409, 'The match has moved on. Check the latest question.')
      if (choice < 0 || choice >= choices(question).length)
        throw new HttpError(400, 'Choose one of the available answers.')
      const [pick] = await tx
        .insert(specials)
        .values({
          user: fan.id,
          game: b.game,
          innings: b.innings,
          market: question.id,
          question,
          seq: b.seq,
          choice,
        })
        .onConflictDoNothing()
        .returning(fields)
      if (!pick) throw new HttpError(409, 'You already made this prediction.')
      return pick
    })
    res.status(201).json(saved)
  })
}
