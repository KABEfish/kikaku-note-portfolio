import { GoButton } from './Navigation'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

export function MissingProposalNotice() {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 5500)
    return () => window.clearTimeout(timer)
  }, [])
  return visible
    ? createPortal(
        <div className="notice" role="alert">
          指定された企画が見つかりません。ホームに戻りました。
        </div>,
        document.body,
      )
    : null
}

export function NotFound() {
  return (
    <section className="home">
      <b className="tag">404</b>
      <h1>ページが見つかりません</h1>
      <p>URLをご確認ください。</p>
      <GoButton className="green" data-go="home">
        ホームに戻る
      </GoButton>
    </section>
  )
}

export function StartupError({ message }: { message: string }) {
  return (
    <main className="auth">
      <strong>企画ノート</strong>
      <h1>起動エラー</h1>
      <p role="alert">{message}</p>
      <button className="green" onClick={() => location.reload()}>
        再読み込み
      </button>
    </main>
  )
}
