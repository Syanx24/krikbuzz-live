import { createApp } from './app.ts'
import { aiEnabled } from './ai.ts'

const {DB_PATH,PORT,ADMIN_EMAIL,ADMIN_PASSWORD,REDIS_URL,SIMULATOR}=process.env
const app=await createApp({
  path:DB_PATH || './data/krikbuzz.sqlite',
  simulate:SIMULATOR!=='false',
  admin:ADMIN_EMAIL && ADMIN_PASSWORD ? {email:ADMIN_EMAIL,password:ADMIN_PASSWORD}:undefined,
  redis:REDIS_URL,
  dev:process.argv.includes('--dev')
})
const port=Number(PORT||3000)
app.server.listen(port,()=>console.log(`Krikbuzz Live http://localhost:${port} | ${aiEnabled?'AI configured':'local match facts'}`))
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>void app.close())
