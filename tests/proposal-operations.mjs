import assert from 'node:assert/strict'
import { createProposalApi } from '../src/api/proposals.ts'
import {
  createProposalOperations,
  copyProposal,
  saveOfflineCopy,
  trashOffline,
} from '../src/application/proposalOperations.ts'
import { draftInput, parseDraft } from '../src/domain/drafts.ts'
import { snapshot } from '../src/domain/versions.ts'

const session = { id: 'editor', uid: 'u', mode: 'mock' }
function item() {
  const p = {
    id: 'p',
    title: '原本',
    updated: 1,
    stage: '会議提出',
    rev: 7,
    manual: {},
    chat: ['相談', '初回回答', 'タイトル変更'],
    versions: [],
    share: { rev: 3, number: 1 },
  }
  p.versions.push({ values: snapshot(p), label: '初版', time: 1, pos: 0 })
  return p
}
const raw = {
  answer: '回答',
  question: null,
  drafts: [{ key: 'title', value: 'AI案' }],
  suggestions: [],
}
const reply = parseDraft(raw)
const conflict = { status: 409 }
const log = []
let stopped
const queue = {
  flush: async () => {
    log.push('flush')
  },
  keepUnsaved: (p, e) => {
    stopped = { p, e }
  },
  enqueue: () => assert.fail(),
}
const p = item()
const copy = copyProposal(p, '編集者')
assert.notEqual(copy.id, p.id)
assert.equal(copy.title, '原本（コピー）')
assert.equal(copy.versions.length, 1)
assert.deepEqual(copy.chat, [])
assert.equal(copy.share, undefined)
assert.equal(copy.rev, undefined)
const data = [p]
assert.equal(
  saveOfflineCopy(data, copy, () => false),
  false,
)
assert.deepEqual(data, [p])
assert.equal(
  trashOffline(p, true, () => false),
  false,
)
assert.equal(p.deletedAt, undefined)
const failing = createProposalOperations(
  {
    save: async () => {
      throw conflict
    },
  },
  queue,
)
await assert.rejects(failing.insertCopy(data, copy), conflict)
await assert.rejects(failing.trash(p, true), conflict)
assert.equal(data.length, 1)
assert.equal(p.deletedAt, undefined)

const requests = []
const responses = []
const api = createProposalApi(session, async (url, options) => {
  log.push(url)
  requests.push(JSON.parse(options.body))
  const next = responses.shift()
  assert(next, 'unexpected request')
  return next instanceof Response ? next : Response.json(next)
})
const ops = createProposalOperations(api, queue)
log.length = 0
responses.push({ rev: 1 }, { share: { rev: 1, number: 1 } })
await ops.publish(copy, 1)
assert.deepEqual(log, ['flush', '/api/save', '/api/share'])
assert.deepEqual(requests.at(-1), { ...session, proposal: copy.id, number: 1, rev: 1, shareRev: 0 })
responses.push(new Response('', { status: 409 }))
await assert.rejects(ops.publish(copy, null), { status: 409 })
assert.equal(copy.share.number, 1)
responses.push({ share: { rev: 2, number: null } })
await ops.publish(copy, null)
assert.equal(requests.at(-1).shareRev, 1)
assert.equal(copy.share.number, null)
responses.push({ rev: 8, share: { rev: 4, number: null } }, { rev: 9 })
await ops.trash(p, true)
assert(p.deletedAt)
assert.equal(p.share.number, null)
await ops.trash(p, false)
assert.equal(p.deletedAt, null)
assert.equal(requests.at(-1).proposal.rev, 8)

const published = {
  id: 'p',
  creatorId: 'someone',
  editor: '著者',
  number: 1,
  stage: '企画OK',
  updated: 2,
}
responses.push({ data: [published] }, { item: published }, { item: published }, { data: [{}] })
assert.deepEqual(await api.listShared(), [published])
assert.deepEqual(await api.readShared('p'), published)
await assert.rejects(api.readShared('other'), { kind: 'invalid-response' })
await assert.rejects(api.listShared(), { kind: 'invalid-response' })

const input = draftInput(p, p.chat)
responses.push(
  { budget: { remaining: 3, warning: false }, estimate: 1, reason: '' },
  { reply: raw },
  { reply: {} },
)
assert.equal((await api.estimate(input)).remaining, 3)
assert.equal(requests.at(-1).preview, true)
assert.deepEqual(await api.generate(p, input, raw, false), reply)
assert.equal(requests.at(-1).turn, 3)
await assert.rejects(api.generate(p, input, raw, true), { code: 'DRAFT_INVALID' })
assert.equal(requests.at(-1).retry, true)

for (const scenario of [
  'same',
  'different',
  'deleted',
  'invalid',
  'other-user',
  'second-conflict',
]) {
  const local = item()
  const latest = { ...item(), title: '別タブ', rev: 8 }
  if (scenario === 'different') latest.chat.push('別の回答')
  if (scenario === 'deleted') latest.deletedAt = 123
  if (scenario === 'invalid') latest.rev = -1
  log.length = 0
  stopped = undefined
  responses.push(new Response('', { status: 409 }), {
    uid: scenario === 'other-user' ? 'other' : 'u',
    data: [latest],
  })
  if (scenario === 'same') responses.push({ rev: 9 })
  if (scenario === 'second-conflict') responses.push(new Response('', { status: 409 }))
  await ops.saveAnswer(local, reply, 'モック更新')
  assert.equal(local.chat.length, 4)
  assert.match(local.chat.at(-1), /他のタブで更新済み/)
  assert.equal(local.versions.length, 1)
  if (scenario === 'same') {
    assert.deepEqual(log, ['flush', '/api/save', '/api/load', '/api/save'])
    assert.equal(requests.at(-1).proposal.rev, 8)
    assert.equal(local.rev, 9)
    assert.equal(local.title, '別タブ')
    assert.equal(stopped, undefined)
  } else {
    assert.equal(local.title, '原本')
    assert.equal(stopped.p, local)
    assert.equal(stopped.e.status, 409)
    assert.equal(log.length, scenario === 'second-conflict' ? 4 : 3)
  }
  assert.equal(responses.length, 0)
}
// No write before the queue drains. A failed flush cannot expose a copy.
const gate = Promise.withResolvers()
const delayed = createProposalOperations(api, { ...queue, flush: () => gate.promise })
const duplicate = copyProposal(p, '編集者')
const count = requests.length
const pending = delayed.insertCopy(data, duplicate)
assert.equal(requests.length, count)
assert.equal(data.length, 1)
responses.push({ rev: 1 })
gate.resolve()
await pending
assert.equal(data[1], duplicate)
assert.equal(duplicate.rev, 1)
const blocked = createProposalOperations(api, {
  ...queue,
  flush: async () => {
    throw conflict
  },
})
await assert.rejects(blocked.insertCopy(data, copy), conflict)
assert.equal(data.length, 2)
assert.equal(requests.length, count + 1)

const normal = item()
responses.push({ rev: 8 })
await ops.saveAnswer(normal, reply, 'モック更新')
assert.equal(normal.title, 'AI案')
assert.equal(normal.rev, 8)
assert.equal(normal.chat.length, 4)
assert.equal(normal.versions.length, 2)
const offline = item()
responses.push(new Response('', { status: 503 }))
await ops.saveAnswer(offline, reply, 'モック更新')
assert.equal(stopped.p, offline)
assert.equal(stopped.e.status, 503)
assert.equal(offline.chat.length, 4)
assert.equal(offline.rev, 7)
assert.equal(responses.length, 0)
console.log('PASS copies, trash, publishing, draft API and conflict recovery')
