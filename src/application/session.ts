import { createAccountApi, createLoginApi, type Account } from '../api/session.ts'
import { createProposalApi } from '../api/proposals.ts'
import { createSaveQueue } from './saveQueue.ts'
import { createProposalOperations } from './proposalOperations.ts'
import type { Session } from '../api/client.ts'

type Queue = Pick<ReturnType<typeof createSaveQueue>, 'state' | 'flush'>
type Actions = Pick<ReturnType<typeof createAccountApi>, 'logout' | 'switchTo'>

export function createSessionActions(
  queue: Queue,
  api: Actions,
  busy: () => boolean,
  reload: () => void,
  lock: (value: boolean) => void,
) {
  let leaving = false
  function unsaved() {
    const { pending, writing } = queue.state()
    return pending || writing
  }
  async function leave(action: () => Promise<void>) {
    if (leaving) throw Error('切替処理中です。')
    if (busy()) throw Error('AIの応答を待ってください')
    leaving = true
    lock(true)
    try {
      try {
        await queue.flush()
      } catch {
        throw Error('保存が完了していません。')
      }
      if (unsaved()) throw Error('保存が完了していません。')
      if (busy()) throw Error('AIの応答を待ってください')
      try {
        await action()
      } catch {
        throw Error('セッションを変更できません。接続とログイン状態を確認してください。')
      }
      reload()
    } catch (error) {
      leaving = false
      lock(false)
      throw error
    }
  }
  return {
    unsaved,
    switchTo: (target: string | null) => leave(() => api.switchTo(target)),
    logout: () => leave(api.logout),
  }
}

export function createSession(mode: Session['mode'], send?: typeof fetch) {
  const login = createLoginApi(mode, send)
  async function start(account: Account, onChange: () => void) {
    const identity = { id: account.id, uid: account.uid, mode }
    const api = createAccountApi(identity, send)
    const users = await api.users()
    const proposals = createProposalApi(identity, send)
    const queue = createSaveQueue({ send: proposals.save, onChange })
    const operations = createProposalOperations(proposals, queue)
    return { api, users, proposals, queue, operations }
  }
  return { login, start }
}
