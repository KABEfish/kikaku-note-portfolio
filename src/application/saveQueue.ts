import type { SavedProposal, SaveResult } from '../api/proposals.ts'

type Failure = { status?: number; retryable: boolean }
type Options = {
  send: (proposal: SavedProposal) => Promise<SaveResult>
  onChange: () => void
  schedule?: (task: () => void, delay: number) => () => void
}

function scheduleTimeout(task: () => void, delay: number) {
  const timer = setTimeout(task, delay)
  return () => clearTimeout(timer)
}

export function createSaveQueue({ send, onChange, schedule = scheduleTimeout }: Options) {
  // 同じ企画の再編集は順番を保ったまま最新の内容に置き換える。
  const waiting = new Map<string, SavedProposal>()
  let sending: SavedProposal | undefined
  let running: Promise<void> | undefined
  let cancel: (() => void) | undefined
  let failure: Failure | undefined

  function state() {
    return { pending: waiting.size > 0, writing: !!sending, failure }
  }

  function stopTimer() {
    cancel?.()
    cancel = undefined
  }

  function keepUnsaved(proposal: SavedProposal, error: unknown) {
    stopTimer()
    const status =
      error && typeof error === 'object' && 'status' in error && typeof error.status === 'number'
        ? error.status
        : undefined
    if (!waiting.has(proposal.id)) waiting.set(proposal.id, proposal)
    failure = { status, retryable: status !== 401 && status !== 409 }
    onChange()
  }

  function enqueue(proposal: SavedProposal) {
    waiting.set(proposal.id, proposal)
    stopTimer()
    if (!running && !failure) cancel = schedule(backgroundFlush, 200)
    onChange()
    return true
  }

  async function drain() {
    try {
      while (waiting.size && !failure) {
        const proposal = waiting.values().next().value!
        waiting.delete(proposal.id)
        sending = proposal
        onChange()
        try {
          const { rev } = await send(proposal)
          // 送信中の追加入力に古い本文を戻さず、次の保存に必要な更新番号だけを引き継ぐ。
          proposal.rev = rev
          const next = waiting.get(proposal.id)
          if (next) next.rev = rev
        } catch (error) {
          keepUnsaved(proposal, error)
        }
      }
      if (failure) throw Object.assign(new Error('Save failed'), failure)
    } finally {
      sending = undefined
      running = undefined
      onChange()
    }
  }

  function flush(): Promise<void> {
    stopTimer()
    if (running) return running
    if (failure) return Promise.reject(Object.assign(new Error('Save failed'), failure))
    if (!waiting.size) return Promise.resolve()
    // 送信開始の通知からflushが再度呼ばれても同じ完了を待つ。
    running = Promise.resolve().then(drain)
    return running
  }

  function backgroundFlush() {
    // 自動保存とボタン操作では失敗をヘッダーに表示する。明示的なflushは呼び出し元に伝える。
    void flush().catch(() => {})
  }

  function retry() {
    if (!failure?.retryable || running) return
    failure = undefined
    backgroundFlush()
  }

  function recoveryContents() {
    const items = new Map(waiting)
    if (sending && !items.has(sending.id)) items.set(sending.id, sending)
    return JSON.stringify([...items.values()], null, 2)
  }

  return { enqueue, flush, retry, keepUnsaved, state, recoveryContents }
}
