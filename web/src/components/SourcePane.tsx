import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'

interface Props {
  pid: string
  files: string[]
  mainTex: string
  projectDir?: string
  width?: number
  onSaved: (silent: boolean) => Promise<void>
  onError: (message: string) => void
  onCollapse: () => void
}

const TEX_LIKE = /\.(tex|bib|sty|cls|bst|bbl)$/i

export default function SourcePane({
  pid,
  files,
  mainTex,
  projectDir,
  width,
  onSaved,
  onError,
  onCollapse,
}: Props) {
  const [current, setCurrent] = useState(mainTex)
  const [content, setContent] = useState('')
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState<'idle' | 'dirty' | 'saving' | 'saved'>('idle')

  const dirtyRef = useRef(false)
  const contentRef = useRef('')
  const saveTimer = useRef<number | null>(null)
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved

  const loadFile = useCallback(
    async (path: string) => {
      // 切换文件前，先把未保存的改动落盘
      if (dirtyRef.current) {
        try {
          await api.writeFile(pid, current, contentRef.current)
          dirtyRef.current = false
          await onSavedRef.current(true)
        } catch (err) {
          onErrorRef.current(err instanceof Error ? err.message : String(err))
        }
      }
      setLoading(true)
      setStatus('idle')
      try {
        const { content: text } = await api.readFile(pid, path)
        setCurrent(path)
        setContent(text)
        contentRef.current = text
        dirtyRef.current = false
      } catch (err) {
        onErrorRef.current(err instanceof Error ? err.message : String(err))
      } finally {
        setLoading(false)
      }
    },
    [pid, current],
  )

  // 只在 pid / 主文件变化时加载，避免父组件刷新覆盖未保存的编辑
  useEffect(() => {
    if (mainTex) void loadFile(mainTex)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid, mainTex])

  useEffect(
    () => () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    },
    [],
  )

  const persist = useCallback(
    async (text: string, silent: boolean) => {
      if (!dirtyRef.current) return
      dirtyRef.current = false
      setStatus('saving')
      try {
        await api.writeFile(pid, current, text)
        await onSavedRef.current(silent)
        setStatus('saved')
        window.setTimeout(() => setStatus((s) => (s === 'saved' ? 'idle' : s)), 2500)
      } catch (err) {
        dirtyRef.current = true
        setStatus('dirty')
        onErrorRef.current(err instanceof Error ? err.message : String(err))
      }
    },
    [pid, current],
  )

  const handleChange = (text: string) => {
    setContent(text)
    contentRef.current = text
    dirtyRef.current = true
    setStatus('dirty')
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => void persist(text, true), 1500)
  }

  const statusLabel =
    status === 'saving'
      ? '保存中…'
      : status === 'saved'
        ? '✓ 已保存到本地'
        : status === 'dirty'
          ? '未保存（1.5 秒后自动写入本地）'
          : ''

  return (
    <div className="source-pane" style={{ width: width ?? 340 }}>
      <div className="source-pane-head">
        <b>源码</b>
        <span className={`source-status ${status}`}>{statusLabel}</span>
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
      <div className="file-path" title={projectDir ? `${projectDir}/${current}` : current}>
        本地文件：{projectDir ? `${projectDir}/` : ''}{current}
      </div>
      <textarea
        className="source-editor"
        value={content}
        spellCheck={false}
        disabled={loading}
        placeholder="加载中…"
        onChange={(e) => handleChange(e.target.value)}
      />
      <div className="source-pane-foot">
        <button
          className="primary-btn"
          disabled={loading || status === 'saving'}
          onClick={() => void persist(contentRef.current, false)}
        >
          立即保存到本地
        </button>
      </div>
    </div>
  )
}
