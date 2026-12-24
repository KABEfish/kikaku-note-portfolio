import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  draftKeys,
  suggestionKeys,
  draftInput,
  parseDraft,
  applyDraft,
} from '../src/domain/drafts.ts'
import { snapshot } from '../src/domain/versions.ts'

const schema = JSON.parse(
  readFileSync(new URL('../prompts/response.schema.json', import.meta.url)),
).properties
assert.deepEqual(
  [...draftKeys].sort(),
  schema.drafts.items.anyOf.flatMap((s) => s.properties.key.enum).sort(),
)
assert.deepEqual([...suggestionKeys].sort(), schema.suggestions.items.properties.key.enum.sort())

const title = { key: 'title', value: 'タイトル案' }
const chapter = { number: 1, title: '導入', content: '事例' }
const chapters = { key: 'chapters', value: [chapter] }
const base = { answer: '回答', drafts: [], suggestions: [], question: null }
const reply = (...drafts) => parseDraft({ ...base, drafts })
for (const bad of [
  title,
  { key: 'unknown', value: 'x' },
  { key: 'editor', value: 'A' },
  { key: 'priceBase', value: '1000' },
  { key: '__proto__', value: 'x' },
  { key: 'copy', value: 1 },
  { key: 'copy', value: ' ' },
  null,
  ...[[], 'text', [null], [{ ...chapter, number: 2 }], [{ ...chapter, title: '' }]].map(
    (value) => ({ key: 'chapters', value }),
  ),
])
  assert.equal(reply(title, bad), undefined)
for (const bad of [
  null,
  {},
  { ...base, question: 1 },
  { ...base, answer: {} },
  { ...base, suggestions: [{}] },
])
  assert.equal(parseDraft(bad), undefined)

const p = {
  chat: ['相談'],
  versions: [],
  manual: { copy: true },
  copy: '',
  title: '既存',
  editor: '立案者',
  priceBase: '1000',
}
p.base = snapshot(p)
const suggestion = { key: 'priceBase', proposal: '2000円', reason: '類書' }
const legacy = { ...base, suggestions: [{ proposal: '2000円', reason: '類書' }] }
assert.equal(parseDraft(legacy), undefined)
assert.match(parseDraft(legacy, true).lines.at(-1), /2000円/)
assert.equal(parseDraft({ ...base, unexpected: true }), undefined)
assert.equal(parseDraft({ ...base, suggestions: [{ ...suggestion, key: 'editor' }] }), undefined)
const parsed = parseDraft({
  ...base,
  drafts: [title, { key: 'copy', value: 'コピー案' }, chapters],
  suggestions: [suggestion],
  question: '次は？',
  model: 'test',
})
applyDraft(p, parsed, 'モック更新')
assert.equal(p.title, '既存')
assert.equal(p.copy, '')
assert.equal(p.priceBase, '1000')
assert.deepEqual(JSON.parse(p.chapters), [chapter])
assert.match(p.chat[1], /タイトルの代案：タイトル案/)
assert.match(p.chat[1], /1行コピーの代案：コピー案/)
assert.match(p.chat[1], /候補：2000円（類書）/)
assert.match(p.chat[1], /次は？$/)
assert.equal(p.versions.length, 1)
assert.equal(p.versions[0].pos, 2)
assert.equal(p.versions[0].label, 'モック更新')

const input = draftInput(p, [...p.chat, '修正'])
assert.equal(input.current.copy.editedBy, 'user')
assert.equal(input.current.chapters.value, '第1章　導入\n事例')
assert.equal(input.current.editor, undefined)
assert.equal(input.current.priceBase, undefined)
assert.equal(input.mode, 'continue')
assert.equal(input.message, '修正')
assert.equal(draftInput({}, ['相談']).mode, 'create')
assert.equal(
  draftInput(
    {},
    Array.from({ length: 15 }, (_, i) => String(i)),
  ).history[0].content,
  '2',
)

for (const conflict of [true, false]) {
  const target = structuredClone(p)
  target.chat.push('タイトル変更')
  applyDraft(target, reply(title), 'AI更新', conflict)
  if (conflict) {
    assert.equal(target.title, '既存')
    assert.match(target.chat.at(-1), /他のタブで更新済み/)
    assert.equal(target.versions.length, 1)
  } else {
    assert.equal(target.title, 'タイトル案')
    assert.equal(target.versions.length, 2)
    target.chat.push('同じ案')
    applyDraft(target, reply(title), 'AI更新')
    assert.equal(target.versions.length, 2)
  }
}
delete p.manual
p.chat.push('旧企画')
applyDraft(p, reply(title), 'AI更新')
assert.equal(p.title, '既存')
assert.equal(p.versions.length, 1)
console.log('PASS draft contract, manual edits, legacy proposals, conflicts and versioning')

const edit = (message, drafts, answer = '回答', conflict = false) => {
  const item = {
    chat: ['新規', '初稿', message],
    manual: { copy: true },
    versions: [],
    title: '入門',
    subtitle: '基礎',
    overview: '概要',
    copy: '手動',
  }
  applyDraft(item, parseDraft({ ...base, answer, drafts }), 'AI更新', conflict)
  assert.equal(item.chat.length, 4)
  return { item, report: item.chat.at(-1).split('【アプリの確認結果】').at(-1) }
}
const sameTitle = { key: 'title', value: '入門' }
const revised = [
  { key: 'subtitle', value: '実践' },
  { key: 'overview', value: '新概要' },
]
const request =
  '題材を絞ります。タイトル、サブタイトル、企画概要だけを修正してください。それ以外は変更しないでください。'
const result = edit(request, [sameTitle, ...revised, { key: 'target', value: '指定外' }])
assert.equal(result.item.target, undefined)
assert.match(result.report, /変更した項目　サブタイトル、企画概要\n/)
assert.match(result.report, /現行と同じ　タイトル/)
assert.match(result.report, /指定外のため除外　想定読者/)
assert.match(result.report, /据え置き理由を確認できません　タイトル/)
const reason = edit(request, revised, '据え置き【タイトル】「入門」で初心者向けと伝わるためです。')
assert.match(reason.report, /変更案なし　タイトル/)
assert.doesNotMatch(reason.report, /確認できません/)
const omitted = edit('サブタイトルを変更してください。', [], '据え置き【タイトル】理由')
assert.match(omitted.report, /変更案なし　サブタイトル\n/)
assert.match(omitted.report, /確認できません　サブタイトル/)
assert.equal(omitted.item.versions.length, 0)
assert.equal(edit('タイトルを修正', [sameTitle]).item.versions.length, 0)
assert.match(edit('修正', [title], '回答', true).report, /入力を保護　タイトル/)
assert.match(edit('修正', [{ key: 'copy', value: '案' }]).report, /入力を保護　1行コピー/)
assert.equal(edit('相談です', []).report, '回答')
console.log('PASS actual changes, scope, unchanged and omitted fields, reasons and protections')
