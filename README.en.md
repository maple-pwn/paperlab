# PaperLab

[中文](README.md) · [Quick Start](docs/快速开始.md) · [Architecture](docs/architecture.md) · [MIT License](LICENSE)

**An Overleaf-style iterative paper revision workbench.** Edit LaTeX on the left, see a real rendered PDF in the middle, and annotate any selected text. The AI revision engine is an official DeepSeek Harness bundle plugin that rewrites the paper according to your annotations, verifies it compiles, and commits each revision to git.

```
main.tex ──XeLaTeX/latexmk──▶ PDF preview ──select text──▶ annotation (page + rect)
   ▲                                                          │
   │                                                  click "AI Revise"
   │                                                          ▼
   └── auto recompile ◀── git commit ◀── dsh agent edits ◀── DeepSeek Harness
```

## ✨ Features

- **Overleaf-style UI** with draggable three-pane layout (source / PDF / panels); source edits auto-save and auto-compile
- **Real PDF preview** via PDF.js — formulas, figures and layout identical to the final PDF, with built-in CMaps for CJK
- **Select-any-text annotations**: pick any text in the PDF, comment, and the yellow highlight lands at the exact position; "Locate" shows the pre-revision text in a red popup
- **AI revision** powered by the `dsh-paperlab` bundle plugin: `read paper & annotations → uniquely-matched edits → compile check → git commit → mark annotations resolved`
- **Live execution trace**: a wide-screen view streams the agent's reasoning, tool-call timeline and output with an elapsed timer and LIVE badge
- **Model & orchestration controls** inside the workbench: provider / model / reasoning effort (written to dsh settings) and agent preset (standard / minimal / PTC / create / custom, saved per project)
- **Full versioning**: every project is a git repository with checkpoints around AI revisions; browse history, inspect any diff, one-click `git revert`
- **One-click export**: source files (with annotations), compiled PDFs, and full git history packaged as a zip
- **Robust compilation**: respects `latexmkrc`, auto-detects `xeCJK/fontspec` for XeLaTeX, supports latexmk / xelatex / pdflatex / tectonic

## 🏗 Architecture

| Part | Stack | Responsibility |
|------|-------|----------------|
| `web/` | React + Vite + PDF.js | Overleaf-style UI, PDF text selection, trace view, history/export |
| `server/` | FastAPI | project management, LaTeX compile, annotations, git history, static hosting |
| `plugin/` | DeepSeek Harness bundle (TypeScript) | registers paper-revision tools for the dsh agent, embedded HTTP endpoint, model/preset settings proxy |

The AI loop runs entirely inside DeepSeek Harness: PaperLab never calls model APIs directly. See [docs/architecture.md](docs/architecture.md) for details.

## 🚀 Quick Start

Prerequisites: Node.js ≥ 20, pnpm ≥ 10, Python ≥ 3.11, git, DeepSeek Harness (`dsh`). LaTeX is optional.

```bash
git clone https://github.com/maple-pwn/paperlab.git
cd paperlab
cp .env.example .env        # optional: DEEPSEEK_API_KEY (or configure it later in the dsh Web UI)
./start.sh                  # or make start
```

Open **http://127.0.0.1:8210** and: create/import a project → compile → select text in the PDF to annotate → "AI Revise" tab → review diff / history → export.

## 📦 Installing the plugin (dsh users)

The repository root is an installable dsh bundle (`dsh.bundle` + `cordis.patch.yml` + prebuilt `lib/`):

```bash
# npm (once published)
dsh plugin --profile paperlab add dsh-paperlab

# GitHub (built artifacts are committed, no local build needed)
dsh plugin --profile paperlab add github:maple-pwn/paperlab

# local checkout (development; run make plugin-build first)
dsh plugin --profile paperlab add .
```

> ⚠️ Installing a plugin runs third-party code with your permissions. Review the source first, and try it in an environment without your credentials.

## 🔧 Model & orchestration

In the workbench's "Settings" tab you can switch provider / model / reasoning effort (synced with dsh settings) and the agent preset used for revisions (auto-discovered from dsh's shipped presets and `$DSH_HOME/.agent-presets`, saved per project).

## 🧪 Tests

```bash
make test
```

## 📄 License

[MIT](LICENSE) © 2026 PaperLab contributors

## 🔗 Community

Built as an official DeepSeek Harness bundle (`dsh.bundle`). Add the [`dsh-plugin`](https://github.com/topics/dsh-plugin) topic to your repository to join the plugin ecosystem.
