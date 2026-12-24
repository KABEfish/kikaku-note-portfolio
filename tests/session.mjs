import assert from 'node:assert/strict'
import { createSession, createSessionActions } from '../src/application/session.ts'

const requests = []
const responses = []
async function send(path, options) {
  requests.push({ path, body: JSON.parse(options.body), signal: options.signal })
  const result = responses.shift()
  assert.notEqual(result, undefined)
  return result instanceof Response ? result : Response.json(result)
}
const invalid = { kind: 'invalid-response' }
const session = createSession('mock', send)
const account = {
  id: 'a',
  uid: 'u',
  name: '編集者',
  company: 'test',
  companyName: '出版',
  roles: ['editor'],
  edit: true,
  manage: false,
  operator: false,
  budget: false,
  switched: false,
  data: [],
}
const company = { code: 'test', name: '出版', setup: true }
responses.push(company, {}, {}, {}, account)
assert.deepEqual(await session.login.lookup('test'), company)
await session.login.authenticate(company, { id: 'a', password: 'test' })
await session.login.authenticate({ ...company, setup: false }, { id: 'a', password: 'test' })
await session.login.preview()
await assert.rejects(createSession('live', send).login.preview())
const loaded = await session.login.load()
assert.deepEqual(
  requests.map((r) => r.path),
  ['/api/company', '/api/setup', '/api/login', '/api/preview', '/api/load'],
)
assert(requests.every((r) => r.body.mode === 'mock' && !('uid' in r.body)))
for (const bad of [
  { ...account, manage: 1 },
  { ...account, data: [{}] },
  { ...account, roles: [1] },
]) {
  responses.push(bad)
  await assert.rejects(session.login.load(), invalid)
}
const member = { id: 'a', uid: 'u', created: '2026-01-01', name: '編集者', departments: [] }
responses.push({ users: [member] })
const { api, users } = await session.start(loaded, () => {})
assert.deepEqual(users, [member])
assert.deepEqual(requests.at(-1).body, { id: 'a', uid: 'u', mode: 'mock' })
const controller = new AbortController()
responses.push({ users: [{ ...member, departments: null }] }, { name: '新人' }, { counts: {} })
await assert.rejects(api.users(controller.signal), invalid)
assert.equal(requests.at(-1).signal, controller.signal)
assert.equal(await api.profile('新人'), '新人')
await assert.rejects(api.stages('b'), invalid)

const totals = { count: 0, spent: 0, held: 0 }
const budget = {
  today: totals,
  month: totals,
  daily: 5,
  remaining: 1,
  personal: 1,
  warning: false,
  model: 'test',
  yen: 100,
  entries: [],
}
responses.push(budget, { ...budget, entries: [{}] })
assert.deepEqual(await api.usage(), budget)
await assert.rejects(api.usage(), invalid)
responses.push(
  { rev: 'r', companies: [company], departments: [], users: [] },
  { importId: 'x', plan: { users: [{}], memberships: 1, departments: [] } },
  Response.json({ message: '2行目を確認してください' }, { status: 400 }),
)
assert.equal((await api.directory.load('test')).rev, 'r')
await assert.rejects(api.directory.preview('test', 'csv'), invalid)
await assert.rejects(api.directory.preview('test', 'csv'), {
  message: '2行目を確認してください',
  status: 400,
})

let busy = true,
  locked = false,
  reloads = 0
const state = { pending: false, writing: false }
const queue = { state: () => state, flush: async () => {} }
const actions = createSessionActions(
  queue,
  api,
  () => busy,
  () => reloads++,
  (value) => {
    locked = value
  },
)
const count = requests.length
await assert.rejects(actions.logout(), /AI/)
busy = false
queue.flush = async () => {
  throw Error()
}
await assert.rejects(actions.switchTo('b'), /保存/)
assert.equal(locked, false)
queue.flush = async () => {}
state.pending = true
await assert.rejects(actions.logout(), /保存/)
state.pending = false
assert.equal(requests.length, count)
responses.push(Response.json({}, { status: 401 }), {})
await assert.rejects(actions.logout())
assert.equal(locked, false)
assert.equal(reloads, 0)
const gate = Promise.withResolvers()
queue.flush = () => gate.promise
const switching = actions.switchTo('b')
assert.equal(locked, true)
await assert.rejects(actions.logout())
assert.equal(requests.length, count + 1)
gate.resolve()
await switching
assert.equal(reloads, 1)
assert.deepEqual(requests.at(-1).body, { id: 'a', uid: 'u', mode: 'mock', target: 'b' })
assert.equal(responses.length, 0)
console.log('PASS session, identity, response validation, save guard and switch')
