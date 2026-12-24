import type { PageAccount, Source, Item } from './pageServices.ts'
import type { Entry } from '../api/usage.ts'

export function createEvaluation(
  account: PageAccount,
  live: boolean,
  data: Item[],
  scenarios: Source['scenarios'],
  canEdit: Source['canEdit'],
  start: Source['submit'],
) {
  const mode = live ? 'live' : 'mock'
  const prefix = 'ai-eval-v1:' + account.uid + ':' + mode + ':'
  const mock = mode === 'mock'
  function store(entry: Entry) {
    localStorage.setItem(prefix + entry.id, JSON.stringify(entry))
  }
  return async () => {
    let budget
    try {
      budget = await account.pageSession.api.usage()
    } catch {
      return alert('利用履歴を取得できません。')
    }
    const previous = new Map<string, Entry>()
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(prefix)) {
        const saved = JSON.parse(localStorage.getItem(k) ?? 'null')
        if (saved) previous.set(saved.id, saved)
      }
    }
    const entries: (Entry & { proposal?: string; turn?: number })[] = [...budget.entries]
    for (const item of entries) {
      item.score = previous.get(item.id)?.score
      previous.delete(item.id)
    }
    entries.push(...Array.from(previous.values()).filter((item) => !item.kind))
    entries.sort((a, b) => b.time - a.time)
    const rows = entries.map((entry) => {
      const p = data.find((item) => item.id === entry.proposal && !item.deletedAt && canEdit(item))
      const chat =
        p && entry.turn !== undefined && entry.status === '成功'
          ? p.chat.slice(entry.turn - 1, entry.turn + 1).join('\n\n')
          : undefined
      return { entry, title: p?.title ? String(p.title) : undefined, chat }
    })
    const examples = account.edit
      ? scenarios.map((scenario) => ({
          name: scenario.name,
          start: () => start(scenario.steps[0][0]),
        }))
      : []
    account.openDialog({ kind: 'evaluation', props: { mock, budget, examples, rows, store } })
  }
}
