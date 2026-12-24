import { Link } from 'react-router'
import { userPath } from './Navigation'
import { useEffect, useState } from 'react'
import { UserDetail, type Member, type DetailProps } from './UserDetail'
type Props = {
  detail?: DetailProps
  currentId: string
  load: (signal: AbortSignal) => Promise<Member[]>
  errorMessage: (error: unknown) => string
}
type State =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; users: Member[] }

export function Users({ currentId, load, errorMessage, detail }: Props) {
  const [state, setState] = useState<State>({ status: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(
      (users) => {
        if (!controller.signal.aborted) setState({ status: 'ready', users })
      },
      (error) => {
        if (!controller.signal.aborted) setState({ status: 'failed', message: errorMessage(error) })
      },
    )
    return () => controller.abort()
  }, [load, errorMessage])

  if (state.status === 'loading')
    return (
      <section>
        <p role="status">読み込み中…</p>
      </section>
    )
  if (state.status === 'failed')
    return (
      <section>
        <p role="alert">{state.message}</p>
      </section>
    )
  if (detail)
    return <UserDetail user={state.users.find((user) => user.id === detail.id)} detail={detail} />
  return (
    <section>
      <div className="row">
        <h1>ユーザー一覧</h1>
        <small>{state.users.length}人</small>
      </div>
      <div className="members">
        {state.users.map(({ id, name }) => (
          <Link key={id} to={userPath(id)}>
            <span className="portrait" aria-hidden="true">
              {Array.from(name)[0]}
            </span>
            <span>
              <b>{name}</b>
              <small>{id}</small>
            </span>
            <span className="push">{id === currentId ? '自分' : ''}</span>
            <span aria-hidden="true">›</span>
          </Link>
        ))}
      </div>
    </section>
  )
}
