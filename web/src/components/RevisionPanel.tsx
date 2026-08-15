import { useState } from 'react'
import type { RevisionResult } from '../types'

interface Props {
  running: boolean
  latestResult: RevisionResult | null
  pluginReachable: boolean
  showTitle?: boolean
  onStart: (instruction: string) => Promise<void>
  onShowDiff: () => void
}

export default function RevisionPanel({
  running,
  latestResult,
  pluginReachable,
  showTitle = true,
  onStart,
  onShowDiff,
}: Props) {
  const [instruction, setInstruction] = useState('')
  const [busy, setBusy] = useState(false)

  const start = async () => {
    setBusy(true)
    try {
      await onStart(instruction)
      setInstruction('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sidebar">
      {showTitle && (
        <div className="sidebar-head">
          <h3>AI 修订</h3>
          {!pluginReachable && <span className="offline-tag">dsh 未连接</span>}
        </div>
      )}
      <div className="revision-panel">
        <p className="panel-hint">
          AI 会读取所有<b>未解决批注</b>，修改论文源文件，编译验证后提交为新的 git 修订。
        </p>
        <textarea
          className="instruction-input"
          rows={4}
          placeholder="额外修改要求（可选），例如：保持学术语气、重点关注引言部分的逻辑衔接……"
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
        />
        <button
          className="primary-btn"
          disabled={busy || running}
          onClick={() => void start()}
        >
          {running ? 'AI 修改中…' : busy ? '提交中…' : '根据批注修改论文'}
        </button>

        {running && (
          <div className="running-box">
            <div className="spinner" />
            <p>DeepSeek agent 正在工作：读取批注 → 编辑 tex → 编译检查 → 提交修订。</p>
          </div>
        )}

        {latestResult && (
          <div className={`result-box ${latestResult.error ? 'result-error' : ''}`}>
            <h4>{latestResult.error ? '最近一次修订失败' : '最近一次修订'}</h4>
            {latestResult.error ? (
              <p className="result-summary">{latestResult.error}</p>
            ) : (
              <>
                <p className="result-summary">{latestResult.summary}</p>
                <p className="result-meta">
                  {latestResult.resolvedAnnotationIds.length} 条批注已解决 ·{' '}
                  {latestResult.changedFiles.length} 个文件变更 · {latestResult.finishedAt}
                </p>
                <button className="secondary-btn" onClick={onShowDiff}>查看 diff</button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
