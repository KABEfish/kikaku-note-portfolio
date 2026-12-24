import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Cell = { label: string; value: string; rate?: string }
type Field = { label: string; parts: string[] }
type Props = {
  title: string
  subtitle?: string
  copy?: string
  sample: boolean
  table: Cell[][]
  sections: { name: string; fields: Field[] }[]
  missing: string[]
  paginate: (source: HTMLElement, proof: HTMLElement) => void
  saveWord: (source: HTMLElement) => void
  print: () => void
}

function Manuscript({ title, subtitle, copy, sample, table, sections }: Props) {
  return (
    <>
      <header>{sample && '記入例（類書・実売・著者・収支は架空）　'}出版企画書</header>
      <h1>{title}</h1>
      {subtitle && <div className="sub">{subtitle}</div>}
      {copy && <p className="catch">{copy}</p>}
      {sections.map(({ name, fields }, i) => {
        if (i !== 0 && !fields.length) return null
        return (
          <section key={name}>
            <h2>
              <span>0{i + 1}</span>
              {name}
            </h2>
            {i === 0 ? (
              <table className="basic-table">
                <tbody>
                  {table.map((row, index) => (
                    <tr key={index}>
                      {row.map(({ label, value, rate }) => (
                        <Fragment key={label}>
                          <th scope="row">{label}</th>
                          <td>
                            {value || '—'}
                            {rate && <small className="rate-note">（税率{rate}）</small>}
                          </td>
                        </Fragment>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              fields.map(({ label, parts }) => (
                <div className="proof-field" key={label}>
                  <b>{label}</b>
                  {parts.map((part, index) => (
                    <p key={index}>{part}</p>
                  ))}
                </div>
              ))
            )}
          </section>
        )
      })}
    </>
  )
}

export function OutputPreview({ dialog, model }: { dialog: HTMLDialogElement; model: Props }) {
  // Keep the unpaginated manuscript offscreen for Word. Only paginate owns the page nodes.
  const [source] = useState(() => document.createElement('div'))
  const proof = useRef<HTMLDivElement>(null)
  const [pages, setPages] = useState(0)
  useLayoutEffect(() => {
    const target = proof.current!
    target.replaceChildren()
    model.paginate(source, target)
    setPages(target.childElementCount)
    function fit() {
      const page = target.firstElementChild as HTMLElement | null
      if (!page || !target.clientWidth) return
      const scale = Math.min(1, (target.clientWidth - 16) / page.offsetWidth)
      target.style.setProperty('--page-scale', String(scale))
      target.style.setProperty('--page-gap', 12 - (1 - scale) * page.offsetHeight + 'px')
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(dialog)
    return () => observer.disconnect()
  }, [dialog, model, source])
  return (
    <>
      <div className="row proof-tools">
        <b>出力プレビュー</b>
        <button className="push" onClick={() => dialog.close()}>
          編集に戻る
        </button>
        <button className="word-save" onClick={() => model.saveWord(source)}>
          Word保存
        </button>
        <button className="green" onClick={model.print}>
          印刷・PDF保存
        </button>
        {model.missing.length > 0 && (
          <details className="missing-fields">
            <summary>未入力 {model.missing.length}項目を確認（このまま出力できます）</summary>
            {model.missing.join('、')}
          </details>
        )}
        <span>全{pages}ページ</span>
      </div>
      <div className="proof" ref={proof} />
      {createPortal(<Manuscript {...model} />, source)}
    </>
  )
}
