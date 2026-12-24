import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { WebSocket } from 'ws'
import { delivery, minimumSpacingMs, nextDeliveryDelay } from '../server/simulator.ts'
import { hub } from '../server/hub.ts'

test('the next delivery uses the committed timestamp and a bounded lock lead', () => {
  const timestamp = 10000
  // A 350 ms commit and 50 ms acquisition should still produce a 1.9 s gap.
  assert.equal(nextDeliveryDelay(timestamp, timestamp + 350, timestamp - 50), 1500)
  // One unusual lock wait must not trigger an early burst on the next tick.
  assert.equal(nextDeliveryDelay(timestamp, timestamp, timestamp - 2000), minimumSpacingMs)
  assert.equal(nextDeliveryDelay(timestamp, timestamp + 3001), 0)
  assert.equal(nextDeliveryDelay(timestamp, timestamp + 500), 1400)
})

test(
  'concurrent reconnects share reads and replay in order through a racing live ball',
  {
    timeout: 15000,
  },
  async (t) => {
    const server = createServer()
    const balls = [delivery()]
    for (let i = 1; i < 5; i++) balls.push(delivery(balls.at(-1)))
    const fans = 12
    let upgrades = 0
    let headReads = 0
    const reads: number[] = []
    let allowHead!: () => void
    let allowPage!: () => void
    const headGate = new Promise<void>((resolve) => {
      allowHead = resolve
    })
    const pageGate = new Promise<void>((resolve) => {
      allowPage = resolve
    })
    let head = balls[2]
    const events = await hub(server, {
      last: async () => head,
      current: async () => {
        if (upgrades < fans) headReads++
        await headGate
        return head
      },
      since: async (after, through) => {
        reads.push(after)
        await pageGate
        return balls.filter((b) => b.seq > after && b.seq <= through)
      },
      leaderboard: async () => [],
      withCurrentFans: async () => [],
    })
    server.on('upgrade', () => {
      if (++upgrades === fans) allowHead()
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    assert(address && typeof address !== 'string')
    const clients: WebSocket[] = []
    t.after(() => {
      allowHead()
      allowPage()
      for (const client of clients) client.terminate()
      events.close()
      server.close()
    })
    const received = Array.from({ length: fans }, () => [] as number[])
    let complete!: () => void
    const done = new Promise<void>((resolve) => {
      complete = resolve
    })
    await Promise.all(
      received.map(async (ids) => {
        const ws = new WebSocket('ws://127.0.0.1:' + address.port + '/ws?matchId=demo&since=1')
        clients.push(ws)
        ws.on('message', (raw) => {
          ids.push(JSON.parse(raw.toString()).seq)
          if (received.every((seqs) => seqs.at(-1) === 5)) complete()
        })
        await once(ws, 'open')
      }),
    )
    assert.equal(headReads, 1)
    assert.deepEqual(reads, [1])
    // Deliver 5 before 4, while the original [2,3] query is still running.
    head = balls[4]
    events.broadcast(head)
    events.broadcast(balls[3])
    allowPage()
    await done
    assert.deepEqual(reads, [1, 3])
    for (const ids of received) assert.deepEqual(ids, [2, 3, 4, 5])
  },
)
