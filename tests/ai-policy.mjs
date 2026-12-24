import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { planDrafts } from '../src/ai/policy.mjs'
const schema = JSON.parse(readFileSync(new URL('../prompts/response.schema.json', import.meta.url)))
const allowed = schema.properties.drafts.items.anyOf.flatMap((s) => s.properties.key.enum)
const plan = (reply, before = {}, latest = before) => planDrafts(reply, before, latest, allowed)
const base = {
  answer: '営業事務を仮の読者としました。',
  drafts: [],
  suggestions: [],
  question: null,
}
const title = { key: 'title', value: '前任者のExcelを引き継ぐ技術' }
const overview = { key: 'overview', value: '月次売上表の修正箇所を見極め、検算する手順を学ぶ。' }
const first = {
  ...base,
  drafts: [title, { key: 'copy', value: 'どのセルなら書き換えていい？' }, overview],
  question: '引き継ぐ側に絞りますか？',
}
assert.equal(plan(first).updates.length, 3)
assert.equal(plan({ ...base, answer: '営業事務なら月末の集計を例にできます。' }).updates.length, 0)
const price = {
  ...base,
  answer: '価格の候補です。',
  suggestions: [
    {
      key: 'priceTaxIncluded',
      proposal: '税込2,200円',
      reason: '演習データ付きの実用書を想定した仮案',
    },
  ],
}
assert.equal(plan(price).updates.length, 0)
const draft = (drafts) => ({ ...base, drafts })
const old = { title: { revision: 1, editedBy: 'ai' } }
assert.deepEqual(
  plan(draft([title, overview]), old, { title: { revision: 2, editedBy: 'user' } }).skippedKeys,
  ['title'],
)
assert.deepEqual(plan(draft([title]), { title: { revision: 2, editedBy: 'user' } }).updates, [])
assert.equal(plan(draft([{ key: 'target', value: '営業事務' }])).updates.length, 1)
for (const bad of [
  [title, title],
  [{ key: 'priceBase', value: '2000' }],
  [{ key: 'title', value: ' ' }],
  [{ key: 'chapters', value: [] }],
])
  assert.throws(() => plan(draft(bad)))
console.log('10 policy checks passed')
