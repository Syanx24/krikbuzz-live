import { and, asc, desc, eq, isNull, lte, sql } from 'drizzle-orm'
import type { Express, RequestHandler } from 'express'
import { authorize } from './auth.ts'
import { balls, specials } from './schema.ts'
import { HttpError, latest, matchLock, type Store } from './store.ts'
import { choices, markets, resolveMarket, type Special } from '../shared/markets.ts'
import type { Ball } from '../shared/cricket.ts'

type Tx = Parameters<Parameters<Store['db']['transaction']>[0]>[0]

async function innings(tx: Tx, b: Ball) {
  const rows = await tx
    .select({ payload: balls.payload })
    .from(balls)
    .where(and(eq(balls.game, b.game), lte(balls.seq, b.seq)))
    .orderBy(asc(balls.seq))
  return rows.map((r) => r.payload).filter((x) => x.innings === b.innings)
}

// Resolve the answer once per practice question. Only ranked over predictions
// earn points, in Store.append.
export async function settleSpecials(tx: Tx, b: Ball) {
  const open = and(
    eq(specials.game, b.game),
    eq(specials.innings, b.innings),
    isNull(specials.points),
    isNull(specials.result),
  )
  const questions = await tx.selectDistinct({ question: specials.question }).from(specials).where(open)
  if (!questions.length) return
  const history = await innings(tx, b)
  const answers = questions
    .map(({ question }) => ({ question, answer: resolveMarket(question, history) }))
    .filter(({ answer }) => answer !== null)
  if (!answers.length) return
  // One database round trip for the entire over while the match lock is held.
  await tx.execute(sql`
    update ${specials} set result = settled.answer
    from jsonb_to_recordset(${JSON.stringify(answers)}::jsonb) as settled(question jsonb, answer int)
    where ${open} and ${specials.question} = settled.question
  `)
}

const fields = {
  game: specials.game,
  innings: specials.innings,
  seq: specials.seq,
  question: specials.question,
  choice: specials.choice,
  result: specials.result,
  // Keep the response shape while hiding obsolete rewards on historical picks.
  points: sql<null>`null::integer`.as('points'),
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
      // Retain early locked wickets even after a full innings of practice picks.
      .limit(200)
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
      if (!question || (question.kind !== 'milestone' && question.over !== over))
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
