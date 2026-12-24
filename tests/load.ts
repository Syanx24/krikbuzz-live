import { WebSocket } from 'ws'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import type { Ball } from '../shared/cricket.ts'

const origin = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
const total = Number(process.argv[3] ?? 50)
const count = Number(process.argv[4] ?? 6)
assert(Number.isInteger(total) && total >= 2, 'Run with two or more clients.')
assert(Number.isInteger(count) && count > 0, 'Supply a positive ball count.')
async function get(path: string) {
  const res = await fetch(origin + '/api/matches' + path, { signal: AbortSignal.timeout(10000) })
  assert(res.ok, 'Match API returned HTTP ' + res.status)
  return res.json()
}

async function head(): Promise<number> {
  const demo = (await get('')).matches.find((match: { id: string }) => match.id === 'demo')
  assert(Number.isSafeInteger(demo?.seq), 'Expected a demo match with an integer seq.')
  return demo.seq
}

type Receipt = { seq: number; timestamp: number; latency: number }
const clients: (WebSocket | undefined)[] = []
const receipts = Array.from({ length: total }, () => [] as Receipt[])
const cursors: number[] = Array(total).fill(await head())
let failure = ''

async function connect(index: number) {
  const url = origin.replace(/^http/, 'ws') + '/ws?matchId=demo&since=' + cursors[index]
  const ws = new WebSocket(url, { handshakeTimeout: 15000 })
  clients[index] = ws
  ws.on('error', (err) => {
    failure ||= 'Socket ' + index + ' failed. ' + err.message
  })
  ws.on('close', () => {
    if (clients[index] === ws) failure ||= 'Unexpected disconnect on socket ' + index
  })
  ws.on('message', (raw) => {
    const arrived = Date.now()
    try {
      const b: Ball = JSON.parse(raw.toString())
      if (b.type !== 'ball') return
      if (b.seq !== cursors[index] + 1)
        failure ||= 'Gap or duplicate on socket ' + index + ' at ' + b.seq
      if (!Number.isSafeInteger(b.timestamp)) failure ||= 'Invalid timestamp at ' + b.seq
      cursors[index] = b.seq
      receipts[index].push({ seq: b.seq, timestamp: b.timestamp, latency: arrived - b.timestamp })
    } catch {
      failure ||= 'Invalid JSON on socket ' + index
    }
  })
  await once(ws, 'open')
}

async function waitUntil(ready: () => boolean, balls: number) {
  const deadline = performance.now() + balls * 3000 + 10000
  while (!failure && !ready()) {
    assert(performance.now() < deadline, 'Timed out waiting for live deliveries.')
    await delay(25)
  }
  assert(!failure, failure)
}

// Compare arrivals on the same client clock. This spread is independent of
// server clock skew and helps distinguish a shared delay from one slow socket.
function reportFanOut(rows: Receipt[]) {
  const groups = new Map<number, Receipt[]>()
  for (const row of rows) {
    const group = groups.get(row.seq)
    if (group) group.push(row)
    else groups.set(row.seq, [row])
  }
  let widest = 0
  for (const [seq, group] of groups) {
    const arrivals = group.map((r) => r.timestamp + r.latency)
    const spread = Math.max(...arrivals) - Math.min(...arrivals)
    widest = Math.max(widest, spread)
    const times = group.map((r) => r.latency).sort((a, b) => a - b)
    const max = times.at(-1)!
    if (max < 500) continue
    const late = times.filter((ms) => ms >= 1000).length
    console.log(
      `Seq ${seq} · min ${times[0]} ms · p50 ${times[Math.ceil(times.length / 2) - 1]} ms · max ${max} ms` +
        ` · arrival spread ${spread} ms · ${late}/${times.length} at or above 1000 ms`,
    )
  }
  console.log('Largest first-to-last client arrival spread (ms):', widest)
}

function checkLatency(label: string, values: number[]) {
  values.sort((a, b) => a - b)
  const worst = values.at(-1)!
  const p95 = values[Math.ceil(values.length * 0.95) - 1]
  console.log(
    `${label} · ${values.length} receipts · min ${values[0]} ms · p95 ${p95} ms · max ${worst} ms`,
  )
  assert(values[0] >= -10, 'Clock difference exceeds 10 ms. Synchronize the client and server clocks.')
  assert(worst < 1000, 'At least one live receipt took 1000 ms or longer.')
}

try {
  console.log(
    'Latency uses client arrival minus server timestamp. Both wall clocks must be synchronized.',
  )
  await Promise.all(receipts.map((_, i) => connect(i)))
  // A ball may already have been replayed while later sockets were opening.
  const start = await head()
  const end = start + count
  await waitUntil(() => cursors.every((seq) => seq >= end), count)
  const initial = receipts.flat().filter((r) => r.seq > start && r.seq <= end)
  assert.equal(initial.length, total * count)
  reportFanOut(initial)
  checkLatency(
    `${total} clients, seq ${start + 1}–${end}`,
    initial.map((r) => r.latency),
  )

  const dropped = clients[0]!
  clients[0] = undefined
  const closed = once(dropped, 'close')
  dropped.close()
  await closed
  const since = cursors[0]
  await waitUntil(() => cursors[1] >= since + 3, 3)
  const expected: number[] = (await get('/demo/balls?since=' + since)).balls.map((b: Ball) => b.seq)
  assert(expected.length >= 3, 'REST omitted missed deliveries.')
  assert.deepEqual(
    expected,
    Array.from({ length: expected.length }, (_, i) => since + i + 1),
  )
  await connect(0)
  const joined = await head()
  assert(joined >= expected.at(-1)!, 'Server sequence went backwards during reconnect.')
  await waitUntil(() => cursors.every((seq) => seq > joined), 1)
  assert.deepEqual(
    receipts[0].filter((r) => r.seq > since && r.seq <= expected.at(-1)!).map((r) => r.seq),
    expected,
  )
  console.log(
    `Replayed ${expected.length} confirmed missed balls in order. All clients received seq ${joined + 1}.`,
  )
  // Continue measuring uninterrupted clients during the outage and rejoining client after handshake.
  const remaining = receipts.flatMap((rows, i) =>
    rows.filter((r) => r.seq > end && !(i === 0 && r.seq > since && r.seq <= joined)),
  )
  reportFanOut(remaining)
  checkLatency(
    'Live traffic during and after reconnect',
    remaining.map((r) => r.latency),
  )

  const stream = receipts[1].filter((r) => r.seq > start)
  const gaps = stream.slice(1).map((r, i) => r.timestamp - stream[i].timestamp)
  console.log('Maximum interval between server deliveries (ms):', Math.max(...gaps))
  assert(
    gaps.every((ms) => ms >= 0 && ms <= 3000),
    'Demo must produce at least one ball every 3 seconds.',
  )
} finally {
  for (const ws of clients) ws?.terminate()
}
