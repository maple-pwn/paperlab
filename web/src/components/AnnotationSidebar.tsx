import type { Annotation } from '../types'

const KIND_LABEL: Record<string, string> = {
  suggestion: '建议',
  issue: '问题',
  question: '疑问',
}

interface Props {
  annotations: Annotation[]
  showTitle?: boolean
  onResolve: (ann: Annotation) => void
  onReopen: (ann: Annotation) => void
  onDelete: (ann: Annotation) => void
  onJump: (ann: Annotation, event: React.MouseEvent) => void
}

export default function AnnotationSidebar({
  annotations,
  showTitle = true,
  onResolve,
  onReopen,
  onDelete,
  onJump,
}: Props) {
  const open = annotations.filter((a) => a.status === 'open')
  const resolved = annotations.filter((a) => a.status === 'resolved')

  const renderItem = (ann: Annotation) => (
    <div key={ann.id} className={`ann-item ${ann.status}`}>
      <div className="ann-meta">
        <span className={`kind-tag ${ann.kind}`}>{KIND_LABEL[ann.kind] ?? ann.kind}</span>
        <span className="ann-pid">
          {ann.page != null ? `第 ${ann.page} 页` : ann.pid}
        </span>
        {ann.reanchored && <span className="reanchored-tag">已重定位</span>}
      </div>
      <blockquote className="ann-excerpt">{ann.excerpt || '（无摘录）'}</blockquote>
      <p className="ann-comment">{ann.comment}</p>
      <div className="ann-actions">
        <button className="link-btn" onClick={(e) => onJump(ann, e)}>定位</button>
        {ann.status === 'open' ? (
          <button className="link-btn" onClick={() => onResolve(ann)}>已解决</button>
        ) : (
          <button className="link-btn" onClick={() => onReopen(ann)}>重新打开</button>
        )}
        <button className="link-btn danger" onClick={() => onDelete(ann)}>删除</button>
      </div>
    </div>
  )

  return (
    <div className="sidebar">
      {showTitle && (
        <div className="sidebar-head">
          <h3>批注</h3>
          <span className="count-badge">{open.length}</span>
        </div>
      )}
      <div className="ann-list">
        {annotations.length === 0 && (
          <p className="empty-hint">点击左侧论文中的任意段落，即可创建批注。</p>
        )}
        {open.map(renderItem)}
        {resolved.length > 0 && <h4 className="resolved-head">已解决（{resolved.length}）</h4>}
        {resolved.map(renderItem)}
      </div>
    </div>
  )
}
