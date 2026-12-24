import { createApp } from './app.ts'
import { aiEnabled } from './ai.ts'

const { DATABASE_URL, PORT, ADMIN_EMAIL, ADMIN_PASSWORD, REDIS_URL, SIMULATOR } = process.env
const dev = process.argv.includes('--dev')
const local =
  process.argv.includes('--local') || (dev && !DATABASE_URL)
    ? await (await import('../scripts/postgres.ts')).postgres(true)
    : null
const url = local?.url || DATABASE_URL
if (!url) throw Error('Set DATABASE_URL to a PostgreSQL connection string or use npm run local.')
const app = await createApp({
  url,
  interactiveOnly: Boolean(local) && process.argv.includes('--interactive-ai'),
  simulate: SIMULATOR !== 'false',
  // Upgrade every reader before enabling scheduled inserts on a shared database.
  buffered: !!local || process.env.SCHEDULED_REPLAY === 'true',
  admin: ADMIN_EMAIL && ADMIN_PASSWORD ? { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } : undefined,
  redis: REDIS_URL,
  dev,
})
const port = Number(PORT || 3000)
app.server.listen(port, local || dev ? '127.0.0.1' : '0.0.0.0', () =>
  console.log(
    `Krikbuzz Live http://localhost:${port} | ${aiEnabled ? 'AI configured' : 'local match facts'}`,
  ),
)
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, async () => {
    await app.close()
    await local?.stop()
  })
