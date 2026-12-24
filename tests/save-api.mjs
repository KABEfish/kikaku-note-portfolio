import assert from 'node:assert/strict'
import { ApiError } from '../src/api/client.ts'
import { createProposalSaver } from '../src/api/proposals.ts'

const session = { id: 'editor', uid: 'account-uid', mode: 'mock' }
const proposal = {
  id: 'proposal-id',
  stage: '会議提出',
  updated: 123,
  rev: 7,
  chat: ['相談'],
  title: '送信前',
  manual: { title: true },
  customLegacyField: '保持',
}
let request
const save = createProposalSaver(session, async (url, options) => {
  request = { url, ...options }
  return Response.json({ rev: 8 })
})
const pending = save(proposal)
proposal.title = '追加入力'
assert.deepEqual(await pending, { rev: 8 })
assert.equal(request.url, '/api/save')
assert.equal(request.method, 'POST')
assert.equal(request.headers['Content-Type'], 'application/json')
assert.deepEqual(JSON.parse(request.body), {
  ...session,
  proposal: { ...proposal, title: '送信前' },
})
assert.equal(proposal.rev, 7)
assert.equal(proposal.title, '追加入力')

for (const share of [
  { rev: 0, number: null },
  { rev: 1, number: 2, updated: 123, stage: '企画OK' },
  { rev: 2, number: null, updated: 124, stage: '企画OK' },
]) {
  const result = { rev: 8, share }
  assert.deepEqual(
    await createProposalSaver(session, async () => Response.json(result))(proposal),
    result,
  )
}

async function rejects(send, kind, status, code) {
  let calls = 0
  const saver = createProposalSaver(session, async () => {
    calls++
    return send()
  })
  await assert.rejects(saver(proposal), (error) => {
    assert(error instanceof ApiError)
    assert.equal(error.kind, kind)
    assert.equal(error.status, status)
    assert.equal(error.code, code)
    return true
  })
  assert.equal(calls, 1)
  assert.equal(proposal.rev, 7)
}
for (const invalid of [
  null,
  [],
  {},
  ...[0, -1, 1.5, '8', null, Number.MAX_SAFE_INTEGER + 1].map((rev) => ({ rev })),
  ...[
    null,
    {},
    { rev: -1, number: null },
    { rev: 0, number: 0 },
    { rev: 1, number: 1.5 },
    { rev: 1, number: 1, updated: 'bad' },
    { rev: 1, number: 1, stage: 'unknown' },
  ].map((share) => ({ rev: 8, share })),
])
  await rejects(() => Response.json(invalid), 'invalid-response')
await rejects(() => new Response('not JSON'), 'invalid-response', 200)
await rejects(() => {
  throw new TypeError('offline')
}, 'network')
for (const status of [401, 403, 409, 503]) {
  await rejects(() => new Response('not JSON', { status }), 'http', status)
  await rejects(
    () => Response.json({ status: 200, code: 'FAILED' }, { status }),
    'http',
    status,
    'FAILED',
  )
}
console.log('PASS save API, request snapshot, revision and share checks, error classification')
