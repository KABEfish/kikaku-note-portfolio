import { GoButton } from './Navigation'
import { Fragment, useEffect, useState } from 'react'

type Group = { heading: string; entries: { label: string; text: string }[] }
type ShareProps = {
  company: string
  stage: string
  shared?: number
  modified: boolean
  titles: string[]
  preview: (number: number) => Group[]
  publish: (number: number | null) => Promise<void>
}
type SharedItem = { number: number; stage: string; updated: number; groups: Group[] }
type ReaderProps = { load: () => Promise<SharedItem> }

function SharedBody({ groups }: { groups: Group[] }) {
  return (
    <>
      {groups.map(({ heading, entries }) => (
        <Fragment key={heading}>
          <h3>{heading}</h3>
          <dl>
            {entries.map(({ label, text }, index) => (
              <Fragment key={index}>
                <dt>{label}</dt>
                <dd>{text}</dd>
              </Fragment>
            ))}
          </dl>
        </Fragment>
      ))}
    </>
  )
}

export function ShareDialog({
  dialog,
  company,
  stage,
  shared,
  modified,
  titles,
  preview,
  publish,
}: ShareProps & { dialog: HTMLDialogElement }) {
  const [selected, setSelected] = useState(titles.length)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const note = !titles.length
    ? '先に「版を保存」で共有する版を作成してください。'
    : modified
      ? '最新の変更は選択した版に含まれません。必要なら先に「版を保存」を押してください。'
      : ''
  async function update(number: number | null) {
    if (pending || number === 0) return
    if (number === null && !confirm('社内共有を解除しますか？')) return
    setPending(true)
    try {
      await publish(number)
      dialog.close()
    } catch (e) {
      setError(
        e instanceof Object && 'status' in e && e.status === 409
          ? '別の画面で更新されました。再読み込みしてください。'
          : '変更できませんでした。保存状況と権限を確認してください。',
      )
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <div className="row">
        <h2>社内共有</h2>
        <button className="push" disabled={pending} onClick={() => dialog.close()}>
          閉じる
        </button>
      </div>
      <p>
        {company}
        {' の全員に、選んだ版の本文（著者交渉・収支を含む）を共有します。対話と履歴は非公開です。'}
      </p>
      <p>
        共有時の状態　{stage} ・ {shared ? '現在は第' + shared + '版を共有中' : '現在は非公開'}
      </p>
      <label>
        {'共有する版 '}
        <select
          value={selected}
          disabled={pending || !titles.length}
          onChange={(e) => setSelected(Number(e.target.value))}
        >
          {titles.map((title, i) => (
            <option key={i} value={i + 1}>
              第{i + 1}版　{title}
            </option>
          ))}
        </select>
      </label>{' '}
      <button className="green" disabled={pending || !selected} onClick={() => update(selected)}>
        {shared ? '共有版を更新' : 'この版を共有'}
      </button>{' '}
      {shared ? (
        <button disabled={pending} onClick={() => update(null)}>
          共有解除
        </button>
      ) : null}
      <p role="alert">{error || note}</p>
      <section>{selected > 0 && <SharedBody groups={preview(selected)} />}</section>
    </>
  )
}

export function SharedReader({ load }: ReaderProps) {
  const [item, setItem] = useState<SharedItem | null>()
  useEffect(() => {
    let active = true
    load().then(
      (value) => {
        if (active) setItem(value)
      },
      () => {
        if (active) setItem(null)
      },
    )
    return () => {
      active = false
    }
  }, [load])
  if (item === undefined) return <p role="status">共有版を確認中…</p>
  if (!item)
    return <p role="alert">共有版を表示できません。共有状況または接続を確認してください。</p>
  return (
    <section className="sharing">
      <div className="row">
        <h2>社内共有・第{item.number}版</h2>
        <GoButton className="push" data-go="list">
          企画一覧へ
        </GoButton>
      </div>
      <p>
        閲覧専用 ・ {item.stage} ・ {new Date(item.updated).toLocaleString('ja-JP')} 共有
      </p>
      <SharedBody groups={item.groups} />
    </section>
  )
}
