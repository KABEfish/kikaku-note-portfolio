// 日本語名は既存のDB・保存データ、英語コードはブックマークとの互換性を保つ。
const labels = {
  draft: 'ドラフト',
  submitted: '会議提出',
  approved: '企画OK',
  rejected: '企画NG',
  published: '書籍化',
  cancelled: '書籍化中止',
} as const

export const stages = Object.values(labels)
export const defaultStage = labels.draft
const entries = Object.entries(labels)

export function stageFromCode(code: string | null) {
  return entries.find(([key]) => key === code)?.[1] ?? ''
}

export function stageCodeFor(name: string) {
  return entries.find(([, label]) => label === name)?.[0]
}
