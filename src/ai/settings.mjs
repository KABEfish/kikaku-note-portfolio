// ローカル実行とクラウドのモックは従来のモデルで見積もる。
export const localModel = 'gpt-5-mini'
export const cloudModel = { id: 'gpt-5.4-mini', label: 'GPT-5.4 mini' }
export const reservationBuffer = 256
export const outputTokens = { create: 4000, consult: 1000, revise: 2000 }
export const budgetDefaults = {
  yen: 150,
  daily: 10,
  personal: 100,
  companyLimit: 100,
}

// 実APIのクラウド送信だけに適用。予約額はナノ米ドルのまま比較して丸めを避ける。
export const maxReservationYen = 4
export function withinReservationLimit(reservedNanoUsd, yen) {
  return reservedNanoUsd != null && reservedNanoUsd * yen <= maxReservationYen * 1e9
}
