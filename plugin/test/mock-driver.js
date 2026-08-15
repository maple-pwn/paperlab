/** 插件工具执行逻辑单测：注入 mock 服务，直接驱动 paperlab_* 工具。 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const mod = await import('../../lib/index.js')

function git(dir, ...args) {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()
}

function makeProject() {
  const dir = mkdtempSync(path.join(tmpdir(), 'paperlab-mock-test-'))
  writeFileSync(
    path.join(dir, 'main.tex'),
    '\\documentclass{article}\n\\begin{document}\n第一段需要润色。\n\\end{document}\n',
  )
  writeFileSync(
    path.join(dir, 'annotations.json'),
    JSON.stringify([
      {
        id: 'a1',
        pid: 'p1',
        excerpt: '第一段需要润色。',
        comment: '请改得更学术化',
        kind: 'suggestion',
        status: 'open',
        createdAt: '2026-01-01T00:00:00Z',
      },
    ]),
  )
  writeFileSync(path.join(dir, 'paperlab.json'), JSON.stringify({ compileOk: false }))
  mkdirSync(path.join(dir, '.paperlab'))
  // 真实工作流中项目始终是一个已初始化的 git 仓库
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.name', 'PaperLab')
  git(dir, 'config', 'user.email', 'paperlab@local')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init fixture')
  return dir
}

const registry = []
const sections = []
const disposers = []

const ctx = {
  logger: () => ({
    error: (...args) => console.error('[paperlab]', ...args),
    info: () => {},
    warn: () => {},
    debug: () => {},
  }),
  systemPrompt: {
    section: (section) => {
      sections.push(section)
      return () => {}
    },
  },
  tools: {
    register: (definition) => {
      registry.push(definition)
      return () => {}
    },
    execute: async ({ name: toolName, arguments: args, signal }) => {
      const def = registry.find((t) => t.name === toolName)
      if (!def) throw new Error(`tool not found: ${toolName}`)
      const value = await def.execute(args, { signal })
      return { value, content: def.output.render(args, value), isError: false }
    },
  },
  agents: {
    create: async () => {
      throw new Error('mock agents.create should not be called')
    },
  },
  agentDefaultModel: {
    currentSelection: () => ({ provider: 'deepseek-official', model: 'deepseek-v4-flash' }),
  },
  effect: (body) => {
    const disposer = body()
    disposers.push(disposer)
    return () => {}
  },
}

mod.apply(ctx, {
  triggerPort: 0,
  latexCommand: 'true',
  maxCompileTimeoutSec: 10,
})

async function call(name, args) {
  return (await ctx.tools.execute({ name, arguments: args, signal: new AbortController().signal })).value
}

const dir = makeProject()
try {
  const state = await call('paperlab_read_state', { projectDir: dir })
  console.log('read_state:', {
    mainTex: state.mainTex,
    fileCount: state.files.length,
    annotationCount: state.annotations.length,
    compileOk: state.compileOk,
  })
  if (state.files.length !== 1 || state.annotations.length !== 1) throw new Error('read_state wrong')

  const edits = await call('paperlab_apply_edits', {
    projectDir: dir,
    edits: [
      { path: 'main.tex', find: '第一段需要润色。', replace: '本节改写得更加学术化。' },
      { path: 'main.tex', find: '不存在的文本', replace: 'x' },
    ],
  })
  console.log('apply_edits:', JSON.stringify(edits))
  if (edits.appliedCount !== 1 || edits.outcomes[1].ok) throw new Error('apply_edits wrong')
  if (!readFileSync(path.join(dir, 'main.tex'), 'utf8').includes('更加学术化')) {
    throw new Error('edit not written')
  }

  const compile = await call('paperlab_compile_check', { projectDir: dir })
  console.log('compile_check:', JSON.stringify(compile))
  if (!compile.ok) throw new Error('compile_check should pass with `true`')

  const finish = await call('paperlab_finish_revision', {
    projectDir: dir,
    summary: '测试修订',
    resolvedAnnotationIds: ['a1'],
  })
  console.log('finish_revision:', JSON.stringify(finish))
  if (finish.resolvedCount !== 1) throw new Error('finish_revision wrong')
  if (!finish.changedFiles.includes('main.tex')) throw new Error('changedFiles should contain main.tex')
  const anns = JSON.parse(readFileSync(path.join(dir, 'annotations.json'), 'utf8'))
  if (anns[0].status !== 'resolved') throw new Error('annotation not resolved')

  if (sections.length !== 1 || sections[0].name !== 'paperlab-workflow') {
    throw new Error('system prompt section missing')
  }

  console.log('PAPERLAB_TOOL_TEST_OK')
} finally {
  for (const dispose of disposers) {
    if (typeof dispose === 'function') await dispose()
  }
}
