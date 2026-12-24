import { GoButton } from './Navigation'
import { useLocation } from 'react-router'
import { useLayoutEffect, useRef, useState } from 'react'

export type Session = {
  name: string
  company: string
  edit: boolean
  profile: () => void
  users: () => void
  logout: () => void
  manage?: () => void
  returnToAdmin?: () => void
  retry: () => void
  recover: () => void
  save: { message: string; retryable: boolean; failed: boolean }
}
type HeaderProps = { live: boolean; session?: Session }

function Brand() {
  return (
    <GoButton className="brand" data-go="home" aria-label="ホーム" title="ホーム">
      <svg aria-hidden="true" width="38" height="38" viewBox="0 0 40 40" fill="#145d48">
        <path d="M19 23C15 19 10 18 5 18V31Q13 31 19 35ZM21 23C25 19 30 18 35 18V31Q27 31 21 35Z" />
        <path
          d="M2 22v12q10 0 16 3M38 22v12q-10 0-16 3"
          fill="none"
          stroke="#145d48"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M20 20Q19 13 25 9"
          stroke="#30845a"
          strokeWidth="2.2"
          fill="none"
          strokeLinecap="round"
        />
        <path d="M21 13Q20 3 32 3Q32 14 21 13Z" fill="#79af48" />
        <path d="M20 16Q10 17 9 7Q19 7 20 16Z" fill="#359460" />
      </svg>
      企画ノート
    </GoButton>
  )
}

export function Header({ live, session }: HeaderProps) {
  const [expanded, setExpanded] = useState(false)
  const location = useLocation()
  useLayoutEffect(() => setExpanded(false), [location.key])
  const toggle = useRef<HTMLButtonElement>(null)
  return (
    <>
      <Brand />
      {(!session || session.edit) && <GoButton data-go="new">＋ 新規企画</GoButton>}
      {session && (
        <>
          <button
            id="db-state"
            hidden={!session.save.message}
            disabled={!session.save.retryable}
            onClick={session.retry}
          >
            {session.save.message}
          </button>
          <button id="recover-save" hidden={!session.save.failed} onClick={session.recover}>
            未保存の内容をコピー
          </button>
        </>
      )}
      <button
        className="menu-toggle"
        aria-label="メニュー"
        ref={toggle}
        aria-controls="nav-menu"
        aria-expanded={expanded}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setExpanded(false)
        }}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? '×' : '☰'}
      </button>
      <div
        id="nav-menu"
        onClick={() => setExpanded(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && expanded) {
            setExpanded(false)
            toggle.current?.focus()
          }
        }}
      >
        <GoButton data-go="list">企画一覧</GoButton>
        {session && (
          <>
            {session.returnToAdmin && <button onClick={session.returnToAdmin}>管理者に戻る</button>}
            {session.manage && <button onClick={session.manage}>組織管理</button>}
            <button onClick={session.users}>ユーザー一覧</button>
            <div className="nav-account">
              {session.company && <span>{session.company}</span>}
              <button id="my-profile" onClick={session.profile}>
                {session.name}
              </button>
              <button onClick={session.logout}>ログアウト</button>
            </div>
          </>
        )}
        {!live && document.documentElement.dataset.dev === 'owner' && (
          <a href="?live">実AI（有料）</a>
        )}
        {live && document.documentElement.dataset.cloud !== 'owner' && (
          <a href="?mock">モックで試す</a>
        )}
      </div>
    </>
  )
}
