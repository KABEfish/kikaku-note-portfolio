import { useLayoutEffect, useRef } from 'react'

type Props = {
  contents: string
  close: () => void
}

export function RecoveryDialog({ contents, close }: Props) {
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    field.current?.select()
  }, [])
  return (
    <>
      <p>
        内容をコピーして控えてください。他のタブで更新済みの場合は、コピー後に再読み込みしてください。
      </p>
      <textarea ref={field} rows={12} readOnly aria-label="未保存の企画データ" value={contents} />
      <button type="button" onClick={close}>
        閉じる
      </button>
    </>
  )
}
