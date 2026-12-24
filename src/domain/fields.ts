export const defaultEditorName = '編集者'

export const extra = {
  outcome: '読後の到達点',
  differentiation: '差別化',
  structure: '構成方針',
  chapters: '目次案',
  extras: '付録',
  bookstore: '書店施策',
  ecommerce: 'EC施策',
  corporate: '法人向け',
  otherPromotion: 'その他の販促',
}
export const fields = {
  title: 'タイトル',
  subtitle: 'サブタイトル',
  copy: '1行コピー',
  editor: '立案者',
  target: '想定読者',
  overview: '企画概要',
  purpose: '刊行の狙い',
}
export const labels = {
  ...fields,
  ...extra,
  submittedOn: '提出日',
  genre: '分野・ジャンル',
  releaseOn: '刊行予定日',
  priceTaxIncluded: '定価（税込・円）',
  priceBase: '本体価格（円）',
  firstPrint: '初版発行部数（部）',
  comparables: '類書',
  authors: '著者候補',
  format: '判型',
  pages: 'ページ数',
  colors: '刷色',
  binding: '製本形式',
  ebook: '電子版',
  financialPlan: '収支計画・補足事項',
  taxRate: '消費税率（%）',
}

export type FieldKey = keyof typeof labels
export type Group = [string, FieldKey[]]

export const basics: Group[] = [
  ['書誌情報', ['submittedOn', 'editor', 'genre', 'releaseOn']],
  ['商品仕様', ['format', 'pages', 'colors', 'binding', 'ebook']],
  ['価格・部数', ['firstPrint', 'taxRate', 'priceBase', 'priceTaxIncluded']],
]
export const groups: Group[] = [
  ['表題', ['title', 'subtitle', 'copy']],
  ['基本情報', basics.flatMap(([, keys]) => keys)],
  ['企画内容', ['overview', 'target', 'purpose', 'outcome']],
  ['著者情報', ['authors']],
  ['市場・競合分析', ['comparables', 'differentiation']],
  ['書籍の構成', ['structure', 'chapters', 'extras']],
  ['販売・販促計画', ['bookstore', 'ecommerce', 'corporate', 'otherPromotion']],
  ['収支計画', ['financialPlan']],
]
export const records = {
  comparables: {
    title: '書名',
    publisher: '出版社',
    author: '著者',
    month: '刊行年月',
    price: '税込定価（円）',
    sales: '実売部数',
  },
  authors: {
    rank: '優先順位',
    name: '氏名',
    affiliation: '所属',
    work: '主な実績',
    reason: '選定理由',
    status: '交渉状況',
  },
  chapters: { title: '章タイトル', content: '内容・成果物' },
} satisfies Partial<Record<FieldKey, Record<string, string>>>
export const choices = {
  genre: ['IT', 'ビジネス'],
  ebook: ['未定', 'あり', 'なし'],
  status: ['未打診', '打診中', '内諾', '辞退'],
}
export const specs = {
  format: ['A5判', 'B5判', 'A4判', 'B6判', '四六判', '菊判', '新書判', '文庫判'],
  colors: ['本文1色', '本文2色', '本文4色'],
  binding: ['並製', '上製', '中綴じ', 'リング製本'],
}
export const numeric = new Set([
  'priceTaxIncluded',
  'priceBase',
  'firstPrint',
  'pages',
  'price',
  'sales',
  'rank',
  'number',
])
export const longText = new Set([
  'overview',
  'purpose',
  'target',
  'financialPlan',
  'work',
  'reason',
  'content',
  ...Object.keys(extra),
])
export const versionKeys = groups.flatMap(([, keys]) => keys)

export type Entry = Record<string, string | number | null>

function isRow(value: unknown): value is Entry {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (cell) => cell === null || typeof cell === 'string' || typeof cell === 'number',
    )
  )
}

export function rows(k: FieldKey, value: string | number | null | undefined): Entry[] {
  if (!value) return []
  try {
    const parsed: unknown = JSON.parse(String(value))
    if (Array.isArray(parsed)) return parsed.filter(isRow)
  } catch {
    // 旧形式の目次はJSONではなく章ごとのテキスト。
  }
  if (k === 'chapters')
    return String(value)
      .split(/\n\n(?=第\d+章)/)
      .map((part, i) => {
        const match = part.match(/^第(\d+)章[ 　]+([^\n]*)\n?([\s\S]*)$/)
        return match
          ? { number: +match[1], title: match[2], content: match[3] }
          : { number: i + 1, title: '', content: part }
      })
  return []
}
