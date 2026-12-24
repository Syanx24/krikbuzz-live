import express from 'express'
import helmet from 'helmet'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {HttpError,Store} from './store.ts'
import {authorize,field,login,logout,register,session} from './auth.ts'
import {hub,cursor} from './hub.ts'
import {ask,commentary,moderate,summarize,type Complete} from './ai.ts'
import {subscribe,publicKey,notify} from './push.ts'
import {nextOver,type Ball,type Outcome} from '../shared/cricket.ts'

type Options = {
  path:string, simulate?:boolean, redis?:string, dev?:boolean, model?:Complete,
  admin?:{email:string,password:string}
}

export async function createApp(options:Options) {
  const db=new Store(options.path)
  if (options.admin) {
    const existing=db.one<{role:string}>('SELECT role FROM users WHERE email=?',options.admin.email.toLowerCase())
    if (existing && existing.role!=='admin') throw new Error('Admin email already registered as fan.')
    if (!existing) await register(db,{...options.admin,name:'Match admin'},'admin')
  }
  const app=express()
  const server=createServer(app)
  const events=await hub(server,db,options.redis)
  const send=events.broadcast
  let closed=false
  const tasks=new Set<Promise<void>>()
  function defer(task:Promise<void>) {
    tasks.add(task)
    void task.catch(()=>console.warn('Background enrichment failed')).finally(()=>tasks.delete(task))
  }
  function tick(outcome?:Outcome, interval=0) {
    const b=db.append(outcome,interval)
    if (!b) return
    send(b)
    if (b.endOver) send({type:'leaderboard',leaderboard:db.leaderboard()})
    defer(commentary(b,options.model).then(line=>{
      if (!line || closed) return
      const updated:Ball={...b,commentary:line,source:'ai'}
      db.run('UPDATE balls SET payload=? WHERE seq=?',JSON.stringify(updated),b.seq)
      send({type:'commentary',seq:b.seq,commentary:line})
    }))
    if (b.endInnings) defer(summarize(db.game(b.game),options.model).then(summary=>{
      if (!closed) {db.summary(summary);send(summary)}
    }))
    if (b.wicket) defer(notify(db,b))
    return b
  }
  if (!db.last()) tick()
  const timer=options.simulate===false ? null : setInterval(()=>tick(undefined,2400),100)
  app.disable('x-powered-by')
  app.use(helmet({contentSecurityPolicy:options.dev?false:{directives:{
    'connect-src':["'self'","ws:","wss:"],'upgrade-insecure-requests':null
  }}}))
  app.use(express.json({limit:'8kb'}))
  app.use('/api',(req,res,next)=>{res.set('Cache-Control','no-store');next()})
  app.get('/api/health',(_,res)=>{res.json({status:'ok'})})

  // Limit bursts before hashing passwords or spending provider quota.
  function limit(max:number) {
    const counters=new Map<string,{until:number,n:number}>()
    return (req:express.Request,_:express.Response,next:express.NextFunction)=>{
      const now=Date.now()
      const ip=req.ip??'local'
      const entry=counters.get(ip)
      if (!entry || entry.until<=now) {
        for (const [id,c] of counters) if (c.until<=now) counters.delete(id)
        counters.set(ip,{until:now+60000,n:1})
      } else if (++entry.n>max) throw new HttpError(429,'Too many requests. Try again in a minute.')
      next()
    }
  }
  app.use('/api/auth',limit(60))
  app.post('/api/auth/signup',async(req,res)=>{res.status(201).json(session(db,await register(db,req.body??{})))})
  app.post('/api/auth/login',async(req,res)=>{res.json(session(db,await login(db,req.body??{})))})
  app.post('/api/auth/logout',(req,res)=>{logout(db,req);res.sendStatus(204)})
  app.get('/api/auth/me',(req,res)=>{res.json({user:authorize(db,req)})})
  app.get('/api/matches',(_,res)=>{
    const b=db.last()!
    res.json({matches:[{id:'demo',teams:['India','Australia'],status:'live',seq:b.seq,game:b.game,
      innings:b.innings,over:b.over,score:b.score,nextOver:nextOver(b),target:b.target}]})
  })
  const base='/api/matches/:id'
  app.param('id',(_req,_res,next,id)=>{
    if (id!=='demo') throw new HttpError(404,'Match not found.')
    next()
  })
  app.get(base+'/snapshot',(_,res)=>{
    const b=db.last()!
    res.json({balls:db.game(b.game),chat:db.chats(),leaderboard:db.leaderboard(),summaries:db.summaries()})
  })
  app.get(base+'/balls',async(req,res)=>{
    let seq=cursor(req.query.since)
    const high=db.last()!.seq
    res.type('json').write('{"balls":[')
    let separator=''
    while (seq<high && !res.destroyed) {
      const rows=db.since(seq,high)
      if (!rows.length) break
      const ok=res.write(separator+rows.map(row=>row.payload).join(','))
      separator=','
      seq+=rows.length
      if (!ok) {
        const abort=new AbortController()
        const cancel=()=>abort.abort()
        res.once('close',cancel)
        await once(res,'drain',{signal:abort.signal}).catch(()=>{})
        res.off('close',cancel)
      }
      await new Promise(resolve=>setImmediate(resolve))
    }
    res.end(']}')
  })
  app.post(base+'/simulate',(req,res)=>{
    authorize(db,req,true)
    res.json(tick())
  })
  app.post(base+'/predictions',(req,res)=>{
    res.status(201).json(db.predict(authorize(db,req).id,req.body??{}))
  })
  app.get(base+'/predictions',(req,res)=>{res.json({predictions:db.picks(authorize(db,req).id)})})
  app.get(base+'/leaderboard',(_,res)=>{res.json({leaderboard:db.leaderboard()})})
  app.get(base+'/chat',(_,res)=>{res.json({chat:db.chats()})})
  app.post(base+'/chat',async(req,res)=>{
    const user=authorize(db,req)
    const text=field(req.body?.text,280)
    db.reserve(user.id)
    const moderation=await moderate(text,options.model)
    const timestamp=Date.now()
    const result=db.run('INSERT INTO chat(user,text,timestamp) VALUES(?,?,?)',user.id,text,timestamp)
    const message={type:'chat',id:Number(result.lastInsertRowid),name:user.name,text,timestamp}
    send(message)
    res.status(201).json({...message,moderation})
  })
  app.post(base+'/ask',limit(40),async(req,res)=>{
    res.json(await ask(field(req.body?.question,300),db.game(db.last()!.game),options.model))
  })
  app.get(base+'/push',(_,res)=>{res.json({publicKey})})
  app.post(base+'/push',limit(15),(req,res)=>{
    subscribe(db,req.body?.subscription,req.body?.remove===true)
    res.sendStatus(204)
  })
  app.use('/api',()=>{throw new HttpError(404,'Unknown endpoint.')})
  const vite=options.dev ? await (await import('vite')).createServer({
    server:{middlewareMode:true,hmr:{server,path:'/__hmr'}},appType:'spa'
  }) : null
  app.use(vite ? vite.middlewares : express.static('dist',{index:'index.html'}))
  app.use((err:Error & {status?:number},_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
    if (res.headersSent) {res.end();return}
    const code=err instanceof HttpError ? err.status : err.status===400 || err.status===413 ? err.status : 500
    if (code===500) console.error(err.message)
    res.status(code).json({error:err instanceof HttpError?err.message:code===500?'Server error. Please retry.':'Invalid request body.'})
  })
  return {server,db,tick,async close(){
    closed=true
    if(timer) clearInterval(timer)
    events.close()
    await vite?.close()
    if (server.listening) await new Promise<void>(resolve=>server.close(()=>resolve()))
    await Promise.allSettled(tasks)
    db.db.close()
  }}
}
