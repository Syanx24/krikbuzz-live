import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { delivery } from './simulator.ts'
import { buckets, nextOver, points, type Ball, type Entry, type Message, type Pick, type Summary, type Outcome } from '../shared/cricket.ts'

export class HttpError extends Error {
  status: number
  constructor(status:number, message:string) {
    super(message)
    this.status = status
  }
}

const schema = `
PRAGMA busy_timeout=3000;
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
  hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('fan','admin'))
);
CREATE TABLE IF NOT EXISTS sessions(
  digest TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS balls(
  seq INTEGER PRIMARY KEY, game INTEGER NOT NULL, payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS game_history ON balls(game,seq);
CREATE TABLE IF NOT EXISTS predictions(
  user INTEGER NOT NULL REFERENCES users, game INTEGER NOT NULL, innings INTEGER NOT NULL,
  over INTEGER NOT NULL, bucket TEXT NOT NULL, points INTEGER,
  PRIMARY KEY(user,game,innings,over)
);
CREATE INDEX IF NOT EXISTS outstanding ON predictions(game,innings,over) WHERE points IS NULL;
CREATE TABLE IF NOT EXISTS chat(
  id INTEGER PRIMARY KEY, user INTEGER NOT NULL REFERENCES users, text TEXT NOT NULL, timestamp INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS quota(user INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS expiry ON quota(at);
CREATE TABLE IF NOT EXISTS summaries(
  game INTEGER NOT NULL, innings INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(game,innings)
);
CREATE TABLE IF NOT EXISTS push(endpoint TEXT PRIMARY KEY, subscription TEXT NOT NULL);
`

// All tables belong to the only supported room, demo. Routes reject unknown IDs.
export class Store {
  db: DatabaseSync
  constructor(path:string) {
    if (path !== ':memory:') mkdirSync(dirname(path), {recursive:true})
    this.db = new DatabaseSync(path)
    this.db.exec(schema)
  }
  one<T>(sql:string,...params:SQLInputValue[]) {
    return this.db.prepare(sql).get(...params) as T | undefined
  }
  all<T>(sql:string,...params:SQLInputValue[]) {
    return this.db.prepare(sql).all(...params) as T[]
  }
  run(sql:string,...params:SQLInputValue[]) {
    return this.db.prepare(sql).run(...params)
  }
  atomic<T>(work:()=>T):T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  last():Ball | undefined {
    const row = this.one<{payload:string}>('SELECT payload FROM balls ORDER BY seq DESC LIMIT 1')
    return row && JSON.parse(row.payload)
  }
  since(seq:number, through:number, limit=128) {
    return this.all<{payload:string}>('SELECT payload FROM balls WHERE seq>? AND seq<=? ORDER BY seq LIMIT ?',seq,through,limit)
  }
  game(game:number):Ball[] {
    return this.all<{payload:string}>('SELECT payload FROM balls WHERE game=? ORDER BY seq',game).map(r=>JSON.parse(r.payload))
  }
  append(outcome?:Outcome, interval=0) {
    return this.atomic(()=>{
      const previous = this.last()
      if (previous && Date.now()-previous.timestamp < interval) return
      const b = delivery(previous,outcome)
      this.run('INSERT INTO balls VALUES(?,?,?)', b.seq,b.game,JSON.stringify(b))
      if (b.endOver) {
        for (const bucket of buckets) {
          this.run(`UPDATE predictions SET points=?
            WHERE game=? AND innings=? AND over=? AND bucket=? AND points IS NULL`,
            points(bucket,b.overRuns),b.game,b.innings,b.over,bucket)
        }
      }
      // A chase or all-out can end before an already predicted over.
      if (b.endInnings) this.run('DELETE FROM predictions WHERE game=? AND innings=? AND points IS NULL',b.game,b.innings)
      return b
    })
  }
  predict(user:number,p:Partial<Pick>) {
    return this.atomic(()=>{
      const last = this.last()!
      const {game,innings,over} = nextOver(last)
      if (!p.bucket || !buckets.includes(p.bucket) || !Number.isInteger(p.innings) || !Number.isInteger(p.over))
        throw new HttpError(400,'Choose a valid innings, over and run range.')
      if (p.innings!==innings || p.over!==over || (p.game!==undefined && p.game!==game))
        throw new HttpError(409,'That over is locked. Pick the next open over.')
      const inserted = this.run('INSERT OR IGNORE INTO predictions VALUES (?,?,?,?,?,NULL)',user,game,innings,over,p.bucket)
      if (!inserted.changes) throw new HttpError(409,'You already predicted this over.')
      return {game,innings,over,bucket:p.bucket,points:null}
    })
  }
  picks(user:number) {
    return this.all<Pick>('SELECT game,innings,over,bucket,points FROM predictions WHERE user=? ORDER BY game DESC,innings DESC,over DESC LIMIT 5',user)
  }
  leaderboard() {
    return this.all<Entry>(`SELECT u.id,u.name,SUM(p.points) AS points, COUNT(*) AS played,
      SUM(p.points=10) AS exact FROM predictions p JOIN users u ON p.user=u.id
      WHERE p.points IS NOT NULL GROUP BY u.id ORDER BY points DESC,exact DESC,u.id LIMIT 100`)
  }
  reserve(user:number,now=Date.now()) {
    this.atomic(()=>{
      this.run('DELETE FROM quota WHERE at<=?',now-10000)
      if (this.one<{n:number}>('SELECT count(*) AS n FROM quota WHERE user=?',user)!.n>=5)
        throw new HttpError(429,'Five messages per 10 seconds. Try again shortly.')
      this.run('INSERT INTO quota VALUES (?,?)',user,now)
    })
  }
  chats() {
    return this.all<Message>(`SELECT 'chat' AS type,c.id,u.name,c.text,c.timestamp FROM chat c
      JOIN users u ON c.user=u.id ORDER BY c.id DESC LIMIT 60`).reverse()
  }
  summary(s:Summary) {
    this.run('INSERT OR REPLACE INTO summaries VALUES(?,?,?)',s.game,s.innings,JSON.stringify(s))
  }
  summaries() {
    return this.all<{payload:string}>('SELECT payload FROM summaries ORDER BY game DESC, innings DESC LIMIT 2').map(r=>JSON.parse(r.payload) as Summary)
  }
}
