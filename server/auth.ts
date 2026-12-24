import { and, eq, gt, lte } from 'drizzle-orm'
import { users, sessions, chat, predictions, quota } from './schema.ts'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { Request } from 'express'
import type { Fan } from '../shared/cricket.ts'
import { ageRanges, deletedAccount, isAvatar, type Preferences } from '../shared/profile.ts'
import { abusive } from './abuse.ts'
import { Store, HttpError } from './store.ts'

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    )
  })
}
function digest(token: string) {
  return createHash('sha256').update(token).digest('hex')
}
export function field(value: unknown, max: number, min = 1) {
  if (
    typeof value !== 'string' ||
    value.trim().length < min ||
    value.length > max ||
    value.includes('\0')
  )
    throw new HttpError(400, `Enter between ${min} and ${max} characters.`)
  return value.trim()
}
const accountFields = {
  id: users.id,
  name: users.name,
  email: users.email,
  role: users.role,
  profile: users.profile,
}
function username(value: unknown) {
  const name = field(value, 40)
  if (abusive(name)) throw new HttpError(422, 'Choose a respectful username.')
  if (
    !/^[\p{L}\p{M}\p{N} _.'’\-]+$/u.test(name) ||
    !/[\p{L}\p{N}]/u.test(name) ||
    name.toLowerCase() === deletedAccount.toLowerCase()
  )
    throw new HttpError(400, 'Choose a username with letters or numbers.')
  return name
}
function preferences(raw: unknown): Preferences {
  if (raw === undefined) return {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new HttpError(400, 'Invalid cricket preferences.')
  const input = raw as Record<string, unknown>
  const profile: Preferences = {}
  if (input.avatar !== undefined) {
    if (!isAvatar(input.avatar)) throw new HttpError(400, 'Choose an available avatar.')
    profile.avatar = input.avatar
  }
  for (const key of ['country', 'team', 'league', 'leagueTeam', 'ageRange'] as const) {
    const value = input[key]
    if (value === undefined || value === '') continue
    const setting = field(value, 48)
    if (/[\p{Cc}\p{Cf}]/u.test(setting)) throw new HttpError(400, 'Invalid cricket preferences.')
    if (key === 'ageRange' && !ageRanges.some((age) => age === setting))
      throw new HttpError(400, 'Choose a listed age range or skip the question.')
    profile[key] = setting
  }
  return profile
}
export async function register(db: Store, body: Record<string, unknown>, role: Fan['role'] = 'fan') {
  const email = field(body.email, 254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.')
  const name = username(body.name)
  const profile = preferences(body.profile)
  field(body.password, 128, 8)
  const salt = randomBytes(16).toString('hex')
  const hash = salt + ':' + (await derive(body.password as string, salt)).toString('hex')
  const [result] = await db.db
    .insert(users)
    .values({ name, email, hash, role, profile })
    .onConflictDoNothing()
    .returning(accountFields)
  if (!result) throw new HttpError(409, 'Email already registered. Sign in instead.')
  return result
}
export async function login(db: Store, body: Record<string, unknown>) {
  const email = field(body.email, 254).toLowerCase()
  field(body.password, 128)
  const [user] = await db.db.select().from(users).where(eq(users.email, email))
  const [salt, hash] = user?.hash.split(':') ?? ['invalid', '']
  const attempt = await derive(body.password as string, salt)
  if (!user || !timingSafeEqual(Buffer.from(hash, 'hex'), attempt))
    throw new HttpError(401, 'Incorrect email or password.')
  const { id, name, role, profile } = user
  return { id, name, email, role, profile }
}
export async function session(db: Store, user: Fan) {
  const token = randomBytes(32).toString('hex')
  await db.db.delete(sessions).where(lte(sessions.expires, Date.now()))
  await db.db
    .insert(sessions)
    .values({ digest: digest(token), user: user.id, expires: Date.now() + 7 * 86400000 })
  return { token, user }
}
export async function authorize(db: Store, req: Request, admin = false) {
  const token = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1]
  if (!token) throw new HttpError(401, 'Sign in to continue.')
  const [user] = await db.db
    .select(accountFields)
    .from(users)
    .innerJoin(sessions, eq(users.id, sessions.user))
    .where(and(eq(sessions.digest, digest(token)), gt(sessions.expires, Date.now())))
  if (!user) throw new HttpError(401, 'Sign in to continue.')
  if (admin && user.role !== 'admin') throw new HttpError(403, 'Admin access required.')
  return user
}
export function logout(db: Store, req: Request) {
  return db.db
    .delete(sessions)
    .where(eq(sessions.digest, digest(req.headers.authorization?.slice(7) ?? '')))
}

// Only the bearer identity can be edited. Email, user ID and role never come from the patch.
export async function updateProfile(db: Store, user: Fan, body: Record<string, unknown>) {
  if (body.name === undefined && body.profile === undefined)
    throw new HttpError(400, 'Supply a username or cricket preferences.')
  const [saved] = await db.db
    .update(users)
    .set({
      name: body.name === undefined ? undefined : username(body.name),
      profile: body.profile === undefined ? undefined : preferences(body.profile),
    })
    .where(eq(users.id, user.id))
    .returning(accountFields)
  if (!saved) throw new HttpError(401, 'Sign in to continue.')
  return saved
}

export async function deleteAccount(db: Store, user: Fan, password: unknown) {
  if (user.role !== 'fan')
    throw new HttpError(403, 'This account is managed by the server administrator.')
  field(password, 128)
  const [current] = await db.db.select({ hash: users.hash }).from(users).where(eq(users.id, user.id))
  if (!current) throw new HttpError(401, 'Sign in to continue.')
  const [salt, hash] = current.hash.split(':')
  if (!timingSafeEqual(Buffer.from(hash, 'hex'), await derive(password as string, salt)))
    throw new HttpError(403, 'Incorrect password. Your account is unchanged.')
  await db.db.transaction(async (tx) => {
    // Lock the parent row before removing dependants. Late writes cannot reattach a message.
    const [locked] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, user.id), eq(users.hash, current.hash), eq(users.role, 'fan')))
      .for('update')
    if (!locked) throw new HttpError(401, 'Sign in to continue.')
    await tx.delete(sessions).where(eq(sessions.user, user.id))
    await tx.delete(predictions).where(eq(predictions.user, user.id))
    await tx.delete(quota).where(eq(quota.user, user.id))
    await tx.update(chat).set({ text: '', user: null, deleted: true }).where(eq(chat.user, user.id))
    // The foreign key on specials deletes those picks in the same transaction.
    await tx.delete(users).where(eq(users.id, user.id))
  })
}
