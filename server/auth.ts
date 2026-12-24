import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { Request } from 'express'
import type { Fan } from '../shared/cricket.ts'
import { Store,HttpError } from './store.ts'

function derive(password:string,salt:string) {
  return new Promise<Buffer>((resolve,reject)=>{
    scrypt(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024},(err,key)=>err?reject(err):resolve(key))
  })
}
function digest(token:string) {
  return createHash('sha256').update(token).digest('hex')
}
export function field(value:unknown,max:number,min=1) {
  if (typeof value!=='string' || value.trim().length<min || value.length>max)
    throw new HttpError(400,`Enter between ${min} and ${max} characters.`)
  return value.trim()
}
export async function register(db:Store,body:Record<string,unknown>,role:Fan['role']='fan') {
  const email = field(body.email,254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400,'Enter a valid email address.')
  const name = field(body.name,40)
  field(body.password,128,8)
  const salt = randomBytes(16).toString('hex')
  const hash = salt+':'+(await derive(body.password as string,salt)).toString('hex')
  const result = db.run('INSERT OR IGNORE INTO users(name,email,hash,role) VALUES(?,?,?,?)',name,email,hash,role)
  if (!result.changes) throw new HttpError(409,'Email already registered. Sign in instead.')
  return {id:Number(result.lastInsertRowid),name,email,role}
}
export async function login(db:Store,body:Record<string,unknown>) {
  const email = field(body.email,254).toLowerCase()
  field(body.password,128)
  const user = db.one<Fan & {hash:string}>('SELECT * FROM users WHERE email=?',email)
  const [salt,hash] = user?.hash.split(':') ?? ['invalid','']
  const attempt = await derive(body.password as string,salt)
  if (!user || !timingSafeEqual(Buffer.from(hash,'hex'),attempt)) throw new HttpError(401,'Incorrect email or password.')
  const {id,name,role} = user
  return {id,name,email,role}
}
export function session(db:Store,user:Fan) {
  const token = randomBytes(32).toString('hex')
  db.run('DELETE FROM sessions WHERE expires<=?',Date.now())
  db.run('INSERT INTO sessions VALUES(?,?,?)',digest(token),user.id,Date.now()+7*86400000)
  return {token,user}
}
export function authorize(db:Store,req:Request,admin=false) {
  const token = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1]
  const user = token && db.one<Fan>(`SELECT id,email,name,role FROM users JOIN sessions ON users.id=sessions.user
    WHERE digest=? AND expires>?`,digest(token),Date.now())
  if (!user) throw new HttpError(401,'Sign in to continue.')
  if (admin && user.role!=='admin') throw new HttpError(403,'Admin access required.')
  return user
}
export function logout(db:Store,req:Request) {
  db.run('DELETE FROM sessions WHERE digest=?',digest(req.headers.authorization?.slice(7)??''))
}
