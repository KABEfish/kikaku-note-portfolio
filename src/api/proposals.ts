import { stages } from '../domain/stages.ts'
import { parseDraft, type draftInput } from '../domain/drafts.ts'
import { versionKeys } from '../domain/fields.ts'
import type { Proposal, Snapshot } from '../domain/versions.ts'
import { ApiError, createClient, isObject, type Session } from './client.ts'

export { stages }
type Stage = (typeof stages)[number]
type ShareState = { rev: number; number: number | null; updated?: number; stage?: Stage }
export type SaveResult = { rev: number; share?: ShareState }

// 初回保存や旧企画では版の配列が未作成の場合がある。
export type SavedProposal = Omit<Proposal, 'versions'> & {
  id: string
  stage: Stage
  updated: number
  versions?: Proposal['versions']
  rev?: number
  share?: ShareState
  deletedAt?: number | null
}

function integer(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min
}

function isShare(value: unknown): value is ShareState {
  return (
    isObject(value) &&
    integer(value.rev, 0) &&
    (value.number === null || integer(value.number, 1)) &&
    (value.updated === undefined || integer(value.updated, 0)) &&
    (value.stage === undefined || stages.some((stage) => stage === value.stage))
  )
}

export function createProposalSaver(session: Session & { id: string }, send?: typeof fetch) {
  const post = createClient(session, send)
  return async function saveProposal(proposal: SavedProposal): Promise<SaveResult> {
    const result = await post('save', { id: session.id, proposal })
    if (!isObject(result) || !integer(result.rev, 1)) throw new ApiError('invalid-response')
    if (result.share === undefined) return { rev: result.rev }
    if (!isShare(result.share)) throw new ApiError('invalid-response')
    return { rev: result.rev, share: result.share }
  }
}

type Input = ReturnType<typeof draftInput>
export type Published = Partial<Snapshot> & {
  id: string
  creatorId: string
  editor: string
  stage: Stage
  updated: number
  number: number
}

function invalid(): never {
  throw new ApiError('invalid-response')
}

function hasFields(value: unknown): value is Partial<Snapshot> {
  return (
    isObject(value) &&
    versionKeys.every(
      (k) => value[k] === undefined || typeof value[k] === 'string' || typeof value[k] === 'number',
    )
  )
}

function isPublished(item: unknown): item is Published {
  return (
    isObject(item) &&
    typeof item.id === 'string' &&
    typeof item.creatorId === 'string' &&
    typeof item.editor === 'string' &&
    stages.some((stage) => stage === item.stage) &&
    integer(item.updated, 0) &&
    integer(item.number, 1) &&
    hasFields(item)
  )
}

// 競合時に読み直す企画。旧形式では一部の項目と版がまだ存在しない。
export function isLoadedProposal(proposal: unknown): proposal is SavedProposal {
  return (
    isObject(proposal) &&
    typeof proposal.id === 'string' &&
    integer(proposal.rev, 1) &&
    integer(proposal.updated, 0) &&
    stages.some((stage) => stage === proposal.stage) &&
    (proposal.deletedAt == null || integer(proposal.deletedAt, 0)) &&
    (proposal.share === undefined || isShare(proposal.share)) &&
    Array.isArray(proposal.chat) &&
    proposal.chat.every((line) => typeof line === 'string') &&
    (proposal.manual === undefined ||
      (isObject(proposal.manual) &&
        Object.values(proposal.manual).every((v) => typeof v === 'boolean'))) &&
    (proposal.base === undefined || hasFields(proposal.base)) &&
    (proposal.versions === undefined ||
      (Array.isArray(proposal.versions) &&
        proposal.versions.every(
          (v) =>
            isObject(v) &&
            hasFields(v.values) &&
            typeof v.label === 'string' &&
            integer(v.time, 0) &&
            integer(v.pos, 0),
        ))) &&
    hasFields(proposal)
  )
}

export function createProposalApi(session: Session & { id: string }, send?: typeof fetch) {
  const post = createClient(session, send)
  const { id, mode } = session
  return {
    save: createProposalSaver(session, send),
    async latest(proposalId: string) {
      const result = await post('load', {})
      if (!isObject(result) || result.uid !== session.uid || !Array.isArray(result.data))
        return invalid()
      const item: unknown = result.data.find(
        (proposal) => isObject(proposal) && proposal.id === proposalId,
      )
      if (item === undefined) return
      if (!isLoadedProposal(item)) return invalid()
      return item
    },
    async share(proposal: SavedProposal, number: number | null) {
      const result = await post('share', {
        id,
        proposal: proposal.id,
        number,
        rev: proposal.rev,
        shareRev: proposal.share?.rev ?? 0,
      })
      if (!isObject(result) || !isShare(result.share) || result.share.number !== number)
        return invalid()
      return result.share
    },
    async listShared(): Promise<Published[]> {
      const result = await post('shared', { id })
      if (!isObject(result) || !Array.isArray(result.data) || !result.data.every(isPublished))
        return invalid()
      return result.data
    },
    async readShared(proposal: string) {
      const result = await post('shared', { id, proposal })
      if (!isObject(result) || !isPublished(result.item) || result.item.id !== proposal)
        return invalid()
      return result.item
    },
    async estimate(input: Input) {
      const result = await post('draft', { id, preview: true, input })
      if (!isObject(result) || !isObject(result.budget)) return invalid()
      const {
        estimate,
        reason,
        budget: { remaining, warning },
      } = result
      if (
        typeof estimate !== 'number' ||
        typeof remaining !== 'number' ||
        typeof warning !== 'boolean' ||
        typeof reason !== 'string'
      )
        return invalid()
      return { estimate, reason, remaining, warning }
    },
    async generate(proposal: SavedProposal, input: Input, fixture: unknown, retry: boolean) {
      const result = await post('draft', {
        id,
        proposal: proposal.id,
        turn: proposal.chat.length,
        input,
        fixture,
        retry,
        confirm: mode === 'live' ? 'live' : undefined,
      })
      const reply = isObject(result) && parseDraft(result.reply, mode === 'mock')
      if (!reply) throw new ApiError('invalid-response', undefined, 'DRAFT_INVALID')
      return reply
    },
  }
}
