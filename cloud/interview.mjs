// 本人限定の面接環境で表示する架空の所属。ユーザーの表示名はD1から取得する。
export const interviewCompany = '株式会社みどり書房'
export const interviewProfile = {
  departments: ['IT編集部'],
  created: '2026-12-23 00:00:00',
}
export const colleagueId = 'takahashi'

// 同僚の他の企画が追加されても、自動的に共有対象にしない。
export function isInterviewProposal(id) {
  return /^interview-book-0[1-6]$/.test(id)
}
