import { useLayoutEffect, useRef, useState, type ComponentProps, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { Admin } from './Admin'
import { Evaluation } from './Evaluation'
import { ShareDialog } from './Sharing'
import { RecoveryDialog } from './RecoveryDialog'
import { History } from './VersionHistory'
import { OutputPreview } from './OutputPreview'

export type LocalDialog =
  | { kind: 'admin'; props: ComponentProps<typeof Admin>['api'] }
  | { kind: 'evaluation'; props: Omit<ComponentProps<typeof Evaluation>, 'close'> }
  | { kind: 'share'; props: Omit<ComponentProps<typeof ShareDialog>, 'dialog'> }
  | { kind: 'recovery'; contents: string }

export type RouteDialog =
  | { kind: 'history'; props: Omit<ComponentProps<typeof History>, 'dialog'> }
  | { kind: 'preview'; props: ComponentProps<typeof OutputPreview>['model'] }

const labels = {
  admin: ['組織管理', 'directory'],
  evaluation: ['AI検証', 'evaluation'],
  share: ['社内共有', 'sharing'],
  recovery: ['未保存の内容をコピー', ''],
  history: ['変更履歴', 'preview versions'],
  preview: ['出力プレビュー', 'preview'],
}

function outside(e: MouseEvent<HTMLDialogElement>) {
  const r = e.currentTarget.getBoundingClientRect()
  return (
    e.target === e.currentTarget &&
    (e.clientX < r.left || e.clientX >= r.right || e.clientY < r.top || e.clientY >= r.bottom)
  )
}

export function Dialog({
  model,
  onDismiss,
}: {
  model: LocalDialog | RouteDialog
  onDismiss: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const startedOutside = useRef(false)
  const [dialog, setDialog] = useState<HTMLDialogElement>()
  const [label, className] = labels[model.kind]
  const backdrop = model.kind === 'history' || model.kind === 'preview'
  useLayoutEffect(() => {
    const node = ref.current!
    const trigger = document.activeElement
    node.showModal()
    // Pagination and recovery selection require a visible dialog.
    setDialog(node)
    return () => {
      node.close()
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true })
    }
  }, [])
  const close = () => dialog?.close()
  function content() {
    if (!dialog) return null
    switch (model.kind) {
      case 'admin':
        return <Admin api={model.props} close={close} />
      case 'evaluation':
        return <Evaluation {...model.props} close={close} />
      case 'share':
        return <ShareDialog {...model.props} dialog={dialog} />
      case 'recovery':
        return <RecoveryDialog contents={model.contents} close={close} />
      case 'history':
        return <History {...model.props} dialog={dialog} />
      case 'preview':
        return <OutputPreview model={model.props} dialog={dialog} />
    }
  }
  return createPortal(
    <dialog
      ref={ref}
      className={className}
      aria-label={label}
      onClose={(e) => {
        if (ref.current === e.currentTarget) onDismiss()
      }}
      onPointerDown={(e) => {
        startedOutside.current = backdrop && e.isPrimary && e.button === 0 && outside(e)
      }}
      onClick={(e) => {
        if (startedOutside.current && outside(e)) close()
        startedOutside.current = false
      }}
    >
      {content()}
    </dialog>,
    document.body,
  )
}
