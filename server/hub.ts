import type { Server } from 'node:http'
import { WebSocket,WebSocketServer } from 'ws'
import { randomUUID } from 'node:crypto'
import type { Store } from './store.ts'
import { HttpError } from './store.ts'

export function cursor(raw:unknown, fallback=0) {
  if (raw===undefined || raw===null) return fallback
  if (typeof raw!=='string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(+raw)) throw new HttpError(400,'Invalid sequence number.')
  return +raw
}

// Batch replay readers independently. Re-read storage on a gap, including lost Redis events.
export async function hub(server:Server,db:Store,url?:string) {
  const wss = new WebSocketServer({noServer:true, maxPayload:4096,perMessageDeflate:false})
  const clients = new Map<WebSocket,{seq:number,alive:boolean,reading:boolean}>()
  let high = db.last()?.seq ?? 0
  const origin = randomUUID()
  let relay:(data:string)=>void = ()=>{}
  let stopRedis = ()=>{}
  function catchUp(ws:WebSocket) {
    const state = clients.get(ws)
    if (!state || state.reading || state.seq>=high || ws.readyState!==WebSocket.OPEN) return
    if (ws.bufferedAmount>512*1024) {
      state.reading=true
      setTimeout(()=>{state.reading=false; catchUp(ws)},20)
      return
    }
    state.reading=true
    for (const row of db.since(state.seq,high)) {
      ws.send(row.payload)
      state.seq++
    }
    state.reading=false
    if (state.seq<high) setImmediate(()=>catchUp(ws))
  }
  function receive(data:string) {
    const event = JSON.parse(data)
    if (event.type==='ball') high=Math.max(high,event.seq)
    for (const [ws,state] of clients) {
      if (ws.readyState!==WebSocket.OPEN) continue
      if (ws.bufferedAmount>2*1024*1024) { ws.terminate(); continue }
      if (event.type==='ball') {
        if (event.seq<=state.seq) continue
        if (event.seq!==state.seq+1 || state.reading) { catchUp(ws); continue }
        state.seq=event.seq
      } else if (event.type==='commentary' && state.seq<event.seq) continue
      ws.send(data)
    }
  }
  if (url) {
    const {createClient}=await import('redis')
    const pub=createClient({url,disableOfflineQueue:true})
    const sub=pub.duplicate()
    for (const client of [pub,sub]) client.on('error',()=>console.warn('Redis connection interrupted'))
    await Promise.all([pub.connect(),sub.connect()])
    const channel='krikbuzz:demo'
    await sub.subscribe(channel,raw=>{
      const msg=JSON.parse(raw)
      if (msg.origin!==origin) receive(msg.data)
    })
    relay=data=>{void pub.publish(channel,JSON.stringify({origin,data})).catch(()=>{})}
    stopRedis=()=>{pub.destroy(); sub.destroy()}
  }
  server.on('upgrade',(req,socket,head)=>{
    try {
      const target=new URL(req.url!,'http://localhost')
      if (target.pathname!=='/ws') {
        if (req.headers['sec-websocket-protocol']==='vite-hmr') return
        socket.destroy()
        return
      }
      if (target.searchParams.get('matchId')!=='demo') throw new Error()
      high=Math.max(high,db.last()?.seq??0)
      const seq=cursor(target.searchParams.get('since'),high)
      if (seq>high) throw new Error()
      wss.handleUpgrade(req,socket,head,ws=>{
        clients.set(ws,{seq,alive:true,reading:false})
        ws.on('pong',()=>{const state=clients.get(ws); if(state) state.alive=true})
        ws.on('error',()=>ws.terminate())
        ws.on('close',()=>clients.delete(ws))
        catchUp(ws)
      })
    } catch { socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n') }
  })
  const heartbeat=setInterval(()=>{
    for (const [ws,state] of clients) {
      if (!state.alive) ws.terminate()
      else {state.alive=false;ws.ping()}
    }
  },20000)
  const repair=setInterval(()=>{
    if (!clients.size) return
    high=Math.max(high,db.last()?.seq??0)
    for (const ws of clients.keys()) catchUp(ws)
  },400)
  return {
    broadcast(event:object) {
      const body=JSON.stringify(event)
      receive(body)
      relay(body)
    },
    close() {
      clearInterval(heartbeat)
      clearInterval(repair)
      for (const ws of clients.keys()) ws.terminate()
      wss.close()
      stopRedis()
    }
  }
}
