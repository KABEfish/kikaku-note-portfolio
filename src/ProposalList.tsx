import { stageFromCode, stageCodeFor } from './domain/stages.ts'
import { GoButton, userPath } from './Navigation'
import { Link, useSearchParams } from 'react-router'
import { StageBadge } from './StageBadge'
import { useEffect, useState } from 'react'

export type ProposalSummary = {
  id: string
  title: string
  subtitle: string
  copy: string
  target: string
  editor: string
  editorId?: string
  stage: string
  updated: number
  deleted: boolean
  canRestore: boolean
  sharedVersion?: number
}

type ListProps = {
  proposals: ProposalSummary[]
  stages: string[]
  loadShared?: () => Promise<ProposalSummary[]>
  restore: (id: string) => void
}

function mergeShared(local: ProposalSummary[], shared: ProposalSummary[]) {
  const ids = new Set(shared.map((item) => item.id))
  return [
    ...shared.map((item) => ({ ...item, id: 'shared-' + item.id })),
    ...local.filter((item) => !ids.has(item.id)),
  ].sort((a, b) => b.updated - a.updated)
}

function ProposalRow({ item, restore }: { item: ProposalSummary; restore: ListProps['restore'] }) {
  const title = item.title || '無題の企画'
  return (
    <tr>
      <td>
        {item.deleted ? (
          <>
            {title}
            <br />
            <button
              data-restore={item.id}
              disabled={!item.canRestore}
              onClick={() => restore(item.id)}
            >
              復元
            </button>
          </>
        ) : (
          <GoButton data-go={item.id}>{title}</GoButton>
        )}
      </td>
      <td>
        <StageBadge item={item} />
      </td>
      <td>{item.copy}</td>
      <td>
        {item.editorId ? (
          <Link className="editor-link" to={userPath(item.editorId)}>
            {item.editor}
          </Link>
        ) : (
          item.editor
        )}
      </td>
      <td>{item.target}</td>
      <td>{new Date(item.updated).toLocaleDateString('ja-JP')}</td>
    </tr>
  )
}

export function ProposalList({ proposals, stages, restore, loadShared }: ListProps) {
  const [params, setParams] = useSearchParams()
  const trash = params.get('view') === 'trash'
  const query = params.get('q') ?? ''
  const stage = stageFromCode(params.get('status'))
  const [shared, setShared] = useState<ProposalSummary[]>([])
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (trash || !loadShared) return
    let active = true
    loadShared()
      .then((items) => {
        if (active) setShared(items)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [loadShared, trash])

  function filter(text: string, status: string) {
    const args = new URLSearchParams()
    if (trash) args.set('view', 'trash')
    if (text) args.set('q', text)
    const code = stageCodeFor(status)
    if (code) args.set('status', code)
    setParams(args, { replace: true })
  }

  const rows = shared.length ? mergeShared(proposals, shared) : proposals
  const term = query.trim()
  const visible = rows.filter(
    (item) =>
      item.deleted === trash &&
      (!stage || item.stage === stage) &&
      [item.title, item.subtitle, item.copy, item.target, item.editor].some((value) =>
        value.includes(term),
      ),
  )
  return (
    <>
      <h1>{trash ? 'ごみ箱' : '企画一覧'}</h1>
      {failed && <p role="alert">共有版を取得できませんでした。</p>}
      <div className="filters">
        <input
          placeholder="タイトル・コピー・読者などで検索"
          aria-label="検索"
          value={query}
          onChange={(e) => filter(e.target.value, stage)}
        />
        <select
          aria-label="状態で絞り込み"
          value={stage}
          onChange={(e) => filter(query, e.target.value)}
        >
          <option value="">すべての状態</option>
          {stages.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <button onClick={() => setParams(trash ? {} : { view: 'trash' })}>
          {trash
            ? '企画一覧へ'
            : 'ごみ箱（' + proposals.filter((item) => item.deleted).length + '）'}
        </button>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {['タイトル', '状態', '1行コピー', '立案者', 'ターゲット', '最終更新日'].map(
                (name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {visible.length ? (
              visible.map((item) => <ProposalRow key={item.id} item={item} restore={restore} />)
            ) : (
              <tr>
                <td colSpan={6}>該当する企画はありません</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}
