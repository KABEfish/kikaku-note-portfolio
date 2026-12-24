import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { trial } from '../cloud/trial.mjs'
import * as generator from '../src/ai/generate.mjs'

const origin = 'https://kikaku.invalid'
const confirm = 'third-live-trial'
const usage = {
  input_tokens: 1000,
  input_tokens_details: { cached_tokens: 200 },
  output_tokens: 400,
  output_tokens_details: { reasoning_tokens: 50 },
}
const reply = { answer: '確認', drafts: [], suggestions: [], question: null }
const success = {
  status: 'completed',
  model: 'gpt-5.4-mini-2026-03-17',
  usage,
  output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reply) }] }],
}
const sql = new DatabaseSync(':memory:')
function fresh(seed = true) {
  sql.exec('DROP TABLE IF EXISTS ai_replies; DROP TABLE IF EXISTS ai_usage;')
  sql.exec(readFileSync('migrations/0004_ai_usage.sql', 'utf8'))
  sql.exec(readFileSync('migrations/0005_trial_diagnostics.sql', 'utf8'))
  if (seed)
    sql.exec(`INSERT INTO ai_usage(mode,id,proposal,turn,fingerprint,time,day,kind,model,rate,yen,hold,status,ms,before_bytes,after_bytes)
    VALUES('live','first-live-trial','trial',1,'fixed-v1',1798005790918,'2026-12-23','初回生成','gpt-5-mini','{}',150,9029250,'未確定',84,3861,3861),
    ('live','second-live-trial','trial',2,'fixed-v1',1798007989054,'2026-12-23','第2回検証','gpt-5-mini','{}',150,9029250,'未確定',2885,3861,3861)`)
}
fresh()
const db = {
  prepare(query) {
    return {
      bind(...args) {
        const stmt = sql.prepare(query)
        return { first: () => stmt.get(...args), run: () => ({ meta: stmt.run(...args) }) }
      },
    }
  },
  batch(writes) {
    sql.exec('BEGIN')
    try {
      writes.forEach((w) => w.run())
      sql.exec('COMMIT')
    } catch (e) {
      sql.exec('ROLLBACK')
      throw e
    }
  },
}
const env = {
  STAGE: 'dev',
  OPENAI_API_KEY: 'dummy-for-unit-test',
  AI_THIRD_TRIAL_ENABLED: '1',
  DB: db,
}
const post = (body = { confirm }, source = origin) =>
  new Request(origin + '/api/trial', {
    method: 'POST',
    headers: { origin: source, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
let now = Date.parse('2026-12-23T12:00:00Z'),
  calls = 0,
  response = success
const clock = () => now
const send = async (url, init) => {
  calls++
  assert.equal(url, 'https://api.openai.com/v1/responses')
  assert.equal(init.redirect, 'manual')
  const body = JSON.parse(init.body)
  assert.equal(body.store, false)
  assert.equal(body.model, 'gpt-5.4-mini')
  assert.equal(body.max_output_tokens, 4000)
  assert.deepEqual(JSON.parse(body.input).history, [])
  if (response === null) throw Error('network')
  return Response.json(response)
}
const run = (request = post(), config = {}, provider = generator) =>
  trial(request, { ...env, ...config }, provider, send, clock)
const read = async () => (await run(new Request(origin + '/api/trial'))).json()
for (const config of [
  { STAGE: 'demo' },
  { AI_THIRD_TRIAL_ENABLED: undefined },
  { OPENAI_API_KEY: undefined },
  { OPENAI_API_KEY: ' ' },
])
  assert.ok((await run(post(), config)).status >= 400)
assert.equal((await run(post({ confirm, input: 'custom' }))).status, 403)
assert.equal((await run(post({}, 'https://example.invalid'))).status, 403)
assert.equal(
  (await run(post(), {}, { ...generator, requestBody: () => 'x'.repeat(40000) })).status,
  403,
)
assert.equal((await run(post({ confirm: 'first-live-trial' }))).status, 403)
assert.equal(
  (
    await run(post(), {
      AI_TRIAL_ENABLED: '1',
      AI_SECOND_TRIAL_ENABLED: '1',
      AI_THIRD_TRIAL_ENABLED: undefined,
    })
  ).status,
  403,
)
assert.equal((await run(post({ confirm: 'second-live-trial' }))).status, 403)
sql.exec("DELETE FROM ai_usage WHERE id='second-live-trial'")
assert.equal((await run()).status, 409)
fresh(false)
assert.equal((await read()).enabled, false)
assert.equal((await run()).status, 409)
fresh()
sql.exec("UPDATE ai_usage SET status='処理中'")
assert.equal((await run()).status, 409)
sql.exec("UPDATE ai_usage SET status='未確定',hold=660000000")
assert.equal((await read()).enabled, false)
assert.equal((await run()).status, 409)
fresh()
const original = () =>
  sql
    .prepare(
      "SELECT * FROM ai_usage WHERE id IN ('first-live-trial','second-live-trial') ORDER BY id",
    )
    .all()
const before = original()
const preview = await read()
assert.equal(preview.first.heldYen, 1.3543875)
assert.equal(preview.entry, null)
const sample = {
  mode: 'create',
  message: '初めて引き継ぎをする人のための業務整理の本',
  current: {},
  history: [],
}
const size = Buffer.byteLength(generator.requestBody(sample, 'gpt-5.4-mini', 4000))
assert.equal(preview.estimate, (((size + 256) * 750 + 4000 * 4500) * 150) / 1e9)
assert.ok(preview.enabled && preview.estimate <= 4)
assert.equal(calls, 0)
const race = await Promise.all([run(), run()])
assert.deepEqual(race.map((r) => r.status).sort(), [200, 409])
assert.equal(calls, 1)
const report = await read()
assert.equal(report.enabled, false)
assert.deepEqual(original(), before)
assert.deepEqual(report.first, preview.first)
assert.deepEqual(report.second, preview.second)
assert.equal(preview.second.heldYen, 1.3543875)
assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM ai_usage').get().n, 3)
assert.equal(sql.prepare('SELECT id FROM ai_replies').get().id, confirm)
assert.equal(report.entry.status, '成功')
assert.equal(report.entry.reply.answer, reply.answer)
assert.equal(report.entry.amount, 800 * 750 + 200 * 75 + 400 * 4500)
assert.equal(report.entry.heldYen, 0)
assert.equal(report.entry.diagnostics.stage, 'completed')
assert.ok(!JSON.stringify(report).includes(env.OPENAI_API_KEY))
now += 40 * 86400000
assert.equal((await run()).status, 409)
assert.equal(calls, 1)
for (const bad of [
  { ...success, status: 'incomplete' },
  { ...success, output: [] },
]) {
  fresh()
  response = bad
  const { entry } = await (await run()).json()
  assert.equal(entry.status, '失敗')
  assert.equal(entry.amount, report.entry.amount)
  assert.equal(entry.reply, null)
  assert.equal((await run()).status, 409)
}
for (const bad of [
  null,
  { ...success, usage: null },
  { ...success, model: 'unknown' },
  { ...success, usage: { ...usage, input_tokens: -1 } },
]) {
  fresh()
  response = bad
  const { entry } = await (await run()).json()
  assert.equal(entry.status, '未確定')
  assert.equal(entry.heldYen, preview.estimate)
  assert.equal((await run()).status, 409)
}
for (const [simulate, stage, code, http, rid = null] of [
  [
    async () => {
      throw new TypeError('Invalid redirect value. Use manual')
    },
    'transport',
    'INVALID_REDIRECT_MODE',
    null,
  ],
  [
    async () => {
      throw new DOMException('secret', 'TimeoutError')
    },
    'transport',
    'TIMEOUT',
    null,
  ],
  [async () => new Response(null, { status: 307 }), 'http', 'REDIRECT_BLOCKED', 307],
  [
    async () =>
      Response.json(
        { error: { message: env.OPENAI_API_KEY, code: 'invalid_api_key' } },
        { status: 401, headers: { 'x-request-id': 'req_abcd1234' } },
      ),
    'http',
    'API_401_invalid_api_key',
    401,
    'req_abcd1234',
  ],
  [
    async () =>
      Response.json(
        { error: { code: env.OPENAI_API_KEY } },
        { status: 429, headers: { 'x-request-id': env.OPENAI_API_KEY } },
      ),
    'http',
    'API_429',
    429,
  ],
  [async () => new Response(env.OPENAI_API_KEY), 'response', 'RESPONSE_JSON', 200],
  [async () => Response.json({ ...success, output: [] }), 'output', 'NO_TEXT', 200],
  [async () => Response.json({ ...success, usage: null }), 'usage', 'INVALID_USAGE', 200],
]) {
  fresh()
  const { entry } = await (await trial(post(), env, generator, simulate, clock)).json()
  assert.deepEqual(entry.diagnostics, { stage, code, http, requestId: rid, elapsedMs: 0 })
  assert.ok(!JSON.stringify(entry).includes(env.OPENAI_API_KEY))
  assert.equal((await run()).status, 409)
}
fresh()
response = success
const log = console.error
let logged
try {
  console.error = (line) => {
    logged = line
  }
  await assert.rejects(
    run(post(), {
      DB: {
        ...db,
        batch() {
          throw Error(env.OPENAI_API_KEY)
        },
      },
    }),
    /Trial settlement failed/,
  )
} finally {
  console.error = log
}
assert.equal(JSON.parse(logged).event, 'trial_settlement_failed')
assert.ok(!logged.includes(env.OPENAI_API_KEY))
now += 91000
assert.equal((await read()).entry.status, '未確定')
assert.equal((await run()).status, 409)
assert.deepEqual(original(), before)
sql.close()
console.log(
  'PASS one-shot trial, cached usage, invalid outputs, unknown spend and interrupted settlement',
)
