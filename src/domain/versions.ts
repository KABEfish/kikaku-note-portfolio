import { legacyPricePatch } from './price.ts'
import { versionKeys, type FieldKey } from './fields.ts'

export type FieldValue = string | number
export type Snapshot = Record<FieldKey, FieldValue>
export type Version = {
  values: Snapshot
  label: string
  pos: number
  time: number
  createdBy?: string
}
type Draft = Partial<Record<FieldKey, FieldValue | null>>
export type Proposal = Draft & {
  updated?: number
  chat: string[]
  versions: Version[]
  manual?: Partial<Record<FieldKey, boolean>>
  base?: Snapshot
  basePos?: number
}

// 保存対象を固定し、対話・共有設定・手動編集フラグを版に含めない。
export function snapshot(proposal: Draft): Snapshot {
  Object.assign(proposal, legacyPricePatch(proposal))
  const values = {} as Snapshot
  for (const key of versionKeys) values[key] = proposal[key] ?? ''
  return values
}

export function editorValues(proposal: Draft): Record<FieldKey, string> {
  const values = {} as Record<FieldKey, string>
  for (const key of versionKeys) values[key] = String(proposal[key] ?? '')
  return values
}

export function editField(
  proposal: Draft & Pick<Proposal, 'manual'>,
  key: FieldKey,
  value: string,
) {
  const manual = (proposal.manual ??= {})
  manual[key] = true
  proposal[key] = value
}

export function normalizeHistory(proposal: { base?: Snapshot; versions?: Version[] }) {
  if (proposal.base) proposal.base = snapshot(proposal.base)
  for (const version of proposal.versions ?? []) version.values = snapshot(version.values)
}

export function initVersions(
  proposal: Draft & { versions?: Version[]; base?: Snapshot },
): asserts proposal is Draft & { versions: Version[]; base?: Snapshot } {
  if (!proposal.versions) {
    proposal.versions = []
    proposal.base = snapshot(proposal)
  }
}

export function sameSnapshot(a: Snapshot, b: Snapshot) {
  return versionKeys.every((key) => a[key] === b[key])
}

export function changeLabel(before: FieldValue | undefined, after: FieldValue) {
  if (before === after) return ''
  if (before == null || before === '') return '追加'
  return after === '' ? '削除' : '変更'
}

export function changed(proposal: Proposal) {
  const current = snapshot(proposal)
  const prior = proposal.versions.at(-1)?.values ?? proposal.base
  return !prior || !sameSnapshot(prior, current)
}

export function makeVersion(
  values: Snapshot,
  label: string,
  pos: number,
  time = Date.now(),
): Version {
  return { values, label, pos, time }
}

export function checkpoint(proposal: Proposal, source: string) {
  if (!changed(proposal)) return false
  if (!proposal.versions.length && proposal.base && proposal.basePos != null) {
    proposal.versions.push(makeVersion(proposal.base, '編集開始時', proposal.basePos))
  }
  proposal.versions.push(makeVersion(snapshot(proposal), source, proposal.chat.length))
  delete proposal.base
  return true
}

// save は同期の保存受付。通信失敗後の再試行は保存キューが担当する。
type Save = (proposal: Proposal) => boolean

export function saveManualVersion(proposal: Proposal, allowFirst: boolean, save: Save) {
  const modified = changed(proposal)
  if (!modified && (!allowFirst || proposal.versions.length)) return
  const count = proposal.versions.length
  const base = proposal.base
  if (modified) checkpoint(proposal, '手動保存')
  else proposal.versions.push(makeVersion(snapshot(proposal), '手動保存', proposal.chat.length))
  if (save(proposal)) return true
  proposal.versions.length = count
  proposal.base = base
  return false
}

export function restoreVersion(proposal: Proposal, index: number, save: Save) {
  const selected = proposal.versions[index]
  if (!selected) return false
  // 復元で変わった項目は手編集として扱い、次のAI提案による上書きを防ぐ。
  const old = structuredClone(proposal)
  checkpoint(proposal, '復元前')
  for (const key of versionKeys) {
    const value = selected.values[key]
    if ((proposal[key] ?? '') !== value) (proposal.manual ??= {})[key] = true
    if (value !== '' || key === 'taxRate') proposal[key] = value
    else delete proposal[key]
  }
  checkpoint(proposal, '第' + (index + 1) + '版から復元')
  if (save(proposal)) return true
  // 呼び出し元が保持している企画の参照は変えず、追加した項目も取り消す。
  for (const key of Object.keys(proposal)) Reflect.deleteProperty(proposal, key)
  Object.assign(proposal, old)
  return false
}
