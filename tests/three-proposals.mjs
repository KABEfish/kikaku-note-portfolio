import assert from 'node:assert/strict'
import { createAssets } from '../app.js'
import { draftInput, parseDraft, applyDraft } from '../src/domain/drafts.ts'
import { snapshot } from '../src/domain/versions.ts'
import { optimize, rateFor } from '../src/ai/pricing.mjs'
import { requestBody } from '../src/ai/generate.mjs'

// Local fixtures only. Serialize the request but never transmit it.
const { scenarios, consult, verificationCases, mockResponse } = createAssets(
  [],
  '担当',
  false,
  new Map(),
  true,
)
const liveData = []
const live = createAssets(liveData, '担当', true, new Map(), true)
assert.deepEqual(liveData, [])
assert.deepEqual(live.scenarios, [])
assert.deepEqual(live.verificationCases, [])
await assert.rejects(
  live.mockResponse({ scenario: 0, chat: [scenarios[0].steps[0][0]] }),
  /固定応答/,
)
const model = 'gpt-5.4-mini'
const rate = rateFor(model, '2026-12-23')
assert.equal(scenarios.length, 3)
assert.equal(verificationCases.length, 3)
for (const [scenario, { name, steps }] of scenarios.entries()) {
  const p = { scenario, manual: {}, chat: [], versions: [] }
  let before = 0,
    after = 0,
    raw = 0,
    reduced = 0
  const size = (input, limit) => Buffer.byteLength(requestBody(input, model, limit))
  async function run(message, limit, stable = false) {
    const previous = snapshot(p),
      count = p.versions.length
    p.chat.push(message)
    const input = draftInput(p, p.chat),
      plan = optimize(input)
    assert.equal(plan.limit, limit)
    before += plan.before
    after += plan.after
    raw += size(input, limit)
    reduced += size(plan.input, limit)
    assert.deepEqual(plan.input.current.target, input.current.target)
    if (p.manual.title)
      assert.deepEqual(plan.input.current.title, { value: p.title, editedBy: 'user' })
    const reply = parseDraft(await (await mockResponse(p)).json(), true)
    assert.ok(reply)
    applyDraft(p, reply, 'モック更新')
    if (stable) {
      assert.deepEqual(snapshot(p), previous)
      assert.equal(p.versions.length, count)
    }
    return p.chat.at(-1)
  }
  await run(steps[0][0], 4000)
  assert.equal(p.title, steps[0][2].title)
  await run(consult, 1000, true)
  await run(steps[1][0], 2000)
  await run(steps[2][0], 2000)
  assert.equal(p.copy, steps[2][2].copy)
  for (const [i, [, message]] of verificationCases.entries()) {
    assert.match(
      await run(message, 1000, true),
      [/仮案/, /確認できる記録がありません/, /実売データがありません/][i],
    )
  }
  const manual = '手入力・' + name
  p.title = manual
  p.manual.title = true
  assert.match(await run(steps[3][0], 2000, true), /タイトルの代案/)
  await run(steps[4][0], 2000)
  assert.equal(p.outcome, steps[4][2].outcome)
  assert.equal(p.target, steps[1][2].target)
  assert.equal(p.title, manual)
  assert.ok(after < before && reduced < raw)
  // Separate probe outside the measured sequence, within the six-turn window.
  const decision = '読者は' + p.target + 'で確定'
  const input = draftInput(p, [decision, '了解', ...p.chat.slice(-10), 'コピーを変更'])
  assert.equal(optimize(input).input.history[0].content, decision)
  console.log(name, {
    before,
    after,
    raw,
    reduced,
    estimatedYenSaved: (((raw - reduced) / 3) * rate.input * 150) / 1e9,
  })
}
