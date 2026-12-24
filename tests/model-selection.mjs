import assert from 'node:assert/strict'
import { generate } from '../src/ai/generate.mjs'
const missing = () => Response.json({ error: { code: 'model_not_found' } }, { status: 404 })
const calls = []
await assert.rejects(
  generate({}, 'test', async (url) => {
    calls.push(url)
    return missing()
  }),
  /model_not_found/,
)
assert.equal(calls.length, 1)
for (const status of [401, 429, 500]) {
  let n = 0
  await assert.rejects(
    generate({}, 'test', async () => {
      n++
      return Response.json({}, { status })
    }),
    new RegExp('API_' + status),
  )
  assert.equal(n, 1)
}
console.log('model selection passed')
