#!/usr/bin/env bash
# 同时启动 dsh（paperlab profile）与 PaperLab 工作台；Ctrl-C 一并退出。
#
# 前置条件：
#   make install && make plugin-install
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

DSH_PROFILE="${DSH_PROFILE:-paperlab}"
SERVER_PORT="${SERVER_PORT:-8210}"
PLUGIN_URL="${PAPERLAB_DSH_URL:-http://127.0.0.1:3923}"

echo "▶ 启动 DeepSeek Harness（profile=${DSH_PROFILE}）..."
dsh --profile "$DSH_PROFILE" &
DSH_PID=$!
trap 'kill "$DSH_PID" 2>/dev/null || true' EXIT INT TERM

sleep 2
echo "▶ 构建前端..."
make web-build >/dev/null

echo "▶ 启动 PaperLab 工作台：http://127.0.0.1:${SERVER_PORT}"
PAPERLAB_DSH_URL="$PLUGIN_URL" exec .venv/bin/python -m uvicorn app.main:app \
  --app-dir server --host 127.0.0.1 --port "$SERVER_PORT"
