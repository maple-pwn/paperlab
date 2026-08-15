import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { TraceEntry } from '../types'

interface Props {
  pid: string | null
  running: boolean
}

interface ToolStatus {
  name: string
  ok?: boolean
  error?: string
}

const TOOL_LABEL: Record<string, string> = {
  paperlab_read_state: '读取论文与批注',
  paperlab_apply_edits: '修改源文件',
  paperlab_compile_check: '编译检查',
  paperlab_finish_revision: '提交修订',
}

export default function RevisionTrace({ pid, running }: Props) {
  const [entries, setEntries] = useState<TraceEntry[]>([])
  const [done, setDone] = useState(false)
  const afterRef = useRef(0)
  const outputRef = useRef<HTMLPreElement | null>(null)
  const thinkingRef = useRef<HTMLPreElement | null>(null)

  useEffect(() => {
    if (!pid) return
    let stopped = false
    afterRef.current = 0
    setEntries([])
    setDone(false)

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
        window.setTimeout(() => void poll(), running ? 1200 : 2500)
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
    .slice(-6000)

  const reasoning = entries
    .filter((e) => e.kind === 'reasoning')
    .map((e) => e.text ?? '')
    .join('')
    .slice(-3000)

  const tools: ToolStatus[] = []
  const toolIndex = new Map<string, number>()
  for (const entry of entries) {
    if (entry.kind === 'tool-call' && entry.callId) {
      toolIndex.set(entry.callId, tools.length)
      tools.push({ name: entry.name ?? 'tool' })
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
  }, [output, reasoning])

  const active = running || (!done && entries.length > 0)

  return (
    <div className="trace-box">
      <div className="trace-head">
        <b>AI 执行轨迹</b>
        {active && <span className="spinner" />}
        {done && !running && <span className="trace-done">已完成</span>}
      </div>

      {entries.length === 0 && running && <p className="trace-empty">等待 agent 开始…</p>}
      {entries.length === 0 && !running && <p className="trace-empty">暂无轨迹记录。</p>}

      {reasoning && (
        <details className="trace-details" open>
          <summary>思考过程</summary>
          <pre className="trace-thinking" ref={thinkingRef}>{reasoning}</pre>
        </details>
      )}

      {tools.length > 0 && (
        <div className="trace-tools">
          {tools.map((tool, index) => (
            <div key={index} className={`trace-tool ${tool.ok === true ? 'ok' : tool.ok === false ? 'fail' : 'pending'}`}>
              <span className="trace-tool-icon">
                {tool.ok === true ? '✓' : tool.ok === false ? '✗' : '…'}
              </span>
              <span className="trace-tool-name">{TOOL_LABEL[tool.name] ?? tool.name}</span>
              {tool.error && <span className="trace-tool-error">{tool.error}</span>}
            </div>
          ))}
        </div>
      )}

      {output && (
        <details className="trace-details">
          <summary>执行输出</summary>
          <pre className="trace-output" ref={outputRef}>{output}</pre>
        </details>
      )}
    </div>
  )
}
