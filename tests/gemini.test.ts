import { test } from 'node:test'
import { once } from 'node:events'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { GoogleGenAI } from '@google/genai'
import { ask, commentary, geminiCompletion, moderate, summarize } from '../server/ai.ts'
import { delivery } from '../server/simulator.ts'

test('Gemini SDK adapter sends four bounded tasks and ignores fabricated numbers', async (t) => {
  const outputs = ['2,0', 'top', 'BLOCK', '0,2', '1,999']
  const instructions: string[] = []
  const provider = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    const payload = JSON.parse(raw)
    instructions.push(payload.systemInstruction.parts[0].text)
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        candidates: [
          { content: { role: 'model', parts: [{ text: outputs.shift() }] }, finishReason: 'STOP' },
        ],
      }),
    )
  })
  provider.listen(0, '127.0.0.1')
  await once(provider, 'listening')
  t.after(() => {
    provider.close()
  })
  const addr = provider.address()
  assert(addr && typeof addr !== 'string')
  const model = geminiCompletion(
    new GoogleGenAI({
      apiKey: 'testing-localhost',
      httpOptions: { baseUrl: 'http://127.0.0.1:' + addr.port },
    }),
  )
  const b = delivery(undefined, 6)
  assert.match((await commentary(b, model))!, /six/i)
  assert.equal((await ask('Who is the top scorer?', [b], model)).source, 'ai')
  await assert.rejects(moderate('this needs review', model), { status: 422 })
  const summary = await summarize([b], model)
  assert.equal(summary.highlights.length, 3)
  assert.equal(summary.source, 'ai')
  assert.equal(await commentary(b, model), undefined)
  assert.equal(new Set(instructions).size, 4)
})
