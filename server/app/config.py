"""PaperLab 后端配置。

所有可调参数都支持环境变量覆盖，便于不同机器部署。
"""
from __future__ import annotations

import os
from pathlib import Path

# PaperLab 数据根目录：项目、预览、批注都放在这里
PAPERLAB_HOME = Path(os.environ.get("PAPERLAB_HOME", str(Path.home() / ".paperlab"))).expanduser()
PROJECTS_DIR = PAPERLAB_HOME / "projects"

# 仓库内的示例论文模板
TEMPLATE_DIR = Path(__file__).resolve().parents[2] / "examples" / "paper"

# dsh-paperlab 插件的内嵌 HTTP 触发端点
PLUGIN_URL = os.environ.get("PAPERLAB_DSH_URL", "http://127.0.0.1:3923").rstrip("/")

# 每个项目里的元数据文件
META_FILE = "paperlab.json"

# LaTeX 编译超时（秒）
COMPILE_TIMEOUT = int(os.environ.get("PAPERLAB_COMPILE_TIMEOUT", "240"))

# 开发环境 CORS
CORS_ORIGINS = [
    o.strip()
    for o in os.environ.get("PAPERLAB_CORS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if o.strip()
]
