import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'

interface Props {
  pid: string
  files: string[]
  mainTex: string
  onSaved: () => Promise<void>
  onError: (message: string) => void
  onCollapse: () => void
}

const TEX_LIKE = /\.(tex|bib|sty|cls|bst|bbl)$/i

export default function SourcePane({ pid, files, mainTex, onSaved, onError, onCollapse }: Props) {
  const [current, setCurrent] = useState(mainTex)
  const [content, setContent] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const loadFile = useCallback(
    async (path: string) => {
      setLoading(true)
      try {
        const { content: text } = await api.readFile(pid, path)
        setCurrent(path)
        setContent(text)
      } catch (err) {
        onError(err instanceof Error ? err.message : String(err))
      } finally {
        setLoading(false)
      }
    },
    [pid, onError],
  )

  useEffect(() => {
    if (mainTex) void loadFile(mainTex)
  }, [mainTex, loadFile])

  const save = async () => {
    setSaving(true)
    try {
      await api.writeFile(pid, current, content)
      await onSaved()
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="source-pane">
      <div className="source-pane-head">
        <b>源码</b>
        <button className="icon-btn" title="收起源码面板" onClick={onCollapse}>«</button>
      </div>
      <div className="file-list">
        {files.filter((f) => TEX_LIKE.test(f)).map((f) => (
          <button
            key={f}
            className={`file-item ${f === current ? 'active' : ''}`}
            onClick={() => void loadFile(f)}
          >
            {f}
          </button>
        ))}
      </div>
      <div className="file-path">{current}</div>
      <textarea
        className="source-editor"
        value={content}
        spellCheck={false}
        disabled={loading}
        onChange={(e) => setContent(e.target.value)}
      />
      <div className="source-pane-foot">
        <button className="primary-btn" disabled={saving || loading} onClick={() => void save()}>
          {saving ? '保存中…' : '保存源码'}
        </button>
      </div>
    </div>
  )
}
