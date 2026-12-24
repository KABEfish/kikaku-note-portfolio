import { useState, useLayoutEffect, type CSSProperties, type ReactNode } from 'react'

import type { FieldKey } from './domain/fields'
import { changeLabel, type Version, type Snapshot, type FieldValue } from './domain/versions'
type Props = {
  versions: Version[]
  current: Snapshot
  modified: boolean
  fields: FieldKey[]
  labels: Record<FieldKey, string>
  display: (field: FieldKey, value: FieldValue | undefined) => string
  chat?: string[]
  canRestore: boolean
  onRestore: (index: number) => void
}

function compareText(left: string, right: string) {
  // 共通の前後を除き、変更のある範囲だけで最長共通部分列を求める。
  const leftChars = Array.from(left),
    rightChars = Array.from(right)
  let prefixLength = 0,
    suffixLength = 0
  const shorterLength = Math.min(leftChars.length, rightChars.length)
  while (prefixLength < shorterLength && leftChars[prefixLength] === rightChars[prefixLength])
    prefixLength++
  while (
    suffixLength < shorterLength - prefixLength &&
    leftChars[leftChars.length - suffixLength - 1] ===
      rightChars[rightChars.length - suffixLength - 1]
  )
    suffixLength++
  const leftMiddle = leftChars.slice(prefixLength, leftChars.length - suffixLength),
    rightMiddle = rightChars.slice(prefixLength, rightChars.length - suffixLength)
  const leftLength = leftMiddle.length,
    rightLength = rightMiddle.length
  const leftNodes: ReactNode[] = [],
    rightNodes: ReactNode[] = []
  const prefix = leftChars.slice(0, prefixLength).join('')
  function mark(removed: string, added: string) {
    if (removed) leftNodes.push(<del key={leftNodes.length}>{removed}</del>)
    if (added) rightNodes.push(<ins key={rightNodes.length}>{added}</ins>)
  }
  // 長文では比較表のメモリ使用量を抑えるため、変更範囲をまとめて強調する。
  if (
    !leftLength ||
    !rightLength ||
    leftLength * rightLength > 400000 ||
    leftLength + rightLength > 8000
  ) {
    mark(leftMiddle.join(''), rightMiddle.join(''))
  } else {
    const lcsLengths = Array.from(
      { length: leftLength + 1 },
      () => new Uint16Array(rightLength + 1),
    )
    for (let i = leftLength - 1; i >= 0; i--)
      for (let j = rightLength - 1; j >= 0; j--)
        lcsLengths[i][j] =
          leftMiddle[i] === rightMiddle[j]
            ? 1 + lcsLengths[i + 1][j + 1]
            : Math.max(lcsLengths[i + 1][j], lcsLengths[i][j + 1])
    let i = 0,
      j = 0
    while (i < leftLength || j < rightLength) {
      if (i < leftLength && j < rightLength && leftMiddle[i] === rightMiddle[j]) {
        leftNodes.push(leftMiddle[i++])
        rightNodes.push(rightMiddle[j++])
        continue
      }
      let removed = '',
        added = ''
      while (
        (i < leftLength || j < rightLength) &&
        !(i < leftLength && j < rightLength && leftMiddle[i] === rightMiddle[j])
      ) {
        if (j === rightLength || (i < leftLength && lcsLengths[i + 1][j] >= lcsLengths[i][j + 1]))
          removed += leftMiddle[i++]
        else added += rightMiddle[j++]
      }
      mark(removed, added)
    }
  }
  const tail = leftChars.slice(leftChars.length - suffixLength).join('')
  return [
    left ? (
      <>
        {prefix}
        {leftNodes}
        {tail}
      </>
    ) : (
      '—'
    ),
    right ? (
      <>
        {prefix}
        {rightNodes}
        {tail}
      </>
    ) : (
      '—'
    ),
  ]
}

export function History({
  dialog,
  versions,
  current,
  modified,
  fields,
  labels,
  display,
  chat,
  canRestore,
  onRestore,
}: Props & { dialog: HTMLDialogElement }) {
  const count = versions.length
  const [from, setFrom] = useState(Math.max(0, count - (modified ? 1 : 2)))
  const [to, setTo] = useState(count)
  const [onlyChanges, setOnlyChanges] = useState(count !== 1 || modified)
  const [media] = useState(() => matchMedia('(max-width:760px)'))
  const [compact, setCompact] = useState(media.matches)
  useLayoutEffect(() => {
    const update = () => setCompact(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [media])
  useLayoutEffect(() => {
    dialog.scrollTop = 0
  }, [dialog, from, to, onlyChanges])

  const left: Partial<Snapshot> = versions[from]?.values ?? {}
  const right = versions[to]?.values ?? current
  const changes = fields.filter((k) => left[k] !== right[k])
  const shown = onlyChanges
    ? changes
    : fields.filter((k) => (left[k] ?? '') !== '' || right[k] !== '')
  const dates = versions.map((v) => new Date(v.time).toLocaleString('ja-JP'))
  const options = versions
    .map((v, i) => (
      <option key={i} value={i}>
        第{i + 1}版 · {v.label}
        {compact ? '' : ' · ' + dates[i]}
      </option>
    ))
    .reverse()
  const captions = {
    '--from': JSON.stringify('比較元 · 第' + (from + 1) + '版'),
    '--to': JSON.stringify('比較先 · ' + (to === count ? '現在の企画書' : '第' + (to + 1) + '版')),
  } as CSSProperties
  function note(index: number) {
    const pos = index === count ? chat?.length : versions[index].pos
    return <div>{pos ? chat?.[pos - 1] : '関連する発言なし'}</div>
  }
  return (
    <>
      <div className="proof-tools">
        <div className="row">
          <b>変更履歴</b>
          {count > 0 && (
            <>
              <span role="status">{changes.length}項目に変更</span>
              <label className="push">
                <input
                  type="checkbox"
                  checked={onlyChanges}
                  onChange={(e) => setOnlyChanges(e.target.checked)}
                />
                {' 変更項目のみ'}
              </label>
            </>
          )}
          <button className="close" onClick={() => dialog.close()}>
            閉じる
          </button>
        </div>
        {count > 0 && (
          <div className="pair">
            <div>
              <small>比較元</small>
              <button
                className="older"
                aria-label="前の版"
                disabled={!from}
                onClick={() => setFrom(from - 1)}
              >
                ‹
              </button>
              <select
                aria-label="比較元"
                value={from}
                onChange={(e) => setFrom(Number(e.target.value))}
              >
                {options}
              </select>
              <button
                className="newer"
                aria-label="次の版"
                disabled={from === count - 1}
                onClick={() => setFrom(from + 1)}
              >
                ›
              </button>
              <time>{dates[from]}</time>
            </div>
            <div>
              <small>比較先</small>
              <select
                aria-label="比較先"
                value={to}
                onChange={(e) => setTo(Number(e.target.value))}
              >
                <option value={count}>現在の企画書（編集中）</option>
                {options}
              </select>
              <time>{dates[to]}</time>
            </div>
          </div>
        )}
      </div>
      {!count ? (
        <div className="diff">
          まだ保存された版はありません。編集後に「版を保存」を押すと、ここで比較できます。
        </div>
      ) : (
        <>
          <div className="diff" style={captions}>
            {chat && (
              <details>
                <summary>各時点の直前の発言</summary>
                <div className="pair">
                  {note(from)}
                  {note(to)}
                </div>
              </details>
            )}
            {!shown.length && <p>表示する差分はありません。</p>}
            {shown.map((k) => {
              const [a, b] = compareText(display(k, left[k]), display(k, right[k]))
              const label = changeLabel(left[k], right[k])
              return (
                <section key={k}>
                  <b>{labels[k]}</b>　<small>{label}</small>
                  <div className="pair">
                    <div>{a}</div>
                    <div>{b}</div>
                  </div>
                </section>
              )
            })}
          </div>
          <footer>
            <button
              className="green"
              disabled={!canRestore || fields.every((k) => left[k] === current[k])}
              onClick={() => onRestore(from)}
            >
              第{from + 1}版を復元
            </button>
          </footer>
        </>
      )}
    </>
  )
}
