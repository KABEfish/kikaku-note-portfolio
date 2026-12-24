import { Link } from 'react-router'
import { userPath } from './Navigation'
import { useEffect, useState, type FormEvent } from 'react'

import type { Member } from './api/session'
export type { Member } from './api/session'
type Counts = Record<string, number>
export type DetailProps = {
  id: string
  company: string
  stages: string[]
  loadCounts: () => Promise<Counts>
  mock: boolean
  profile?: {
    save: (name: string) => Promise<string>
    evaluate: () => void
  }
}

function StageChart({ stages, loadCounts, mock }: DetailProps) {
  const [counts, setCounts] = useState<Counts | null>()
  useEffect(() => {
    let active = true
    loadCounts().then(
      (data) => {
        if (active) setCounts(data)
      },
      () => {
        if (active) setCounts(null)
      },
    )
    return () => {
      active = false
    }
  }, [loadCounts])
  if (!counts)
    return (
      <figure className="stage-chart" role="status">
        {counts === null ? '企画の集計を取得できませんでした。' : '企画を集計中…'}
      </figure>
    )
  const total = stages.reduce((sum, stage) => sum + counts[stage], 0)
  return (
    <figure className="stage-chart">
      <figcaption>
        企画のステータス <strong>全{total}件</strong>
      </figcaption>
      {stages.map((stage) => (
        <div key={stage}>
          <span>{stage}</span>
          <div aria-hidden="true">
            <i style={{ width: (total ? (100 * counts[stage]) / total : 0) + '%' }} />
          </div>
          <b>{counts[stage]}件</b>
        </div>
      ))}
      <small>
        {!total && 'まだ企画がありません。'}
        {mock
          ? 'モックのサンプルを含み、ごみ箱の企画は除いています。'
          : 'サンプルとごみ箱の企画は集計から除いています。'}
      </small>
    </figure>
  )
}

function DisplayName({
  initial,
  save,
}: {
  initial: string
  save: (name: string) => Promise<string>
}) {
  const [saved, setSaved] = useState(initial)
  const [name, setName] = useState(initial)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const disabled = pending || !name.trim() || name.trim() === saved
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (disabled) return
    setPending(true)
    try {
      const result = await save(name)
      setSaved(result)
      setName(result)
      setMessage('表示名を保存しました')
    } catch (error) {
      setMessage(
        typeof error === 'object' && error !== null && 'status' in error && error.status === 401
          ? '再ログインしてください。'
          : '保存できませんでした。入力内容と接続をご確認ください。',
      )
    } finally {
      setPending(false)
    }
  }
  return (
    <form onSubmit={submit}>
      <label htmlFor="display-name">表示名</label>
      <input
        id="display-name"
        maxLength={40}
        required
        disabled={pending}
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          setMessage('')
        }}
      />
      <div className="row">
        <button className="green" disabled={disabled}>
          変更を保存
        </button>
        <span role="status">{message}</span>
      </div>
    </form>
  )
}

export function UserDetail({ user, detail }: { user?: Member; detail: DetailProps }) {
  const { profile, company, mock } = detail
  const registered = Date.parse((user?.created ?? '').replace(' ', 'T') + 'Z')
  return (
    <section>
      <Link to={userPath()}>← ユーザー一覧</Link>
      <h1>ユーザー詳細</h1>
      {!user ? (
        '指定されたユーザーが見つかりません。'
      ) : (
        <>
          <dl>
            <dt>ユーザーID</dt>
            <dd>{user.id}</dd>
            <dt>登録日</dt>
            <dd>
              {Number.isFinite(registered)
                ? new Date(registered).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' })
                : '未登録'}
            </dd>
            <dt>会社名</dt>
            <dd>{company}</dd>
            <dt>所属部署</dt>
            <dd>{user.departments.join('、') || '未所属'}</dd>
            {!profile && (
              <>
                <dt>表示名</dt>
                <dd>{user.name}</dd>
              </>
            )}
          </dl>
          <StageChart {...detail} />
          {profile && (
            <>
              <DisplayName initial={user.name} save={profile.save} />
              <details>
                <summary>開発者向け情報</summary>
                <p>{mock ? 'モック ・ API通信なし' : '実API ・ 送信時に課金'}</p>
                <button onClick={profile.evaluate}>AI検証</button>
              </details>
            </>
          )}
        </>
      )}
    </section>
  )
}
