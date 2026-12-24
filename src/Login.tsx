import { defaultEditorName } from './domain/fields.ts'
import { Fragment, useState, type FormEvent } from 'react'

import type { Company, Credentials } from './api/session'
type Props = {
  mock: boolean
  lookup: (code: string) => Promise<Company>
  authenticate: (company: Company, credentials: Credentials) => Promise<void>
  preview?: () => Promise<void>
}

const messages: Record<number, string> = {
  400: '入力内容を確認してください。',
  401: 'IDまたはパスワードが違います。',
  409: '設定済みです。再読み込みしてください。',
  429: '少し待ってから再度お試しください。',
}

export function Login({ lookup, authenticate, preview, mock }: Props) {
  const [company, setCompany] = useState<Company>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const setup = company?.setup

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const data = new FormData(event.currentTarget)
    const value = (key: string) => String(data.get(key) ?? '')
    if (setup && value('password') !== value('confirm')) {
      setError('パスワードが一致しません。')
      return
    }
    setPending(true)
    setError('')
    try {
      if (!company) {
        setCompany(await lookup(value('company').trim()))
        setPending(false)
        return
      }
      await authenticate(company, {
        id: value('id'),
        name: setup ? value('display') : undefined,
        password: value('password'),
      })
    } catch (e) {
      const status = typeof e === 'object' && e !== null && 'status' in e ? Number(e.status) : 0
      const message = company
        ? messages[status]
        : status === 404
          ? '会社IDを確認してください。'
          : undefined
      setError(message ?? '接続できません。')
      setPending(false)
    }
  }

  async function enterPreview() {
    if (!preview || pending) return
    setPending(true)
    setError('')
    try {
      await preview()
    } catch {
      setError('確認用ユーザーを利用できません。')
      setPending(false)
    }
  }

  return (
    <main className="auth">
      <strong>企画ノート</strong>
      {!company ? (
        <Fragment key="company">
          <h1>会社を選択</h1>
          <form onSubmit={submit}>
            <label>
              会社ID
              <input
                name="company"
                required
                maxLength={64}
                autoCapitalize="none"
                spellCheck={false}
                autoFocus
              />
            </label>
            <p role="alert">{error}</p>
            <button className="green" disabled={pending}>
              次へ
            </button>
          </form>
          {preview && (
            <button disabled={pending} onClick={enterPreview}>
              確認用ユーザーで入る
            </button>
          )}
        </Fragment>
      ) : (
        <Fragment key="credentials">
          <h1>{setup ? '最初のユーザーを作成' : 'ログイン'}</h1>
          <b>
            {company.name}（{company.code}）
          </b>
          <form onSubmit={submit}>
            <label>
              ユーザーID
              <input
                name="id"
                autoComplete="username"
                required
                pattern="[a-zA-Z0-9_.\-]{1,48}"
                maxLength={48}
                title="半角英数字と . _ - のみ"
                defaultValue={setup ? 'abe' : ''}
                autoFocus
              />
            </label>
            {setup && (
              <label>
                表示名
                <input name="display" required maxLength={40} defaultValue={defaultEditorName} />
              </label>
            )}
            <label>
              パスワード
              <input
                type="password"
                name="password"
                required
                maxLength={128}
                autoComplete={setup ? 'new-password' : 'current-password'}
                minLength={setup ? 12 : undefined}
              />
            </label>
            {setup && (
              <>
                <small>12文字以上。ほかのサービスと異なるものを設定してください。</small>
                <label>
                  パスワード（確認）
                  <input type="password" name="confirm" autoComplete="new-password" required />
                </label>
              </>
            )}
            <p role="alert">{error}</p>
            <button className="green" disabled={pending}>
              {setup ? '作成して始める' : 'ログイン'}
            </button>
          </form>
          <button
            disabled={pending}
            onClick={() => {
              setCompany(undefined)
              setError('')
            }}
          >
            別の会社でログイン
          </button>
          <small>{mock ? 'モック ・ 外部AI通信なし' : '実API ・ 企画の送信時に課金'}</small>
        </Fragment>
      )}
    </main>
  )
}
