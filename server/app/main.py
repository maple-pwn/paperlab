"""PaperLab FastAPI 应用。

职责：
- 项目 CRUD 与源文件读写
- 触发 LaTeX 编译、提供 HTML 预览
- 批注增删改查
- 通过 dsh-paperlab 插件触发 AI 修订，并展示 git diff
"""
from __future__ import annotations

import uuid
from pathlib import Path
from typing import Any
from urllib.parse import quote

from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import compile_service, dsh_client, project_store as ps
from .config import CORS_ORIGINS

app = FastAPI(title="PaperLab", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- 请求模型 ----------

class CreateProjectRequest(BaseModel):
    name: str | None = None


class SaveFileRequest(BaseModel):
    content: str


class AnnotationCreate(BaseModel):
    # pid 兼容旧的 HTML 段落锚点；PDF 批注用 page+rect
    pid: str = ""
    excerpt: str = ""
    comment: str = Field(min_length=1, max_length=4000)
    kind: str = "suggestion"  # suggestion | issue | question
    page: int | None = None
    rect: list[float] | None = None  # [left, top, width, height]，相对页面尺寸 0~1


class AnnotationPatch(BaseModel):
    pid: str | None = None
    excerpt: str | None = None
    comment: str | None = Field(default=None, max_length=4000)
    kind: str | None = None
    status: str | None = None  # open | resolved
    page: int | None = None
    rect: list[float] | None = None


class RevisionRequest(BaseModel):
    instruction: str = Field(default="", max_length=8000)


class ModelSettingsSave(BaseModel):
    provider: str | None = None
    model: str | None = None
    reasoningEffort: str | None = None


class ProjectSettingsSave(BaseModel):
    preset: str | None = None


# ---------- 健康检查 ----------

@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "pluginReachable": dsh_client.plugin_health(),
        "pluginUrl": dsh_client.PLUGIN_URL,
    }


# ---------- dsh 模型 / 编排设置（经插件代理读写 dsh 设置） ----------

@app.get("/api/settings/model")
def model_settings() -> dict[str, Any]:
    try:
        return dsh_client.get_model_settings()
    except dsh_client.PluginUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/settings/model")
def save_model_settings(req: ModelSettingsSave) -> dict[str, Any]:
    payload = req.model_dump(exclude_unset=True)
    try:
        return dsh_client.save_model_settings(payload)
    except dsh_client.PluginUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/settings/models")
def list_models(provider: str) -> dict[str, Any]:
    try:
        return dsh_client.list_models(provider)
    except dsh_client.PluginUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/settings/efforts")
def list_efforts(provider: str, model: str) -> dict[str, Any]:
    try:
        return dsh_client.list_efforts(provider, model)
    except dsh_client.PluginUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/settings/presets")
def list_presets() -> dict[str, Any]:
    try:
        return dsh_client.list_presets()
    except dsh_client.PluginUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/projects/{pid}/settings")
def save_project_settings(pid: str, req: ProjectSettingsSave) -> dict[str, Any]:
    return ps.save_ai_preset(pid, req.preset)


# ---------- 项目 ----------

@app.get("/api/projects")
def list_projects() -> list[dict[str, Any]]:
    return ps.list_projects()


@app.post("/api/projects", status_code=201)
def create_project(req: CreateProjectRequest) -> dict[str, Any]:
    return ps.create_project(req.name)


@app.get("/api/projects/{pid}")
def get_project(pid: str) -> dict[str, Any]:
    try:
        return ps.project_info(pid)
    except ps.NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.delete("/api/projects/{pid}")
def delete_project(pid: str) -> dict[str, Any]:
    """删除项目：源文件、批注与全部 git 历史一并删除，不可恢复。"""
    try:
        return ps.delete_project(pid)
    except ps.NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ps.ConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@app.get("/api/projects/{pid}/files/{relpath:path}")
def read_file(pid: str, relpath: str) -> dict[str, Any]:
    return {"path": relpath, "content": ps.read_source_file(pid, relpath)}


@app.put("/api/projects/{pid}/files/{relpath:path}")
def write_file(pid: str, relpath: str, req: SaveFileRequest) -> dict[str, Any]:
    project = ps.resolve_project(pid)
    result = ps.write_source_file(pid, relpath, req.content)
    ps.snapshot(project, f"edit: {relpath}")
    return result


@app.post("/api/projects/{pid}/upload")
async def upload_archive(pid: str, file: UploadFile) -> dict[str, Any]:
    data = await file.read()
    return ps.upload_archive(pid, data, file.filename or "upload.zip")


# ---------- 编译与预览 ----------

@app.post("/api/projects/{pid}/compile")
def compile_project(pid: str) -> dict[str, Any]:
    try:
        return compile_service.compile_project(pid)
    except ps.NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/projects/{pid}/preview", response_class=PlainTextResponse)
def preview(pid: str) -> PlainTextResponse:
    try:
        return PlainTextResponse(compile_service.preview_html(pid), media_type="text/html")
    except ps.NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ps.ConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@app.get("/api/projects/{pid}/pdf")
def project_pdf(pid: str) -> FileResponse:
    """返回编译好的 PDF（Overleaf 式预览用）。"""
    project = ps.resolve_project(pid)
    meta = ps.load_meta(project)
    main_tex = meta.get("mainTex") or "main.tex"
    pdf = project / Path(main_tex).with_suffix(".pdf")
    if not pdf.exists():
        raise HTTPException(status_code=409, detail="尚未编译出 PDF，请先点击「编译」")
    return FileResponse(
        pdf,
        media_type="application/pdf",
        filename=f"{pid}.pdf",
        headers={"Cache-Control": "no-store"},
    )


@app.get("/api/projects/{pid}/pdf/text")
def project_pdf_text(pid: str) -> dict[str, Any]:
    """返回 PDF 的字符级文本层（页面坐标 + 文本），供前端精确选中批注。"""
    try:
        return compile_service.pdf_text_layer(pid)
    except ps.ConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@app.get("/api/projects/{pid}/export")
def export_project(
    pid: str,
    sources: bool = True,
    pdf: bool = True,
    history: bool = False,
) -> StreamingResponse:
    """导出项目 zip：论文源文件 / 编译 PDF / git 历史。"""
    data, filename = ps.build_export_zip(pid, sources=sources, pdf=pdf, history=history)
    return StreamingResponse(
        iter([data]),
        media_type="application/zip",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}",
        },
    )


@app.get("/api/projects/{pid}/paragraphs")
def paragraphs(pid: str) -> list[dict[str, str]]:
    return compile_service.preview_paragraphs(pid)


# ---------- 批注 ----------

@app.get("/api/projects/{pid}/annotations")
def list_annotations(pid: str) -> list[dict[str, Any]]:
    project = ps.resolve_project(pid)
    return ps.load_annotations(project)


@app.post("/api/projects/{pid}/annotations", status_code=201)
def create_annotation(pid: str, req: AnnotationCreate) -> dict[str, Any]:
    project = ps.resolve_project(pid)
    anns = ps.load_annotations(project)
    ann = {
        "id": uuid.uuid4().hex[:10],
        "pid": req.pid,
        "excerpt": req.excerpt,
        "comment": req.comment,
        "kind": req.kind,
        "status": "open",
        "createdAt": ps.now(),
        "resolvedIn": None,
    }
    if req.page is not None:
        ann["page"] = req.page
        ann["rect"] = req.rect or [0.0, 0.0, 0.0, 0.0]
    anns.append(ann)
    ps.save_annotations(project, anns)
    return ann


@app.patch("/api/projects/{pid}/annotations/{aid}")
def update_annotation(pid: str, aid: str, req: AnnotationPatch) -> dict[str, Any]:
    project = ps.resolve_project(pid)
    anns = ps.load_annotations(project)
    for ann in anns:
        if ann.get("id") == aid:
            patch = req.model_dump(exclude_unset=True)
            if patch.get("status") == "resolved" and ann.get("status") != "resolved":
                ann["resolvedAt"] = ps.now()
            ann.update({k: v for k, v in patch.items() if v is not None})
            ann["updatedAt"] = ps.now()
            ps.save_annotations(project, anns)
            return ann
    raise HTTPException(status_code=404, detail="批注不存在")


@app.delete("/api/projects/{pid}/annotations/{aid}", status_code=204)
def delete_annotation(pid: str, aid: str) -> None:
    project = ps.resolve_project(pid)
    anns = ps.load_annotations(project)
    kept = [a for a in anns if a.get("id") != aid]
    if len(kept) == len(anns):
        raise HTTPException(status_code=404, detail="批注不存在")
    ps.save_annotations(project, kept)


# ---------- 修订 ----------

@app.get("/api/projects/{pid}/revisions")
def list_revisions(pid: str) -> dict[str, Any]:
    project = ps.resolve_project(pid)
    result = ps.read_revision_result(project)
    request = ps.read_revision_request(project)
    return {
        "commits": ps.git_log(project),
        "pending": request if (request and not result) else None,
        "latestResult": result,
    }


@app.post("/api/projects/{pid}/revisions", status_code=202)
def start_revision(pid: str, req: RevisionRequest) -> dict[str, Any]:
    project = ps.resolve_project(pid)
    existing = ps.read_revision_result(project)
    if ps.read_revision_request(project) and not existing:
        raise HTTPException(status_code=409, detail="已有一轮修订正在进行")

    checkpoint = ps.snapshot(project, "checkpoint: 修订前快照")
    ps.write_revision_request(project, req.instruction, dsh_client.PLUGIN_URL)
    preset = ps.load_meta(project).get("aiPreset")

    ok, message = dsh_client.trigger_revision(str(project), req.instruction, preset)
    if not ok:
        # 回滚请求标记，避免前端一直显示 running
        req_file = project / ".paperlab" / "revision-request.json"
        if req_file.exists():
            req_file.unlink()
        raise HTTPException(status_code=503, detail=message)

    return {
        "accepted": True,
        "message": message,
        "checkpoint": checkpoint,
    }


@app.get("/api/projects/{pid}/revisions/latest")
def latest_revision(pid: str) -> dict[str, Any]:
    project = ps.resolve_project(pid)
    result = ps.read_revision_result(project)
    request = ps.read_revision_request(project)
    if result:
        diff = ""
        base, head = result.get("baseCommit"), result.get("headCommit")
        if base and head:
            diff = ps.git_diff(project, base, head)
        elif head:
            diff = ps.git_show(project, head)
        return {"status": "done", "request": request, "result": result, "diff": diff}
    if request:
        return {"status": "running", "request": request, "result": None, "diff": ""}
    return {"status": "idle", "request": None, "result": None, "diff": ""}


@app.get("/api/projects/{pid}/revisions/trace")
def revision_trace(pid: str, after: int = 0) -> dict[str, Any]:
    """dsh agent 的实时执行轨迹（思考、输出、工具调用），增量拉取。"""
    project = ps.resolve_project(pid)
    path = project / ".paperlab" / "revision-trace.jsonl"
    result = ps.read_revision_result(project)
    request = ps.read_revision_request(project)
    done = result is not None or request is None
    if not path.exists():
        return {"lines": [], "after": after, "done": done}
    lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    return {"lines": lines[after:], "after": len(lines), "done": done}


@app.get("/api/projects/{pid}/revisions/{rev}")
def revision_detail(pid: str, rev: str) -> dict[str, Any]:
    project = ps.resolve_project(pid)
    return {"commit": rev, "diff": ps.git_show(project, rev)}


@app.post("/api/projects/{pid}/revisions/{rev}/revert")
def revert_revision(pid: str, rev: str) -> dict[str, Any]:
    """回滚某个提交：git revert，保留全部历史。"""
    project = ps.resolve_project(pid)
    try:
        head = ps.git_revert(project, rev)
    except ps.ConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"ok": True, "head": head, "message": "已回滚该提交，生成新的反向提交"}


# ---------- 静态资源（构建后的 React 应用） ----------

_DIST = Path(__file__).resolve().parents[2] / "web" / "dist"
if _DIST.exists():
    app.mount("/", StaticFiles(directory=str(_DIST), html=True), name="web")
