import { fields, extra, labels, rows, type FieldKey } from './fields.ts'
import { snapshot, sameSnapshot, checkpoint, type Proposal } from './versions.ts'

type DraftKey = Exclude<keyof typeof fields | keyof typeof extra, 'editor'>
const writable = { ...fields, ...extra }
export const draftKeys = Object.keys(writable).filter((key): key is DraftKey => key !== 'editor')
export const suggestionKeys = [
  'genre',
  'releaseOn',
  'priceTaxIncluded',
  'priceBase',
  'firstPrint',
  'format',
  'pages',
  'colors',
  'binding',
  'ebook',
  'authors',
  'comparables',
  'financialPlan',
] as const satisfies readonly FieldKey[]

type Context = Partial<Proposal>
type Draft = { key: DraftKey; text: string }
export type Reply = { lines: string[]; drafts: Draft[]; question: string | null }

export function chapterText(value: string | number) {
  return rows('chapters', value)
    .map((row, i) => '第' + (i + 1) + '章　' + (row.title || '') + '\n' + (row.content || ''))
    .join('\n\n')
}

export function draftInput(proposal: Context, chat: string[]) {
  const current: Partial<Record<DraftKey, { value: string | number; editedBy: 'user' | 'ai' }>> = {}
  for (const key of draftKeys) {
    const value = proposal[key]
    if (value == null) continue
    current[key] = {
      value: key === 'chapters' ? chapterText(value) : value,
      editedBy: proposal.manual?.[key] ? 'user' : 'ai',
    }
  }
  const history = chat
    .slice(-13, -1)
    .map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content }))
  return { mode: chat.length === 1 ? 'create' : 'continue', current, history, message: chat.at(-1) }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}
function isKey(value: unknown): value is DraftKey {
  return typeof value === 'string' && value !== 'editor' && Object.hasOwn(writable, value)
}

// 応答全体が妥当なときだけ、保存用の文字列へ変換した提案を返す。
export function parseDraft(value: unknown, mock = false): Reply | undefined {
  if (
    !record(value) ||
    typeof value.answer !== 'string' ||
    !Array.isArray(value.drafts) ||
    !Array.isArray(value.suggestions) ||
    !(value.question === null || typeof value.question === 'string') ||
    (value.model !== undefined && typeof value.model !== 'string')
  )
    return

  const allowed = ['answer', 'drafts', 'suggestions', 'question', 'model', 'usage']
  if (Object.keys(value).some((key) => !allowed.includes(key))) return
  const lines = [value.model ? '使用モデル：' + value.model : '', value.answer]
  for (const item of value.suggestions) {
    if (!record(item) || typeof item.proposal !== 'string' || typeof item.reason !== 'string')
      return
    // 旧モックの保存済み候補だけはkeyがない。候補は対話表示に限定する。
    const legacy = mock && !Object.hasOwn(item, 'key')
    if (!legacy && !suggestionKeys.some((key) => key === item.key)) return
    if (Object.keys(item).length !== (legacy ? 2 : 3)) return
    lines.push('候補：' + item.proposal + '（' + item.reason + '）')
  }
  const drafts: Draft[] = []
  const seen = new Set<DraftKey>()
  for (const item of value.drafts) {
    if (!record(item) || !isKey(item.key) || seen.has(item.key) || Object.keys(item).length !== 2)
      return
    seen.add(item.key)
    const { key, value: proposed } = item
    if (key === 'chapters') {
      if (
        !Array.isArray(proposed) ||
        !proposed.length ||
        !proposed.every(
          (row, i) =>
            record(row) &&
            Object.keys(row).length === 3 &&
            row.number === i + 1 &&
            nonempty(row.title) &&
            nonempty(row.content),
        )
      )
        return
      drafts.push({ key, text: JSON.stringify(proposed) })
    } else {
      if (!nonempty(proposed)) return
      drafts.push({ key, text: proposed })
    }
  }
  return { lines, drafts, question: value.question }
}

function protection(proposal: Proposal, key: DraftKey, conflict: boolean) {
  if (conflict) return '他のタブで更新済み'
  // 手動で空欄に戻した項目と、編集履歴のない旧企画の既存値も保護する。
  if (
    proposal.manual?.[key] ||
    (!proposal.manual && proposal[key] != null && proposal[key] !== '') ||
    (proposal.chat.length === 1 && String(proposal[key] ?? '').trim())
  )
    return '現在の入力を保持'
}

// 明示的な項目列だけを読む。サブタイトルをタイトルとして二重に数えない。
const byName = new Map(draftKeys.map((key) => [labels[key], key]))
const names = [...byName.keys()].sort((a, b) => b.length - a.length).join('|')
const group = '(?:' + names + ')'
const targets = new RegExp(
  '(' +
    group +
    '(?:[、,，・とや\\s]+' +
    group +
    ')*)\\s*(だけ|のみ)?(?:を|の)?(?:修正|変更|更新|改稿|書き直|直し|直す)(?!しない|せず|不要)',
  'g',
)

function editRequest(message: string) {
  const keys = new Set<DraftKey>()
  let only = false
  for (const match of message.matchAll(targets)) {
    // 部分一致で指定範囲を狭めない。列挙が文頭から読めた場合に限る。
    only ||= !!match[2] && /(?:^|[。！？\n])\s*$/.test(message.slice(0, match.index))
    for (const name of match[1].match(new RegExp(names, 'g')) ?? []) keys.add(byName.get(name)!)
  }
  return { keys, only }
}

export function applyDraft(
  proposal: Proposal,
  reply: Reply,
  label: 'AI更新' | 'モック更新',
  conflict = false,
) {
  const before = snapshot(proposal)
  const notes = [...reply.lines]
  const verify = label === 'AI更新' && proposal.chat.length > 1
  const request = editRequest(verify ? (proposal.chat.at(-1) ?? '') : '')
  const same = new Set<DraftKey>()
  const excluded: DraftKey[] = []
  const retained: DraftKey[] = []
  for (const { key, text } of reply.drafts) {
    if (verify) {
      if (request.only && !request.keys.has(key)) {
        excluded.push(key)
        continue
      }
      const display = (v: string | number) => (key === 'chapters' ? chapterText(v) : String(v))
      if (display(before[key]) === display(text)) {
        same.add(key)
        continue
      }
    }
    const reason = protection(proposal, key, conflict)
    if (reason) {
      retained.push(key)
      const alternative = key === 'chapters' ? chapterText(text) : text
      notes.push(reason + '。' + labels[key] + 'の代案：' + alternative)
    } else proposal[key] = text
  }
  const after = snapshot(proposal)
  if (verify && (request.keys.size || reply.drafts.length)) {
    const changed = draftKeys.filter((k) => before[k] !== after[k])
    const missing = [...request.keys].filter((k) => !reply.drafts.some((d) => d.key === k))
    const list = (keys: DraftKey[]) => keys.map((k) => labels[k]).join('、')
    const report = ['【アプリの確認結果】', '変更した項目　' + (list(changed) || 'なし')]
    if (same.size) report.push('現行と同じ　' + list([...same]))
    if (missing.length) report.push('変更案なし　' + list(missing))
    if (retained.length) report.push('入力を保護　' + list(retained))
    if (excluded.length) report.push('指定外のため除外　' + list(excluded))
    const unexplained = [...same, ...missing].filter((k) => {
      const prefix = '据え置き【' + labels[k] + '】'
      return !reply.lines[1]
        ?.split('\n')
        .some((line) => line.trim().startsWith(prefix) && line.trim().slice(prefix.length).trim())
    })
    if (unexplained.length) report.push('据え置き理由を確認できません　' + list(unexplained))
    notes.push(report.join('\n'))
  }
  proposal.chat.push([...notes, reply.question].filter(Boolean).join('\n\n'))
  if (!sameSnapshot(before, after)) checkpoint(proposal, label)
  proposal.updated = Date.now()
  return proposal
}
