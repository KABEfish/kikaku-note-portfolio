import { historySampleId } from '../mock/ids.ts'
import { defaultStage } from '../domain/stages.ts'
import type { Services } from '../App'
import type { LocalDialog } from '../Dialog'
import type { ProposalSummary } from '../ProposalList'
import type { Account, Member } from '../api/session.ts'
import { stages, type Published, type SavedProposal } from '../api/proposals.ts'
import { draftInput } from '../domain/drafts.ts'
import { groups, labels, type FieldKey } from '../domain/fields.ts'
import type { Snapshot, FieldValue } from '../domain/versions.ts'
import type { createSession, createSessionActions } from './session.ts'

type Pages = Pick<Services, 'session' | 'home' | 'list' | 'users' | 'shared'>
export type Online = Awaited<ReturnType<ReturnType<typeof createSession>['start']>>
export type PageAccount = Account & {
  personal?: boolean
  users: Member[]
  pageSession: Pick<Online, 'api' | 'queue' | 'proposals'> & {
    actions: ReturnType<typeof createSessionActions>
  }
  openDialog: (model: LocalDialog) => void
  openUsers: (id?: string) => void
  updateHeader: () => void
  openEvaluation: () => void
}
export type Item = SavedProposal & {
  scenario?: number
  sampleNotice?: boolean
  editorId?: string
  creatorId?: string
  creatorUid?: string
}
export type Source = {
  live: boolean
  account?: PageAccount
  data: Item[]
  longId: string
  fullId: string
  scenarios: { name: string; steps: [string, ...unknown[]][] }[]
  canEdit: (item: Item) => boolean
  editorId: (item: Item) => string | undefined
  editorName: (item: Item) => FieldValue | null | undefined
  submit: (text: string) => void
  restore: (item: Item) => void
  nameChanged: (name: string) => void
  display: (field: FieldKey, value: FieldValue | undefined) => string
  report: (message: string) => void
}

const roleLabels: Record<string, string> = {
  editor: '編集者',
  viewer: '閲覧者',
  budget_admin: '予算管理者',
  company_admin: '会社管理者',
}
const roleText = (roles: string[]) =>
  roles.map((r) => roleLabels[r] || r.replace('department_head@', '部門長・')).join(' / ')

export function stageOf(item: { stage?: string }) {
  return stages.find((stage) => stage === item.stage) ?? defaultStage
}

export function sharedGroups(values: Partial<Snapshot>, display: Source['display']) {
  return groups
    .map(([heading, keys]) => ({
      heading,
      entries: keys
        .filter((k) => String(values[k] ?? '').trim())
        .map((k) => ({
          label: labels[k],
          text: display(k, values[k]),
        })),
    }))
    .filter((group) => group.entries.length)
}

function recent(item: Item | Published) {
  return {
    id: item.id,
    title: String(item.title || '無題の企画'),
    stage: stageOf(item),
    sharedVersion: 'number' in item ? item.number : (item.share?.number ?? undefined),
    updated: item.updated,
    copy: String(item.copy ?? ''),
  }
}

export async function estimateText(
  account: PageAccount,
  input: ReturnType<typeof draftInput>,
  live: boolean,
) {
  const { remaining, warning, estimate, reason } =
    await account.pageSession.proposals.estimate(input)
  const money = (value: number) => '¥' + value.toFixed(2)
  return (
    (live ? '' : 'モック試算 ・ ') +
    (reason || '今回の予約額 ' + money(estimate)) +
    ' ・ 残り ' +
    money(remaining) +
    (warning ? ' ・ 上限の80%以上を使用' : '')
  )
}

export function createPageServices(source: Source) {
  const { account, live, data, longId, fullId, scenarios, canEdit, editorId, editorName } = source
  const available = (id: string) =>
    data.find((proposal) => proposal.id === id && !proposal.deletedAt)

  function updateName(user: PageAccount, name: string) {
    user.name = name
    const self = user.users.find((u) => u.id === user.id)
    if (self) self.name = name
    source.nameChanged(name)
    user.updateHeader()
  }

  function openDirectory(user: PageAccount) {
    const { api, actions } = user.pageSession
    user.openDialog({
      kind: 'admin',
      props: {
        ...api.directory,
        initialCompany: user.company,
        uid: user.uid,
        operator: user.operator,
        labels: roleLabels,
        roleText,
        switchTo: actions.switchTo,
        async update(company, rev, settings) {
          await api.directory.update(company, rev, settings)
          if (settings.target === user.uid) updateName(user, settings.name.trim())
        },
      },
    })
  }

  function summary(proposal: Item | Published): ProposalSummary {
    const shared = 'number' in proposal
    return {
      ...recent(proposal),
      title: String(proposal.title ?? ''),
      subtitle: String(proposal.subtitle ?? ''),
      target: String(proposal.target ?? ''),
      editor: String((shared ? proposal.editor : editorName(proposal)) ?? ''),
      editorId: shared ? proposal.creatorId : account ? editorId(proposal) : undefined,
      deleted: !shared && !!proposal.deletedAt,
      canRestore: !shared && !!proposal.deletedAt && canEdit(proposal),
    }
  }

  return {
    session() {
      if (!account) return
      const { queue, actions } = account.pageSession
      const { pending, writing, failure } = queue.state()
      const message = failure
        ? failure.status === 409
          ? '未保存・他のタブで更新済み'
          : failure.status === 401
            ? '未保存・再ログインが必要'
            : '未保存・再試行'
        : pending || writing
          ? '保存中…'
          : ''
      return {
        name: account.name,
        edit: account.edit,
        company:
          account.personal && !live
            ? ''
            : account.companyName +
              (account.switched
                ? ' ・ デモ中（' + account.id + '） ' + roleText(account.roles)
                : ''),
        profile: () => account.openUsers(account.id),
        users: () => account.openUsers(),
        manage: account.manage ? () => openDirectory(account) : undefined,
        returnToAdmin: account.switched
          ? () =>
              actions
                .switchTo(null)
                .catch(() => source.report('保存状況とログイン状態を確認してください'))
          : undefined,
        logout: () => actions.logout().catch((error) => source.report(error.message)),
        recover: () => account.openDialog({ kind: 'recovery', contents: queue.recoveryContents() }),
        retry: queue.retry,
        save: { message, failed: !!failure, retryable: !!failure?.retryable },
      }
    },
    home() {
      const long = available(longId),
        full = available(fullId)
      const examples: ReturnType<Pages['home']>['examples'] = []
      if (!live && long)
        examples.push({
          id: longId,
          className: 'long-example',
          label: canEdit(long) ? '20往復の対話を開く' : '企画書を開く',
          title: '差し戻しから始める企画書',
        })
      if (!live && full)
        examples.push({
          id: fullId,
          className: 'complete-example',
          label: '全項目の記入例を開く',
          title: String(full.title || '無題の企画'),
        })
      return {
        live,
        examples,
        submit: source.submit,
        recent: data
          .filter((proposal) => !proposal.deletedAt)
          .sort((a, b) => b.updated - a.updated)
          .slice(0, 5)
          .map(recent),
        trials: live
          ? []
          : scenarios.map(({ name, steps }, i) => ({
              name,
              message: steps[0][0],
              historyId: available(historySampleId(i))?.id,
            })),
        estimate: account
          ? (message) => estimateText(account, draftInput({}, [message]), live)
          : undefined,
        loadShared:
          account && (!account.personal || (live && account.users.some((u) => u.id !== account.id)))
            ? async () => (await account.pageSession.proposals.listShared()).map(recent)
            : undefined,
      }
    },
    list() {
      return {
        proposals: [...data].sort((a, b) => b.updated - a.updated).map(summary),
        stages: [...stages],
        loadShared:
          account && (!account.personal || (live && account.users.some((u) => u.id !== account.id)))
            ? async () => (await account.pageSession.proposals.listShared()).map(summary)
            : undefined,
        restore(id) {
          const target = data.find((proposal) => proposal.deletedAt && proposal.id === id)
          if (target && canEdit(target)) source.restore(target)
        },
      }
    },
    users(id) {
      if (!account) throw Error('ログインが必要です')
      const { api } = account.pageSession
      return {
        currentId: account.id,
        async load(signal) {
          const users = await api.users(signal)
          if (!signal.aborted) {
            account.users = users
            const self = users.find((u) => u.id === account.id)
            if (self) updateName(account, self.name)
          }
          return users
        },
        errorMessage: (error) =>
          error && typeof error === 'object' && 'status' in error && error.status === 401
            ? '再読み込みしてログインしてください。'
            : 'ユーザーを取得できません。サーバーの起動状態を確認してください。',
        detail: id
          ? {
              id,
              company: account.companyName,
              stages: [...stages],
              mock: !live,
              async loadCounts() {
                const saved = id === account.id ? undefined : await api.stages(id)
                const counts =
                  saved?.counts ?? Object.fromEntries(stages.map((stage) => [stage, 0]))
                // 他の利用者の公開済みサンプルはサーバー側で集計されている。
                for (const item of data) {
                  if (item.deletedAt || editorId(item) !== id || saved?.samples?.includes(item.id))
                    continue
                  if (item.id.startsWith('sample-') ? live : id !== account.id) continue
                  counts[stageOf(item)]++
                }
                return counts
              },
              profile:
                id === account.id
                  ? {
                      evaluate: account.openEvaluation,
                      async save(name) {
                        const saved = await api.profile(name)
                        updateName(account, saved)
                        return saved
                      },
                    }
                  : undefined,
            }
          : undefined,
      }
    },
    shared(id) {
      if (!account) throw Error('ログインが必要です')
      return {
        async load() {
          const item = await account.pageSession.proposals.readShared(id)
          return {
            number: item.number,
            stage: item.stage,
            updated: item.updated,
            groups: sharedGroups(item, source.display),
          }
        },
      }
    },
  } satisfies Pages
}
