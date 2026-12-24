import assert from 'node:assert/strict'
import { createServices } from '../src/application/services.ts'

globalThis.location = { protocol: 'file:' }
const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key) => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
  },
})
globalThis.fetch = () => assert.fail('Offline mode must not use fetch')
const api = createServices({}, false)
const id = 'sample-full-excel-v1'
const detail = () => api.detail(id, () => {})
const events = []
const listener = (changed) => events.push([changed, api.busy()])
const dispose = api.subscribe(listener)
dispose()
const stop = api.subscribe(listener)
detail().editor.change('title', '手入力を保持')
for (const kind of ['history', 'preview']) {
  assert.equal(api.overlayProps(id, kind, () => {}).kind, kind)
  assert.equal(detail().editor.values.title, '手入力を保持')
}
const chat = detail().chat
const editor = detail().editor
const history = api.overlayProps(id, 'history', () => {}).props
assert.equal(history.canRestore, true)
assert.equal(api.overlayProps(id, 'preview', () => {}).props.title, '手入力を保持')
const count = chat.messages.length
chat.submit('相談')
chat.submit('重複送信')
assert.equal(detail().editor.readOnly, true)
// 生成前に取得した操作でも、実行時点のロックを参照する。
editor.change('title', '生成中の上書き')
history.onRestore(0)
assert.equal(detail().editor.values.title, '手入力を保持')
assert.equal(api.overlayProps(id, 'history', () => {}).props.canRestore, false)
assert.equal(chat.messages.length, count + 1)
await new Promise((resolve) => {
  const off = api.subscribe(() => {
    if (!api.busy()) {
      off()
      resolve()
    }
  })
})
assert.equal(detail().chat.messages.length, count + 2)
assert.deepEqual(events, [
  [id, true],
  [id, false],
])
stop()
assert.equal(createServices({}, false).detail(id, () => {}).editor.values.title, '手入力を保持')
console.log('PASS detail subscriptions, overlays, generation lock and offline reload')
