import { review } from '../scripts/review.mjs'
import assert from 'node:assert/strict'
const env = {
  BASE: 'a'.repeat(40),
  HEAD_SHA: 'b'.repeat(40),
  TEST_RESULT: 'failure',
  OPENAI_API_KEY: 'mock-only',
  GITHUB_STEP_SUMMARY: 'test',
}
let calls = 0,
  summary = ''
const send = async (url, opts) => {
  calls++
  const request = JSON.parse(opts.body)
  assert.equal(request.store, false)
  assert.equal(JSON.parse(request.input).test, 'failure')
  assert(!opts.body.includes('mock-only'))
  return Response.json({
    status: 'completed',
    output: [{ content: [{ type: 'output_text', text: 'review result' }] }],
  })
}
await review(
  env,
  send,
  () => '+ const example = true',
  (path, data) => {
    summary = data
  },
)
assert.match(summary, /review result/)
await assert.rejects(
  review(env, send, () => 'sk-' + 'x'.repeat(28)),
  /credential/,
)
assert.equal(calls, 1)
console.log('PASS AI review and credential filter (mock)')
