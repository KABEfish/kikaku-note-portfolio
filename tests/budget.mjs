import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createBudget, cost, rateFor, optimize } from '../src/ai/budget.mjs'

const file = join(mkdtempSync(join(tmpdir(), 'kn-budget-')), 'test.sqlite')
let db = new DatabaseSync(file)
db.exec(`CREATE TABLE proposals(pk,company,creator_uid,mode,id,deleted_at);
 CREATE TABLE messages(proposal_pk,author_uid,seq,role,content);`)
const me = { company: 'publisher', uid: 'editor' }
let time = Date.parse('2026-12-30T23:59:30+09:00')
const clock = () => time
let service = createBudget(db, { clock })
const history = () => service.history(me, 'mock')
const input = { message: '価格は？', mode: 'continue', history: [], current: {} }
const fixture = { answer: '仮案です', drafts: [], suggestions: [], question: null }
function setup(id, message = input.message, mode = 'mock', user = me) {
  db.prepare('INSERT INTO proposals VALUES(?,?,?,?,?,NULL)').run(
    id,
    user.company,
    user.uid,
    mode,
    id,
  )
  db.prepare('INSERT INTO messages VALUES(?,?,0,?,?)').run(id, user.uid, 'user', message)
  return { proposal: id, turn: 1, input: { ...input, message }, fixture }
}
const mini = rateFor('gpt-5-mini', '2026-12-30')
assert.equal(cost(mini, 1000, 200, 100), 405000)
assert.equal(cost(rateFor('gpt-5.4-mini', '2026-12-30'), 1000, 200, 100), 1065000)
assert.equal(cost(undefined, 10, 0, 10), null)
assert.equal(cost(mini, 10, 11, 0), null)
const first = setup('a')
const run = (body) => service.run(me, 'mock', body)
const preview = await run({ input, preview: true })
assert.equal(history().today.count, 0)
const pending = run(first)
assert.equal(history().month.held, preview.estimate)
assert.equal((await run(first)).status, 409)
assert.equal((await service.run({ ...me, uid: 'other' }, 'mock', first)).status, 403)
assert.equal((await pending).status, 200)
assert.equal((await run(first)).reply.answer, fixture.answer)
assert.equal(
  (await run({ ...first, input: { ...input, current: { copy: { value: 'changed' } } } })).status,
  409,
)
assert.equal(history().today.count, 1)
assert.equal(history().month.held, 0)
const spent = history().month.spent
db.close()
db = new DatabaseSync(file)
service = createBudget(db, { clock, yen: 160, daily: 1 })
assert.equal(history().today.count, 1)
assert.equal(history().month.spent, spent)
assert.equal((await run(setup('b'))).status, 429)
time += 60000
assert.equal(history().today.count, 0)
assert.equal(history().month.count, 1)
time += 86400000
assert.equal(history().month.count, 0)
const failure = setup('fail', '/error')
assert.equal((await run(failure)).status, 502)
assert.equal(history().month.held, 0)
assert.equal(history().month.spent, 0)
service = createBudget(db, { clock, personal: preview.estimate, companyLimit: preview.estimate })
const exact = run(setup('exact'))
assert(history().warning)
assert.equal(history().remaining, 0)
const other = { ...me, uid: 'other' }
assert.equal(
  (await service.run(other, 'mock', setup('c', input.message, 'mock', other))).status,
  429,
)
await exact
assert.equal(history().entries.length, 3)
assert.equal((await run(setup('d'))).status, 429)
assert.equal(history().entries.length, 3)
const outcome = optimize({
  ...input,
  message: 'それを変更して',
  history: Array(12).fill({ content: '例' }),
})
assert.equal(outcome.input.history.length, 12)
assert.equal(outcome.limit, 2000)
assert.equal(optimize({ ...input, mode: 'create' }).limit, 4000)
assert.equal(optimize(input).limit, 1000)
assert.equal(service.history(me, 'live').entries.length, 0)
let calls = 0
const timeout = async () => {
  calls++
  throw new DOMException('Timeout', 'TimeoutError')
}
const isolated = createBudget(db, { clock, send: timeout })
const request = setup('timeout', input.message, 'live')
assert.equal((await isolated.run(me, 'live', request, 'test')).status, 502)
assert.equal(isolated.history(me, 'live').entries[0].status, '未確定')
assert(isolated.history(me, 'live').month.held > 0)
assert.equal((await isolated.run(me, 'live', request, 'test')).status, 409)
assert.equal(calls, 1)
const unknown = createBudget(db, { clock, model: 'unknown', send: timeout })
assert.equal(
  (await unknown.run(me, 'live', setup('unknown', input.message, 'live'), 'test')).status,
  429,
)
assert.equal(calls, 1)
const fixed = async () =>
  Response.json({
    model: 'gpt-5-mini-2025-08-07',
    status: 'completed',
    usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 200 }, output_tokens: 100 },
    output: [
      { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(fixture) }] },
    ],
  })
const fixedService = createBudget(db, { clock, send: fixed })
const fixedRequest = setup('fixed', input.message, 'live')
assert.equal((await fixedService.run(me, 'live', fixedRequest, 'test')).status, 200)
assert.equal(fixedService.history(me, 'live').month.spent, (405000 * 150) / 1e9)
assert.equal(
  createBudget(db, { clock, model: 'gpt-5.4-mini' }).history(me, 'live').month.spent,
  (405000 * 150) / 1e9,
)
assert.equal(
  createBudget(db, { clock, personal: history().month.spent / 0.8 }).history(me, 'mock').warning,
  true,
)
const manual = { value: '手動の構成', editedBy: 'user' }
const context = optimize({
  ...input,
  current: {
    structure: manual,
    chapters: { value: '例' },
    copy: { value: '確定', confirmed: true },
  },
})
assert.deepEqual(context.input.current, {
  structure: manual,
  copy: { value: '確定', confirmed: true },
})
db.close()
console.log(
  'PASS rates, reservations, deduplication, permissions, restart, JST day/month, cash limits',
)
