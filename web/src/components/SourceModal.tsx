import { useEffect, useState } from 'react'

interface Props {
  path: string
  initialContent: string
  onSave: (content: string) => Promise<void>
  onClose: () => void
}

export default function SourceModal({ path, initialContent, onSave, onClose }: Props) {
  const [content, setContent] = useState(initialContent)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setContent(initialContent)
  }, [initialContent, path])

  const save = async () => {
    setBusy(true)
    try {
      await onSave(content)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal source-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>编辑源文件：{path}</h3>
          <button className="icon-btn" onClick={onClose}>×</button>
        </div>
        <textarea
          className="source-editor"
          value={content}
          spellCheck={false}
          onChange={(e) => setContent(e.target.value)}
        />
        <div className="modal-foot">
          <span className="foot-hint">保存后建议重新「编译预览」，批注会自动重新锚定。</span>
          <button className="secondary-btn" onClick={onClose}>取消</button>
          <button className="primary-btn" disabled={busy} onClick={() => void save()}>
            {busy ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}
