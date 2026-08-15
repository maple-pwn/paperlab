import { useEffect, useRef } from 'react'
import type { Annotation } from '../types'

interface Props {
  html: string
  annotations: Annotation[]
  selectedPid: string | null
  onSelectParagraph: (pid: string, excerpt: string, x: number, y: number) => void
}

export default function PreviewPane({ html, annotations, selectedPid, onSelectParagraph }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)

  // 把批注状态同步到 DOM 高亮（避免每次重新渲染整棵预览树）
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    container.querySelectorAll('[data-pid]').forEach((el) => {
      el.classList.remove('pl-annotated', 'pl-selected')
    })
    for (const ann of annotations) {
      if (ann.status !== 'open' || !ann.pid) continue
      const el = container.querySelector(`[data-pid="${CSS.escape(ann.pid)}"]`)
      el?.classList.add('pl-annotated')
    }
    if (selectedPid) {
      const el = container.querySelector(`[data-pid="${CSS.escape(selectedPid)}"]`)
      el?.classList.add('pl-selected')
    }
  }, [html, annotations, selectedPid])

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest('[data-pid]') as HTMLElement | null
    if (!el) return
    const pid = el.getAttribute('data-pid') ?? ''
    const excerpt = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
    onSelectParagraph(pid, excerpt, e.clientX, e.clientY)
  }

  return (
    <div
      ref={containerRef}
      className="preview-pane"
      onClick={handleClick}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
