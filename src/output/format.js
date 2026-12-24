import { labels, records, rows } from '../domain/fields.ts'
import { chapterText } from '../domain/drafts.ts'

export const printLabels = {
  priceBase: '本体価格',
  priceTaxIncluded: '定価（税込）',
  price: '税込定価',
  taxRate: '消費税率',
  firstPrint: '初版発行部数',
  pages: 'ページ数',
}
export const units = {
  priceBase: '円',
  priceTaxIncluded: '円',
  price: '円',
  taxRate: '%',
  firstPrint: '部',
  pages: 'ページ',
}
function printValue(fieldKey, value) {
  const text = String(value ?? '')
  if (['submittedOn', 'releaseOn', 'month'].includes(fieldKey))
    return text.replace(/-0?(\d{1,2})/g, '/$1')
  if (fieldKey === 'taxRate' && text) return text + '%'
  if (Object.hasOwn(units, fieldKey) && /^\d+$/.test(text))
    return BigInt(text).toLocaleString('ja-JP') + units[fieldKey]
  return text
}

export function display(fieldKey, value, proof = false) {
  if (proof && !records[fieldKey]) return printValue(fieldKey, value)
  if (!records[fieldKey]) return String(value ?? '')
  if (fieldKey === 'chapters') return chapterText(value)
  return rows(fieldKey, value)
    .map((row) => {
      return Object.entries(records[fieldKey])
        .filter(([key]) => String(row[key] ?? '').trim())
        .map(([key, label]) =>
          proof
            ? (printLabels[key] || label) + '　' + printValue(key, row[key])
            : label + '　' + row[key],
        )
        .join('\n')
    })
    .filter(Boolean)
    .join('\n\n')
}

export function basicTable(proposal) {
  const pairs = [
    ['submittedOn', 'editor'],
    ['genre', 'releaseOn'],
    ['format', 'pages'],
    ['colors', 'binding'],
    ['ebook', 'firstPrint'],
    ['priceBase', 'priceTaxIncluded'],
  ]
  const value = (fieldKey) => display(fieldKey, proposal[fieldKey], true).trim()
  return pairs.map((pair) =>
    pair.map((fieldKey) => ({
      label: printLabels[fieldKey] || labels[fieldKey],
      value: value(fieldKey),
      rate: fieldKey === 'priceTaxIncluded' && value(fieldKey) ? value('taxRate') : undefined,
    })),
  )
}

export function exportName(proposal) {
  const date = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(new Date())
    .replaceAll('/', '')
  return (
    '出版企画書_' +
    Array.from((proposal.title?.trim() || '無題の企画').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_'))
      .slice(0, 65)
      .join('') +
    '_' +
    date
  )
}

export function outputRows(fieldKey, value) {
  return rows(fieldKey, value).filter((row) =>
    Object.keys(records[fieldKey]).some(
      (field) => field !== 'rank' && String(row[field] ?? '').trim(),
    ),
  )
}

export function proofField(fieldKey, proposal) {
  let parts = [display(fieldKey, proposal[fieldKey], true)]
  if (records[fieldKey])
    parts = outputRows(fieldKey, proposal[fieldKey]).map((row, i) => {
      const line = (keys) =>
        keys
          .filter((f) => String(row[f] ?? '').trim())
          .map((f) => (printLabels[f] || records[fieldKey][f]) + '　' + printValue(f, row[f]))
          .join('　／　')
      if (fieldKey === 'chapters')
        return '第' + (i + 1) + '章　' + (row.title || '') + '　' + (row.content || '')
      return (
        fieldKey === 'authors'
          ? [line(['rank', 'name', 'affiliation', 'status']), line(['work']), line(['reason'])]
          : [line(['title', 'publisher', 'author']), line(['month', 'price', 'sales'])]
      )
        .filter(Boolean)
        .join('\n')
    })
  return { label: labels[fieldKey], parts: parts.filter(Boolean) }
}
