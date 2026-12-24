import assert from 'node:assert/strict'
import { createSaveQueue } from '../src/application/saveQueue.ts'

const proposal = (id, title = id) => ({
  id,
  title,
  rev: 7,
  stage: 'ドラフト',
  chat: [],
  updated: 1,
})
const tick = () => new Promise((resolve) => setImmediate(resolve))

// 実時間とネットワークに依存せず、送信開始と応答の順序を制御する。
function fixture() {
  const requests = [],
    timers = new Set(),
    states = []
  const queue = createSaveQueue({
    send(p) {
      const { promise, resolve, reject } = Promise.withResolvers()
      requests.push({ body: structuredClone(p), resolve, reject })
      return promise
    },
    schedule(task, delay) {
      assert.equal(delay, 200)
      timers.add(task)
      return () => timers.delete(task)
    },
    onChange() {
      states.push(queue.state())
    },
  })
  return { queue, requests, timers, states }
}

{
  const { queue, requests, timers, states } = fixture()
  const a = proposal('A')
  assert.equal(queue.enqueue(a), true)
  a.title = '送信直前'
  queue.enqueue(a)
  assert.equal(timers.size, 1)
  assert.equal(requests.length, 0)
  const [fire] = timers
  fire()
  await tick()
  assert.equal(timers.size, 0)
  assert.equal(requests.length, 1)
  const done = queue.flush()
  let finished = false
  done.then(() => {
    finished = true
  })
  a.title = '追記'
  queue.enqueue(a)
  queue.enqueue(proposal('B'))
  a.title = '最終入力'
  queue.enqueue(a)
  assert.equal(queue.flush(), done)
  assert.equal(timers.size, 0)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].body.title, '送信直前')
  assert(states.some((s) => s.writing && s.pending))
  requests[0].resolve({ rev: 8 })
  await tick()
  assert.equal(finished, false)
  assert.deepEqual(requests[1].body, { ...proposal('A', '最終入力'), rev: 8 })
  assert.equal(requests.length, 2)
  requests[1].resolve({ rev: 9 })
  await tick()
  assert.equal(finished, false)
  assert.deepEqual(requests[2].body, proposal('B'))
  requests[2].resolve({ rev: 8 })
  await done
  assert.equal(a.rev, 9)
  assert.equal(a.title, '最終入力')
  assert.deepEqual(states.at(-1), { pending: false, writing: false, failure: undefined })
  assert.deepEqual(JSON.parse(queue.recoveryContents()), [])
}

{
  const { queue, requests, timers } = fixture()
  queue.enqueue(proposal('A'))
  const done = queue.flush()
  assert.equal(timers.size, 0)
  await tick()
  queue.enqueue(proposal('A', '新しい本文'))
  queue.enqueue(proposal('B'))
  requests[0].reject({ status: 503 })
  await assert.rejects(done, { status: 503 })
  assert.equal(queue.state().failure.retryable, true)
  assert.equal(requests.length, 1)
  queue.enqueue(proposal('B', '停止中の追記'))
  assert.equal(timers.size, 0)
  const backup = queue.recoveryContents()
  assert.deepEqual(JSON.parse(backup), [proposal('A', '新しい本文'), proposal('B', '停止中の追記')])
  await assert.rejects(queue.flush(), { status: 503 })
  assert.equal(queue.recoveryContents(), backup)
  queue.retry()
  queue.retry()
  const retry = queue.flush()
  await tick()
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[1].body, proposal('A', '新しい本文'))
  requests[1].resolve({ rev: 8 })
  await tick()
  assert.deepEqual(requests[2].body, proposal('B', '停止中の追記'))
  requests[2].resolve({ rev: 8 })
  await retry
  assert.equal(queue.state().failure, undefined)
}

for (const status of [401, 409]) {
  const { queue, requests, timers } = fixture()
  queue.enqueue(proposal('A'))
  queue.keepUnsaved(proposal('B'), { status })
  assert.equal(queue.state().failure.retryable, false)
  queue.retry()
  await assert.rejects(queue.flush(), { status })
  assert.equal(requests.length, 0)
  assert.equal(timers.size, 0)
  assert.equal(JSON.parse(queue.recoveryContents()).length, 2)
}
console.log('PASS save queue: debounce, serial writes, edits during save, recovery and retry')
