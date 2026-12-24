import type { Services } from '../App'
import type { RouteDialog } from '../Dialog'
import type { Item, PageAccount } from './pageServices.ts'
import type { Assets } from './services.ts'
import {
  type Proposal,
  editorValues,
  editField,
  snapshot,
  changed,
  restoreVersion,
} from '../domain/versions.ts'
import {
  type FieldKey,
  groups,
  basics,
  labels,
  records,
  specs,
  choices,
  numeric,
  longText,
  rows,
  versionKeys,
} from '../domain/fields.ts'
import { calculateTaxIncluded } from '../domain/price.ts'

type Model = ReturnType<Services['detail']>
type Ready = Item & Proposal
type Preview = Extract<RouteDialog, { kind: 'preview' }>['props']

type ViewContext = {
  account?: PageAccount
  canEdit: (item: Item) => boolean
  isGenerating: (item: Item) => boolean
  editorId: (item: Item) => Item['editorId'] | PageAccount['id'] | undefined
  editorName: (item: Item) => Item['editor'] | PageAccount['name']
  save: (item: Item) => boolean
  notify: (id: string) => void
}

export function createDetailViews(
  assets: Assets,
  { account, canEdit, isGenerating, editorId, editorName, save, notify }: ViewContext,
) {
  const {
    fullId,
    display,
    basicTable,
    proofField,
    outputRows,
    paginate,
    exportName,
    exportWord,
    printLabels,
    units,
  } = assets
  function updatePrice(proposal: Item) {
    proposal.priceTaxIncluded = calculateTaxIncluded(proposal)
  }
  const opened = new Map<string, Set<number>>()
  function editorProps(proposal: Ready, saveChanges: () => void): Model['editor'] {
    const expanded = opened.get(proposal.id) ?? new Set([0, 1, 2])
    opened.set(proposal.id, expanded)
    function price() {
      const total = String(proposal.priceTaxIncluded ?? '')
      const note =
        proposal.taxRate === '' && total !== ''
          ? '旧入力額を保持中。本体価格または税率の編集で再計算します。'
          : proposal.taxRate === ''
            ? '税率を入力してください。'
            : total === '' && String(proposal.priceBase ?? '') !== ''
              ? '本体価格は12桁以内の整数、税率は0〜100%で小数2桁までです。'
              : '自動計算・1円未満切り捨て'
      return { total, note }
    }
    return {
      schema: {
        groups,
        basics,
        labels,
        printLabels,
        units,
        records,
        specs,
        choices,
        numeric,
        longText,
      },
      expanded,
      readOnly: !canEdit(proposal) || isGenerating(proposal),
      price: price(),
      editor: account
        ? { id: editorId(proposal) ?? account.id, name: String(editorName(proposal) ?? '') }
        : undefined,
      values: editorValues(proposal),
      lists: Object.fromEntries(
        (Object.keys(records) as (keyof typeof records)[]).map((fieldKey) => [
          fieldKey,
          rows(fieldKey, proposal[fieldKey]),
        ]),
      ),
      change(fieldKey, value) {
        if (!canEdit(proposal) || isGenerating(proposal)) return
        editField(proposal, fieldKey, value)
        const calculate = fieldKey === 'priceBase' || fieldKey === 'taxRate'
        if (calculate) updatePrice(proposal)
        saveChanges()
        if (calculate) return price()
      },
    }
  }

  function previewProps(item: Item): Preview {
    const proposal = { ...item, editor: editorName(item) }
    const filled = (fieldKey: FieldKey) =>
      fieldKey in records
        ? outputRows(fieldKey, proposal[fieldKey]).length
        : display(fieldKey, proposal[fieldKey] ?? undefined).trim()
    const sections = groups.slice(1).map(([name, keys], i) => ({
      name,
      fields: i === 0 ? [] : keys.filter(filled).map((fieldKey) => proofField(fieldKey, proposal)),
    }))
    return {
      title: String(proposal.title || '無題の企画'),
      subtitle: filled('subtitle') ? String(proposal.subtitle) : '',
      copy: filled('copy') ? String(proposal.copy) : '',
      sample: proposal.id === fullId || !!proposal.sampleNotice,
      table: basicTable(proposal),
      sections,
      missing: versionKeys
        .filter((fieldKey) => !filled(fieldKey))
        .map((fieldKey) => labels[fieldKey]),
      paginate,
      saveWord: (source) => exportWord(proposal, source),
      print() {
        const originalTitle = document.title
        document.title = exportName(proposal)
        try {
          window.print()
        } finally {
          document.title = originalTitle
        }
      },
    }
  }

  function historyProps(
    proposal: Ready,
    close: () => void,
  ): Extract<RouteDialog, { kind: 'history' }>['props'] {
    return {
      versions: proposal.versions,
      current: snapshot(proposal),
      modified: !!changed(proposal),
      fields: versionKeys,
      labels,
      display,
      chat: canEdit(proposal) ? proposal.chat : undefined,
      canRestore: canEdit(proposal) && !isGenerating(proposal),
      onRestore(i) {
        if (!canEdit(proposal) || isGenerating(proposal)) return
        if (!confirm('企画書を第' + (i + 1) + '版に戻します。現在の内容と会話履歴は残ります。'))
          return
        if (!restoreVersion(proposal, i, () => save(proposal))) return
        close()
        notify(proposal.id)
      },
    }
  }

  return { editorProps, previewProps, historyProps }
}
