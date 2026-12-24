import { outputTokens } from './settings.mjs'
// Rates in nano-USD per token. Freeze the applicable rate with each attempt.
const prices = [
  {
    models: ['gpt-5-mini', 'gpt-5-mini-2025-08-07'],
    from: '2026-12-21',
    input: 250,
    cached: 25,
    output: 2000,
  },
  {
    models: ['gpt-5.4-mini', 'gpt-5.4-mini-2026-03-17'],
    from: '2026-12-21',
    input: 750,
    cached: 75,
    output: 4500,
  },
]
export const dayOf = (time) => new Date(time + 9 * 3600000).toISOString().slice(0, 10)
export const bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length
export function rateFor(model, date) {
  return prices.findLast((p) => p.models.includes(model) && p.from <= date)
}
export function cost(rate, input, cached, output) {
  if (
    !rate ||
    ![input, cached, output].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 10000000) ||
    cached > input
  )
    return null
  return (input - cached) * rate.input + cached * rate.cached + output * rate.output
}

export function optimize(input) {
  const { message, current, history } = input
  const create = input.mode === 'create'
  const ambiguous = /それ|あれ|前の|さっき|同じ|先ほど|番目|先程|以前|戻し/.test(message)
  const consult = /[?？]|ですか|かな|相談|教えて|どう思/.test(message)
  const kind = create ? '初回生成' : consult ? '相談' : '部分修正'
  const limit = create ? outputTokens.create : consult ? outputTokens.consult : outputTokens.revise
  const focus = /タイトル|書名|コピー|読者|価格|実売|著者/.test(message)
  const context = { ...current }
  if (focus && !create && !ambiguous) {
    for (const [key, field] of Object.entries(context)) {
      if (field.editedBy === 'user' || field.confirmed) continue
      if (
        [
          'chapters',
          'structure',
          'extras',
          'bookstore',
          'ecommerce',
          'corporate',
          'otherPromotion',
        ].includes(key) &&
        !/構成|目次|章|付録|販促|書店|法人|販売/.test(message)
      )
        delete context[key]
    }
  }
  const preserve = history.some(
    ({ role, content }) => role === 'user' && /決定|確定|採用|必ず|変更しない/.test(content),
  )
  const recent = history.slice(ambiguous || preserve ? -12 : -4)
  const optimized = { ...input, current: context, history: recent }
  return { kind, limit, input: optimized, before: bytes(input), after: bytes(optimized) }
}
