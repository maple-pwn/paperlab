import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'
import type {
  Annotation,
  AnnotationKind,
  ProjectInfo,
  RevisionStatus,
  RevisionsData,
  SelectedParagraph,
} from './types'
import PreviewPane from './components/PreviewPane'
import AnnotationSidebar from './components/AnnotationSidebar'
import RevisionPanel from './components/RevisionPanel'
import DiffView from './components/DiffView'
import SourceModal from './components/SourceModal'

interface Toast {
  type: 'ok' | 'error'
  text: string
}

export default function App() {
  const [projects, setProjects] = useState<ProjectInfo[]>([])
  const [pid, setPid] = useState<string | null>(null)
  const [project, setProject] = useState<ProjectInfo | null>(null)
  const [previewHtml, setPreviewHtml] = useState('')
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [revisions, setRevisions] = useState<RevisionsData | null>(null)
  const [revisionStatus, setRevisionStatus] = useState<RevisionStatus | null>(null)
  const [revisionRunning, setRevisionRunning] = useState(false)
  const [pluginReachable, setPluginReachable] = useState(false)

  const [selected, setSelected] = useState<SelectedParagraph | null>(null)
  const [draftComment, setDraftComment] = useState('')
  const [draftKind, setDraftKind] = useState<AnnotationKind>('suggestion')

  const [compiling, setCompiling] = useState(false)
  const [diffOpen, setDiffOpen] = useState(false)
  const [sourceModal, setSourceModal] = useState<{ path: string; content: string } | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)

  const toastTimer = useRef<number | null>(null)
  const pollTimer = useRef<number | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const notify = useCallback((type: Toast['type'], text: string) => {
    setToast({ type, text })
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 4200)
  }, [])

  const loadProjects = useCallback(async () => {
    const list = await api.listProjects()
    setProjects(list)
    return list
  }, [])

  const loadHealth = useCallback(async () => {
    try {
      const h = await api.health()
      setPluginReachable(h.pluginReachable)
    } catch {
      setPluginReachable(false)
    }
  }, [])

  const refreshAll = useCallback(
    async (p: string) => {
      const [proj, anns, revs] = await Promise.all([
        api.getProject(p),
        api.listAnnotations(p),
        api.revisions(p),
      ])
      setProject(proj)
      setAnnotations(anns)
      setRevisions(revs)
      try {
        setPreviewHtml(await api.fetchPreview(p))
      } catch (err) {
        // 尚未编译时后端返回 409，保留占位提示
        if (!(err instanceof Error && err.message.includes('尚未编译'))) {
          console.warn(err)
        }
      }
      try {
        const status = await api.latestRevision(p)
        setRevisionStatus(status)
        setRevisionRunning(status.status === 'running' || proj.revisionRunning)
      } catch {
        /* 忽略 */
      }
    },
    [],
  )

  const selectProject = useCallback(
    async (p: string) => {
      setPid(p)
      setSelected(null)
      setDiffOpen(false)
      setPreviewHtml('')
      try {
        await refreshAll(p)
      } catch (err) {
        notify('error', err instanceof Error ? err.message : String(err))
      }
    },
    [notify, refreshAll],
  )

  // 初次加载
  useEffect(() => {
    void (async () => {
      try {
        const list = await loadProjects()
        await loadHealth()
        if (list.length > 0) await selectProject(list[0].id)
      } catch (err) {
        notify('error', err instanceof Error ? err.message : String(err))
      }
    })()
  }, [loadHealth, loadProjects, notify, selectProject])

  // 修订轮询
  useEffect(() => {
    if (!pid || !revisionRunning) return
    pollTimer.current = window.setInterval(async () => {
      try {
        const status = await api.latestRevision(pid)
        setRevisionStatus(status)
        if (status.status === 'done') {
          setRevisionRunning(false)
          if (pollTimer.current) {
            window.clearInterval(pollTimer.current)
            pollTimer.current = null
          }
          await refreshAll(pid)
          notify(
            status.result?.error ? 'error' : 'ok',
            status.result?.error
              ? `AI 修订失败：${status.result.error}`
              : 'AI 修订完成，已生成新的 git 修订。',
          )
        }
      } catch {
        /* 网络抖动时继续轮询 */
      }
    }, 2500)
    return () => {
      if (pollTimer.current) window.clearInterval(pollTimer.current)
      pollTimer.current = null
    }
  }, [pid, revisionRunning, notify, refreshAll])

  const createNewProject = async () => {
    try {
      const info = await api.createProject()
      await loadProjects()
      await selectProject(info.id)
      notify('ok', `已创建示例项目「${info.name}」`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const compile = async () => {
    if (!pid) return
    setCompiling(true)
    try {
      const result = await api.compile(pid)
      await refreshAll(pid)
      notify(
        result.ok ? 'ok' : 'error',
        result.ok
          ? `编译成功（${result.pdfTool}+${result.htmlTool}），共 ${result.paragraphCount} 个可批注段落。`
          : `PDF 编译失败（预览已降级为 ${result.htmlTool}）：${result.log.slice(-300)}`,
      )
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setCompiling(false)
    }
  }

  const importArchive = async (file: File) => {
    if (!pid) return
    try {
      const info = await api.upload(pid, file)
      await refreshAll(pid)
      setProjects(projects.map((p) => (p.id === info.id ? info : p)))
      notify('ok', `已导入 ${file.name}，主文件：${info.mainTex}`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const copyProjectDir = async () => {
    if (!project?.dir) return
    try {
      await navigator.clipboard.writeText(project.dir)
      notify('ok', `已复制项目目录：${project.dir}`)
    } catch {
      notify('error', `项目目录：${project.dir}`)
    }
  }

  const saveAnnotation = async () => {
    if (!pid || !selected || !draftComment.trim()) return
    try {
      await api.createAnnotation(pid, {
        pid: selected.pid,
        excerpt: selected.excerpt,
        comment: draftComment.trim(),
        kind: draftKind,
      })
      setAnnotations(await api.listAnnotations(pid))
      setSelected(null)
      setDraftComment('')
      notify('ok', '批注已创建。')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const patchAnnotation = async (ann: Annotation, patch: Partial<Annotation>) => {
    if (!pid) return
    try {
      await api.updateAnnotation(pid, ann.id, patch)
      setAnnotations(await api.listAnnotations(pid))
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const deleteAnnotation = async (ann: Annotation) => {
    if (!pid) return
    try {
      await api.deleteAnnotation(pid, ann.id)
      setAnnotations(await api.listAnnotations(pid))
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const jumpToAnnotation = (ann: Annotation) => {
    setSelected({ pid: ann.pid, excerpt: ann.excerpt, x: 0, y: 0 })
    const el = document.querySelector(`[data-pid="${CSS.escape(ann.pid)}"]`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const startRevision = async (instruction: string) => {
    if (!pid) return
    try {
      await api.startRevision(pid, instruction)
      setRevisionRunning(true)
      setRevisionStatus({ status: 'running', request: null, result: null, diff: '' })
      notify('ok', '已提交给 DeepSeek Harness，AI 开始修改。')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const openSource = async () => {
    if (!pid || !project) return
    try {
      const { content } = await api.readFile(pid, project.mainTex)
      setSourceModal({ path: project.mainTex, content })
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const saveSource = async (content: string) => {
    if (!pid || !sourceModal) return
    await api.writeFile(pid, sourceModal.path, content)
    await refreshAll(pid)
    notify('ok', '源文件已保存，可重新编译预览。')
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">¶</span>
          <div>
            <h1>PaperLab</h1>
            <p className="brand-sub">论文迭代修改工作台</p>
          </div>
        </div>

        <div className="topbar-controls">
          <select
            className="project-select"
            value={pid ?? ''}
            onChange={(e) => void selectProject(e.target.value)}
          >
            {projects.length === 0 && <option value="">（暂无项目）</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button className="ghost-btn" onClick={() => void createNewProject()}>
            新建示例项目
          </button>
          {project && (
            <>
              <button className="ghost-btn" onClick={() => void openSource()}>
                编辑源码
              </button>
              <button className="ghost-btn" onClick={() => fileInputRef.current?.click()}>
                导入论文(zip)
              </button>
              <button className="ghost-btn" onClick={() => void copyProjectDir()}>
                复制项目目录
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,.tar.gz,.tgz"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void importArchive(file)
                  e.target.value = ''
                }}
              />
              <button className="primary-btn" disabled={compiling} onClick={() => void compile()}>
                {compiling ? '编译中…' : '编译预览'}
              </button>
            </>
          )}
          <span
            className={`health-dot ${pluginReachable ? 'on' : 'off'}`}
            title={pluginReachable ? 'dsh-paperlab 插件在线' : 'dsh-paperlab 插件未连接'}
          />
        </div>
      </header>

      <main className="workspace">
        <section className="preview-col">
          {previewHtml ? (
            <PreviewPane
              html={previewHtml}
              annotations={annotations}
              selectedPid={selected?.pid ?? null}
              onSelectParagraph={(p, excerpt, x, y) => {
                setSelected({ pid: p, excerpt, x, y })
                setDraftComment('')
              }}
            />
          ) : (
            <div className="empty-preview">
              <div className="empty-icon">📄</div>
              <p>
                {project?.lastCompiled
                  ? '预览加载中…'
                  : '还没有可用的预览。点击右上角「编译预览」生成论文 HTML。'}
              </p>
              <p className="empty-path">
                也可以不用 zip：点「复制项目目录」，把你的 .tex/.bib 文件直接拷进该项目目录。
                {project?.dir && <code>{project.dir}</code>}
              </p>
              {project?.lastCompiled && (
                <button className="primary-btn" onClick={() => void compile()}>
                  重新编译
                </button>
              )}
            </div>
          )}
        </section>

        <aside className="side-col">
          <RevisionPanel
            running={revisionRunning}
            latestResult={revisionStatus?.result ?? revisions?.latestResult ?? null}
            pluginReachable={pluginReachable}
            onStart={startRevision}
            onShowDiff={() => setDiffOpen(true)}
          />
          <AnnotationSidebar
            annotations={annotations}
            onResolve={(ann) => void patchAnnotation(ann, { status: 'resolved' })}
            onReopen={(ann) => void patchAnnotation(ann, { status: 'open' })}
            onDelete={(ann) => void deleteAnnotation(ann)}
            onJump={jumpToAnnotation}
          />
        </aside>
      </main>

      {/* 批注弹窗 */}
      {selected && selected.x > 0 && (
        <div className="annotation-popover" style={{ left: selected.x + 14, top: selected.y + 8 }}>
          <div className="popover-head">
            <b>{selected.pid}</b>
            <select value={draftKind} onChange={(e) => setDraftKind(e.target.value as AnnotationKind)}>
              <option value="suggestion">建议</option>
              <option value="issue">问题</option>
              <option value="question">疑问</option>
            </select>
            <button className="icon-btn" onClick={() => setSelected(null)}>×</button>
          </div>
          <div className="popover-excerpt">{selected.excerpt}</div>
          <textarea
            autoFocus
            rows={3}
            placeholder="写下你的修改意见……"
            value={draftComment}
            onChange={(e) => setDraftComment(e.target.value)}
          />
          <div className="popover-foot">
            <button className="secondary-btn" onClick={() => setSelected(null)}>取消</button>
            <button
              className="primary-btn"
              disabled={!draftComment.trim()}
              onClick={() => void saveAnnotation()}
            >
              保存批注
            </button>
          </div>
        </div>
      )}

      {/* diff 弹窗 */}
      {diffOpen && (
        <div className="modal-backdrop" onClick={() => setDiffOpen(false)}>
          <div className="modal diff-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>本次修订 diff</h3>
              <button className="icon-btn" onClick={() => setDiffOpen(false)}>×</button>
            </div>
            {revisionStatus?.result && (
              <div className="diff-summary">
                <b>{revisionStatus.result.summary}</b>
                <span>
                  解决 {revisionStatus.result.resolvedAnnotationIds.length} 条批注 ·{' '}
                  {revisionStatus.result.changedFiles.join('、') || '无文件变更'}
                </span>
              </div>
            )}
            <DiffView diff={revisionStatus?.diff ?? ''} />
          </div>
        </div>
      )}

      {/* 源码编辑弹窗 */}
      {sourceModal && (
        <SourceModal
          path={sourceModal.path}
          initialContent={sourceModal.content}
          onSave={saveSource}
          onClose={() => setSourceModal(null)}
        />
      )}

      {toast && <div className={`toast ${toast.type}`}>{toast.text}</div>}
    </div>
  )
}
