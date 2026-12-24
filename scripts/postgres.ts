import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { rm } from 'node:fs/promises'
import EmbeddedPostgres from 'embedded-postgres'
import { randomBytes, randomInt } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

// Development/test only. Production takes a managed DATABASE_URL.
export async function postgres(persistent = false) {
  const dir = persistent ? resolve('data/pg') : mkdtempSync(join(tmpdir(), 'krikbuzz-pg-'))
  const passwordFile = resolve('data/pg-password')
  const port = persistent ? 55432 : randomInt(20000, 45000)
  const password =
    persistent && existsSync(passwordFile)
      ? readFileSync(passwordFile, 'utf8')
      : randomBytes(24).toString('hex')
  if (persistent && !existsSync(passwordFile)) {
    mkdirSync('data', { recursive: true })
    writeFileSync(passwordFile, password, { flag: 'wx', mode: 0o600 })
  }
  const cluster = new EmbeddedPostgres({
    databaseDir: dir,
    user: 'postgres',
    password,
    port,
    persistent: true,
    authMethod: 'scram-sha-256',
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-c', 'shared_buffers=16MB', '-c', 'listen_addresses=127.0.0.1'],
    onLog: () => {},
    onError: () => {},
  })
  if (!existsSync(join(dir, 'PG_VERSION'))) await cluster.initialise()
  // The package's Windows stop routine uses taskkill, which can strand a child
  // process. Use PostgreSQL's own control utility for clean shutdown there.
  const win = process.platform === 'win32'
  const control = resolve('node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe')
  async function run(args: string[]) {
    const child = spawn(control, args, { stdio: 'ignore', windowsHide: true })
    const [code] = await once(child, 'exit')
    if (code !== 0) throw Error('PostgreSQL ' + args[0] + ' failed. Check ' + join(dir, 'server.log'))
  }
  if (win) {
    await run([
      'start',
      '-D',
      dir,
      '-l',
      join(dir, 'server.log'),
      '-w',
      '-o',
      '-p ' + port + ' -c shared_buffers=16MB -c listen_addresses=127.0.0.1',
    ])
  } else await cluster.start()
  const base = 'postgresql://postgres:' + password + '@127.0.0.1:' + port + '/'
  return {
    url: base + 'postgres',
    async fresh() {
      const name = 'test_' + randomBytes(6).toString('hex')
      const admin = cluster.getPgClient('postgres', '127.0.0.1')
      await admin.connect()
      try {
        await admin.query('CREATE DATABASE ' + admin.escapeIdentifier(name))
      } finally {
        await admin.end()
      }
      return base + name
    },
    async stop() {
      if (win) await run(['stop', '-D', dir, '-m', 'fast', '-w'])
      else await cluster.stop()
      if (!persistent) await rm(dir, { recursive: true, force: true, maxRetries: 12, retryDelay: 200 })
    },
  }
}
