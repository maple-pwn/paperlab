import { useState } from 'react'

interface Props {
  pid: string
  projectName: string
  onClose: () => void
}

export default function ExportModal({ pid, projectName, onClose }: Props) {
  const [sources, setSources] = useState(true)
  const [pdf, setPdf] = useState(true)
  const [history, setHistory] = useState(false)

  const download = (url: string) => {
    const a = document.createElement('a')
    a.href = url
    a.download = ''
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal export-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>导出「{projectName}」</h3>
          <button className="icon-btn" onClick={onClose}>×</button>
        </div>
        <div className="export-body">
          <label className="export-option">
            <input type="checkbox" checked={sources} onChange={(e) => setSources(e.target.checked)} />
            <div>
              <b>论文源文件</b>
              <p>.tex / .bib / .sty / .cls 等，以及批注记录 annotations.json</p>
            </div>
          </label>
          <label className="export-option">
            <input type="checkbox" checked={pdf} onChange={(e) => setPdf(e.target.checked)} />
            <div>
              <b>编译好的 PDF</b>
              <p>项目里全部 .pdf（含最新编译结果与历史版本 PDF）</p>
            </div>
          </label>
          <label className="export-option">
            <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} />
            <div>
              <b>完整 git 历史</b>
              <p>包含 .git 目录，解压后可用 git log/revert 查看全部修订记录</p>
            </div>
          </label>

          <div className="export-quick">
            <span>只想要最终 PDF？</span>
            <button
              className="secondary-btn"
              onClick={() => download(`/api/projects/${pid}/pdf`)}
            >
              直接下载 main.pdf
            </button>
          </div>
        </div>
        <div className="modal-foot">
          <span className="foot-hint">zip 内含 EXPORT_INFO.txt 说明（项目、git HEAD、批注数）。</span>
          <button className="secondary-btn" onClick={onClose}>取消</button>
          <button
            className="primary-btn"
            disabled={!sources && !pdf && !history}
            onClick={() =>
              download(
                `/api/projects/${pid}/export?sources=${sources}&pdf=${pdf}&history=${history}`,
              )
            }
          >
            下载导出包
          </button>
        </div>
      </div>
    </div>
  )
}
