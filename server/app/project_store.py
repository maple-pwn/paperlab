"""项目存储：projects 目录、模板复制、源文件读写、git 版本管理。"""
from __future__ import annotations

import io
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .config import META_FILE, PROJECTS_DIR, TEMPLATE_DIR

ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
ALLOWED_SOURCE_SUFFIX = {
    ".tex", ".bib", ".sty", ".cls", ".bst", ".bbl", ".ltx", ".md", ".txt",
}
# 项目工作区文件（不属于"论文源文件"，不展示给 AI）
META_FILES = {META_FILE, "annotations.json"}
# 导出时排除的 LaTeX 中间产物
EXPORT_EXCLUDE_SUFFIX = {
    ".aux", ".log", ".out", ".toc", ".fdb_latexmk", ".fls", ".synctex.gz",
    ".dvi", ".xdv", ".blg", ".bcf", ".run.xml", ".synctex(busy)", ".synctex",
}


class NotFoundError(Exception):
    """项目或文件不存在。"""


class ConflictError(Exception):
    """操作冲突（例如非法的文件路径）。"""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def now() -> str:
    return _now()


def _git(project: Path, *args: str, check: bool = True) -> subprocess.CompletedProcess[str]:
    # 显式 utf-8：Windows 上 text=True 走的是本地编码（简体中文是 cp936），
    # 而 git 输出是 UTF-8 —— 提交信息里只要有中文，解码线程就会抛
    # UnicodeDecodeError，stdout 变成 None，调用方随后 AttributeError。
    # errors="replace" 兜住工具输出的个别非 UTF-8 字节，不让它崩掉整次请求。
    proc = subprocess.run(
        ["git", "-C", str(project), *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=60,
    )
    if check and proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or proc.stdout.strip() or f"git {args[0]} 失败")
    return proc


def ensure_projects_dir() -> None:
    PROJECTS_DIR.mkdir(parents=True, exist_ok=True)


def resolve_project(pid: str) -> Path:
    if not ID_RE.match(pid):
        raise ConflictError("非法项目 id")
    project = (PROJECTS_DIR / pid).resolve()
    if PROJECTS_DIR.resolve() not in project.parents or not project.is_dir():
        raise NotFoundError(f"项目 {pid} 不存在")
    return project


def load_meta(project: Path) -> dict[str, Any]:
    meta_path = project / META_FILE
    if meta_path.exists():
        try:
            return json.loads(meta_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            pass
    return {}


def save_meta(project: Path, meta: dict[str, Any]) -> None:
    (project / META_FILE).write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def _dot_dir(project: Path) -> Path:
    d = project / ".paperlab"
    d.mkdir(exist_ok=True)
    return d


def git_init(project: Path) -> None:
    if not (project / ".git").exists():
        _git(project, "init", "-b", "main", "-q")
    # 本地身份，避免依赖全局 git config
    _git(project, "config", "user.name", "PaperLab")
    _git(project, "config", "user.email", "paperlab@local")


def snapshot(project: Path, message: str) -> str | None:
    """提交当前所有改动；没有改动返回 None。"""
    git_init(project)
    _git(project, "add", "-A")
    status = _git(project, "status", "--porcelain")
    if not status.stdout.strip():
        return None
    _git(project, "commit", "-q", "-m", message)
    return _git(project, "rev-parse", "HEAD").stdout.strip()


def git_log(project: Path, limit: int = 30) -> list[dict[str, str]]:
    git_init(project)
    proc = _git(
        project,
        "log",
        f"-{limit}",
        "--pretty=format:%H%x1f%h%x1f%ad%x1f%s",
        "--date=iso-strict",
        check=False,
    )
    if proc.returncode != 0:
        return []
    rows: list[dict[str, str]] = []
    for line in proc.stdout.splitlines():
        parts = line.split("\x1f")
        if len(parts) == 4:
            rows.append({"id": parts[0], "shortId": parts[1], "date": parts[2], "subject": parts[3]})
    return rows


def git_diff(project: Path, base: str, head: str | None = None) -> str:
    git_init(project)
    args = ["diff", "--no-color", base]
    if head:
        args.append(head)
    proc = _git(project, *args, check=False)
    return proc.stdout


def git_show(project: Path, rev: str) -> str:
    """展示某个提交的完整 diff（对 root commit 也适用）。"""
    git_init(project)
    proc = _git(project, "show", "--no-color", "--format=fuller", rev, check=False)
    return proc.stdout


def git_revert(project: Path, rev: str) -> str:
    """回滚某个提交（git revert，生成一条反向提交，历史不丢失）。"""
    git_init(project)
    proc = _git(project, "revert", "--no-edit", rev, check=False)
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "未知错误").strip()
        raise ConflictError(f"回滚失败（可能存在冲突，请查看项目目录的 git 状态）：{detail[-400:]}")
    return _git(project, "rev-parse", "HEAD").stdout.strip()


def _detect_main_tex(project: Path, meta: dict[str, Any]) -> str:
    candidate = meta.get("mainTex")
    if candidate and (project / candidate).is_file():
        return candidate
    for p in sorted(project.rglob("*.tex")):
        rel = p.relative_to(project).as_posix()
        if ".paperlab" in rel:
            continue
        try:
            text = p.read_text(encoding="utf-8", errors="ignore")[:20000]
        except OSError:
            continue
        if "\\documentclass" in text:
            return rel
    texes = [
        p.relative_to(project).as_posix()
        for p in sorted(project.rglob("*.tex"))
        if ".paperlab" not in str(p)
    ]
    return texes[0] if texes else "main.tex"


def source_files(project: Path) -> list[str]:
    out = []
    for p in sorted(project.rglob("*")):
        if p.is_dir() or ".paperlab" in p.parts or ".git" in p.parts:
            continue
        rel = p.relative_to(project).as_posix()
        if p.suffix.lower() in ALLOWED_SOURCE_SUFFIX or rel in META_FILES:
            out.append(rel)
    return out


def project_info(pid: str) -> dict[str, Any]:
    project = resolve_project(pid)
    meta = load_meta(project)
    main_tex = _detect_main_tex(project, meta)
    if meta.get("mainTex") != main_tex:
        meta["mainTex"] = main_tex
        save_meta(project, meta)
    dot = project / ".paperlab"
    return {
        "id": pid,
        "name": meta.get("name", pid),
        "dir": str(project),
        "createdAt": meta.get("createdAt", ""),
        "mainTex": main_tex,
        "files": source_files(project),
        "lastCompiled": meta.get("lastCompiled"),
        "compileOk": bool(meta.get("compileOk", False)),
        "compileMethod": meta.get("compileMethod"),
        "revisionCount": len(git_log(project, limit=100)),
        "revisionRunning": (dot / "revision-request.json").exists()
        and not (dot / "revision-result.json").exists(),
        "annotations": len(load_annotations(project)),
        "aiPreset": meta.get("aiPreset"),
    }


def list_projects() -> list[dict[str, Any]]:
    ensure_projects_dir()
    items: list[dict[str, Any]] = []
    for d in sorted(PROJECTS_DIR.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        if d.is_dir() and ID_RE.match(d.name):
            try:
                items.append(project_info(d.name))
            except (NotFoundError, ConflictError):
                continue
    return items


_DEFAULT_TEX = r"""\documentclass[11pt]{article}
\usepackage[utf8]{inputenc}
\usepackage{amsmath,amssymb}
\usepackage[a4paper,margin=2.5cm]{geometry}
\usepackage{hyperref}

\title{示例论文：迭代修改工作流}
\author{PaperLab}
\date{\today}

\begin{document}
\maketitle

\begin{abstract}
这是 PaperLab 生成的示例论文。请在左侧预览区点击任意段落进行批注，然后点击“AI 修改”，让 DeepSeek Harness 根据批注改写本文。
\end{abstract}

\section{引言}
近年来，大语言模型辅助学术写作受到广泛关注。现有工具通常只能润色单段文字，难以把审稿意见、版本管理与迭代修改组织成一个完整的工作流。

\section{方法}
我们提出一个轻量级迭代修改闭环：LaTeX 源文件被编译为可交互的 HTML 预览；作者在预览上做段落级批注；AI 智能体读取批注并修改源文件；每次修改以 git 提交的形式保存，作者可以随时审阅 diff 并回退。

\section{实验}
初步实验表明，该工作流显著减少了在编辑、编译、反馈三个环节之间切换的时间开销。

\section{结论}
本文实现并验证了一个基于 DeepSeek Harness 的论文迭代修改原型系统。

\end{document}
"""


def create_project(name: str | None = None) -> dict[str, Any]:
    ensure_projects_dir()
    pid = uuid.uuid4().hex[:12]
    project = PROJECTS_DIR / pid
    if TEMPLATE_DIR.is_dir():
        shutil.copytree(TEMPLATE_DIR, project)
    else:
        project.mkdir(parents=True)
        (project / "main.tex").write_text(_DEFAULT_TEX, encoding="utf-8")
    meta = {
        "id": pid,
        "name": name or f"论文 {pid[:6]}",
        "createdAt": _now(),
        "mainTex": _detect_main_tex(project, {}),
        "lastCompiled": None,
        "compileOk": False,
    }
    save_meta(project, meta)
    _dot_dir(project)
    git_init(project)
    snapshot(project, "init: 初始论文")
    return project_info(pid)


def _clear_readonly_and_retry(function: Any, path: str, excinfo: Any) -> None:
    """rmtree 失败时清掉只读位再删一次。

    Windows 上 git 会把 .git 里的对象文件标成只读，`shutil.rmtree` 默认直接抛
    PermissionError；去掉只读位重试即可。3.12 的 `onexc` 与更早的 `onerror`
    回调签名一致（第三参数一个是异常对象、一个是 exc_info），这里都不使用。
    """
    del excinfo
    os.chmod(path, stat.S_IWRITE)
    function(path)


def delete_project(pid: str) -> dict[str, Any]:
    """删除一个论文项目：源文件、批注与全部 git 历史一并删除，不可恢复。

    修订进行中拒绝删除 —— 此时 dsh agent 可能正在写这个目录（以
    revision-request/result 文件为准，与项目列表里的 running 判断同一套依据）。
    """
    project = resolve_project(pid)
    dot = project / ".paperlab"
    if (dot / "revision-request.json").exists() and not (dot / "revision-result.json").exists():
        raise ConflictError("该项目正在执行 AI 修订，请等修订结束后再删除")
    name = str(load_meta(project).get("name") or pid)
    try:
        if sys.version_info >= (3, 12):
            shutil.rmtree(project, onexc=_clear_readonly_and_retry)
        else:
            shutil.rmtree(project, onerror=_clear_readonly_and_retry)
    except OSError as exc:
        raise ConflictError(f"删除失败：{exc}（文件可能仍被占用，稍后重试）") from exc
    return {"id": pid, "name": name, "dir": str(project), "deleted": True}


def read_source_file(pid: str, relpath: str) -> str:
    project = resolve_project(pid)
    rel = Path(relpath)
    if rel.is_absolute() or ".." in rel.parts:
        raise ConflictError("非法文件路径")
    target = (project / rel).resolve()
    if project not in target.parents or not target.is_file():
        raise NotFoundError(f"文件 {relpath} 不存在")
    return target.read_text(encoding="utf-8", errors="replace")


def write_source_file(pid: str, relpath: str, content: str) -> dict[str, Any]:
    project = resolve_project(pid)
    rel = Path(relpath)
    if rel.is_absolute() or ".." in rel.parts or not rel.suffix.lower() in ALLOWED_SOURCE_SUFFIX:
        raise ConflictError("非法文件路径或类型")
    target = (project / rel).resolve()
    if project not in target.parents:
        raise ConflictError("非法文件路径")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    return {"path": relpath, "bytes": len(content.encode("utf-8"))}


def save_ai_preset(pid: str, preset: str | None) -> dict[str, Any]:
    """保存该项目的 dsh agent preset（编排模式），None 表示用 dsh 默认。"""
    project = resolve_project(pid)
    meta = load_meta(project)
    meta["aiPreset"] = preset or None
    save_meta(project, meta)
    return project_info(pid)


def upload_archive(pid: str, data: bytes, filename: str) -> dict[str, Any]:
    """解压 zip / tar.gz 到项目目录（覆盖同名文件）。"""
    project = resolve_project(pid)
    name = (filename or "upload.zip").lower()
    members: list[tuple[str, bytes]] = []
    try:
        if name.endswith(".zip"):
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                for info in zf.infolist():
                    if info.is_dir():
                        continue
                    if ".." in Path(info.filename).parts or Path(info.filename).is_absolute():
                        raise ConflictError("压缩包包含非法路径")
                    members.append((info.filename, zf.read(info)))
        elif name.endswith((".tar.gz", ".tgz")):
            with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tf:
                for info in tf.getmembers():
                    if not info.isfile():
                        continue
                    if ".." in Path(info.name).parts or Path(info.name).is_absolute():
                        raise ConflictError("压缩包包含非法路径")
                    f = tf.extractfile(info)
                    if f is not None:
                        members.append((info.name, f.read()))
        else:
            raise ConflictError("仅支持 .zip / .tar.gz / .tgz")
    except (zipfile.BadZipFile, tarfile.TarError) as exc:
        raise ConflictError(f"无法解压：{exc}") from exc

    if not members or sum(len(m[1]) for m in members) > 50 * 1024 * 1024:
        raise ConflictError("压缩包为空或超过 50MB")

    count = 0
    for relpath, content in members:
        if not relpath or relpath.startswith(".git"):
            continue
        target = (project / relpath).resolve()
        if project not in target.parents:
            raise ConflictError("压缩包包含越界路径")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
        count += 1

    meta = load_meta(project)
    main_tex = _detect_main_tex(project, meta)
    meta["mainTex"] = main_tex
    save_meta(project, meta)
    snapshot(project, f"import: 导入 {filename}")
    return project_info(pid)


def build_export_zip(
    pid: str,
    sources: bool = True,
    pdf: bool = True,
    history: bool = False,
) -> tuple[bytes, str]:
    """导出项目为 zip：源文件 / 编译 PDF / git 历史可按需选择。

    返回 (zip 字节, 建议文件名)。
    """
    project = resolve_project(pid)
    meta = load_meta(project)
    name = meta.get("name", pid)
    safe_name = re.sub(r"[^\w\u4e00-\u9fff.-]+", "_", name).strip("_") or pid

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for p in sorted(project.rglob("*")):
            if p.is_dir():
                continue
            rel = p.relative_to(project).as_posix()
            first = rel.split("/", 1)[0]
            if first == ".paperlab":
                continue
            if first == ".git":
                if history:
                    zf.write(p, arcname=rel)
                continue
            if p.suffix.lower() in EXPORT_EXCLUDE_SUFFIX:
                continue
            if p.suffix.lower() == ".pdf":
                if pdf:
                    zf.write(p, arcname=rel)
                continue
            if sources and (
                p.suffix.lower() in ALLOWED_SOURCE_SUFFIX
                or rel in META_FILES
                or p.name in {"README.md", "latexmkrc", ".latexmkrc"}
            ):
                zf.write(p, arcname=rel)

        # 导出说明
        commits = git_log(project, limit=100)
        head = commits[0]["id"] if commits else "（无提交）"
        info = (
            f"PaperLab 导出\n"
            f"项目：{name}（{pid}）\n"
            f"导出时间：{_now()}\n"
            f"git HEAD：{head}\n"
            f"提交数：{len(commits)}\n"
            f"批注数：{len(load_annotations(project))}\n"
            f"选项：sources={sources}, pdf={pdf}, history={history}\n"
        )
        zf.writestr("EXPORT_INFO.txt", info)

    return buf.getvalue(), f"{safe_name}.zip"


# ---- 批注（annotations.json，轻量单文件存储） ----

def _ann_path(project: Path) -> Path:
    return project / "annotations.json"


def load_annotations(project: Path) -> list[dict[str, Any]]:
    path = _ann_path(project)
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (json.JSONDecodeError, OSError):
        return []


def save_annotations(project: Path, anns: list[dict[str, Any]]) -> None:
    _ann_path(project).write_text(
        json.dumps(anns, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def open_annotations(project: Path) -> list[dict[str, Any]]:
    return [a for a in load_annotations(project) if a.get("status") == "open"]


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def reanchor_annotations(project: Path, paragraphs: list[dict[str, Any]]) -> None:
    """重编译后段落 pid 会重新编号，按文本相似度把批注重新锚定到新 pid。"""
    from difflib import SequenceMatcher

    anns = load_annotations(project)
    if not anns:
        return
    by_pid = {p["pid"]: _norm(p.get("text", "")) for p in paragraphs}
    changed = False
    for ann in anns:
        old_pid = ann.get("pid")
        if old_pid in by_pid:
            continue
        excerpt = _norm(ann.get("excerpt", ""))
        best_pid, best_score = None, 0.0
        for pid, text in by_pid.items():
            score = SequenceMatcher(None, excerpt[:200], text[:200]).ratio()
            if score > best_score:
                best_pid, best_score = pid, score
        if best_pid and best_score >= 0.55:
            ann["pid"] = best_pid
            ann["reanchored"] = True
            changed = True
    if changed:
        save_annotations(project, anns)


# ---- 修订请求 / 结果（与 dsh 插件通过文件系统交换） ----

def write_revision_request(project: Path, instruction: str, plugin_url: str) -> None:
    dot = _dot_dir(project)
    (dot / "revision-request.json").write_text(
        json.dumps(
            {
                "projectDir": str(project),
                "instruction": instruction,
                "pluginUrl": plugin_url,
                "requestedAt": _now(),
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    # 结果文件如果残留，先清掉，避免把上一轮结果误报为本轮
    result = dot / "revision-result.json"
    if result.exists():
        result.unlink()


def read_revision_request(project: Path) -> dict[str, Any] | None:
    path = project / ".paperlab" / "revision-request.json"
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None


def read_revision_result(project: Path) -> dict[str, Any] | None:
    path = project / ".paperlab" / "revision-result.json"
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None
