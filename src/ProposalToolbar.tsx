import { useState } from 'react'

type ToolbarState = {
  stage: string
  saved: boolean
  versionCount: number
  modified: boolean
  sharedVersion?: number
  generating: boolean
  busy: boolean
}
type Actions = {
  stages: string[]
  editable: boolean
  online: boolean
  changeStage: (stage: string) => void
  saveVersion: () => void
  history: () => void
  share?: () => void
  preview: () => void
  duplicate: () => void
  remove: () => void
}

export function ProposalToolbar({ actions, state }: { actions: Actions; state: ToolbarState }) {
  const [expanded, setExpanded] = useState(false)
  const { editable, online, stages } = actions
  const { stage, saved, versionCount, modified, sharedVersion, generating, busy } = state
  const canSave = !generating && (modified || (online && versionCount === 0))
  const status = !editable
    ? '閲覧専用'
    : generating
      ? '生成中・編集は一時停止中'
      : (saved ? (online ? '自動保存' : '自動保存済み') : '未保存') +
        (versionCount ? ' ・ 第' + versionCount + '版' : '') +
        (canSave ? ' ・ 変更あり' : '')

  return (
    <>
      <h2>企画詳細</h2>
      <select
        className="stage"
        aria-label="企画の状態"
        value={stage}
        data-stage={stage}
        disabled={!editable || generating}
        onChange={(event) => actions.changeStage(event.target.value)}
      >
        {stages.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      <small className="push" id="status" role="status">
        {status}
      </small>
      {editable && (
        <>
          <button
            className="action-toggle"
            aria-controls="proposal-actions"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            企画の操作
          </button>
          <div
            className="proposal-actions"
            id="proposal-actions"
            onClick={() => setExpanded(false)}
          >
            <button className="green" disabled={!canSave} onClick={actions.saveVersion}>
              版を保存
            </button>
            <button onClick={actions.history}>変更履歴</button>
            {actions.share && (
              <button disabled={busy} onClick={actions.share}>
                {sharedVersion ? '社内共有中・第' + sharedVersion + '版' : '社内共有'}
              </button>
            )}
            <button className="green" onClick={actions.preview}>
              出力プレビュー
            </button>
            <button disabled={busy} onClick={actions.duplicate}>
              複製
            </button>
            <button className="remove-proposal" disabled={busy} onClick={actions.remove}>
              削除
            </button>
          </div>
        </>
      )}
    </>
  )
}
