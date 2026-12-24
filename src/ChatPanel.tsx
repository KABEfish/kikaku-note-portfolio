import { useLayoutEffect, useRef, useState } from 'react'
import { Composer } from './Composer'

type ChatState = { kind: 'ready' } | { kind: 'generating' } | { kind: 'failed'; code?: string }

type Props = {
  state: ChatState
  busyElsewhere: boolean
  initialText: string
  messages: string[]
  versions: { pos: number; label: string }[]
  examples: [string, string][]
  sampleNotice: boolean
  hint?: string
  submit: (message: string) => void
  retry: () => void
  estimate?: (message: string) => Promise<string>
}

export function ChatPanel({
  state,
  messages,
  versions,
  examples,
  initialText,
  sampleNotice,
  hint,
  busyElsewhere,
  submit,
  retry,
  estimate,
}: Props) {
  const [text, setText] = useState(initialText)
  const thread = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  function latest() {
    const el = thread.current
    if (el) el.scrollTop = el.scrollHeight
  }
  useLayoutEffect(() => {
    latest()
    const frame = requestAnimationFrame(latest)
    return () => cancelAnimationFrame(frame)
  }, [messages.length])

  return (
    <>
      <b className="chat-heading">
        対話メモ
        <button className="jump" onClick={latest}>
          最新へ ↓
        </button>
      </b>
      {sampleNotice && <p>全項目の記入例 ・ 類書、実売、著者候補、収支は架空です。</p>}
      <div ref={thread} className="thread" tabIndex={0} aria-label="対話履歴">
        {messages.map((message, i) => {
          const created = versions.flatMap((v, n) =>
            v.pos === i + 1 && v.label === 'モック更新' ? ['第' + (n + 1) + '版'] : [],
          )
          return (
            <p key={i} className={i % 2 ? 'bubble reply' : 'bubble'}>
              {message}
              {created.length > 0 && (
                <>
                  <br />
                  <small>✓ {created.join('・')} を作成</small>
                </>
              )}
            </p>
          )
        })}
      </div>
      {state.kind === 'generating' && (
        <form>
          <b role="status">草案を検討中…</b>
        </form>
      )}
      {state.kind === 'failed' && (
        <form>
          <p role="alert">
            回答を取得できませんでした。{state.code && ' エラーコード：' + state.code}
          </p>
          <button type="button" disabled={busyElsewhere} onClick={retry}>
            回答を再試行
          </button>
        </form>
      )}
      {state.kind === 'ready' && (
        <>
          {!busyElsewhere && examples.length > 0 && (
            <div className="trial-actions">
              <small>検証用の発言例を選んで送信</small>
              {examples.map(([label, message]) => (
                <button
                  type="button"
                  key={label}
                  onClick={() => {
                    setText(message)
                    input.current?.focus()
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <Composer
            text={text}
            setText={setText}
            inputRef={input}
            busy={busyElsewhere}
            submit={submit}
            estimate={estimate}
            hint={hint}
          />
        </>
      )}
    </>
  )
}
