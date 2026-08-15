SHELL := /bin/bash

PY := .venv/bin/python
PIP := .venv/bin/pip
SERVER_PORT ?= 8210
DSH_PROFILE ?= paperlab
PLUGIN_URL ?= http://127.0.0.1:3923
DSH_HOME ?= $(HOME)/.dsh
# dsh 可执行文件；若不在 PATH 中，可指定完整路径：make plugin-install DSH=/path/to/dsh
DSH ?= dsh

.PHONY: start install server web-build web-dev plugin-build plugin-install plugin-test dsh test clean

## 一键启动：自动装依赖/装插件/拉起 dsh 与工作台（推荐）
start:
	./start.sh

## 安装全部依赖（Python 后端 + React 前端 + dsh 插件）
install:
	python3 -m venv .venv
	$(PIP) install -r server/requirements.txt
	pnpm install
	cd web && pnpm install
	cd plugin && pnpm install

## 构建前端（产物输出到 web/dist，由 FastAPI 托管）
web-build:
	cd web && pnpm install && pnpm run build

## 启动工作台后端（默认 http://127.0.0.1:8210）
server: web-build
	PAPERLAB_DSH_URL=$(PLUGIN_URL) $(PY) -m uvicorn app.main:app --app-dir server --host 127.0.0.1 --port $(SERVER_PORT)

## 前端开发模式（Vite，/api 代理到 8210）
web-dev:
	cd web && pnpm run dev

## 编译 dsh-paperlab 插件（输出到仓库根 lib/，供 dsh plugin add 安装）
plugin-build:
	cd plugin && pnpm install && pnpm run build

## 把插件安装进 dsh profile（仓库根即 bundle 包）
plugin-install: plugin-build
	@command -v $(DSH) >/dev/null 2>&1 || { \
		echo "✗ 找不到 dsh 命令。两种解决方式："; \
		echo "  1. 链接已有二进制：ln -sfn \$$(find ~/.npm/_npx -name dsh -type f | head -1) ~/.local/bin/dsh"; \
		echo "  2. 全局安装：pnpm add -g @deepseek-ai/dsh"; \
		echo "  或手动指定：make plugin-install DSH=/完整路径/dsh"; \
		exit 1; \
	}
	$(DSH) plugin --profile $(DSH_PROFILE) add . || { \
		echo "首次安装失败，清理 profile 的 node_modules 后重试（pnpm store 漂移）"; \
		rm -rf "$(DSH_HOME)/profiles/$(DSH_PROFILE)/node_modules"; \
		$(DSH) plugin --profile $(DSH_PROFILE) add .; \
	}

## 插件工具逻辑单测（无需模型）
plugin-test: plugin-build
	cd plugin && node test/mock-driver.js

## 启动 DeepSeek Harness（加载 paperlab profile）
dsh:
	@command -v $(DSH) >/dev/null 2>&1 || { echo "✗ 找不到 dsh 命令，请先参考 make plugin-install 的提示修复 PATH"; exit 1; }
	$(DSH) --profile $(DSH_PROFILE)

## 全部测试
test:
	cd server && ../.venv/bin/python -m pytest -q
	cd web && pnpm run build
	cd plugin && pnpm run typecheck && pnpm run build && node test/mock-driver.js

## 清理构建产物
clean:
	rm -rf web/dist plugin/lib server/.pytest_cache server/tests/__pycache__ server/app/__pycache__
