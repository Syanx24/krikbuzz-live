import { once } from 'node:events'
import { createApp } from '../server/app.ts'
import { postgres } from '../scripts/postgres.ts'

const pg = await postgres()
try {
  const app = await createApp({ url: pg.url, model: async () => undefined })
  try {
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const address = app.server.address()
    if (!address || typeof address === 'string') throw Error('Missing local address')
    process.argv.splice(2, 0, 'http://127.0.0.1:' + address.port)
    await import('./load.ts')
  } finally {
    await app.close()
  }
} finally {
  await pg.stop()
}
