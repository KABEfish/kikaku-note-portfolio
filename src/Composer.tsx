import { useEffect, useState, type Ref } from 'react'

type Props = {
  text: string
  setText: (value: string) => void
  busy: boolean
  submit: (text: string) => void
  estimate?: (message: string) => Promise<string>
  inputRef?: Ref<HTMLTextAreaElement>
  hint?: string
}

export function Composer({
  text,
  setText,
  busy,
  submit,
  estimate,
  inputRef,
  hint = 'Ctrl + Enter で送信',
}: Props) {
  const [note, setNote] = useState('')
  const message = text.trim()
  useEffect(() => {
    setNote('')
    if (!estimate || !message || busy) return
    let active = true
    const timer = window.setTimeout(async () => {
      try {
        const result = await estimate(message)
        if (active) setNote(result)
      } catch {
        if (active) setNote('見積もりを取得できません')
      }
    }, 180)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [estimate, message, busy])

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (message && !busy) submit(message)
      }}
    >
      <textarea
        ref={inputRef}
        required
        maxLength={8000}
        aria-label="企画の相談"
        placeholder="例　前任者のExcelを引き継ぐ人向けの本を作りたい"
        value={text}
        onInput={(event) => setText(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.ctrlKey && event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }
        }}
      />
      <div className="row">
        <small>{busy ? '他の企画で生成中です' : hint}</small>
        <button className="green push" disabled={busy}>
          送信 ↗
        </button>
      </div>
      {estimate && (
        <small className="budget-note" role="status">
          {note}
        </small>
      )}
    </form>
  )
}
