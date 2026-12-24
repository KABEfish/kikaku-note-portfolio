import { Link } from 'react-router'
import { userPath } from './Navigation'
import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { dragChapter } from './dragChapter'

import type { Entry, FieldKey, Group } from './domain/fields'

type Labels = Record<string, string>
type Schema = {
  groups: Group[]
  basics: Group[]
  labels: Record<FieldKey, string>
  printLabels: Labels
  units: Labels
  records: Record<string, Labels>
  specs: Record<string, string[]>
  choices: Record<string, string[]>
  numeric: Set<string>
  longText: Set<string>
}
type Price = { total: string; note: string }
type EditorProps = {
  schema: Schema
  values: Record<FieldKey, string>
  price: Price
  lists: Record<string, Entry[]>
  expanded: Set<number>
  readOnly: boolean
  editor?: { id: string; name: string }
  change: (key: FieldKey, value: string) => Price | undefined
}
type FieldProps = {
  schema: Schema
  field: string
  name: string
  label: string
  value: string
  readOnly: boolean
  edit: (value: string) => void
}

function SpecField({ field, schema, value, edit, label, name, readOnly }: FieldProps) {
  const options = schema.specs[field]
  const [custom, setCustom] = useState(!!value && !options.includes(value))
  const input = useRef<HTMLInputElement>(null)
  const focus = useRef(false)
  useLayoutEffect(() => {
    if (custom && focus.current) input.current?.focus()
    focus.current = false
  }, [custom])
  return (
    <div className="spec">
      <label>
        {label}
        <select
          name={name}
          disabled={readOnly}
          defaultValue={custom ? 'other' : value}
          onChange={(e) => {
            const other = e.target.value === 'other'
            focus.current = other
            setCustom(other)
            edit(other ? '' : e.target.value)
          }}
        >
          <option value="">未入力</option>
          {options.map((option) => (
            <option key={option}>{option}</option>
          ))}
          <option value="other">その他</option>
        </select>
      </label>
      <div>
        {custom && (
          <input
            ref={input}
            aria-label={label + 'の自由記述'}
            placeholder={label + 'を入力'}
            name={name}
            readOnly={readOnly}
            defaultValue={focus.current ? '' : value}
            onInput={(e) => edit(e.currentTarget.value)}
          />
        )}
      </div>
    </div>
  )
}

function TaxRate({ value, edit, readOnly }: Pick<FieldProps, 'value' | 'edit' | 'readOnly'>) {
  const ref = useRef<HTMLInputElement>(null)
  function step(delta: number) {
    const input = ref.current
    if (!input || readOnly) return
    const points = Math.round(Number(input.value) * 100) + delta * 100
    input.value = String(Math.max(0, Math.min(10000, points)) / 100)
    edit(input.value)
  }
  return (
    <div className="tax-field">
      <label htmlFor="rate">消費税率</label>
      <span className="with-unit">
        <input
          ref={ref}
          id="rate"
          type="number"
          min="0"
          max="100"
          step="0.01"
          name="taxRate"
          defaultValue={value}
          readOnly={readOnly}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
            e.preventDefault()
            step(e.key === 'ArrowUp' ? 1 : -1)
          }}
          onInput={(e) => {
            const input = e.currentTarget
            if (input.value && input.validity.stepMismatch)
              input.value = Number(input.value).toFixed(2)
            edit(input.value)
          }}
        />
        %
      </span>
      <div>
        <button
          type="button"
          disabled={readOnly}
          aria-label="税率を1ポイント上げる"
          data-rate="1"
          onClick={() => step(1)}
        >
          ▲
        </button>
        <button
          type="button"
          disabled={readOnly}
          aria-label="税率を1ポイント下げる"
          data-rate="-1"
          onClick={() => step(-1)}
        >
          ▼
        </button>
      </div>
    </div>
  )
}

function Field(props: FieldProps) {
  const { schema, field, name, value, label, edit, readOnly } = props
  if (schema.specs[field]) return <SpecField {...props} />
  if (field === 'taxRate') return <TaxRate {...props} />
  const options = schema.choices[field]
  const type = schema.numeric.has(field)
    ? 'number'
    : field.endsWith('On')
      ? 'date'
      : field === 'month'
        ? 'month'
        : 'text'
  const attrs = { name, defaultValue: value }
  const input = options ? (
    <select {...attrs} disabled={readOnly} onChange={(e) => edit(e.target.value)}>
      <option value="">未入力</option>
      {(value && !options.includes(value) ? [...options, value] : options).map((v) => (
        <option key={v}>{v}</option>
      ))}
    </select>
  ) : schema.longText.has(field) ? (
    <textarea
      {...attrs}
      rows={field === 'overview' ? 5 : 3}
      readOnly={readOnly}
      onInput={(e) => edit(e.currentTarget.value)}
    />
  ) : (
    <input
      {...attrs}
      type={type}
      readOnly={readOnly}
      min={type === 'number' ? 0 : undefined}
      step={type === 'number' ? 1 : undefined}
      onInput={(e) => edit(e.currentTarget.value)}
    />
  )
  if (['priceBase', 'firstPrint', 'pages'].includes(field)) {
    return (
      <label>
        {schema.printLabels[field]}
        <span className="with-unit">
          {input}
          {schema.units[field]}
        </span>
      </label>
    )
  }
  return (
    <label>
      {label}
      {input}
    </label>
  )
}

function RecordList({
  kind,
  schema,
  initial,
  readOnly,
  commit,
}: {
  kind: FieldKey
  schema: Schema
  initial: Entry[]
  readOnly: boolean
  commit: (data: string) => void
}) {
  const chapters = kind === 'chapters'
  const [items, setItems] = useState(() => initial.map((row, id) => ({ id, row })))
  const nextId = useRef(initial.length)
  const [compact, setCompact] = useState(false)
  const [notice, setNotice] = useState('⠿ をドラッグして章を移動')
  const box = useRef<HTMLDivElement>(null)
  const focusIndex = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (focusIndex.current === null) return
    const card = box.current?.querySelectorAll('fieldset')[focusIndex.current]
    card?.querySelector('input')?.focus({ preventScroll: true })
    card?.scrollIntoView({ block: 'nearest' })
    focusIndex.current = null
  }, [items])
  function store(next: typeof items) {
    if (readOnly) return
    setItems(next)
    const rows = next.map(({ row }, i) => (chapters ? { ...row, number: i + 1 } : row))
    commit(rows.length ? JSON.stringify(rows) : '')
  }
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= items.length) return
    const next = [...items]
    next.splice(to, 0, next.splice(from, 1)[0])
    focusIndex.current = to
    setNotice('第' + (from + 1) + '章を第' + (to + 1) + '章に移動しました')
    store(next)
  }
  function add() {
    const row: Entry = {}
    if (kind === 'authors')
      row.rank = Math.max(0, ...items.map((item) => Number(item.row.rank) || 0)) + 1
    focusIndex.current = items.length
    store([...items, { id: nextId.current++, row }])
  }
  return (
    <div ref={box} data-record={kind} className={compact ? 'compact' : undefined}>
      {chapters && (
        <>
          <div className="row">
            <b>目次案</b>
            <button className="push compact-toggle" onClick={() => setCompact(!compact)}>
              {compact ? '内容も表示' : '章タイトルのみ'}
            </button>
          </div>
          {!readOnly && <small role="status">{notice}</small>}
        </>
      )}
      {items.map(({ id, row }, i) => (
        <fieldset key={id}>
          <legend>{chapters ? '第' + (i + 1) + '章' : schema.labels[kind] + ' ' + (i + 1)}</legend>
          {chapters && (
            <div className="row chapter-tools">
              <span
                className="grip"
                title="ドラッグで移動"
                onPointerDown={readOnly ? undefined : (e) => dragChapter(e, i, (to) => move(i, to))}
              >
                ⠿
              </span>
              <button
                className="push up"
                disabled={readOnly || i === 0}
                onClick={() => move(i, i - 1)}
              >
                ↑ 上へ
              </button>
              <button
                className="down"
                disabled={readOnly || i === items.length - 1}
                onClick={() => move(i, i + 1)}
              >
                ↓ 下へ
              </button>
            </div>
          )}
          {Object.entries(schema.records[kind]).map(([field, label]) => (
            <Field
              key={field}
              field={field}
              name={[kind, i, field].join('.')}
              schema={schema}
              label={label}
              readOnly={readOnly}
              value={String(row[field] ?? '')}
              edit={(text) => {
                const value = schema.numeric.has(field) && text !== '' ? Number(text) : text
                store(
                  items.map((item) =>
                    item.id === id ? { id, row: { ...row, [field]: value } } : item,
                  ),
                )
              }}
            />
          ))}
          <button
            data-remove={i}
            disabled={readOnly}
            onClick={() => {
              if (confirm('この行を削除しますか？')) store(items.filter((item) => item.id !== id))
            }}
          >
            この行を削除
          </button>
        </fieldset>
      ))}
      <button className="add" disabled={readOnly} onClick={add}>
        ＋ {chapters ? '章' : schema.labels[kind]}を追加
      </button>
    </div>
  )
}

export function ProposalEditor({
  schema,
  values,
  lists,
  expanded,
  editor,
  readOnly,
  change,
  price,
}: EditorProps) {
  const [currentPrice, setPrice] = useState(price)
  const sections = useRef(new Map<number, HTMLDetailsElement>())
  function expand(all: boolean) {
    for (const [i, section] of sections.current) {
      section.open = all
      if (all) expanded.add(i)
      else expanded.delete(i)
    }
  }
  function control(field: FieldKey) {
    const edit = (value: string) => {
      if (readOnly) return
      const result = change(field, value)
      if (result) setPrice(result)
    }
    if (field === 'editor' && editor)
      return (
        <div key={field} className="editor-field">
          立案者
          <Link className="editor-link" to={userPath(editor.id)}>
            {editor.name}
          </Link>
        </div>
      )
    if (field === 'priceTaxIncluded')
      return (
        <label key={field}>
          定価（税込）
          <span className="with-unit">
            <input name={field} readOnly placeholder="自動計算" value={currentPrice.total} />円
          </span>
          <small className="tax-note">{currentPrice.note}</small>
        </label>
      )
    if (schema.records[field])
      return (
        <RecordList
          key={field}
          kind={field}
          schema={schema}
          initial={lists[field]}
          readOnly={readOnly}
          commit={edit}
        />
      )
    return (
      <Field
        key={field}
        name={field}
        field={field}
        schema={schema}
        label={schema.labels[field]}
        readOnly={readOnly}
        value={values[field]}
        edit={edit}
      />
    )
  }
  return (
    <>
      <div className="row edit-tools">
        <b>出版企画書</b>
        <button className="push" data-expand="1" onClick={() => expand(true)}>
          すべて展開
        </button>
        <button data-expand="0" onClick={() => expand(false)}>
          すべて折りたたむ
        </button>
      </div>
      {schema.groups.map(([name, keys], i) => (
        <details
          key={name}
          data-group={i}
          open={expanded.has(i)}
          ref={(el) => {
            if (el) sections.current.set(i, el)
            else sections.current.delete(i)
          }}
          onToggle={(e) => {
            if (e.currentTarget.open) expanded.add(i)
            else expanded.delete(i)
          }}
        >
          <summary>
            <span>0{i}</span>
            {name}
          </summary>
          <div className="sheet">
            {i === 1
              ? schema.basics.map(([heading, list]) => (
                  <Fragment key={heading}>
                    <h3>{heading}</h3>
                    <div className="basic-grid">{list.map(control)}</div>
                  </Fragment>
                ))
              : keys.map(control)}
          </div>
        </details>
      ))}
    </>
  )
}
