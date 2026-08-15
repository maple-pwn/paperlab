SHELL := /bin/bash

PY := .venv/bin/python
PIP := .venv/bin/pip
SERVER_PORT ?= 8210
DSH_PROFILE ?= paperlab
PLUGIN_URL ?= http://127.0.0.1:3923
DSH_HOME ?= $(HOME)/.dsh

.PHONY: install server web-build web-dev plugin-build plugin-install plugin-test dsh test clean

## 安装全部依赖（Python 后端 + React 前端 + dsh 插件）
install:
	python3 -m venv .venv
	$(PIP) install -r server/requirements.txt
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

## 编译 dsh-paperlab 插件
plugin-build:
	cd plugin && pnpm install && pnpm run build

## 把插件安装进 dsh profile（首次会初始化 profile）
plugin-install: plugin-build
	dsh plugin --profile $(DSH_PROFILE) add ./plugin

## 插件工具逻辑单测（无需模型）
plugin-test: plugin-build
	cd plugin && node test/mock-driver.js

## 启动 DeepSeek Harness（加载 paperlab profile）
dsh:
	dsh --profile $(DSH_PROFILE)

## 全部测试
test:
	cd server && ../.venv/bin/python -m pytest -q
	cd web && pnpm run build
	cd plugin && pnpm run typecheck && pnpm run build && node test/mock-driver.js

## 清理构建产物
clean:
	rm -rf web/dist plugin/lib server/.pytest_cache server/tests/__pycache__ server/app/__pycache__
