import assert from 'node:assert/strict'
import { createAssets } from '../app.js'
const data = []
const start = (items, name) => createAssets(items, name, false, new Map(), true)
const mock = start(data, '担当A')
assert.deepEqual(
  data.map((p) => [p.id, p.chat.length, p.versions?.length ?? 0]),
  [
    ...Array.from({ length: 5 }, (_, i) => ['sample-v1-' + i, 2, 0]),
    ['sample-full-excel-v1', 2, 1],
    ['sample-dialogue-20', 40, 12],
    ...Array.from({ length: 3 }, (_, i) => ['sample-history-' + i, 6, 3]),
  ],
)
const opening = mock.scenarios[0].steps[0][0]
const original = data[0].title
for (const item of data) {
  item.title = '編集済み'
  item.chat[0] = '変更済み'
}
const saved = JSON.parse(JSON.stringify(data))
start(saved, '担当B')
assert.equal(saved.length, 10)
for (const item of saved) {
  assert.equal(item.title, '編集済み')
  assert.equal(item.editor, '担当A')
  assert.equal(item.chat[0], '変更済み')
}
const fresh = []
const next = start(fresh, '担当B')
assert.equal(fresh[0].title, original)
assert.equal(fresh[0].editor, '担当B')
assert.equal(fresh[0].chat[0], opening)
assert.equal(next.scenarios[0].steps[0][0], opening)
const result = await mock.mockResponse({ chat: ['Excel'] })
assert.equal((await result.json()).drafts.find((d) => d.key === 'title').value, original)
