export function StageBadge({ item }: { item: { stage: string; sharedVersion?: number } }) {
  return (
    <>
      <span className="stage" data-stage={item.stage}>
        {item.stage}
      </span>
      {item.sharedVersion ? <small> 社内共有・第{item.sharedVersion}版</small> : null}
    </>
  )
}
