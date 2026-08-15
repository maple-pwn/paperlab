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
    assert result["htmlTool"] in {"pandoc", "make4ht", "htlatex", "pdftotext", "source"}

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

    assert _needs_xetex(project, main_tex) is False

    (project / "journal.cls").write_text(
        "\\LoadClass{ctexart}\n\\RequirePackage{xeCJK}\n", encoding="utf-8"
    )
    assert _needs_xetex(project, main_tex) is True

    (project / "journal.cls").unlink()
    assert _needs_xetex(project, main_tex) is False
