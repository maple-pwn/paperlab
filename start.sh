#!/usr/bin/env bash
# PaperLab 一键启动：装依赖 → 装插件 → 启动 dsh → 启动工作台。
# 用法：./start.sh   （Ctrl-C 停止本脚本启动的进程）
set -uo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

log()  { printf '\033[36m[paperlab]\033[0m %s\n' "$*"; }
warn() { printf '\033[33m[paperlab]\033[0m %s\n' "$*"; }
die()  { printf '\033[31m[paperlab]\033[0m %s\n' "$*" >&2; exit 1; }
health() { curl -fsS --max-time 2 "$1" >/dev/null 2>&1; }

# 支持把 DEEPSEEK_API_KEY / DSH_HOME / SERVER_PORT 等写进项目根目录 .env（一次配置，长期有效）
if [ -f "$ROOT/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT/.env"
  set +a
fi

# ---------- 配置（.env 或环境变量可覆盖；不可写的目录自动回退到项目内） ----------
writable_dir() {
  local dir="$1"
  mkdir -p "$dir" 2>/dev/null \
    && touch "$dir/.paperlab-write-test" 2>/dev/null \
    && rm -f "$dir/.paperlab-write-test" 2>/dev/null
}

# DSH_HOME 选择：
#   1) 显式指定的 DSH_HOME（env/.env）优先；
#   2) 未指定时默认 ~/.dsh —— 用户通常在 dsh Web UI 里配置过模型凭据；
#   3) 不可写时回退项目内 .dsh；
#   4) 若当前选择没有凭据、而 ~/.dsh 已有凭据且可写，自动改用 ~/.dsh。
_DSH_HOME_ENV="${DSH_HOME:-$HOME/.dsh}"
if writable_dir "$_DSH_HOME_ENV"; then
  DSH_HOME="$_DSH_HOME_ENV"
else
  [ -n "${DSH_HOME:-}" ] && warn "DSH_HOME=$_DSH_HOME_ENV 不可写，改用项目内 .dsh"
  DSH_HOME="$ROOT/.dsh"
fi
if [ "$DSH_HOME" != "$HOME/.dsh" ] \
  && [ ! -f "$DSH_HOME/.credentials.yaml" ] \
  && [ -f "$HOME/.dsh/.credentials.yaml" ] \
  && writable_dir "$HOME/.dsh"; then
  warn "检测到 $HOME/.dsh 已保存 dsh 模型凭据，自动改用 $HOME/.dsh"
  DSH_HOME="$HOME/.dsh"
fi

_PAPERLAB_HOME_ENV="${PAPERLAB_HOME:-}"
if [ -n "$_PAPERLAB_HOME_ENV" ] \
  && writable_dir "$_PAPERLAB_HOME_ENV"; then
  PAPERLAB_HOME="$_PAPERLAB_HOME_ENV"
else
  [ -n "$_PAPERLAB_HOME_ENV" ] && warn "PAPERLAB_HOME=$_PAPERLAB_HOME_ENV 不可写，改用项目内 .paperlab-data"
  PAPERLAB_HOME="$ROOT/.paperlab-data"
fi
DSH_PROFILE="${DSH_PROFILE:-paperlab}"
SERVER_PORT="${SERVER_PORT:-8210}"
PLUGIN_PORT="${PLUGIN_PORT:-3923}"
PAPERLAB_DSH_URL="${PAPERLAB_DSH_URL:-http://127.0.0.1:$PLUGIN_PORT}"
export DSH_HOME PAPERLAB_HOME

# ---------- 0. 定位 dsh ----------
DSH="${DSH:-}"
if [ -z "$DSH" ]; then
  DSH="$(command -v dsh 2>/dev/null || true)"
fi
if [ -z "$DSH" ]; then
  DSH="$(find "$HOME/.npm/_npx" -maxdepth 6 -name dsh -type f 2>/dev/null | head -1)"
fi
if [ -z "$DSH" ] || [ ! -x "$DSH" ]; then
  die "找不到 dsh。修复：pnpm add -g @deepseek-ai/dsh，或 DSH=/完整路径/dsh ./start.sh"
fi

# ---------- 1. 依赖（只装缺失的，不会反复下载） ----------
if [ ! -x .venv/bin/python ]; then
  log "初始化 Python 环境…"
  python3 -m venv .venv
fi
# 每次启动都同步一次 requirements（幂等、秒级），新增依赖能自动生效
.venv/bin/pip install -q -r server/requirements.txt
if [ ! -d web/node_modules/vite ]; then
  log "安装前端依赖…"
  (cd web && pnpm install)
fi
if [ ! -x plugin/node_modules/.bin/tsup ]; then
  log "安装插件依赖…"
  (cd plugin && pnpm install)
fi
if [ ! -d node_modules/@deepseek-ai/dsh-agent ]; then
  log "安装插件运行时依赖…"
  pnpm install
fi

log "构建前端与插件（约 2 秒）…"
if ! (cd web && pnpm run build) >/dev/null 2>&1; then
  die "前端构建失败，请运行：cd web && pnpm install && pnpm run build"
fi
if ! (cd plugin && pnpm run build) >/dev/null 2>&1; then
  die "插件构建失败，请运行：cd plugin && pnpm install && pnpm run build"
fi

# ---------- 2. 安装插件到 profile（幂等；遇到 pnpm store 漂移会自动修复） ----------
log "把 dsh-paperlab 安装进 profile「$DSH_PROFILE」…"
install_plugin() {
  local tmp
  tmp="$(mktemp)"
  if "$DSH" plugin --profile "$DSH_PROFILE" add . >"$tmp" 2>&1; then
    rm -f "$tmp"
    return 0
  fi
  warn "插件安装失败（常见原因：不同终端的 pnpm store 不一致），自动清理后重试…"
  tail -8 "$tmp" >&2 || true
  rm -f "$tmp"
  rm -rf "$DSH_HOME/profiles/$DSH_PROFILE/node_modules"
  if "$DSH" plugin --profile "$DSH_PROFILE" add . >"$tmp" 2>&1; then
    log "修复成功，插件已安装"
    rm -f "$tmp"
    return 0
  fi
  tail -12 "$tmp" >&2 || true
  rm -f "$tmp"
  return 1
}
install_plugin || die "插件安装失败。手动修复：rm -rf $DSH_HOME/profiles/$DSH_PROFILE/node_modules && make plugin-install"

mkdir -p "$DSH_HOME" "$PAPERLAB_HOME"
STARTED_PIDS=()
cleanup() {
  for pid in "${STARTED_PIDS[@]:-}"; do
    kill "$pid" 2>/dev/null || true
  done
}
trap cleanup INT TERM EXIT

# ---------- 3. 启动 DeepSeek Harness ----------
if health "$PAPERLAB_DSH_URL/api/health"; then
  log "检测到 dsh 插件已在运行，直接复用（$PAPERLAB_DSH_URL）"
else
  log "启动 DeepSeek Harness（profile=$DSH_PROFILE）…"
  "$DSH" --profile "$DSH_PROFILE" > "$DSH_HOME/dsh.log" 2>&1 &
  DSH_PID=$!
  STARTED_PIDS+=("$DSH_PID")
  for _ in $(seq 1 60); do
    if health "$PAPERLAB_DSH_URL/api/health"; then break; fi
    if ! kill -0 "$DSH_PID" 2>/dev/null; then
      die "dsh 启动失败，日志：$(tail -20 "$DSH_HOME/dsh.log" 2>/dev/null)"
    fi
    sleep 1
  done
  health "$PAPERLAB_DSH_URL/api/health" || die "dsh 在 60 秒内未就绪，日志：$(tail -20 "$DSH_HOME/dsh.log" 2>/dev/null)"
  log "dsh 已就绪"
fi

# ---------- 4. 启动工作台 ----------
if health "http://127.0.0.1:$SERVER_PORT/api/health"; then
  log "检测到工作台已在运行，直接复用（端口 $SERVER_PORT）"
else
  log "启动 PaperLab 工作台…"
  PAPERLAB_DSH_URL="$PAPERLAB_DSH_URL" \
    .venv/bin/python -m uvicorn app.main:app --app-dir server \
    --host 127.0.0.1 --port "$SERVER_PORT" > "$PAPERLAB_HOME/server.log" 2>&1 &
  SERVER_PID=$!
  STARTED_PIDS+=("$SERVER_PID")
  for _ in $(seq 1 30); do
    if health "http://127.0.0.1:$SERVER_PORT/api/health"; then break; fi
    if ! kill -0 "$SERVER_PID" 2>/dev/null; then
      die "工作台启动失败，日志：$(tail -20 "$PAPERLAB_HOME/server.log" 2>/dev/null)"
    fi
    sleep 1
  done
  health "http://127.0.0.1:$SERVER_PORT/api/health" || die "工作台在 30 秒内未就绪，日志：$(tail -20 "$PAPERLAB_HOME/server.log" 2>/dev/null)"
  log "工作台已就绪"
fi

# ---------- 5. 收尾提示 ----------
cat <<EOF

✅ PaperLab 已启动
   📄 工作台：  http://127.0.0.1:$SERVER_PORT
   🤖 dsh 插件：$PAPERLAB_DSH_URL/api/health
   按 Ctrl-C 停止本次启动的进程

EOF
if [ -z "${DEEPSEEK_API_KEY:-}" ]; then
  if [ -f "$DSH_HOME/.credentials.yaml" ]; then
    log "模型凭据：使用 dsh 已保存的配置（$DSH_HOME/.credentials.yaml），无需环境变量"
  else
    warn "未检测到模型凭据：AI 修改不可用。在 dsh Web UI（http://127.0.0.1:3080）的模型页配置，或把 DEEPSEEK_API_KEY 写进 .env"
  fi
fi
if ! command -v latexmk >/dev/null 2>&1 && ! command -v pdflatex >/dev/null 2>&1; then
  warn "未检测到 LaTeX 编译器：预览将降级为纯文本。安装 tectonic/pandoc 后点「编译预览」即可。"
fi

# 保持前台运行，直到用户 Ctrl-C
wait
