import { useEffect, useState } from 'react'
import { api } from '../api'
import type { CommitInfo } from '../types'
import DiffView from './DiffView'

function tagFor(subject: string): { label: string; cls: string } {
  if (subject.startsWith('checkpoint:')) return { label: '快照', cls: 'tag-snapshot' }
  if (subject.startsWith('compile:')) return { label: '编译', cls: 'tag-compile' }
  if (subject.startsWith('edit:')) return { label: '编辑', cls: 'tag-edit' }
  if (subject.startsWith('import:')) return { label: '导入', cls: 'tag-import' }
  if (subject.startsWith('init:')) return { label: '初始', cls: 'tag-init' }
  return { label: 'AI 修订', cls: 'tag-ai' }
}

interface Props {
  pid: string
  commits: CommitInfo[]
  onClose: () => void
  onChanged: () => Promise<void>
  onError: (message: string) => void
}

export default function HistoryModal({ pid, commits, onClose, onChanged, onError }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(commits[0]?.id ?? null)
  const [diff, setDiff] = useState('')
  const [loading, setLoading] = useState(false)
  const [reverting, setReverting] = useState(false)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (!commits.length) return
    setSelectedId((current) => (commits.some((c) => c.id === current) ? current : commits[0].id))
  }, [commits])

  useEffect(() => {
    if (!selectedId) return
    let cancelled = false
    setLoading(true)
    api
      .revisionDetail(pid, selectedId)
      .then((detail) => {
        if (!cancelled) setDiff(detail.diff)
      })
      .catch((err) => {
        if (!cancelled) onError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [pid, selectedId, onError])

  const revert = async () => {
    if (!selectedId) return
    setReverting(true)
    try {
      const result = await api.revertRevision(pid, selectedId)
      await onChanged()
      setConfirming(false)
      onError(result.message) // 复用 toast 通道提示成功
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err))
    } finally {
      setReverting(false)
    }
  }

  const selected = commits.find((c) => c.id === selectedId)

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal history-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>项目历史（{commits.length} 个版本）</h3>
          <button className="icon-btn" onClick={onClose}>×</button>
        </div>
        <div className="history-body">
          <div className="history-list">
            {commits.length === 0 && <p className="empty-hint">还没有任何历史记录。</p>}
            {commits.map((commit, index) => {
              const tag = tagFor(commit.subject)
              return (
                <button
                  key={commit.id}
                  className={`history-item ${commit.id === selectedId ? 'active' : ''}`}
                  onClick={() => setSelectedId(commit.id)}
                >
                  <div className="history-item-top">
                    <span className={`commit-tag ${tag.cls}`}>{tag.label}</span>
                    <code className="commit-short">{commit.shortId}</code>
                    {index === 0 && <span className="current-tag">当前</span>}
                  </div>
                  <div className="history-subject">{commit.subject}</div>
                  <div className="history-date">{commit.date}</div>
                </button>
              )
            })}
          </div>
          <div className="history-detail">
            {loading && <p className="empty-hint">加载 diff…</p>}
            {!loading && selected && (
              <div className="history-detail-head">
                <b>{selected.subject}</b>
                <code>{selected.id}</code>
              </div>
            )}
            {!loading && <DiffView diff={diff} />}
          </div>
        </div>
        {selected && (
          <div className="modal-foot">
            <span className="foot-hint">回滚 = git revert，生成反向提交，历史不会丢失。</span>
            {confirming ? (
              <>
                <span className="confirm-text">确定回滚这个版本吗？</span>
                <button className="secondary-btn" onClick={() => setConfirming(false)}>取消</button>
                <button className="primary-btn danger-btn" disabled={reverting} onClick={() => void revert()}>
                  {reverting ? '回滚中…' : '确认回滚'}
                </button>
              </>
            ) : (
              <button className="secondary-btn" onClick={() => setConfirming(true)}>回滚到此版本</button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
