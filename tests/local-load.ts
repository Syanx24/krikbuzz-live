import { once } from 'node:events'
import assert from 'node:assert/strict'
import { sql } from 'drizzle-orm'
import { createApp } from '../server/app.ts'
import { postgres } from '../scripts/postgres.ts'

const pg = await postgres()
try {
  const app = await createApp({ url: pg.url, model: async () => undefined })
  try {
    const slow = process.argv.includes('--slow-refill')
    if (slow) {
      // This function exists only inside this disposable PostgreSQL cluster.
      // Stall an actual refill transaction across a scheduled release.
      await app.db.db.execute(sql`
        create table stall_probe (elapsed interval);
        create function delay_refill() returns trigger language plpgsql as $$
        declare began timestamptz := clock_timestamp();
        begin
          perform pg_sleep(2.2);
          insert into stall_probe values (clock_timestamp() - began);
          return new;
        end $$;
        create trigger slow_refill before insert on balls
        for each row when (new.seq = 8) execute function delay_refill();
      `)
    }
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const address = app.server.address()
    if (!address || typeof address === 'string') throw Error('Missing local address')
    process.argv.splice(2, 0, 'http://127.0.0.1:' + address.port)
    await import('./load.ts')
    if (slow) {
      const probe = await app.db.db.execute(sql`
        select extract(epoch from elapsed) * 1000 as ms from stall_probe
      `)
      const ms = Number(probe.rows[0]?.ms)
      assert(ms >= 2200, 'Expected to exercise a real slow write')
      console.log('Verified PostgreSQL refill stall (ms):', Math.round(ms))
    }
  } finally {
    await app.close()
  }
} finally {
  await pg.stop()
}
