import { WebSocket } from 'ws'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { Ball } from '../shared/cricket.ts'

const origin = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
const total = Number(process.argv[3] ?? 50)
const count = Number(process.argv[4] ?? 6)
assert(Number.isInteger(total) && total >= 2, 'Run with two or more clients.')
assert(Number.isInteger(count) && count > 0, 'Supply a positive ball count.')
const get = async (path: string) => {
  const res = await fetch(origin + '/api/matches' + path, { signal: AbortSignal.timeout(10000) })
  assert(res.ok)
  return res.json()
}
const start = (await get('')).matches[0].seq
const clients: WebSocket[] = []
const latencies: number[] = []
const sequences = Array.from({ length: total }, () => [] as number[])
let error = ''
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const timer = setTimeout(
  () => {
    console.error('Timed out waiting for balls')
    process.exit(1)
  },
  (count + 10) * 4000,
)
async function connect(index: number, seq: number, replayUntil = seq) {
  const ws = new WebSocket(origin.replace(/^http/, 'ws') + '/ws?matchId=demo&since=' + seq)
  clients[index] = ws
  ws.on('message', (raw) => {
    const b: Ball = JSON.parse(raw.toString())
    if (b.type !== 'ball') return
    if (b.seq !== ++seq) error = 'Gap or duplicate on socket ' + index + ' at ' + b.seq
    sequences[index].push(b.seq)
    if (b.seq > replayUntil) latencies.push(Date.now() - b.timestamp)
  })
  await once(ws, 'open')
}
try {
  await Promise.all(sequences.map((_, i) => connect(i, start)))
  while (!sequences.every((s) => s.length >= count)) await delay(25)
  const worst = Math.max(...latencies)
  console.log(
    `${total} clients, ${latencies.length} live receipts. Maximum ${worst} ms, p95 ${latencies.sort((a, b) => a - b)[Math.floor(latencies.length * 0.95)]} ms.`,
  )
  assert(!error, error)
  console.log('Minimum clock delta (ms):', Math.min(...latencies))
  // Separate OS clocks can disagree by a few milliseconds even on one host.
  assert(
    worst < 1000 && Math.min(...latencies) >= -10,
    'Latency out of range. Check client/server clock sync.',
  )
  clients[0].close()
  await once(clients[0], 'close')
  const since = sequences[0].at(-1)!
  while (sequences[1].at(-1)! < since + 3) await delay(50)
  const expected = (await get('/demo/balls?since=' + since)).balls.map((b: Ball) => b.seq)
  await connect(0, since, expected.at(-1))
  while (sequences[0].at(-1)! <= expected.at(-1)) await delay(50)
  assert.deepEqual(
    sequences[0].filter((seq) => seq > since && seq <= expected.at(-1)),
    expected,
  )
  assert(!error, error)
  console.log(
    `Reconnected and replayed ${expected.length} missed deliveries in order, followed by live play.`,
  )
} finally {
  clearTimeout(timer)
  for (const ws of clients) ws?.terminate()
}
