import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { Outlet } from 'react-router'
import { ProposalToolbar } from './ProposalToolbar'
import { ProposalEditor } from './ProposalEditor'
import { ChatPanel } from './ChatPanel'

type Toolbar = ComponentProps<typeof ProposalToolbar>
type Model = {
  lastVersion?: string
  initial: Toolbar['state']
  actions: Toolbar['actions']
  editor: ComponentProps<typeof ProposalEditor>
  chat?: ComponentProps<typeof ChatPanel>
}
export type DetailSource = {
  detail: (id: string, update: (state: Toolbar['state']) => void) => Model
  subscribe: (listener: (id: string) => void) => () => void
}

export function ProposalDetail({
  id,
  source,
  busy,
}: {
  id: string
  source: DetailSource
  busy: boolean
}) {
  const [selected, setSelected] = useState(0)
  const [unread, setUnread] = useState(false)
  const paper = useRef<HTMLElement>(null)
  const paperTop = useRef(0)
  const tabs = useRef<HTMLDivElement>(null)
  const [toolbarState, setToolbar] = useState<Toolbar['state']>()
  const [model, setModel] = useState(() => source.detail(id, setToolbar))
  const [revision, setRevision] = useState(0)

  // Rebuild uncontrolled editor fields only on restore or generation, never on navigation.
  useLayoutEffect(
    () =>
      source.subscribe((changed) => {
        if (changed !== id) return
        const next = source.detail(id, setToolbar)
        if (
          selected === 0 &&
          next.initial.versionCount > model.initial.versionCount &&
          (next.lastVersion === 'AI更新' || next.lastVersion === 'モック更新')
        )
          setUnread(true)
        paperTop.current = paper.current?.scrollTop ?? 0
        setToolbar(undefined)
        setModel(next)
        setRevision((value) => value + 1)
      }),
    [id, source, model, selected],
  )
  useLayoutEffect(() => {
    if (paper.current) paper.current.scrollTop = paperTop.current
  }, [revision])

  const state = toolbarState ?? model.initial
  const toolbar = <ProposalToolbar state={{ ...state, busy }} actions={model.actions} />
  const editor = <ProposalEditor key={revision} {...model.editor} />
  const chat = model.chat && (
    <ChatPanel
      key={model.chat.messages.length}
      {...model.chat}
      busyElsewhere={busy && !state.generating}
    />
  )
  function select(index: number) {
    setSelected(index)
    if (index === 1) setUnread(false)
  }
  return (
    <>
      <div className="row">{toolbar}</div>
      {chat && (
        <div className="proposal-tabs" ref={tabs} role="tablist" aria-label="企画詳細">
          {['対話メモ', unread ? '企画書 ・ 更新あり' : '企画書'].map((label, index) => (
            <button
              key={index}
              id={'detail-tab-' + index}
              role="tab"
              aria-controls={'detail-panel-' + index}
              aria-selected={selected === index}
              tabIndex={selected === index ? 0 : -1}
              onClick={() => select(index)}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                event.preventDefault()
                select(1 - index)
                tabs.current?.querySelectorAll('button')[1 - index].focus()
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div
        className={chat ? 'split' : 'split shared-view'}
        data-selected={chat ? selected : undefined}
      >
        {chat && <section id="detail-panel-0">{chat}</section>}
        <article ref={paper} className={chat ? 'paper' : 'paper read-only'} id="detail-panel-1">
          {editor}
        </article>
      </div>
      <Outlet />
    </>
  )
}
