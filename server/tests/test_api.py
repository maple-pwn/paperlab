"""PaperLab 后端 API 冒烟测试（无需真实 LaTeX 工具链）。"""
import io
import os
import tempfile
import zipfile

_TMP = tempfile.mkdtemp(prefix="paperlab-test-")
os.environ["PAPERLAB_HOME"] = _TMP
os.environ["PAPERLAB_DSH_URL"] = "http://127.0.0.1:39999"  # 插件不在线

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)


def test_create_and_list_projects():
    resp = client.post("/api/projects", json={"name": "测试论文"})
    assert resp.status_code == 201, resp.text
    info = resp.json()
    assert info["name"] == "测试论文"
    assert info["mainTex"] == "main.tex"

    listing = client.get("/api/projects").json()
    assert any(p["id"] == info["id"] for p in listing)
    return info["id"]


def test_file_read_write():
    pid = test_create_and_list_projects()
    content = client.get(f"/api/projects/{pid}/files/main.tex").json()["content"]
    assert "documentclass" in content
    resp = client.put(
        f"/api/projects/{pid}/files/main.tex",
        json={"content": content.replace("摘要", "摘要（已编辑）")},
    )
    assert resp.status_code == 200


def test_compile_fallback_without_latex():
    pid = test_create_and_list_projects()
    resp = client.post(f"/api/projects/{pid}/compile")
    assert resp.status_code == 200, resp.text
    result = resp.json()
    # 本机可能没有 LaTeX，但 HTML 兜底链必须产出可批注段落
    assert result["paragraphCount"] >= 1
    assert result["htmlTool"] in {"pandoc", "make4ht", "htlatex", "htxelatex", "pdftotext", "source"}

    preview = client.get(f"/api/projects/{pid}/preview")
    assert preview.status_code == 200
    assert "data-pid" in preview.text

    paragraphs = client.get(f"/api/projects/{pid}/paragraphs").json()
    assert len(paragraphs) == result["paragraphCount"]


def test_annotation_crud():
    pid = test_create_and_list_projects()
    client.post(f"/api/projects/{pid}/compile")
    paragraphs = client.get(f"/api/projects/{pid}/paragraphs").json()
    pid0 = paragraphs[0]["pid"]

    created = client.post(
        f"/api/projects/{pid}/annotations",
        json={
            "pid": pid0,
            "excerpt": paragraphs[0]["text"][:80],
            "comment": "请把这段写得更简洁。",
            "kind": "suggestion",
        },
    )
    assert created.status_code == 201
    aid = created.json()["id"]

    anns = client.get(f"/api/projects/{pid}/annotations").json()
    assert len(anns) == 1 and anns[0]["status"] == "open"

    patched = client.patch(
        f"/api/projects/{pid}/annotations/{aid}", json={"status": "resolved"}
    )
    assert patched.status_code == 200
    assert patched.json()["status"] == "resolved"

    deleted = client.delete(f"/api/projects/{pid}/annotations/{aid}")
    assert deleted.status_code == 204


def test_pdf_annotation_and_endpoint():
    from app import project_store as ps

    pid = test_create_and_list_projects()
    project = ps.resolve_project(pid)

    # 尚未编译时 PDF 端点应返回 409
    missing = client.get(f"/api/projects/{pid}/pdf")
    assert missing.status_code == 409

    # 伪造一个最小 PDF 文件，验证端点能正确返回
    pdf = project / "main.pdf"
    pdf.write_bytes(b"%PDF-1.4\n%%EOF\n")
    resp = client.get(f"/api/projects/{pid}/pdf")
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "application/pdf"

    # PDF 批注：page + rect 形式
    created = client.post(
        f"/api/projects/{pid}/annotations",
        json={
            "pid": "page-1",
            "page": 1,
            "rect": [0.1, 0.2, 0.3, 0.04],
            "excerpt": "被选中的论文文字",
            "comment": "请润色这一句",
            "kind": "suggestion",
        },
    )
    assert created.status_code == 201, created.text
    ann = created.json()
    assert ann["page"] == 1 and ann["rect"] == [0.1, 0.2, 0.3, 0.04]


def test_revision_flow_plugin_offline():
    pid = test_create_and_list_projects()
    resp = client.post(
        f"/api/projects/{pid}/revisions", json={"instruction": "润色引言"}
    )
    # 插件未启动时应返回 503 并给出指引，而不是假装成功
    assert resp.status_code == 503
    assert "dsh" in resp.json()["detail"]

    latest = client.get(f"/api/projects/{pid}/revisions/latest").json()
    assert latest["status"] == "idle"

    history = client.get(f"/api/projects/{pid}/revisions").json()
    assert len(history["commits"]) >= 1


def test_path_traversal_blocked():
    pid = test_create_and_list_projects()
    resp = client.get(f"/api/projects/{pid}/files/../../etc/passwd")
    assert resp.status_code in (400, 404, 409)


def test_upload_zip():
    pid = test_create_and_list_projects()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "sections/intro.tex",
            "\\section{Introduction}\nThis section was imported.\n",
        )
    resp = client.post(
        f"/api/projects/{pid}/upload",
        files={"file": ("paper.zip", buf.getvalue(), "application/zip")},
    )
    assert resp.status_code == 200, resp.text
    info = resp.json()
    assert "sections/intro.tex" in info["files"]
    content = client.get(f"/api/projects/{pid}/files/sections/intro.tex").json()
    assert "imported" in content["content"]


def test_xetex_engine_detection():
    from app import project_store as ps
    from app.compile_service import _needs_xetex

    pid = test_create_and_list_projects()
    project = ps.resolve_project(pid)
    main_tex = "main.tex"

    # 自带示例模板是中文文档（ctex + fontspec），必须走 XeLaTeX ——
    # 用 pdflatex 会在第一个汉字处报 "Unicode character … not set up"。
    assert _needs_xetex(project, main_tex) is True

    (project / main_tex).write_text(
        "\\documentclass{article}\n\\begin{document}hello\\end{document}\n",
        encoding="utf-8",
    )
    assert _needs_xetex(project, main_tex) is False

    # 期刊模板把 ctex/xeCJK 放在 .cls 里，也要能被识别
    (project / "journal.cls").write_text(
        "\\LoadClass{ctexart}\n\\RequirePackage{xeCJK}\n", encoding="utf-8"
    )
    assert _needs_xetex(project, main_tex) is True

    (project / "journal.cls").unlink()
    assert _needs_xetex(project, main_tex) is False


def test_delete_project():
    pid = test_create_and_list_projects()
    deleted = client.delete(f"/api/projects/{pid}")
    assert deleted.status_code == 200, deleted.text
    assert deleted.json() == {
        "id": pid,
        "name": "测试论文",
        "dir": deleted.json()["dir"],
        "deleted": True,
    }

    # 目录随之消失：单项目查询与再次删除都应当 404
    assert client.get(f"/api/projects/{pid}").status_code == 404
    assert client.delete(f"/api/projects/{pid}").status_code == 404
    assert not any(p["id"] == pid for p in client.get("/api/projects").json())
    # 非法 id（目录穿越）一律拒绝
    assert client.delete("/api/projects/bad%20id").status_code == 409


def test_project_ai_preset():
    pid = test_create_and_list_projects()
    saved = client.post(f"/api/projects/{pid}/settings", json={"preset": "standard"})
    assert saved.status_code == 200
    assert saved.json()["aiPreset"] == "standard"
    cleared = client.post(f"/api/projects/{pid}/settings", json={"preset": None})
    assert cleared.json()["aiPreset"] is None


def test_revision_trace_endpoint():
    from app import project_store as ps

    pid = test_create_and_list_projects()
    project = ps.resolve_project(pid)
    dot = project / ".paperlab"
    dot.mkdir(exist_ok=True)
    (dot / "revision-trace.jsonl").write_text(
        '{"kind":"text","text":"开始修改"}\n{"kind":"tool-call","name":"paperlab_read_state"}\n',
        encoding="utf-8",
    )

    first = client.get(f"/api/projects/{pid}/revisions/trace", params={"after": 0}).json()
    assert first["after"] == 2 and len(first["lines"]) == 2
    second = client.get(f"/api/projects/{pid}/revisions/trace", params={"after": 2}).json()
    assert second["lines"] == []


def test_export_zip():
    from app import project_store as ps

    pid = test_create_and_list_projects()
    project = ps.resolve_project(pid)
    (project / "main.pdf").write_bytes(b"%PDF-1.4\n%%EOF\n")

    resp = client.get(
        f"/api/projects/{pid}/export",
        params={"sources": True, "pdf": True, "history": False},
    )
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(resp.content)) as zf:
        names = zf.namelist()
    assert "main.tex" in names
    assert "main.pdf" in names
    assert "EXPORT_INFO.txt" in names
    assert not any(name.startswith(".git/") for name in names)

    with_history = client.get(
        f"/api/projects/{pid}/export",
        params={"sources": True, "pdf": False, "history": True},
    )
    with zipfile.ZipFile(io.BytesIO(with_history.content)) as zf:
        names = zf.namelist()
    assert any(name.startswith(".git/") for name in names)
