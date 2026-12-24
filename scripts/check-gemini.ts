import assert from 'node:assert/strict'
import { aiEnabled, ask, commentary, moderate, summarize } from '../server/ai.ts'
import { delivery } from '../server/simulator.ts'

assert(aiEnabled, 'Set GEMINI_API_KEY privately before running this opt-in live check.')
const ball = delivery(undefined, 6)
const line = await commentary(ball)
assert(line, 'Gemini commentary did not pass validation.')
const answer = await ask('Who is the top scorer?', [ball])
assert.equal(answer.source, 'ai')
assert.match(answer.answer, /6 runs/)
assert.equal(await moderate('Great shot!'), 'ai')
const recap = await summarize([ball])
assert.equal(recap.source, 'ai')
assert.equal(recap.highlights.length, 3)
console.log(
  'Gemini returned valid commentary, a grounded answer, a moderation decision and three highlights.',
)
