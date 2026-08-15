"""LaTeX 编译与 HTML 预览生成。

编译链（按可用性降级）：
  PDF:  latexmk -> pdflatex -> tectonic
  HTML: pandoc -> make4ht -> htlatex -> pdftotext -> 纯文本兜底

HTML 生成后统一注入 `data-pid` 段落锚点，供前端批注与重编译后重新锚定使用。
"""
from __future__ import annotations

import html
import json
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

from bs4 import BeautifulSoup

from . import project_store as ps
from .config import COMPILE_TIMEOUT

# 参与段落锚定的块级标签
BLOCK_TAGS = {
    "p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "dt", "dd",
    "blockquote", "pre", "caption", "figcaption", "td", "th",
}

_PREVIEW_STYLE = """
<style data-paperlab>
  [data-pid] { cursor: pointer; border-radius: 4px; transition: background 0.15s ease; }
  [data-pid]:hover { background: #fff3bf; }
  [data-pid].pl-annotated { background: #ffd43b4d; }
  [data-pid].pl-selected { background: #ffe08a; box-shadow: 0 0 0 2px #fab005 inset; }
  .pl-note-badge { display:inline-block; margin-left:.4em; padding:0 .35em; border-radius:999px;
                  background:#fab005; color:#fff; font-size:.7em; vertical-align:middle; }
</style>
"""


def _dot(project: Path) -> Path:
    d = project / ".paperlab"
    d.mkdir(exist_ok=True)
    return d


def _run(cmd: list[str], cwd: Path, timeout: int = COMPILE_TIMEOUT) -> tuple[bool, str]:
    try:
        proc = subprocess.run(
            cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout
        )
    except FileNotFoundError:
        return False, f"命令不存在：{cmd[0]}"
    except subprocess.TimeoutExpired:
        return False, f"编译超时（>{timeout}s）：{' '.join(cmd)}"
    log = (proc.stdout or "") + "\n" + (proc.stderr or "")
    return proc.returncode == 0, log.strip()


def _log_digest(log: str, tail_lines: int = 20, err_lines: int = 12) -> str:
    """优先暴露真实错误行（! / Error / Fatal），再附日志尾部。"""
    lines = log.splitlines()
    errors = [
        line for line in lines
        if line.startswith("!") or "Error" in line or "Fatal" in line or "Emergency" in line
    ]
    tail = lines[-tail_lines:]
    if errors:
        return "\n".join(errors[-err_lines:] + ["……"] + tail)
    return "\n".join(tail)


_XETEX_MARKERS = ("xeCJK", "fontspec", "\\XeTeX", "\\setCJKmainfont", "\\setCJKsansfont")


def _needs_xetex(project: Path, main_tex: str) -> bool:
    """启发式判断论文是否需要 XeLaTeX/LuaLaTeX（ctex+xeCJK 等场景）。"""
    candidates: list[Path] = [project / main_tex]
    for suffix in (".cls", ".sty"):
        candidates.extend(sorted(project.glob(f"*{suffix}")))
    for path in candidates:
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")[:100_000]
        except OSError:
            continue
        if any(marker in text for marker in _XETEX_MARKERS):
            return True
    return False


def _compile_pdf(project: Path, main_tex: str) -> tuple[bool, str, str]:
    """返回 (ok, log, tool)。

    引擎选择：
    - 项目里有 latexmkrc/.latexmkrc → 尊重其配置（不传 -pdf 覆盖）；
    - 检测到 xeCJK/fontspec 等 → 使用 -xelatex；
    - 否则默认 -pdf。
    """
    needs_xetex = _needs_xetex(project, main_tex)
    has_latexmkrc = (project / "latexmkrc").exists() or (project / ".latexmkrc").exists()

    if shutil.which("latexmk"):
        args = ["latexmk", "-interaction=nonstopmode", "-halt-on-error",
                "-file-line-error", "-quiet"]
        tool = "latexmk"
        if has_latexmkrc:
            tool += "+latexmkrc"
        elif needs_xetex:
            args.append("-xelatex")
            tool += "-xelatex"
        else:
            args.append("-pdf")
            tool += "-pdf"
        args.append(main_tex)
        ok, log = _run(args, project)
        return ok, log, tool

    if needs_xetex and shutil.which("xelatex"):
        ok1, log1 = _run(
            ["xelatex", "-interaction=nonstopmode", "-halt-on-error",
             "-file-line-error", main_tex],
            project,
        )
        ok2, log2 = _run(
            ["xelatex", "-interaction=nonstopmode", "-halt-on-error", main_tex],
            project,
        ) if ok1 else (False, "")
        return ok1 and ok2, log1 + "\n" + log2, "xelatex"

    if shutil.which("pdflatex"):
        ok1, log1 = _run(
            ["pdflatex", "-interaction=nonstopmode", "-halt-on-error",
             "-file-line-error", main_tex],
            project,
        )
        # 第二遍解决交叉引用
        ok2, log2 = _run(
            ["pdflatex", "-interaction=nonstopmode", "-halt-on-error", main_tex],
            project,
        ) if ok1 else (False, "")
        return ok1 and ok2, log1 + "\n" + log2, "pdflatex"
    if shutil.which("tectonic"):
        ok, log = _run(["tectonic", "-X", "compile", main_tex], project)
        return ok, log, "tectonic"
    return False, "未找到 LaTeX 编译器（latexmk / xelatex / pdflatex / tectonic），请安装 TeX Live 或 tectonic。", "none"


def _build_html(project: Path, main_tex: str) -> tuple[str, str]:
    """生成原始 HTML，返回 (html, 使用的方法)。"""
    raw = _dot(project) / "preview.raw.html"

    # 1) pandoc：效果最好，保留数学公式（MathML，无需联网加载 JS）
    if shutil.which("pandoc"):
        cmd = ["pandoc", main_tex, "-f", "latex", "-t", "html5",
               "--standalone", "--mathml", "--metadata", "lang=zh-CN",
               "-o", str(raw)]
        bibs = sorted(p for p in project.rglob("*.bib") if ".paperlab" not in p.parts)
        if bibs:
            cmd += ["--citeproc", "--bibliography", bibs[0].name]
        ok, log = _run(cmd, project)
        if ok and raw.exists() and raw.stat().st_size > 0:
            return raw.read_text(encoding="utf-8", errors="replace"), "pandoc"

    # 2) make4ht（TeX Live 自带）
    if shutil.which("make4ht"):
        ok, log = _run(["make4ht", "-u", "-m", "draft", main_tex], project)
        if ok:
            for cand in ("main.html", "main.xhtml", "main.htm"):
                p = project / cand
                if p.exists():
                    return p.read_text(encoding="utf-8", errors="replace"), "make4ht"

    # 3) htlatex（老版本 TeX Live）
    if shutil.which("htlatex"):
        ok, log = _run(["htlatex", main_tex, "html,mathml,charset=utf-8"], project)
        if ok:
            for cand in ("main.html", "main.xhtml", "main.htm"):
                p = project / cand
                if p.exists():
                    return p.read_text(encoding="utf-8", errors="replace"), "htlatex"

    # 4) pdftotext：从已编译的 PDF 抽取纯文本
    pdf = project / Path(main_tex).with_suffix(".pdf")
    if pdf.exists() and shutil.which("pdftotext"):
        ok, text = _run(["pdftotext", "-layout", pdf.name, "-"], project)
        if ok:
            return f"<pre>{html.escape(text)}</pre>", "pdftotext"

    # 4.5) pypdf：没有 pdftotext 时按页抽取文本（保底可批注预览）
    if pdf.exists():
        try:
            from pypdf import PdfReader
        except ImportError:
            pass
        else:
            parts = ['<div class="pdf-fallback">']
            reader = PdfReader(str(pdf))
            for number, page in enumerate(reader.pages, start=1):
                text = (page.extract_text() or "").strip()
                if not text:
                    continue
                parts.append(
                    f'<section class="pdf-page"><h2>第 {number} 页</h2>'
                    f"<pre>{html.escape(text)}</pre></section>"
                )
            parts.append("</div>")
            if len(parts) > 2:
                return "\n".join(parts), "pypdf"

    # 5) 兜底：直接展示 tex 源码
    tex = project / main_tex
    if tex.exists():
        return f"<pre>{html.escape(tex.read_text(encoding='utf-8', errors='replace'))}</pre>", "source"
    return "<pre>（无可预览内容）</pre>", "empty"


def _normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def inject_pids(project: Path) -> list[dict[str, str]]:
    """给块级元素注入 data-pid，返回段落表 [{pid, text}]。"""
    raw = _dot(project) / "preview.raw.html"
    if not raw.exists():
        return []
    soup = BeautifulSoup(raw.read_text(encoding="utf-8", errors="replace"), "html.parser")
    paragraphs: list[dict[str, str]] = []
    counter = 0
    for tag in soup.find_all(True):
        name = getattr(tag, "name", None)
        if name not in BLOCK_TAGS:
            continue
        text = _normalize(tag.get_text(" ", strip=True))
        if not text:
            continue
        counter += 1
        pid = f"p{counter}"
        tag["data-pid"] = pid
        classes = set(tag.get("class", []))
        classes.add("pl-block")
        tag["class"] = sorted(classes)
        paragraphs.append({"pid": pid, "text": text[:500]})

    if soup.head:
        style_tag = BeautifulSoup(_PREVIEW_STYLE, "html.parser").style
        if style_tag:
            soup.head.append(style_tag)
    else:
        html_tag = soup.find("html")
        if html_tag:
            html_tag.insert(0, BeautifulSoup(_PREVIEW_STYLE, "html.parser"))
        else:
            soup.insert(0, BeautifulSoup(_PREVIEW_STYLE, "html.parser"))

    _dot(project)
    (project / ".paperlab" / "preview.html").write_text(str(soup), encoding="utf-8")
    (project / ".paperlab" / "paragraphs.json").write_text(
        json.dumps(paragraphs, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return paragraphs


def compile_project(pid: str) -> dict[str, Any]:
    project = ps.resolve_project(pid)
    meta = ps.load_meta(project)
    main_tex = ps._detect_main_tex(project, meta)
    meta["mainTex"] = main_tex

    pdf_ok, pdf_log, pdf_tool = _compile_pdf(project, main_tex)
    html_text, html_tool = _build_html(project, main_tex)
    _dot(project)
    raw = _dot(project) / "preview.raw.html"
    raw.write_text(html_text, encoding="utf-8")
    paragraphs = inject_pids(project)
    ps.reanchor_annotations(project, paragraphs)

    meta["lastCompiled"] = ps.now()
    meta["compileOk"] = pdf_ok
    meta["compileMethod"] = f"{pdf_tool}+{html_tool}"
    ps.save_meta(project, meta)
    ps.snapshot(project, f"compile: {pdf_tool}+{html_tool}")

    return {
        "ok": pdf_ok,
        "pdfTool": pdf_tool,
        "htmlTool": html_tool,
        "paragraphCount": len(paragraphs),
        "log": _log_digest(f"[PDF/{pdf_tool}]\n{pdf_log}\n\n[HTML/{html_tool}]"),
    }


def preview_html(pid: str) -> str:
    project = ps.resolve_project(pid)
    path = project / ".paperlab" / "preview.html"
    if not path.exists():
        raise ps.ConflictError("尚未编译，请先点击「编译预览」")
    return path.read_text(encoding="utf-8", errors="replace")


def preview_paragraphs(pid: str) -> list[dict[str, str]]:
    project = ps.resolve_project(pid)
    path = project / ".paperlab" / "paragraphs.json"
    if not path.exists():
        return []
    return json.loads(path.read_text(encoding="utf-8"))
