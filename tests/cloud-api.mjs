import { cloudBudget, requestBytes } from '../cloud/budget.mjs'
import { requestBody } from '../src/ai/generate.mjs'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { api } from '../cloud/api.mjs'
import { createSession } from '../src/application/session.ts'

const sql = new DatabaseSync(':memory:')
for (const name of ['0001_initial', '0002_proposal_stage', '0003_owner', '0004_ai_usage'])
  sql.exec(readFileSync('migrations/' + name + '.sql', 'utf8'))
const db = {
  batch: (statements) => statements.map((s) => s.run()),
  prepare: (q) => ({
    bind: (...args) => {
      const stmt = sql.prepare(q)
      return {
        first: () => stmt.get(...args),
        all: () => ({ results: stmt.all(...args) }),
        run: () => ({ meta: stmt.run(...args) }),
      }
    },
  }),
}
const origin = 'https://example.invalid'
const send = (path, init) =>
  api(new Request(origin + path, { ...init, headers: { ...init.headers, origin } }), db)
const session = createSession('mock', send)
const account = await session.login.load()
assert.deepEqual(account.data, [])
const { proposals } = await session.start(account, () => {})
const p = { id: 'test', stage: 'ドラフト', updated: 1, chat: ['test'], manual: {}, versions: [] }
assert.equal((await proposals.save(p)).rev, 1)
await assert.rejects(proposals.save(p), (e) => e.status === 409)
p.rev = 1
p.chat.push('reply')
assert.equal((await proposals.save(p)).rev, 2)
await assert.rejects(proposals.save(p), (e) => e.status === 409)
assert.deepEqual((await session.login.load()).data[0].chat, p.chat)
assert.equal((await proposals.latest(p.id)).rev, 2)
await assert.rejects(createSession('live', send).login.load(), (e) => e.status === 400)
assert.equal((await api(new Request(origin + '/api/load', { method: 'POST' }), db)).status, 403)
p.chat.push('相談ですか？')
p.rev = 2
await proposals.save(p)
const input = { mode: 'continue', history: [], current: {}, message: p.chat.at(-1) }
const fixture = { answer: 'モック', drafts: [], suggestions: [], question: null }
assert.equal((await proposals.generate(p, input, fixture, false)).lines.at(-1), fixture.answer)
await assert.rejects(proposals.generate(p, input, null, false), (e) => e.status === 400)
const wrong = createSession('mock', (path, init) =>
  send(path, { ...init, body: JSON.stringify({ ...JSON.parse(init.body), uid: 'other' }) }),
)
await assert.rejects(
  wrong.start(account, () => {}),
  (e) => e.status === 403,
)
assert.equal(
  (
    await api(
      new Request(origin + '/api/load', {
        method: 'POST',
        headers: { origin: 'https://other.invalid', 'content-type': 'application/json' },
        body: '{"mode":"mock"}',
      }),
      db,
    )
  ).status,
  403,
)
assert.equal(requestBytes(input), Buffer.byteLength(requestBody(input, 'gpt-5-mini', 1000)))
const initial = await (await session.start(account, () => {})).api.usage()
assert.equal(initial.today.count, 1)
assert.equal(initial.month.held, 0)
assert.ok(initial.month.spent > 0)
assert.equal(initial.daily, 10)
assert.equal(initial.personal, 100)
const preview = await proposals.estimate(input)
assert.ok(preview.estimate > initial.month.spent)
assert.equal(preview.remaining, initial.remaining)
let now = Date.parse('2030-01-31T14:55:00Z')
const budget = cloudBudget(db, () => now)
const stats = async () => (await budget.history()).json()
async function draft(n, change = {}) {
  const proposal = 'demo-' + n
  const item = { ...p, id: proposal, rev: undefined }
  if (!sql.prepare('SELECT 1 FROM proposals WHERE id=?').get(proposal)) await proposals.save(item)
  return budget.draft({ proposal, turn: 3, input, fixture, ...change })
}
for (let n = 0; n < 8; n++) assert.equal((await draft(n)).status, 200)
assert.equal((await stats()).warning, true)
assert.equal((await draft(0, { input: { ...input, mode: 'create' } })).status, 409)
assert.equal((await draft(0, { input: { ...input, message: 'wrong' } })).status, 403)
assert.equal((await draft(8)).status, 200)
const race = await Promise.all([draft(9), draft(10)])
assert.deepEqual(race.map((r) => r.status).sort(), [200, 429])
assert.equal((await stats()).today.count, 10)
assert.equal((await draft(0)).status, 200)
assert.equal((await stats()).today.count, 10)
const spent = (await stats()).month.spent
now += 300000
assert.equal((await stats()).month.spent, 0)
assert.ok(spent > 0)
const batch = db.batch
db.batch = () => {
  throw new Error('interrupted')
}
await assert.rejects(draft(11), /interrupted/)
db.batch = batch
now += 91000
assert.equal((await stats()).entries[0].status, '未確定')
assert.equal((await stats()).month.held, preview.estimate)
assert.equal((await draft(11)).status, 409)
now += 86400000
assert.equal((await stats()).today.count, 0)
assert.equal((await stats()).month.held, preview.estimate)
// Seed prior usage at a 1 yen rate so the final reservation hits exactly 100 yen.
sql
  .prepare("UPDATE ai_usage SET yen=1,hold=? WHERE id='demo-11:3'")
  .run(100e9 - Math.round(preview.estimate * 1e9))
assert.equal((await draft(12)).status, 200)
assert.equal((await draft(13)).status, 429)
assert.equal((await stats()).today.count, 1)
sql.exec(readFileSync('migrations/0005_trial_diagnostics.sql', 'utf8'))
const generator = await import('../src/ai/generate.mjs')
const env = { STAGE: 'dev', OPENAI_API_KEY: 'dummy' }
let calls = 0
const transport = async (url, init) => {
  calls++
  const body = JSON.parse(init.body)
  assert.equal(body.model, 'gpt-5.4-mini')
  assert.equal(body.max_output_tokens, 4000)
  return Response.json({
    status: 'completed',
    model: body.model,
    usage: { input_tokens: 1000, output_tokens: 400, input_tokens_details: { cached_tokens: 200 } },
    output: [
      {
        type: 'message',
        content: [{ type: 'output_text', text: JSON.stringify({ ...fixture, answer: '回答' }) }],
      },
    ],
  })
}
const real = createSession('live', (path, init) =>
  api(
    new Request(origin + path, { ...init, headers: { ...init.headers, origin } }),
    db,
    env,
    generator,
    transport,
  ),
)
const identity = await real.login.load()
assert.deepEqual(identity.data, [])
const active = await real.start(identity, () => {})
assert.equal(identity.companyName, '株式会社みどり書房')
const [editor] = active.users
assert.deepEqual(editor.departments, ['IT編集部'])
assert.equal(editor.created, '2026-12-23 00:00:00')
sql.exec("INSERT INTO owner_profiles VALUES ('takahashi','高橋 葵')")
const book = {
  ...p,
  id: 'interview-book-01',
  stage: '会議提出',
  versions: [{ values: { title: '企画' }, pos: 0, time: 1, label: '初稿' }],
}
sql
  .prepare(
    "INSERT INTO proposals(id,creator_id,stage,body_json,mode) VALUES (?,'takahashi',?,?,'live')",
  )
  .run(book.id, book.stage, JSON.stringify(book))
assert.deepEqual(
  (await active.api.users()).map((u) => u.id),
  ['owner', 'takahashi'],
)
assert.equal((await active.api.stages('takahashi')).counts['会議提出'], 1)
assert.equal((await active.api.stages('owner')).counts['会議提出'], 0)
assert.equal((await active.proposals.listShared()).length, 1)
assert.equal((await active.proposals.readShared(book.id)).chat, undefined)
assert.deepEqual((await real.login.load()).data, [])
assert.equal((await proposals.listShared()).length, 0)
await assert.rejects(active.proposals.save({ ...book, rev: 1 }), (e) => e.status === 409)
const memo = { mode: 'create', message: '業務整理', current: {}, history: [] }
const item = { ...p, id: 'live-one', chat: [memo.message], rev: 0 }
item.rev = (await active.proposals.save(item)).rev
assert.ok(!(await session.login.load()).data.some((x) => x.id === item.id))
assert.match((await active.proposals.estimate(memo)).reason, /停止/)
const generate = () => active.proposals.generate(item, memo, null, false)
await assert.rejects(generate(), (e) => e.status === 403)
env.AI_LIVE_ENABLED = '1'
env.STAGE = 'demo'
await assert.rejects(generate(), (e) => e.status === 400)
env.STAGE = 'dev'
await assert.rejects(active.proposals.generate(p, input, null, false), (e) => e.status === 403)
assert.match(
  (await active.proposals.estimate({ ...memo, message: '大'.repeat(8000) })).reason,
  /4円/,
)
assert.equal(calls, 0)
assert.equal((await generate()).lines.at(-1), '回答')
assert.equal((await generate()).lines.at(-1), '回答')
assert.equal(calls, 1)
const ledger = await active.api.usage()
assert.equal(ledger.today.count, 1)
assert.equal(ledger.month.held, 0)
assert.equal(ledger.month.spent, 0.36225)
// Exercise the actual prompt and reply format without contacting OpenAI.
const targeted = {
  mode: 'continue',
  history: [],
  message: 'タイトル、サブタイトル、企画概要だけを月次集計向けに修正してください。',
  current: {
    title: { value: '表計算入門' },
    subtitle: { value: '月次集計を自動化する' },
    overview: { value: '表計算の基本を学ぶ' },
  },
}
const explanation = 'サブタイトルは「月次集計を自動化する」と用途が明確なため据え置きます。'
const revised = await generator.generate(
  targeted,
  'dummy',
  async (_, init) => {
    const { instructions, input } = JSON.parse(init.body)
    assert.deepEqual(JSON.parse(input).current, targeted.current)
    assert.match(instructions, /指定外は変えず.*具体的な改稿/)
    assert.match(instructions, /draftsから外し、answerで項目名と据え置く具体的な理由/)
    const result = {
      ...fixture,
      answer: explanation,
      drafts: [
        { key: 'title', value: '月次集計のための表計算入門' },
        { key: 'overview', value: '日々の売上から月別の集計表を作る' },
      ],
    }
    return Response.json({
      status: 'completed',
      output: [
        { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(result) }] },
      ],
    })
  },
  'gpt-5.4-mini',
  2000,
)
assert.equal(revised.answer, explanation)
assert.deepEqual(
  revised.drafts.map((d) => d.key),
  ['title', 'overview'],
)
sql.close()
console.log('PASS cloud live isolation, permissions, cap, settlement and replay')
console.log(
  'PASS cloud mock accounting, JST boundaries, exact limit, concurrency, replay and unknown usage',
)
