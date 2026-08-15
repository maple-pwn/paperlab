"""调用 dsh-paperlab 插件内嵌的 HTTP 端点（修订触发 + 模型/预设设置）。"""
from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from .config import PLUGIN_URL

_TIMEOUT = 4.0


class PluginUnavailable(Exception):
    """dsh 插件未运行或未加载。"""


def _request(method: str, path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    data = (
        json.dumps(payload, ensure_ascii=False).encode("utf-8")
        if payload is not None
        else None
    )
    req = urllib.request.Request(
        f"{PLUGIN_URL}{path}",
        data=data,
        headers={"Content-Type": "application/json"},
        method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=_TIMEOUT) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        try:
            detail = json.loads(exc.read().decode("utf-8")).get("detail", exc.reason)
        except Exception:  # noqa: BLE001
            detail = exc.reason
        raise PluginUnavailable(f"dsh 插件拒绝请求（{exc.code}）：{detail}") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise PluginUnavailable(
            f"无法连接 dsh 插件端点 {PLUGIN_URL}。"
            "请确认 DeepSeek Harness 已启动且 dsh-paperlab 插件已加载。"
        ) from exc


def plugin_health() -> bool:
    try:
        _request("GET", "/api/health")
        return True
    except PluginUnavailable:
        return False


def trigger_revision(
    project_dir: str,
    instruction: str,
    preset: str | None = None,
) -> tuple[bool, str]:
    """请求 dsh agent 执行一轮修改。返回 (是否已受理, 说明)。"""
    payload: dict[str, Any] = {
        "projectDir": project_dir,
        "instruction": instruction or "",
    }
    if preset:
        payload["preset"] = preset
    try:
        body = _request("POST", "/api/revisions", payload)
    except PluginUnavailable as exc:
        return False, str(exc)
    return True, body.get("message", f"已受理（session {body.get('sessionId', '?')}）")


def get_model_settings() -> dict[str, Any]:
    return _request("GET", "/api/settings/model")


def save_model_settings(payload: dict[str, Any]) -> dict[str, Any]:
    return _request("POST", "/api/settings/model", payload)


def list_models(provider: str) -> dict[str, Any]:
    return _request("GET", f"/api/settings/models?provider={urllib.parse.quote(provider)}")


def list_efforts(provider: str, model: str) -> dict[str, Any]:
    return _request(
        "GET",
        f"/api/settings/efforts?provider={urllib.parse.quote(provider)}"
        f"&model={urllib.parse.quote(model)}",
    )


def list_presets() -> dict[str, Any]:
    return _request("GET", "/api/settings/presets")
