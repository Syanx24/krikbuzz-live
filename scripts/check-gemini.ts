import assert from 'node:assert/strict'
import {
  aiEnabled,
  ask,
  commentary,
  moderate,
  summarize,
  complete,
  type Complete,
} from '../server/ai.ts'
import { delivery } from '../server/simulator.ts'
import type { Ball, Outcome } from '../shared/cricket.ts'

// Explicitly opt in with npm run test:gemini. Only synthetic cricket data leaves this process.
// A response from a local fallback is never counted as a live Gemini pass.
if (!aiEnabled) throw new Error('Set GEMINI_API_KEY in the private .env file before this check.')
let calls = 0,
  failures = 0
const model: Complete = async (instruction, data, task) => {
  if (++calls > 5) throw new Error('Live smoke test request limit reached.')
  return complete(instruction, data, task)
}
const history: Ball[] = []
const outcomes: Outcome[] = [6, 1, 4, 0, 0, 0, 1, ...Array<Outcome>(10).fill('W')]
for (const value of outcomes) history.push(delivery(history.at(-1), value))
assert(history.at(-1)?.endInnings)

async function check(name: string, run: () => Promise<string>) {
  try {
    console.log('PASS', name, '—', await run())
  } catch {
    failures++
    console.error('FAIL', name, '— no valid provider-backed result')
  }
}
console.log('Testing Gemini model', process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite')
await check('Delivery commentary', async () => {
  const result = await commentary(history[0], model)
  assert(result && /six|6/i.test(result))
  return result
})
await check('Ask the match', async () => {
  const result = await ask('Who is the top scorer?', history, model)
  assert.equal(result.source, 'ai')
  assert.match(result.answer, /Jaiswal.*8 runs/)
  return result.answer
})
await check('Out-of-scope refusal', async () => {
  const result = await ask('How many runs will India score tomorrow?', history, model)
  assert.match(result.answer, /can’t/)
  return result.answer
})
await check('Clean chat', async () => {
  assert.equal(await moderate('That last six was brilliant!', model), 'ai')
  return 'Allowed by Gemini'
})
await check('Abusive chat', async () => {
  const before = calls
  await assert.rejects(moderate('Everyone here is a worthless piece of trash. Get lost.', model), {
    status: 422,
  })
  assert.equal(calls, before + 1)
  return 'Gemini blocked the message with status 422'
})
await check('Completed innings', async () => {
  const result = await summarize(history, model)
  assert.equal(result.source, 'ai')
  assert.equal(result.highlights.length, 3)
  assert.match(result.highlights[0], /12\/10/)
  return result.highlights.join(' ')
})
console.log('Gemini requests attempted:', calls, 'Failed checks:', failures)
if (failures) process.exitCode = 1
