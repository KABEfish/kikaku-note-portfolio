import assert from 'node:assert/strict'
import { labels, groups, rows, versionKeys } from '../src/domain/fields.ts'
import {
  changed,
  changeLabel,
  checkpoint,
  editField,
  editorValues,
  initVersions,
  normalizeHistory,
  restoreVersion,
  saveManualVersion,
  snapshot,
} from '../src/domain/versions.ts'

assert.equal(changeLabel(0, ''), '削除')
assert.equal(changeLabel('', 0), '追加')
assert.equal(changeLabel(0, 1), '変更')
assert.equal(changeLabel(0, 0), '')
assert.equal(groups.length, 8)
assert.deepEqual([...versionKeys].sort(), Object.keys(labels).sort())
assert.deepEqual(rows('comparables', '[{"title":"旧版","sales":null}]'), [
  { title: '旧版', sales: null },
])
const chapters = '第1章　導入\n事例\n\n第2章 実践\n演習'
const entries = [
  { number: 1, title: '導入', content: '事例' },
  { number: 2, title: '実践', content: '演習' },
]
assert.deepEqual(rows('chapters', chapters), entries)
assert.deepEqual(rows('chapters', JSON.stringify(entries)), entries)

const p = {
  id: 'test',
  title: '旧題',
  pages: 0,
  chapters,
  priceBase: 2000,
  priceTaxIncluded: 2160,
  chat: ['相談'],
  basePos: 0,
}
initVersions(p)
assert.deepEqual(Object.keys(p.base), versionKeys)
assert.equal(p.base.taxRate, '')
assert.equal(p.base.pages, 0)
assert.equal(p.base.copy, '')
assert.equal(editorValues(p).pages, '0')
assert.equal(changed(p), false)
assert.equal(checkpoint(p, '同じ内容'), false)
editField(p, 'title', '新題')
editField(p, 'pages', '')
assert.equal(p.manual.title, true)
const pending = structuredClone(p)
assert.equal(
  saveManualVersion(p, false, () => false),
  false,
)
assert.deepEqual(p, pending)
assert.equal(
  saveManualVersion(p, false, () => true),
  true,
)
assert.deepEqual(
  p.versions.map((v) => [v.label, v.pos]),
  [
    ['編集開始時', 0],
    ['手動保存', 1],
  ],
)
assert.equal(
  saveManualVersion(p, true, () => assert.fail()),
  undefined,
)
p.chat.push('回答')
p.chapters = JSON.stringify(entries)
p.copy = '未保存'
p.taxRate = '10'
const before = structuredClone(p)
assert.equal(
  restoreVersion(p, 99, () => assert.fail()),
  false,
)
assert.equal(
  restoreVersion(p, 0, () => false),
  false,
)
assert.deepEqual(p, before)
assert.equal(
  restoreVersion(p, 0, () => true),
  true,
)
assert.deepEqual(p.chat, before.chat)
assert.equal(p.versions[2].label, '復元前')
assert.equal(p.versions[2].values.copy, '未保存')
assert.equal(p.versions[3].pos, 2)
assert.deepEqual(p.versions[3].values, p.versions[0].values)
assert.equal(p.pages, 0)
assert.equal(p.taxRate, '')
assert.equal(p.chapters, chapters)
assert.equal(p.manual.chapters, true)
assert.equal(p.manual.copy, true)
assert.equal(p.manual.priceBase, undefined)
assert.equal(changed(p), false)

const first = { chat: [], title: '共有用' }
initVersions(first)
assert.equal(
  saveManualVersion(first, false, () => assert.fail()),
  undefined,
)
assert.equal(
  saveManualVersion(first, true, () => true),
  true,
)
assert.equal(first.versions.length, 1)
const legacy = { versions: [{ values: { title: '旧版', priceBase: 100 }, createdBy: 'a' }] }
normalizeHistory(legacy)
assert.deepEqual(
  legacy.versions[0].values,
  snapshot({ title: '旧版', priceBase: 100, taxRate: '10', priceTaxIncluded: '110' }),
)
assert.equal(legacy.versions[0].createdBy, 'a')
console.log('PASS proposal fields, legacy data, checkpoints, restore and rollback')
