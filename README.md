# PaperLab

论文迭代修改工作台：**LaTeX 编译预览 → 段落批注 → DeepSeek Harness AI 改写 → git diff 审阅 → 再迭代**。

PaperLab 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的插件生态项目，由三部分组成：

| 部分 | 技术 | 作用 |
|------|------|------|
| `web/` | React + Vite | 论文 HTML 预览、段落级实时批注、修订面板、diff 审阅 |
| `server/` | FastAPI | 项目管理、LaTeX 编译（latexmk/pandoc 降级链）、批注存储、git 版本历史 |
| `plugin/` | DeepSeek Harness bundle | 给 dsh agent 注册论文修改专用工具 + 内嵌 HTTP 修订触发端点 |

```
main.tex ──latexmk/pandoc──▶ HTML 预览 ──点击段落──▶ 批注
   ▲                                                    │
   │                                           点击「AI 修改」
   │                                                    ▼
   └──── 重新编译 ◀── git 提交 ◀── dsh agent 改写 tex ◀── DeepSeek Harness
```

## 快速开始

详见 **[docs/快速开始.md](docs/快速开始.md)**，最小流程：

```bash
# 1. 安装依赖
make install

# 2. 配置模型凭据
export DEEPSEEK_API_KEY=sk-xxxx

# 3. 编译插件并启动 DeepSeek Harness（保持运行）
make plugin-install
make dsh

# 4. 新终端启动工作台
make server        # 浏览器打开 http://127.0.0.1:8210
```

然后：新建/导入论文 → 编译预览 → 点击段落批注 → 「根据批注修改论文」 → 查看 diff。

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
