import { GoButton } from './Navigation'
import { Composer } from './Composer'
import { useEffect, useState, useRef, useLayoutEffect } from 'react'
import { StageBadge } from './StageBadge'

type Summary = {
  id: string
  title: string
  stage: string
  sharedVersion?: number
  updated: number
  copy: string
}
type Example = { id: string; title: string; label: string; className: string }
type Trial = { name: string; message: string; historyId?: string }
type Props = {
  focus?: boolean
  initialText: string
  live: boolean
  busy: boolean
  recent: Summary[]
  examples: Example[]
  trials: Trial[]
  submit: (text: string) => void
  estimate?: (text: string) => Promise<string>
  loadShared?: () => Promise<Summary[]>
}

function SharedItems({ load }: { load: () => Promise<Summary[]> }) {
  const [items, setItems] = useState<Summary[]>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    load()
      .then((rows) => {
        if (active) setItems(rows)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [load])
  if (failed) return <p role="alert">共有版を取得できませんでした。</p>
  if (!items.length) return null
  return (
    <>
      <h2>社内共有</h2>
      {items.map((item) => (
        <GoButton key={item.id} className="item" data-go={'shared-' + item.id}>
          {item.title}　<StageBadge item={item} />
        </GoButton>
      ))}
    </>
  )
}

export function NewProposal({
  focus,
  initialText,
  live,
  busy,
  recent,
  examples,
  trials,
  submit,
  estimate,
  loadShared,
}: Props) {
  const input = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    if (focus) input.current?.focus()
  }, [focus])
  const [text, setText] = useState(initialText)
  return (
    <section className="home">
      <b className="tag">出版企画　／　新規作成</b>
      <h1>どんな本にしようか？</h1>
      <Composer
        inputRef={input}
        text={text}
        setText={setText}
        busy={busy}
        submit={submit}
        estimate={estimate}
      />
      {!live &&
        examples.map((item) => (
          <GoButton className={item.className} key={item.id} data-go={item.id}>
            <small>{item.label}　→</small>
            <br />
            <b>{item.title}</b>
          </GoButton>
        ))}
      <p>
        <small>
          {live
            ? '送信すると企画内容と直近の対話をOpenAIに送ります。機密情報は入力しないでください。'
            : 'モック用の固定例を表示します。入力に「Excel」を含めるとExcel本、それ以外は企画の通し方の例になります。'}
        </small>
      </p>
      {!live && (
        <section className="trials">
          <b>対話で版を作る</b>
          <small>「最初から」で新規作成、または第3版までの履歴を確認できます。</small>
          {trials.map((trial) => (
            <div className="row" key={trial.name}>
              <b>{trial.name}</b>
              {trial.historyId && (
                <GoButton className="push" data-go={trial.historyId}>
                  履歴つき企画
                </GoButton>
              )}
              <button
                className="green"
                disabled={busy}
                onClick={() => {
                  setText(trial.message)
                  submit(trial.message)
                }}
              >
                最初から
              </button>
            </div>
          ))}
        </section>
      )}
      <br />
      <h2>最近の企画</h2>
      {recent.length ? (
        recent.map((item) => (
          <GoButton className="item" key={item.id} data-go={item.id}>
            <span className="recent-heading">
              <b>{item.title}</b>
              <StageBadge item={item} />
            </span>
            <small>
              {new Date(item.updated).toLocaleDateString('ja-JP')}　{item.copy}
            </small>
          </GoButton>
        ))
      ) : (
        <small>最初の企画を送信すると、ここから再開できます。</small>
      )}
      {loadShared && <SharedItems load={loadShared} />}
    </section>
  )
}
