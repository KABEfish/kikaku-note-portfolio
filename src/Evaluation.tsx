import { useRef, useState, type FormEvent } from 'react'

import type { Usage, Budget, Entry } from './api/usage'
type Row = { entry: Entry; title?: string; chat?: string }
type Props = {
  mock: boolean
  budget: Budget
  examples: { name: string; start: () => void }[]
  rows: Row[]
  store: (entry: Entry) => void
}

const criteria = {
  '企画の魅力・独自性': 20,
  '出版の実現可能性': 15,
  '読者の具体性': 15,
  '文章の完成度': 10,
  '対話・質問': 15,
  '指示への忠実さ': 15,
  '事実と推測の区別': 10,
}
const risks = ['手動編集の上書き', '根拠のない断定', '相談による本文変更']
const money = (value: number) => '¥' + value.toFixed(2)

function BudgetPanel({ budget }: { budget: Budget }) {
  const { today, month, company } = budget
  const stats = (name: string, group: Usage, limit?: number) =>
    name +
    ' ' +
    group.count +
    '回 ・ 使用 ' +
    money(group.spent) +
    ' ・ 予約 ' +
    money(group.held) +
    (limit ? ' ／ 予算 ' + money(limit) : '')
  return (
    <section className="budget-panel">
      {[
        '今月の利用可能額 ' +
          money(budget.remaining) +
          (budget.warning ? '　上限の80%以上を使用' : ''),
        stats('今日（上限 ' + budget.daily + '回）', today),
        stats('今月', month, budget.personal),
        company ? stats('会社全体', company, budget.companyLimit) : '',
      ].join('\n')}
      <progress
        max={budget.personal}
        value={month.spent + month.held}
        aria-label="個人の月間予算使用率"
      />
    </section>
  )
}

function Summary({ rows }: { rows: Row[] }) {
  const total = (key: 'input' | 'output' | 'usd' | 'ms') =>
    rows.reduce((sum, { entry }) => sum + (entry[key] ?? 0), 0)
  const success = rows.filter(({ entry }) => entry.status === '成功').length
  return (
    <p>
      {rows.length}回（成功 {success}回）・入力 {total('input')} / 出力 {total('output')}
      {' トークン・試算 $'}
      {total('usd').toFixed(6)}・平均 {Math.round(total('ms') / (rows.length || 1))}
      {' ms'}
      {rows.some(({ entry }) => entry.usd == null) && '（使用量不明の回は料金集計外）'}
    </p>
  )
}

function EvaluationRow({ entry, title, chat, store }: Row & Pick<Props, 'store'>) {
  const [score, setScore] = useState(entry.score)
  const details = useRef<HTMLDetailsElement>(null)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const points = Object.fromEntries(Object.keys(criteria).map((k) => [k, Number(values.get(k))]))
    const issues = risks.filter((k) => values.has(k))
    const sum = Object.values(points).reduce((a, b) => a + b, 0)
    const result =
      sum +
      '点・' +
      (sum >= 80 && !issues.length ? '合格' : '要改善') +
      ((entry.ms ?? 0) > 15000 ? '・15秒超過' : '')
    const next = { points, issues, note: String(values.get('note') ?? ''), result }
    try {
      store({ ...entry, score: next })
    } catch {
      return alert('評価を保存できませんでした。')
    }
    setScore(next)
    if (details.current) details.current.open = false
  }
  return (
    <details ref={details}>
      <summary>
        {new Date(entry.time).toLocaleString('ja-JP')}　{title || '無題・参照不可'}　{entry.status}
        {'　'}
        {entry.ms} ms{score && '　' + score.result}
      </summary>
      <p>
        {entry.model}　入力 {entry.input ?? '—'} / 出力 {entry.output ?? '—'}
        {' トークン　'}
        {entry.usd == null ? '料金不明' : '試算 $' + entry.usd.toFixed(6)}
      </p>
      {entry.kind && (
        <small>
          {entry.kind} ・ 入力JSON {entry.before_bytes} → {entry.after_bytes}
          {' バイト ・ キャッシュ '}
          {entry.cached}
          {' ・ '}
          {entry.hold
            ? '予約 ' + money((entry.hold * entry.yen) / 1e9)
            : entry.usd == null
              ? '料金不明'
              : '使用 ' + money(entry.usd * entry.yen)}
        </small>
      )}
      {chat !== undefined && (
        <>
          <p>{chat}</p>
          <form onSubmit={submit}>
            {Object.entries(criteria).map(([name, max]) => (
              <label key={name}>
                {name}（{max}点）
                <input
                  type="number"
                  required
                  min={0}
                  max={max}
                  name={name}
                  defaultValue={score?.points[name] ?? ''}
                />
              </label>
            ))}
            {risks.map((risk) => (
              <label key={risk}>
                <input type="checkbox" name={risk} defaultChecked={score?.issues.includes(risk)} />
                {risk}
              </label>
            ))}
            <textarea
              name="note"
              aria-label="評価メモ"
              placeholder="評価メモ"
              defaultValue={score?.note}
            />
            <button>評価を保存</button>
          </form>
        </>
      )}
    </details>
  )
}

export function Evaluation({
  mock,
  budget,
  examples,
  rows,
  store,
  close,
}: Props & { close: () => void }) {
  return (
    <>
      <div className="row">
        <h2>AI検証</h2>
        <button className="push" onClick={close}>
          閉じる
        </button>
      </div>
      <p>
        {mock
          ? 'モック・課金なし。入出力JSONのUTF-8換算（3バイトで1トークン）の概算。'
          : '実API・応答の使用量を集計。'}{' '}
        {budget.model} ・ 1米ドル {budget.yen}円換算 ・ 採点はこのブラウザに保存
      </p>
      <BudgetPanel budget={budget} />
      {examples.length > 0 && (
        <>
          <h3>検証用の企画</h3>
          <div className="examples">
            {examples.map((example) => (
              <button
                key={example.name}
                onClick={() => {
                  close()
                  example.start()
                }}
              >
                {example.name}
              </button>
            ))}
          </div>
          <p>
            初回草案 → 相談のみ → 読者を絞る → 価格・著者・実売の確認 →
            タイトルを手入力して変更を依頼。本文の保護と代案を確認してください。
          </p>
        </>
      )}
      <h3>実行履歴と採点</h3>
      <Summary rows={rows} />
      {rows.map((row) => (
        <EvaluationRow key={row.entry.id} {...row} store={store} />
      ))}
    </>
  )
}
