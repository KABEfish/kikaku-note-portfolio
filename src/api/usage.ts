import { ApiError, isObject } from './client.ts'
export type Usage = { count: number; spent: number; held: number }
export type Budget = {
  model: string
  yen: number
  remaining: number
  warning: boolean
  daily: number
  personal: number
  today: Usage
  month: Usage
  company?: Usage
  companyLimit?: number
}
export type Score = {
  points: Record<string, number>
  issues: string[]
  note: string
  result: string
}
export type Entry = {
  id: string
  time: number
  status: string
  model: string
  ms: number | null
  score?: Score
  input?: number | null
  output?: number | null
  usd?: number | null
  kind?: string
  before_bytes?: number | null
  after_bytes?: number | null
  cached?: number | null
  hold?: number | null
  yen: number
}

type UsageEntry = Entry & { proposal: string; turn: number }
function totals(v: unknown) {
  return (
    isObject(v) &&
    typeof v.count === 'number' &&
    typeof v.spent === 'number' &&
    typeof v.held === 'number'
  )
}
function budget(v: unknown): v is Budget & Record<string, unknown> {
  return (
    isObject(v) &&
    typeof v.model === 'string' &&
    typeof v.warning === 'boolean' &&
    ['yen', 'remaining', 'daily', 'personal'].every((k) => typeof v[k] === 'number') &&
    totals(v.today) &&
    totals(v.month) &&
    (v.company === undefined || totals(v.company)) &&
    (v.companyLimit === undefined || typeof v.companyLimit === 'number')
  )
}
function entry(v: unknown): v is UsageEntry {
  return (
    isObject(v) &&
    ['id', 'proposal', 'model', 'status', 'kind'].every((k) => typeof v[k] === 'string') &&
    ['time', 'turn', 'yen'].every((k) => typeof v[k] === 'number') &&
    (v.ms === null || typeof v.ms === 'number') &&
    ['input', 'output', 'cached', 'hold', 'usd', 'before_bytes', 'after_bytes'].every(
      (k) => v[k] == null || typeof v[k] === 'number',
    )
  )
}
export function parseUsage(value: unknown): Budget & { entries: UsageEntry[] } {
  if (!budget(value) || !Array.isArray(value.entries) || !value.entries.every(entry))
    throw new ApiError('invalid-response')
  return { ...value, entries: value.entries }
}
