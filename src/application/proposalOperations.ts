import { fullId } from '../mock/ids.ts'
import { defaultStage } from '../domain/stages.ts'
import type { createProposalApi, SavedProposal } from '../api/proposals.ts'
import type { createSaveQueue } from './saveQueue.ts'
import { applyDraft, type Reply } from '../domain/drafts.ts'
import {
  initVersions,
  makeVersion,
  normalizeHistory,
  snapshot,
  type Proposal,
} from '../domain/versions.ts'

type Item = SavedProposal & { sampleNotice?: boolean }
type Api = ReturnType<typeof createProposalApi>
type Queue = Pick<ReturnType<typeof createSaveQueue>, 'flush' | 'keepUnsaved' | 'enqueue'>

export function copyProposal(proposal: Item, editor: string): Item {
  const copy: Item = {
    ...snapshot(proposal),
    id: crypto.randomUUID(),
    title: (proposal.title || '無題の企画') + '（コピー）',
    submittedOn: '',
    editor,
    stage: defaultStage,
    chat: [],
    manual: {},
    updated: Date.now(),
    sampleNotice: proposal.id === fullId || !!proposal.sampleNotice,
  }
  copy.versions = [makeVersion(snapshot(copy), '複製', 0)]
  return copy
}

export function saveOfflineCopy(proposals: Item[], copy: Item, save: (proposal: Item) => boolean) {
  proposals.push(copy)
  if (save(copy)) return true
  proposals.pop()
  return false
}

export function trashOffline(proposal: Item, remove: boolean, save: (proposal: Item) => boolean) {
  const { deletedAt, updated } = proposal
  proposal.deletedAt = remove ? Date.now() : null
  if (save(proposal)) return true
  proposal.deletedAt = deletedAt
  proposal.updated = updated
  return false
}

export function createProposalOperations(api: Api, queue: Queue) {
  async function commit(proposal: Item) {
    const result = await api.save(proposal)
    proposal.rev = result.rev
    if (result.share) proposal.share = result.share
  }

  async function publish(proposal: Item, number: number | null) {
    await queue.flush()
    if (!proposal.rev) await commit(proposal)
    proposal.share = await api.share(proposal, number)
  }

  async function insertCopy(proposals: Item[], copy: Item) {
    await queue.flush()
    await commit(copy)
    proposals.push(copy)
  }

  async function trash(proposal: Item, remove: boolean) {
    await queue.flush()
    const updated = Date.now()
    const next = { ...proposal, deletedAt: remove ? updated : null, updated }
    await commit(next)
    Object.assign(proposal, next)
  }

  async function saveAnswer(
    proposal: Item & Proposal,
    reply: Reply,
    label: 'AI更新' | 'モック更新',
  ) {
    let flushed = false
    try {
      await queue.flush()
      flushed = true
      const next = structuredClone(proposal)
      applyDraft(next, reply, label)
      await commit(next)
      Object.assign(proposal, next)
    } catch (error) {
      const conflict =
        typeof error === 'object' && error !== null && 'status' in error && error.status === 409
      // 別タブの編集と競合した場合、対話が一致する最新版にだけ取得済みの回答を適用する。
      if (conflict && flushed) {
        try {
          const latest = await api.latest(proposal.id)
          if (
            latest &&
            latest.deletedAt == null &&
            latest.chat.length === proposal.chat.length &&
            latest.chat.every((line, i) => line === proposal.chat[i])
          ) {
            normalizeHistory(latest)
            initVersions(latest)
            applyDraft(latest, reply, label, true)
            await commit(latest)
            for (const key of Object.keys(proposal)) Reflect.deleteProperty(proposal, key)
            Object.assign(proposal, latest)
            return
          }
        } catch {
          /* 最新版を確定できない場合は手元の復旧対象に残す。 */
        }
      }
      applyDraft(proposal, reply, label, conflict)
      if (!flushed) queue.enqueue(proposal)
      else queue.keepUnsaved(proposal, error)
    }
  }

  return { insertCopy, trash, publish, saveAnswer }
}
