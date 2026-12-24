import { sampleEditorIndex } from '../mock/ids.ts'
import { cloudModel, maxReservationYen } from '../ai/settings.mjs'
import type { Services } from '../App'
import type { RouteDialog } from '../Dialog'
import type { Proposal } from '../domain/versions.ts'
import {
  snapshot,
  initVersions,
  changed,
  checkpoint,
  saveManualVersion,
} from '../domain/versions.ts'
import { defaultEditorName, type FieldKey } from '../domain/fields.ts'
import { createDetailViews } from './detailViews.ts'
import { draftInput, parseDraft, applyDraft } from '../domain/drafts.ts'
import { ApiError } from '../api/client.ts'
import { stages, defaultStage } from '../domain/stages.ts'
import { copyProposal, saveOfflineCopy, trashOffline } from './proposalOperations.ts'
import {
  createPageServices,
  estimateText,
  sharedGroups,
  stageOf,
  type PageAccount,
  type Source,
  type Item,
  type Online,
} from './pageServices.ts'
import { createAssets } from '../../app.js'
import { createEvaluation } from './evaluation.ts'

type Model = ReturnType<Services['detail']>
type Chat = NonNullable<Model['chat']>
type Ready = Item & Proposal
type Connected = PageAccount & Pick<Online, 'operations'>
type Preview = Extract<RouteDialog, { kind: 'preview' }>['props']
export type Assets = Pick<Source, 'longId' | 'fullId' | 'display' | 'scenarios'> & {
  basicTable: (item: Item) => Preview['table']
  proofField: (field: FieldKey, item: Item) => Preview['sections'][number]['fields'][number]
  outputRows: (field: FieldKey, value: Item[FieldKey]) => unknown[]
  paginate: Preview['paginate']
  exportName: (item: Item) => string
  exportWord: (item: Item, source: HTMLElement) => void
  consult: string
  verificationCases: [string, string, ...unknown[]][]
  printLabels: Record<string, string>
  units: Record<string, string>
  mockResponse: (item: Item) => Promise<Response>
}

export function createServices(root: HTMLElement, isLiveMode: boolean, account?: Connected) {
  const key = isLiveMode || location.protocol === 'file:' ? 'editor-studio-v1' : 'editor-mock-v1'
  let generatingProposalId: string | undefined
  let navigate: Parameters<Services['connect']>[0]
  const failures = new Map<string, string>()
  let userName = account?.name || defaultEditorName
  let proposals: Item[]
  try {
    proposals = account?.data ?? JSON.parse(localStorage.getItem(key) || '[]')
  } catch {
    throw Error('保存データを読み込めません')
  }
  const assets = createAssets(proposals, userName, isLiveMode, failures, !!account)
  const { longId, fullId, display, scenarios, consult, verificationCases, mockResponse } = assets

  const isGenerating = (proposal: Item) => generatingProposalId === proposal.id
  function syncSampleEditors() {
    if (!account) return
    const users = account.users
    for (const proposal of proposals) {
      if (!proposal.id.startsWith('sample-')) continue
      const index = sampleEditorIndex(proposal.id)
      const user = proposal.creatorUid
        ? users.find((u) => u.uid === proposal.creatorUid)
        : users[index % users.length] || account
      if (!user) continue
      proposal.editorId = user.id
      proposal.editor = user.name
      if (user.uid !== account.uid) proposal.chat = []
      if (proposal.base) proposal.base.editor = user.name
      for (const version of proposal.versions || []) version.values.editor = user.name
    }
  }
  function editorId(proposal: Item) {
    return proposal.id.startsWith('sample-') ? proposal.editorId : proposal.creatorId || account?.id
  }
  const canEdit = (proposal: Item) =>
    !account ||
    (account.edit &&
      (proposal.creatorUid
        ? proposal.creatorUid === account.uid
        : editorId(proposal) === account.id))
  function editorName(proposal: Item) {
    if (proposal.id.startsWith('shared-')) return proposal.editor
    return account?.users.find((u) => u.id === editorId(proposal))?.name ?? proposal.editor
  }
  syncSampleEditors()
  const { editorProps, previewProps, historyProps } = createDetailViews(assets, {
    account,
    canEdit,
    isGenerating,
    editorId,
    editorName,
    save,
    notify,
  })
  function shareDialog(proposal: Ready, onPublished: () => void) {
    if (!account) return
    account.openDialog({
      kind: 'share',
      props: {
        company: account.companyName,
        stage: stageOf(proposal),
        shared: proposal.share?.number ?? undefined,
        modified: !!changed(proposal),
        titles: proposal.versions.map((version) => String(version.values.title || '無題の企画')),
        preview: (number) =>
          sharedGroups({ ...proposal.versions[number - 1].values, editor: account.name }, display),
        async publish(number) {
          await account.operations.publish(proposal, number)
          onPublished()
        },
      },
    })
  }
  async function commitOperation(operation: () => Promise<unknown>) {
    root.inert = true
    try {
      await operation()
      return true
    } catch (error) {
      alert(
        error instanceof ApiError && error.status === 409
          ? '他のタブで更新されたため保存できません。未保存の入力を控えてから再読み込みしてください。'
          : '保存できませんでした。接続と保存状況を確認してからやり直してください。',
      )
      return false
    } finally {
      root.inert = false
    }
  }
  async function duplicateProposal(proposal: Item) {
    const copy = copyProposal(proposal, userName)
    const ok = account
      ? await commitOperation(() => account.operations.insertCopy(proposals, copy))
      : saveOfflineCopy(proposals, copy, save)
    if (ok) navigate(copy.id)
  }
  async function moveToTrash(proposal: Item, remove: boolean) {
    if (!canEdit(proposal) || generatingProposalId) return
    if (
      remove &&
      !confirm(
        '「' +
          (proposal.title || '無題の企画') +
          '」をごみ箱に移動しますか？\n企画一覧のごみ箱から復元できます。',
      )
    )
      return
    const ok = account
      ? await commitOperation(() => account.operations.trash(proposal, remove))
      : trashOffline(proposal, remove, save)
    if (ok) navigate(remove ? 'list' : proposal.id)
  }
  function save(proposal: Item) {
    if (!canEdit(proposal)) return false
    proposal.stage = stageOf(proposal)
    proposal.updated = Date.now()
    if (account) return account.pageSession.queue.enqueue(proposal)
    try {
      localStorage.setItem(key, JSON.stringify(proposals))
      return true
    } catch {
      alert('保存できません。入力内容を控えてください。')
      return false
    }
  }
  function chatProps(proposal: Ready, initialText: string): Chat {
    const steps = proposal.scenario == null ? null : scenarios[proposal.scenario]?.steps
    // 発言はユーザーと回答の順に保存する。生成中でないのに奇数件なら、最後の発言に回答がない。
    const state: Chat['state'] = isGenerating(proposal)
      ? { kind: 'generating' }
      : proposal.chat.length % 2
        ? { kind: 'failed', code: failures.get(proposal.id) }
        : { kind: 'ready' }
    return {
      state,
      initialText,
      busyElsewhere: !!generatingProposalId && !isGenerating(proposal),
      messages: proposal.chat,
      versions: isLiveMode ? [] : proposal.versions,
      sampleNotice: proposal.id === fullId || !!proposal.sampleNotice,
      hint:
        !isLiveMode && !steps && proposal.id !== longId
          ? 'モックの更新例：「到達点を追加」'
          : undefined,
      examples: steps
        ? [
            ['読者を絞る', steps[1][0]],
            ['コピー変更', steps[2][0]],
            ['タイトル変更', steps[3][0]],
            ['到達点追加', steps[4][0]],
            ['相談のみ', consult],
            ...verificationCases.map(([label, text]): [string, string] => [label, text]),
          ]
        : [],
      estimate: account
        ? (message) =>
            estimateText(account, draftInput(proposal, [...proposal.chat, message]), isLiveMode)
        : undefined,
      submit: (text) => submitMessage(proposal, text),
      retry: async () => {
        if (isLiveMode && account?.personal && !(await approveDraft(proposal, proposal.chat)))
          return
        return requestDraft(proposal)
      },
    }
  }
  function prepare(item: Item): Ready {
    if (!item.versions) item.basePos = item.chat.length
    initVersions(item)
    return item
  }
  function detailProps(id: string, update: (state: Model['initial']) => void): Model {
    const item = proposals.find((item) => item.id === id)
    if (!item) throw Error('企画が見つかりません')
    const proposal = prepare(item)
    let saved = true
    function toolbarState() {
      return {
        stage: stageOf(proposal),
        saved,
        versionCount: proposal.versions.length,
        modified: changed(proposal),
        sharedVersion: proposal.share?.number ?? undefined,
        generating: isGenerating(proposal),
        busy: !!generatingProposalId,
      }
    }
    function sync(ok = saved) {
      saved = ok
      update(toolbarState())
    }
    const actions: Model['actions'] = {
      stages: [...stages],
      editable: canEdit(proposal),
      online: !!account,
      changeStage(stage) {
        if (isGenerating(proposal) || !canEdit(proposal)) return
        const previousStage = stageOf(proposal),
          previousUpdatedAt = proposal.updated
        proposal.stage = stageOf({ stage })
        const ok = save(proposal)
        if (!ok) {
          proposal.stage = previousStage
          proposal.updated = previousUpdatedAt
        }
        sync(ok)
      },
      saveVersion() {
        if (isGenerating(proposal) || !canEdit(proposal)) return
        const ok = saveManualVersion(proposal, !!account, () => save(proposal))
        if (ok !== undefined) sync(ok)
      },
      history: () => navigate(id, 'history'),
      share:
        account && !account.personal && canEdit(proposal)
          ? () => shareDialog(proposal, () => sync())
          : undefined,
      preview: () => navigate(id, 'preview'),
      duplicate: () => duplicateProposal(proposal),
      remove: () => moveToTrash(proposal, true),
    }
    return {
      lastVersion: proposal.versions.at(-1)?.label,
      initial: toolbarState(),
      actions,
      editor: editorProps(proposal, () => sync(save(proposal))),
      chat: canEdit(proposal) ? chatProps(proposal, '') : undefined,
    }
  }
  let awaitingApproval = false
  async function approveDraft(proposal: Ready | null, chat: string[]) {
    if (awaitingApproval || generatingProposalId || !account) return false
    awaitingApproval = true
    root.inert = true
    try {
      const { reason, estimate } = await account.pageSession.proposals.estimate(
        draftInput(proposal ?? {}, chat),
      )
      if (reason) {
        alert(reason)
        return false
      }
      return confirm(
        cloudModel.label +
          ' にこの企画の内容・会話履歴・入力を送信します。\n予約額 ' +
          estimate.toFixed(2) +
          '円（上限' +
          maxReservationYen +
          '円）。有料で送信しますか？',
      )
    } catch {
      alert('見積もりを取得できないため送信を中止しました。')
      return false
    } finally {
      root.inert = false
      awaitingApproval = false
    }
  }
  async function submitMessage(proposal: Ready | null, text: string) {
    if (!text || generatingProposalId) return
    if (
      isLiveMode &&
      account?.personal &&
      !(await approveDraft(proposal, [...(proposal?.chat ?? []), text]))
    )
      return
    const targetProposal: Ready = proposal || {
      stage: defaultStage,
      updated: Date.now(),
      id: crypto.randomUUID(),
      editor: userName,
      chat: [],
      manual: {},
      versions: [],
    }
    if (!proposal) {
      const index = scenarios.findIndex((s) => s.steps[0][0] === text)
      if (index >= 0) targetProposal.scenario = index
    }
    if (!proposal) targetProposal.base = snapshot(targetProposal)
    if (!proposal) proposals.push(targetProposal)
    const previousVersions = targetProposal.versions.slice(),
      previousBase = targetProposal.base
    checkpoint(targetProposal, '対話前')
    targetProposal.chat.push(text)
    if (save(targetProposal)) {
      if (!proposal) navigate(targetProposal.id)
      requestDraft(targetProposal)
    } else {
      targetProposal.versions = previousVersions
      targetProposal.base = previousBase
      targetProposal.chat.pop()
      if (!proposal) proposals.pop()
    }
  }
  // 画面を移動しても生成処理は続くため、更新対象の企画IDだけを購読中の画面に通知する。
  const listeners = new Set<(id: string) => void>()
  function notify(id: string) {
    for (const listener of listeners) listener(id)
  }
  const overlayProps: Services['overlayProps'] = (id, kind, close) => {
    const proposal = proposals.find((item) => item.id === id && !item.deletedAt)
    if (!proposal || !canEdit(proposal)) return
    return kind === 'history'
      ? { kind, props: historyProps(prepare(proposal), close) }
      : { kind, props: previewProps(proposal) }
  }
  if (account)
    account.openEvaluation = createEvaluation(
      account,
      isLiveMode,
      proposals,
      scenarios,
      canEdit,
      (message) => navigate('new', undefined, message),
    )
  return {
    live: isLiveMode,
    ...createPageServices({
      live: isLiveMode,
      account,
      data: proposals,
      longId,
      fullId,
      scenarios,
      canEdit,
      editorId,
      editorName,
      display,
      submit: (text) => submitMessage(null, text),
      restore: (item) => moveToTrash(item, false),
      nameChanged(name) {
        userName = name
        syncSampleEditors()
      },
      report: (message) => alert(message),
    }),
    connect(go, users, updateHeader, openDialog) {
      navigate = go
      if (account) {
        account.openDialog = openDialog
        account.openUsers = users
        account.updateHeader = updateHeader
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    busy: () => !!generatingProposalId,
    exists: (id) => proposals.some((proposal) => proposal.id === id && !proposal.deletedAt),
    detail: detailProps,
    overlayProps,
  } satisfies Services

  async function requestDraft(proposal: Ready) {
    if (generatingProposalId) return
    generatingProposalId = proposal.id
    notify(proposal.id)
    try {
      // サーバーで送信対象の対話を照合できるよう、直前の入力まで保存を終えてから生成する。
      await account?.pageSession.queue.flush()
      const input = draftInput(proposal, proposal.chat)
      const label = isLiveMode ? 'AI更新' : 'モック更新'
      if (!account) {
        const response = isLiveMode
          ? await fetch('/api/draft', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(input),
            })
          : await mockResponse(proposal)
        const body = await response.json().catch(() => null)
        if (!response.ok) {
          failures.set(proposal.id, body?.code || 'HTTP_' + response.status)
          return
        }
        const reply = parseDraft(body, !isLiveMode)
        if (!reply) {
          failures.set(proposal.id, 'DRAFT_INVALID')
          return
        }
        applyDraft(proposal, reply, label)
        save(proposal)
        return
      }
      const fixture = isLiveMode
        ? null
        : await mockResponse(proposal).then((result) => result.json())
      let reply
      try {
        reply = await account.pageSession.proposals.generate(
          proposal,
          input,
          fixture,
          failures.has(proposal.id),
        )
      } catch (error) {
        failures.set(proposal.id, (error instanceof ApiError && error.code) || '通信失敗')
        return
      }
      root.inert = true
      try {
        await account.operations.saveAnswer(proposal, reply, label)
      } finally {
        root.inert = false
      }
    } catch {
      failures.set(proposal.id, 'BROWSER_CONNECTION')
    } finally {
      generatingProposalId = undefined
      notify(proposal.id)
    }
  }
}
