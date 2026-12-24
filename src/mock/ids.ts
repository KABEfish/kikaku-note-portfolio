// 保存済みのサンプルと一覧からのリンクが同じIDを参照するようにする。
export const fullId = 'sample-full-excel-v1'
export const longId = 'sample-dialogue-20'
export const basicSampleId = (index: number) => 'sample-v1-' + index
export const historySampleId = (index: number) => 'sample-history-' + index

// 作成者の記録がないサンプルだけ、従来と同じ順で担当者を割り当てる。
export function sampleEditorIndex(id: string) {
  return Number(id.match(/^sample-(?:v1|history)-(\d+)$/)?.[1] ?? (id === longId ? 1 : 0))
}
