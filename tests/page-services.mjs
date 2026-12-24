import assert from 'node:assert/strict'
import { createPageServices } from '../src/application/pageServices.ts'
import { stages } from '../src/api/proposals.ts'

const item = (id, updated, editorId = 'me') => ({
  id,
  updated,
  editorId,
  stage: 'ドラフト',
  title: id,
})
const data = [
  item('first', 1),
  item('recent', 3),
  { ...item('trash', 4), deletedAt: 4 },
  item('sample-history-0', 2, 'other'),
  item('sample-other', 0, 'other'),
]
const restored = [],
  renamed = [],
  submitted = []
const source = {
  live: false,
  data,
  longId: 'recent',
  fullId: 'first',
  scenarios: [{ name: '例', steps: [['相談']] }],
  canEdit: (p) => p.editorId === 'me',
  editorId: (p) => p.editorId,
  editorName: (p) => p.editorId,
  submit: (text) => submitted.push(text),
  restore: (p) => restored.push(p.id),
  nameChanged: (name) => renamed.push(name),
  display: (_, v) => String(v),
  report: assert.fail,
}
const offline = createPageServices(source)
assert.equal(offline.session(), undefined)
assert.equal(offline.home().loadShared, undefined)
assert.equal(offline.list().loadShared, undefined)
assert.equal(offline.list().proposals[0].editorId, undefined)
assert.deepEqual(
  offline.home().recent.map((p) => p.id),
  ['recent', 'sample-history-0', 'first', 'sample-other'],
)
assert.equal(offline.home().trials[0].historyId, 'sample-history-0')
offline.list().restore('first')
offline.list().restore('trash')
assert.deepEqual(restored, ['trash'])
offline.home().submit('相談')
assert.deepEqual(submitted, ['相談'])
assert.deepEqual(
  data.map((p) => p.updated),
  [1, 3, 4, 2, 0],
)
assert.throws(() => offline.users())
assert.throws(() => offline.shared('id'))

const member = { id: 'me', name: '担当' }
const published = {
  ...item('sample-history-0', 8),
  number: 2,
  editor: '共有時の名前',
  creatorId: 'other',
  pages: 0,
}
let state = {},
  dialog,
  refreshes = 0
const account = {
  id: 'me',
  name: '担当',
  companyName: '出版社',
  edit: true,
  manage: false,
  users: [member],
  pageSession: {
    queue: { state: () => state, recoveryContents: () => '[]' },
    actions: {},
    api: {
      stages: async () => ({
        counts: Object.fromEntries(stages.map((s) => [s, s === '企画OK' ? 1 : 0])),
        samples: ['sample-history-0'],
      }),
      profile: async (name) => name.trim(),
      users: async () => [{ id: 'me', name: '遅れた応答' }],
    },
    proposals: {
      estimate: async () => ({ remaining: 12, estimate: 1.5, warning: true, reason: '' }),
      listShared: async () => [published],
      readShared: async () => published,
    },
  },
  openDialog: (model) => {
    dialog = model
  },
  updateHeader: () => refreshes++,
}
const pages = createPageServices({ ...source, account })
assert.equal(
  await pages.home().estimate('相談'),
  'モック試算 ・ 今回の予約額 ¥1.50 ・ 残り ¥12.00 ・ 上限の80%以上を使用',
)
assert.equal(pages.session().manage, undefined)
assert.equal(pages.session().save.message, '')
state = { writing: true }
assert.equal(pages.session().save.message, '保存中…')
state = { pending: true, failure: { status: 409, retryable: false } }
assert.equal(pages.session().save.retryable, false)
assert.match(pages.session().save.message, /他のタブ/)
pages.session().recover()
assert.deepEqual(dialog, { kind: 'recovery', contents: '[]' })
const [shared] = await pages.list().loadShared()
assert.equal(shared.editor, '共有時の名前')
assert.equal(shared.editorId, 'other')
assert.equal(shared.sharedVersion, 2)
assert.equal(shared.canRestore, false)
const reader = await pages.shared(published.id).load()
assert(reader.groups.flatMap((g) => g.entries).some((e) => e.text === '0'))
const other = pages.users('other')
assert.equal(other.detail.profile, undefined)
const counts = await other.detail.loadCounts()
assert.equal(counts['ドラフト'], 1)
assert.equal(counts['企画OK'], 1)
const self = pages.users('me')
assert.equal((await self.detail.loadCounts())['ドラフト'], 2)
const controller = new AbortController()
const late = self.load(controller.signal)
controller.abort()
await late
assert.equal(refreshes, 0)
assert.equal(account.name, '担当')
await self.detail.profile.save(' 新しい名前 ')
assert.equal(pages.session().name, '新しい名前')
assert.equal(member.name, '新しい名前')
assert.equal(refreshes, 1)
assert.deepEqual(renamed, ['新しい名前'])
console.log('PASS page services: offline, header, shared versions, stage counts and stale users')
