# PaperLab

Overleaf 式论文迭代修改工作台：**左侧 LaTeX 源码 → 中间 PDF 实时预览 → 选中文字批注 → DeepSeek Harness AI 改写 → git diff 审阅 → 再迭代**。

PaperLab 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的插件生态项目，由三部分组成：

| 部分 | 技术 | 作用 |
|------|------|------|
| `web/` | React + Vite + PDF.js | Overleaf 式三栏界面：源码编辑、PDF 预览、选中文字批注、diff 审阅 |
| `server/` | FastAPI | 项目管理、LaTeX 编译（自动识别 XeLaTeX/latexmkrc）、批注存储、git 版本历史 |
| `plugin/` | DeepSeek Harness bundle | 给 dsh agent 注册论文修改专用工具 + 内嵌 HTTP 修订触发端点 |

```
main.tex ──XeLaTeX/latexmk──▶ PDF 预览 ──选中文字──▶ 批注（页面+矩形高亮）
   ▲                                                      │
   │                                             点击「AI 修改」
   │                                                      ▼
   └──── 重新编译 ◀── git 提交 ◀── dsh agent 改写 tex ◀── DeepSeek Harness
```

## 快速开始（一条命令）

```bash
cd paperlab
cp .env.example .env        # 可选：把 DEEPSEEK_API_KEY 填进去，AI 修改才能用
./start.sh                  # 或 make start
```

`start.sh` 会自动完成：装缺失依赖 → 构建前端/插件 → 把插件安装进 dsh profile → 启动 DeepSeek Harness → 启动工作台。

浏览器打开 **http://127.0.0.1:8210**，即可：新建/导入论文 → 编译预览 → 点击段落批注 → AI 修改 → 查看 diff。

- 重复执行 `./start.sh` 会**自动复用**已在运行的服务，不会重复起进程
- `Ctrl-C` 停止本次启动的全部进程
- 想手动分步控制，见 **[docs/快速开始.md](docs/快速开始.md)** 的分步模式

## 架构

完整架构、数据流与设计决策见 **[docs/architecture.md](docs/architecture.md)**。

## 测试

```bash
make test
# - 后端：pytest（项目/文件/编译降级/批注/修订 API）
# - 前端：tsc + vite build
# - 插件：类型检查 + tsup 构建 + 无模型工具单测
```

## 目录结构

```
paperlab/
├── web/            # React 前端
├── server/         # FastAPI 后端
├── plugin/         # dsh-paperlab（DeepSeek Harness bundle）
├── examples/paper/ # 示例论文项目模板
├── docs/           # 快速开始与架构文档
└── Makefile
```
