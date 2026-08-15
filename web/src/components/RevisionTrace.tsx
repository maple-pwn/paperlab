import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { TraceEntry } from '../types'

interface Props {
  pid: string | null
  running: boolean
  compact?: boolean
}

interface ToolStatus {
  name: string
  ok?: boolean
  error?: string
  t?: number
  args?: string
}

const TOOL_LABEL: Record<string, string> = {
  paperlab_read_state: '读取论文与批注',
  paperlab_apply_edits: '修改源文件',
  paperlab_compile_check: '编译检查',
  paperlab_finish_revision: '提交修订',
}

export default function RevisionTrace({ pid, running, compact = false }: Props) {
  const [entries, setEntries] = useState<TraceEntry[]>([])
  const [done, setDone] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const afterRef = useRef(0)
  const startTsRef = useRef<number | null>(null)
  const prevRunningRef = useRef(running)
  const outputRef = useRef<HTMLPreElement | null>(null)
  const thinkingRef = useRef<HTMLPreElement | null>(null)
  const toolsRef = useRef<HTMLDivElement | null>(null)

  // 修订开始：重置 + 自动展开大视图；结束：停表
  useEffect(() => {
    if (running && !prevRunningRef.current) {
      afterRef.current = 0
      setEntries([])
      setDone(false)
      setModalOpen(true)
      startTsRef.current = Date.now()
      setElapsed(0)
    }
    if (!running && prevRunningRef.current) {
      startTsRef.current = null
    }
    prevRunningRef.current = running
  }, [running])

  // 计时
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => {
      if (startTsRef.current) setElapsed(Math.floor((Date.now() - startTsRef.current) / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [running])

  // 增量轮询轨迹（组件始终挂载，切换 Tab 不中断）
  useEffect(() => {
    if (!pid) return
    let stopped = false

    const poll = async () => {
      try {
        const data = await api.revisionTrace(pid, afterRef.current)
        if (stopped) return
        const fresh = data.lines
          .map((line) => {
            try {
              return JSON.parse(line) as TraceEntry
            } catch {
              return null
            }
          })
          .filter((e): e is TraceEntry => e !== null)
        if (fresh.length > 0) {
          setEntries((prev) => [...prev, ...fresh])
        }
        afterRef.current = data.after
        if (data.done) {
          setDone(true)
          return
        }
      } catch {
        /* 网络抖动继续轮询 */
      }
      if (!stopped) {
        window.setTimeout(() => void poll(), running ? 1000 : 2500)
      }
    }
    void poll()
    return () => {
      stopped = true
    }
  }, [pid, running])

  const output = entries
    .filter((e) => e.kind === 'text')
    .map((e) => e.text ?? '')
    .join('')
    .slice(-20000)

  const reasoning = entries
    .filter((e) => e.kind === 'reasoning')
    .map((e) => e.text ?? '')
    .join('')
    .slice(-30000)

  const tools: ToolStatus[] = []
  const toolIndex = new Map<string, number>()
  for (const entry of entries) {
    if (entry.kind === 'tool-call' && entry.callId) {
      toolIndex.set(entry.callId, tools.length)
      tools.push({ name: entry.name ?? 'tool', t: entry.t, args: entry.args })
    } else if (entry.kind === 'tool-result' && entry.callId) {
      const idx = toolIndex.get(entry.callId)
      if (idx != null) {
        tools[idx].ok = entry.ok
        tools[idx].error = entry.error
      }
    }
  }

  useEffect(() => {
    outputRef.current?.scrollTo({ top: outputRef.current.scrollHeight })
    thinkingRef.current?.scrollTo({ top: thinkingRef.current.scrollHeight })
    toolsRef.current?.scrollTo({ top: toolsRef.current.scrollHeight })
  }, [output, reasoning, tools])

  const active = running || (!done && entries.length > 0)
  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0')
  const ss = String(elapsed % 60).padStart(2, '0')

  const compactBox = compact && (
    <div className="trace-box">
      <div className="trace-head">
        <b>AI 执行轨迹</b>
        {active && <span className="spinner" />}
        {done && !running && <span className="trace-done">已完成</span>}
        <button className="link-btn trace-expand" onClick={() => setModalOpen(true)}>
          展开大视图
        </button>
      </div>
      {entries.length === 0 && <p className="trace-empty">{running ? '等待 agent 开始…' : '暂无轨迹记录。'}</p>}
      {tools.length > 0 && (
        <div className="trace-tools">
          {tools.slice(-4).map((tool, index) => (
            <div key={index} className={`trace-tool ${tool.ok === true ? 'ok' : tool.ok === false ? 'fail' : 'pending'}`}>
              <span className="trace-tool-icon">{tool.ok === true ? '✓' : tool.ok === false ? '✗' : '…'}</span>
              <span className="trace-tool-name">{TOOL_LABEL[tool.name] ?? tool.name}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )

  return (
    <>
      {compactBox}

      {modalOpen && (
        <div className="modal-backdrop trace-backdrop" onClick={() => setModalOpen(false)}>
          <div className="modal trace-modal" onClick={(e) => e.stopPropagation()}>
            <div className="trace-modal-head">
              <div className="trace-modal-title">
                <h3>AI 执行轨迹</h3>
                {running && <span className="spinner" />}
                {!running && done && <span className="trace-done">已完成</span>}
                {running && <span className="trace-elapsed">⏱ {mm}:{ss}</span>}
              </div>
              <div className="trace-modal-actions">
                {active && <span className="trace-live-tag">LIVE</span>}
                <button className="icon-btn" onClick={() => setModalOpen(false)}>×</button>
              </div>
            </div>

            <div className="trace-modal-grid">
              <section className="trace-modal-col thinking">
                <div className="trace-col-head">
                  <h4>🧠 思考过程</h4>
                  <span className="trace-col-count">{reasoning ? `${reasoning.length} 字符` : '等待模型思考…'}</span>
                </div>
                <pre className="trace-thinking-big" ref={thinkingRef}>
                  {reasoning || (running ? '模型开始思考后，内容会在这里实时滚动显示。' : '本轮没有思考内容输出。')}
                </pre>
              </section>

              <section className="trace-modal-col actions">
                <div className="trace-col-head">
                  <h4>🔧 工具调用</h4>
                  <span className="trace-col-count">{tools.length} 次</span>
                </div>
                <div className="trace-tools-big" ref={toolsRef}>
                  {tools.length === 0 && (
                    <p className="trace-empty">agent 还没有调用工具。</p>
                  )}
                  {tools.map((tool, index) => (
                    <div key={index} className={`trace-tool-card ${tool.ok === true ? 'ok' : tool.ok === false ? 'fail' : 'pending'}`}>
                      <div className="trace-tool-card-top">
                        <span className="trace-tool-icon">
                          {tool.ok === true ? '✓' : tool.ok === false ? '✗' : '…'}
                        </span>
                        <b>{TOOL_LABEL[tool.name] ?? tool.name}</b>
                        {tool.t && (
                          <code className="trace-tool-time">
                            {new Date(tool.t).toLocaleTimeString('zh-CN', { hour12: false })}
                          </code>
                        )}
                      </div>
                      {tool.args && <code className="trace-tool-args">{tool.args.slice(0, 300)}</code>}
                      {tool.error && <div className="trace-tool-error">{tool.error}</div>}
                    </div>
                  ))}
                </div>

                <div className="trace-col-head output-head">
                  <h4>📝 执行输出</h4>
                </div>
                <pre className="trace-output-big" ref={outputRef}>
                  {output || (running ? '…' : '本轮没有文本输出。')}
                </pre>
              </section>
            </div>

            <div className="trace-modal-foot">
              <span>轨迹来源：dsh session 事件流（思考 / 工具调用 / 输出），按时间实时更新。</span>
              <button className="secondary-btn" onClick={() => setModalOpen(false)}>收起</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
