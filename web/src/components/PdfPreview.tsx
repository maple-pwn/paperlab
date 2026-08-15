import { useCallback, useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { Annotation } from '../types'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

export interface PdfSelection {
  page: number
  excerpt: string
  rect: [number, number, number, number] // [left, top, width, height] 0~1，相对页面
  x: number
  y: number
}

interface Props {
  pdfUrl: string
  annotations: Annotation[]
  onSelect: (selection: PdfSelection) => void
  onHighlightClick: (ann: Annotation) => void
}

interface PageRef {
  page: pdfjsLib.PDFPageProxy
  viewport: pdfjsLib.PageViewport
  wrap: HTMLDivElement
  textLayer: HTMLDivElement
}

function normalizedRect(rects: DOMRect[], pageRect: DOMRect, pageCss: { w: number; h: number }) {
  const inside = rects.filter((r) => r.width > 0 && r.height > 0)
  if (inside.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const r of inside) {
    minX = Math.min(minX, r.left - pageRect.left)
    minY = Math.min(minY, r.top - pageRect.top)
    maxX = Math.max(maxX, r.right - pageRect.left)
    maxY = Math.max(maxY, r.bottom - pageRect.top)
  }
  const left = Math.max(0, minX) / pageCss.w
  const top = Math.max(0, minY) / pageCss.h
  const width = Math.min(pageCss.w, maxX) / pageCss.w - left
  const height = Math.min(pageCss.h, maxY) / pageCss.h - top
  if (width <= 0.001 || height <= 0.001) return null
  return [left, top, width, height] as [number, number, number, number]
}

export default function PdfPreview({ pdfUrl, annotations, onSelect, onHighlightClick }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const pagesRef = useRef<PageRef[]>([])
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null)
  const [rendered, setRendered] = useState(0)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string | null>(null)

  // 渲染 PDF 全部页面：canvas + 可选中的文本层
  useEffect(() => {
    let cancelled = false
    const container = containerRef.current
    if (!container || !pdfUrl) return
    container.innerHTML = ''
    pagesRef.current = []
    setError(null)
    setRendered(0)
    setTotal(0)

    const task = pdfjsLib.getDocument({ url: pdfUrl })
    loadingTaskRef.current = task

    void (async () => {
      try {
        const pdf = await task.promise
        if (cancelled) return
        setTotal(pdf.numPages)

        // 用第一页宽度决定缩放（A4 等宽），后续页沿用同一比例
        let scale = 1.3

        for (let number = 1; number <= pdf.numPages; number++) {
          if (cancelled) return
          const page = await pdf.getPage(number)
          if (cancelled) return
          const base = page.getViewport({ scale: 1 })
          if (number === 1) {
            const available = Math.max(container.clientWidth - 8, 320)
            scale = Math.max(0.8, available / base.width)
          } else {
            scale = pagesRef.current[0]?.viewport.scale ?? scale
          }
          const viewport = page.getViewport({ scale })

          const wrap = document.createElement('div')
          wrap.className = 'pdf-page-wrap'
          wrap.dataset.page = String(number)
          wrap.dataset.width = String(viewport.width)
          wrap.dataset.height = String(viewport.height)
          wrap.style.width = `${viewport.width}px`
          wrap.style.height = `${viewport.height}px`

          const canvas = document.createElement('canvas')
          canvas.className = 'pdf-page-canvas'
          const outputScale = Math.min(window.devicePixelRatio || 1, 2)
          canvas.width = Math.floor(viewport.width * outputScale)
          canvas.height = Math.floor(viewport.height * outputScale)
          canvas.style.width = `${viewport.width}px`
          canvas.style.height = `${viewport.height}px`
          wrap.appendChild(canvas)

          const textLayer = document.createElement('div')
          textLayer.className = 'textLayer'
          textLayer.style.setProperty('--scale-factor', String(viewport.scale))
          wrap.appendChild(textLayer)

          container.appendChild(wrap)
          const entry: PageRef = { page, viewport, wrap, textLayer }
          pagesRef.current.push(entry)

          const ctx = canvas.getContext('2d')!
          await page.render({ canvasContext: ctx, viewport, transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined }).promise

          const textContent = await page.getTextContent()
          const layer = new pdfjsLib.TextLayer({
            textContentSource: textContent,
            container: textLayer,
            viewport,
          })
          await layer.render()

          if (!cancelled) setRendered((n) => n + 1)
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err))
        }
      }
    })()

    return () => {
      cancelled = true
      task.destroy().catch(() => undefined)
      loadingTaskRef.current = null
    }
  }, [pdfUrl])

  // 重建批注高亮（黄色矩形，点击可跳转到批注）
  const renderHighlights = useCallback(() => {
    const container = containerRef.current
    if (!container) return
    container.querySelectorAll('.pl-pdf-highlight').forEach((el) => el.remove())
    for (const ann of annotations) {
      if (ann.status !== 'open' || ann.page == null || !ann.rect) continue
      const wrap = container.querySelector(`[data-page="${ann.page}"]`) as HTMLElement | null
      if (!wrap) continue
      const [left, top, width, height] = ann.rect
      const el = document.createElement('div')
      el.className = 'pl-pdf-highlight'
      el.style.left = `${left * 100}%`
      el.style.top = `${top * 100}%`
      el.style.width = `${Math.max(width, 0.004) * 100}%`
      el.style.height = `${Math.max(height, 0.006) * 100}%`
      el.title = ann.comment
      el.addEventListener('click', (e) => {
        e.stopPropagation()
        onHighlightClick(ann)
      })
      wrap.appendChild(el)
    }
  }, [annotations, onHighlightClick])

  useEffect(() => {
    renderHighlights()
  }, [renderHighlights])

  // 鼠标选择文本 → 计算页码与归一化矩形
  const handleMouseUp = (e: React.MouseEvent) => {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed) return
    const text = selection.toString().replace(/\s+/g, ' ').trim()
    if (!text) return
    const range = selection.getRangeAt(0)
    const pageWrap = (range.commonAncestorContainer as HTMLElement).closest?.('.pdf-page-wrap') as HTMLElement | null
    if (!pageWrap || !containerRef.current?.contains(pageWrap)) return
    const page = Number(pageWrap.dataset.page)
    const rect = normalizedRect(
      Array.from(range.getClientRects()),
      pageWrap.getBoundingClientRect(),
      { w: Number(pageWrap.dataset.width), h: Number(pageWrap.dataset.height) },
    )
    if (!rect) return
    onSelect({
      page,
      excerpt: text.slice(0, 300),
      rect,
      x: e.clientX,
      y: e.clientY,
    })
  }

  return (
    <div className="pdf-preview" onMouseUp={handleMouseUp}>
      {error && <div className="pdf-error">PDF 渲染失败：{error}</div>}
      {!error && total > 0 && rendered < total && (
        <div className="pdf-progress">正在渲染第 {rendered}/{total} 页…</div>
      )}
      <div ref={containerRef} className="pdf-pages" />
    </div>
  )
}
