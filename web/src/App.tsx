import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'
import type {
  Annotation,
  AnnotationKind,
  ProjectInfo,
  RevisionStatus,
  RevisionsData,
} from './types'
import PdfPreview, { type PdfSelection } from './components/PdfPreview'
import SourcePane from './components/SourcePane'
import AnnotationSidebar from './components/AnnotationSidebar'
import RevisionPanel from './components/RevisionPanel'
import RevisionTrace from './components/RevisionTrace'
import ModelSettingsPanel from './components/ModelSettingsPanel'
import DiffView from './components/DiffView'
import HistoryModal from './components/HistoryModal'
import ExportModal from './components/ExportModal'

interface Toast {
  type: 'ok' | 'error'
  text: string
}

interface SelectedText {
  pid?: string
  page?: number
  excerpt: string
  rect?: [number, number, number, number]
  x: number
  y: number
}

export default function App() {
  const [projects, setProjects] = useState<ProjectInfo[]>([])
  const [pid, setPid] = useState<string | null>(null)
  const [project, setProject] = useState<ProjectInfo | null>(null)
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [revisions, setRevisions] = useState<RevisionsData | null>(null)
  const [revisionStatus, setRevisionStatus] = useState<RevisionStatus | null>(null)
  const [revisionRunning, setRevisionRunning] = useState(false)
  const [pluginReachable, setPluginReachable] = useState(false)

  const [selected, setSelected] = useState<SelectedText | null>(null)
  const [locateBubble, setLocateBubble] = useState<{
    ann: Annotation
    x: number
    y: number
  } | null>(null)
  const [draftComment, setDraftComment] = useState('')
  const [draftKind, setDraftKind] = useState<AnnotationKind>('suggestion')

  const [compiling, setCompiling] = useState(false)
  const [diffOpen, setDiffOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [sourceOpen, setSourceOpen] = useState(true)
  const [sourceWidth, setSourceWidth] = useState(340)
  const [sideWidth, setSideWidth] = useState(360)
  const [sideTab, setSideTab] = useState<'annotations' | 'revision' | 'settings'>('annotations')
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

  const refreshAll = useCallback(async (p: string) => {
    const [proj, anns, revs] = await Promise.all([
      api.getProject(p),
      api.listAnnotations(p),
      api.revisions(p),
    ])
    setProject(proj)
    setAnnotations(anns)
    setRevisions(revs)
    try {
      const status = await api.latestRevision(p)
      setRevisionStatus(status)
      setRevisionRunning(status.status === 'running' || proj.revisionRunning)
    } catch {
      /* 忽略 */
    }
  }, [])

  const selectProject = useCallback(
    async (p: string) => {
      setPid(p)
      setSelected(null)
      setDiffOpen(false)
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

  const compilingRef = useRef(false)
  const pendingCompileRef = useRef(false)

  const compile = async (opts?: { silent?: boolean }) => {
    if (!pid) return
    if (compilingRef.current) {
      // 正在编译：记住还有一次待编译（自动保存触发的排队）
      pendingCompileRef.current = true
      return
    }
    compilingRef.current = true
    setCompiling(true)
    try {
      const result = await api.compile(pid)
      await refreshAll(pid)
      if (opts?.silent) {
        if (!result.ok) notify('error', `自动编译失败：${result.log.slice(-500)}`)
      } else {
        notify(
          result.ok ? 'ok' : 'error',
          result.ok
            ? `编译成功（${result.pdfTool}），PDF 预览已更新。`
            : `编译失败：${result.log.slice(-500)}`,
        )
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      compilingRef.current = false
      setCompiling(false)
      if (pendingCompileRef.current) {
        pendingCompileRef.current = false
        void compile({ silent: true })
      }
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

  const deleteProject = async () => {
    if (!pid || !project) return
    const name = project.name
    try {
      await api.deleteProject(pid)
      setDeleteOpen(false)
      setProject(null)
      setAnnotations([])
      setRevisions(null)
      setRevisionStatus(null)
      setRevisionRunning(false)
      setPid(null)
      const list = await loadProjects()
      if (list.length > 0) await selectProject(list[0].id)
      notify('ok', `已删除项目「${name}」`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const startPanelDrag = (e: React.PointerEvent, side: 'source' | 'side') => {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = side === 'source' ? sourceWidth : sideWidth
    const min = side === 'source' ? 240 : 280
    const max = side === 'source' ? 620 : 560

    const onMove = (ev: PointerEvent) => {
      const delta = side === 'source' ? ev.clientX - startX : startX - ev.clientX
      const next = Math.min(Math.max(startWidth + delta, min), max)
      if (side === 'source') setSourceWidth(next)
      else setSideWidth(next)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  const saveAnnotation = async () => {
    if (!pid || !selected || !draftComment.trim()) return
    try {
      await api.createAnnotation(pid, {
        pid: selected.pid ?? '',
        page: selected.page,
        rect: selected.rect,
        excerpt: selected.excerpt,
        comment: draftComment.trim(),
        kind: draftKind,
      })
      setAnnotations(await api.listAnnotations(pid))
      setSelected(null)
      setDraftComment('')
      notify('ok', '批注已创建，已高亮到 PDF 对应位置。')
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

  const jumpToAnnotation = (
    ann: Annotation,
    point?: { clientX: number; clientY: number },
  ) => {
    if (ann.page != null) {
      document
        .querySelector(`[data-page="${ann.page}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else if (ann.pid) {
      document
        .querySelector(`[data-pid="${CSS.escape(ann.pid)}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    // 红色浮窗：展示修改前选中的原文，便于与当前 PDF 文字对比
    if (point) {
      const width = 340
      const left = Math.max(12, Math.min(point.clientX - width / 2, window.innerWidth - width - 12))
      const top = Math.max(12, Math.min(point.clientY + 14, window.innerHeight - 220))
      setLocateBubble({ ann, x: left, y: top })
    }
  }

  const handlePdfSelect = (sel: PdfSelection) => {
    setSelected({
      pid: `page-${sel.page}`,
      page: sel.page,
      excerpt: sel.excerpt,
      rect: sel.rect,
      x: sel.x,
      y: sel.y,
    })
    setDraftComment('')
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

  const pdfUrl =
    pid && project?.lastCompiled
      ? `/api/projects/${pid}/pdf?t=${encodeURIComponent(project.lastCompiled)}`
      : ''

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">¶</span>
          <div>
            <h1>PaperLab</h1>
            <p className="brand-sub">Overleaf 式论文迭代修改工作台</p>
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
              <button
                className={`ghost-btn ${sourceOpen ? 'active' : ''}`}
                onClick={() => setSourceOpen((v) => !v)}
              >
                源码
              </button>
              <button className="ghost-btn" onClick={() => fileInputRef.current?.click()}>
                导入论文(zip)
              </button>
              <button className="ghost-btn" onClick={() => setHistoryOpen(true)}>
                历史
              </button>
              <button className="ghost-btn" onClick={() => setExportOpen(true)}>
                导出
              </button>
              <button className="ghost-btn" onClick={() => void copyProjectDir()}>
                复制目录
              </button>
              <button
                className="ghost-btn danger"
                disabled={revisionRunning}
                title={
                  revisionRunning
                    ? '正在执行 AI 修订，修订结束后才能删除'
                    : '删除当前项目（含批注与 git 历史，不可恢复）'
                }
                onClick={() => setDeleteOpen(true)}
              >
                删除项目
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
                {compiling ? '编译中…' : '编译'}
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
        {sourceOpen && project && pid && (
          <>
            <SourcePane
              pid={pid}
              files={project.files}
              mainTex={project.mainTex}
              projectDir={project.dir}
              width={sourceWidth}
              onSaved={async (silent: boolean) => {
                await refreshAll(pid)
                if (!silent) notify('ok', '源码已写入本地文件，正在自动编译…')
                void compile({ silent: true })
              }}
              onError={(msg) => notify('error', msg)}
              onCollapse={() => setSourceOpen(false)}
            />
            <div
              className="splitter"
              onPointerDown={(e) => startPanelDrag(e, 'source')}
              onDoubleClick={() => setSourceWidth(340)}
            />
          </>
        )}

        <section className="preview-col">
          {pdfUrl ? (
            <PdfPreview
              key={`${pid}-${project?.lastCompiled}`}
              pid={pid ?? ''}
              pdfUrl={pdfUrl}
              annotations={annotations}
              onSelect={handlePdfSelect}
              onHighlightClick={(ann, e) =>
                jumpToAnnotation(ann, { clientX: e.clientX, clientY: e.clientY })
              }
            />
          ) : (
            <div className="empty-preview">
              <div className="empty-icon">📄</div>
              <p>
                {project?.lastCompiled
                  ? 'PDF 加载中…'
                  : '还没有编译出 PDF。点击右上角「编译」生成论文预览。'}
              </p>
              <p className="empty-path">
                在 PDF 上选中任意文字即可批注；左侧是 LaTeX 源码编辑器。
                {project?.dir && <code>{project.dir}</code>}
              </p>
              <button className="primary-btn" onClick={() => void compile()}>
                立即编译
              </button>
            </div>
          )}
        </section>

        <div
          className="splitter"
          onPointerDown={(e) => startPanelDrag(e, 'side')}
          onDoubleClick={() => setSideWidth(360)}
        />
        <aside className="side-col" style={{ width: sideWidth }}>
          <div className="side-tabs">
            <button
              className={`side-tab ${sideTab === 'annotations' ? 'active' : ''}`}
              onClick={() => setSideTab('annotations')}
            >
              批注
              <span className="tab-badge">
                {annotations.filter((a) => a.status === 'open').length}
              </span>
            </button>
            <button
              className={`side-tab ${sideTab === 'revision' ? 'active' : ''}`}
              onClick={() => setSideTab('revision')}
            >
              AI 修订
              {revisionRunning && <span className="spinner tab-spinner" />}
            </button>
            <button
              className={`side-tab ${sideTab === 'settings' ? 'active' : ''}`}
              onClick={() => setSideTab('settings')}
            >
              设置
            </button>
          </div>

          <div className="side-tab-body">
            {sideTab === 'annotations' && (
              <AnnotationSidebar
                annotations={annotations}
                showTitle={false}
                onResolve={(ann) => void patchAnnotation(ann, { status: 'resolved' })}
                onReopen={(ann) => void patchAnnotation(ann, { status: 'open' })}
                onDelete={(ann) => void deleteAnnotation(ann)}
                onJump={jumpToAnnotation}
              />
            )}
            {sideTab === 'revision' && (
              <RevisionPanel
                running={revisionRunning}
                latestResult={revisionStatus?.result ?? revisions?.latestResult ?? null}
                pluginReachable={pluginReachable}
                showTitle={false}
                onStart={startRevision}
                onShowDiff={() => setDiffOpen(true)}
              />
            )}
            {sideTab === 'settings' && (
              <ModelSettingsPanel
                pid={pid}
                project={project}
                pluginReachable={pluginReachable}
                defaultOpen
                onChanged={async () => {
                  if (pid) await refreshAll(pid)
                }}
                onError={(msg) => notify('error', msg)}
              />
            )}
          </div>

          <RevisionTrace pid={pid} running={revisionRunning} compact={sideTab === 'revision'} />
        </aside>
      </main>

      {/* 批注弹窗（PDF 选中文字后出现） */}
      {selected && selected.x > 0 && (
        <div className="annotation-popover" style={{ left: selected.x + 14, top: selected.y + 8 }}>
          <div className="popover-head">
            <b>{selected.page != null ? `第 ${selected.page} 页` : selected.pid}</b>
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

      {/* 定位浮窗：红色展示修改前原文，与当前 PDF 对比 */}
      {locateBubble && (
        <div
          className="locate-bubble"
          style={{ left: locateBubble.x, top: locateBubble.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="locate-bubble-head">
            <b>
              修改前原文
              {locateBubble.ann.page != null && `（第 ${locateBubble.ann.page} 页）`}
            </b>
            <button className="icon-btn" onClick={() => setLocateBubble(null)}>×</button>
          </div>
          <div className="locate-bubble-excerpt">
            {locateBubble.ann.excerpt || '（创建批注时未保存原文摘录）'}
          </div>
          <div className="locate-bubble-comment">
            <b>批注：</b>
            {locateBubble.ann.comment}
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

      {/* 历史弹窗 */}
      {historyOpen && pid && (
        <HistoryModal
          pid={pid}
          commits={revisions?.commits ?? []}
          onClose={() => setHistoryOpen(false)}
          onChanged={async () => {
            await refreshAll(pid)
            setHistoryOpen(false)
          }}
          onError={(msg) => notify('error', msg)}
        />
      )}

      {/* 导出弹窗 */}
      {exportOpen && pid && project && (
        <ExportModal
          pid={pid}
          projectName={project.name}
          onClose={() => setExportOpen(false)}
        />
      )}

      {/* 删除项目确认：不可恢复操作，必须二次确认 */}
      {deleteOpen && pid && project && (
        <div className="modal-backdrop" onClick={() => setDeleteOpen(false)}>
          <div className="modal delete-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>删除项目「{project.name}」</h3>
              <button className="icon-btn" onClick={() => setDeleteOpen(false)}>×</button>
            </div>
            <div className="delete-body">
              <p className="delete-warn">
                此操作不可恢复：项目目录会被整个删除，包含论文源文件、批注记录与全部 git 历史。
              </p>
              <p className="delete-dir">{project.dir}</p>
            </div>
            <div className="modal-foot">
              <span className="foot-hint">
                当前 {project.annotations} 条批注 · {project.revisionCount} 个 git 提交 ——
                想留档请先「导出」或「复制目录」
              </span>
              <button className="secondary-btn" onClick={() => setDeleteOpen(false)}>取消</button>
              <button className="primary-btn danger-btn" onClick={() => void deleteProject()}>
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className={`toast ${toast.type}`}>{toast.text}</div>}
    </div>
  )
}
