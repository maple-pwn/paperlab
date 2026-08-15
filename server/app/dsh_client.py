"""调用 dsh-paperlab 插件内嵌的 HTTP 触发端点。"""
from __future__ import annotations

import json
import urllib.error
import urllib.request

from .config import PLUGIN_URL

_TIMEOUT = 4.0


def plugin_health() -> bool:
    try:
        with urllib.request.urlopen(f"{PLUGIN_URL}/api/health", timeout=_TIMEOUT) as resp:
            return resp.status == 200
    except (urllib.error.URLError, OSError):
        return False


def trigger_revision(project_dir: str, instruction: str) -> tuple[bool, str]:
    """请求 dsh agent 执行一轮修改。返回 (是否已受理, 说明)。"""
    payload = json.dumps(
        {"projectDir": project_dir, "instruction": instruction or ""},
        ensure_ascii=False,
    ).encode("utf-8")
    req = urllib.request.Request(
        f"{PLUGIN_URL}/api/revisions",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=_TIMEOUT) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            return True, body.get("message", f"已受理（session {body.get('sessionId', '?')}）")
    except urllib.error.HTTPError as exc:
        try:
            detail = json.loads(exc.read().decode("utf-8")).get("detail", exc.reason)
        except Exception:  # noqa: BLE001
            detail = exc.reason
        return False, f"dsh 插件拒绝请求（{exc.code}）：{detail}"
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        return False, (
            f"无法连接 dsh 插件端点 {PLUGIN_URL}。"
            "请确认 DeepSeek Harness 已启动且 dsh-paperlab 插件已加载（详见 README）。"
            f"（{exc}）"
        )
