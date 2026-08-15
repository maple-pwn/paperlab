/** PaperLab 项目后端：文件读写、批注读取、编译检查与 git 修订。 */
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const ALLOWED_SUFFIX = new Set(['.tex', '.bib', '.sty', '.cls', '.bst', '.bbl', '.ltx'])
const SKIP_DIRS = new Set(['.git', '.paperlab', 'node_modules', 'dist', 'build'])
const MAX_FILE_BYTES = 400_000
const MAX_TOTAL_BYTES = 1_500_000

export interface SourceFile {
  path: string
  content: string
}

export interface AnnotationItem {
  id: string
  pid: string
  excerpt: string
  comment: string
  kind: string
  status: string
  createdAt: string
  resolvedIn?: string | null
}

export interface ProjectState {
  projectDir: string
  mainTex: string
  files: SourceFile[]
  annotations: AnnotationItem[]
  compileOk: boolean
}

export interface ApplyEdit {
  path: string
  find: string
  replace: string
}

export interface ApplyEditOutcome {
  path: string
  ok: boolean
  message: string
}

export interface ApplyEditsResult {
  appliedCount: number
  outcomes: ApplyEditOutcome[]
}

export interface CompileResult {
  ok: boolean
  tool: string
  logTail: string
}

export interface FinishResult {
  revisionId: string
  summary: string
  changedFiles: string[]
  resolvedCount: number
  note: string
}

export class ProjectError extends Error {}

export async function validateProjectDir(input: string): Promise<string> {
  const abs = path.resolve(input)
  let stat
  try {
    stat = await fs.stat(abs)
  } catch {
    throw new ProjectError(`项目目录不存在：${abs}`)
  }
  if (!stat.isDirectory()) {
    throw new ProjectError(`不是目录：${abs}`)
  }
  return abs
}

async function walkTexFiles(dir: string, rel: string, out: string[]): Promise<void> {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue
    const abs = path.join(dir, entry.name)
    const nextRel = rel ? `${rel}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      await walkTexFiles(abs, nextRel, out)
    } else if (ALLOWED_SUFFIX.has(path.extname(entry.name).toLowerCase())) {
      out.push(nextRel)
    }
  }
}

export async function detectMainTex(projectDir: string): Promise<string> {
  const texes: string[] = []
  await walkTexFiles(projectDir, '', texes)
  for (const rel of texes) {
    try {
      const text = await fs.readFile(path.join(projectDir, rel), 'utf8')
      if (text.slice(0, 20_000).includes('\\documentclass')) return rel
    } catch {
      /* ignore unreadable file */
    }
  }
  return texes[0] ?? 'main.tex'
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, JSON.stringify(value, null, 2), 'utf8')
}

export async function readProjectState(inputDir: string): Promise<ProjectState> {
  const projectDir = await validateProjectDir(inputDir)
  const mainTex = await detectMainTex(projectDir)
  const rels: string[] = []
  await walkTexFiles(projectDir, '', rels)
  rels.sort()

  const files: SourceFile[] = []
  let total = 0
  for (const rel of rels) {
    try {
      const full = path.join(projectDir, rel)
      const stat = await fs.stat(full)
      const bytes = Math.min(stat.size, MAX_FILE_BYTES)
      if (total + bytes > MAX_TOTAL_BYTES) break
      const content = await fs.readFile(full, 'utf8')
      files.push({ path: rel, content: content.slice(0, MAX_FILE_BYTES) })
      total += bytes
    } catch {
      /* skip unreadable */
    }
  }

  const annotations = await readJson<AnnotationItem[]>(
    path.join(projectDir, 'annotations.json'),
    [],
  )

  const meta = await readJson<{ compileOk?: boolean }>(
    path.join(projectDir, 'paperlab.json'),
    {},
  )

  return {
    projectDir,
    mainTex,
    files,
    annotations: annotations.filter((a) => a && typeof a === 'object'),
    compileOk: Boolean(meta.compileOk),
  }
}

function assertInside(projectDir: string, rel: string): string {
  if (!rel || rel.includes('\0')) throw new ProjectError('非法文件路径')
  const abs = path.resolve(projectDir, rel)
  if (abs !== projectDir && !abs.startsWith(projectDir + path.sep)) {
    throw new ProjectError(`路径越界：${rel}`)
  }
  if (path.basename(abs).startsWith('.') || rel.split('/').some((p) => p === '.git' || p === '.paperlab')) {
    throw new ProjectError(`禁止修改工作区文件：${rel}`)
  }
  if (!ALLOWED_SUFFIX.has(path.extname(abs).toLowerCase())) {
    throw new ProjectError(`仅允许修改论文源文件（.tex/.bib/.sty/.cls/.bst/.bbl）：${rel}`)
  }
  return abs
}

export async function applyEdits(inputDir: string, edits: ApplyEdit[]): Promise<ApplyEditsResult> {
  const projectDir = await validateProjectDir(inputDir)
  const outcomes: ApplyEditOutcome[] = []
  let appliedCount = 0

  for (const edit of edits) {
    try {
      if (!edit.find) throw new ProjectError('find 不能为空')
      const abs = assertInside(projectDir, edit.path)
      const content = await fs.readFile(abs, 'utf8')
      const first = content.indexOf(edit.find)
      if (first < 0) throw new ProjectError('找不到目标文本，请用文件中的原文')
      const second = content.indexOf(edit.find, first + edit.find.length)
      if (second >= 0) {
        throw new ProjectError('目标文本不唯一，请加长 find 以提供更多上下文')
      }
      const next = content.slice(0, first) + edit.replace + content.slice(first + edit.find.length)
      await fs.writeFile(abs, next, 'utf8')
      appliedCount += 1
      outcomes.push({ path: edit.path, ok: true, message: '已应用' })
    } catch (err) {
      outcomes.push({
        path: edit.path,
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      })
    }
  }
  return { appliedCount, outcomes }
}

function splitCommand(command: string): string[] {
  const parts: string[] = []
  let current = ''
  let quote = ''
  for (const ch of command) {
    if (quote) {
      if (ch === quote) quote = ''
      else current += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === ' ' || ch === '\t' || ch === '\n') {
      if (current) {
        parts.push(current)
        current = ''
      }
    } else {
      current += ch
    }
  }
  if (current) parts.push(current)
  return parts
}

const XETEX_MARKERS = ['xeCJK', 'fontspec', '\\XeTeX', '\\setCJKmainfont']

async function fileExists(file: string): Promise<boolean> {
  try {
    await fs.access(file)
    return true
  } catch {
    return false
  }
}

async function needsXetex(projectDir: string): Promise<boolean> {
  let entries: string[] = []
  try {
    entries = await fs.readdir(projectDir)
  } catch {
    return false
  }
  for (const name of entries.slice(0, 40)) {
    const ext = path.extname(name).toLowerCase()
    if (ext !== '.tex' && ext !== '.cls' && ext !== '.sty') continue
    try {
      const head = (await fs.readFile(path.join(projectDir, name), 'utf8')).slice(0, 100_000)
      if (XETEX_MARKERS.some((marker) => head.includes(marker))) return true
    } catch {
      /* ignore unreadable */
    }
  }
  return false
}

/** 尊重 latexmkrc 的引擎配置；没有 rc 且检测到 xeCJK/fontspec 时改用 -xelatex。 */
function adjustEngine(parts: string[], xetex: boolean, hasLatexmkrc: boolean): string[] {
  if (hasLatexmkrc) return parts.filter((p) => p !== '-pdf')
  if (xetex) return parts.map((p) => (p === '-pdf' ? '-xelatex' : p))
  return parts
}

function logDigest(log: string): string {
  const lines = log.split('\n')
  const errors = lines.filter(
    (l) => l.startsWith('!') || l.includes('Error') || l.includes('Fatal') || l.includes('Emergency'),
  )
  const tail = lines.slice(-20)
  return errors.length > 0 ? [...errors.slice(-10), '……', ...tail].join('\n') : tail.join('\n')
}

function toolLabel(parts: string[]): string {
  if (parts.includes('-xelatex')) return 'latexmk-xelatex'
  if (parts.includes('-pdf')) return 'latexmk-pdf'
  return parts[0] ?? 'none'
}

async function runCompile(
  parts: string[],
  projectDir: string,
  timeoutSec: number,
  signal?: AbortSignal,
): Promise<CompileResult> {
  if (parts.length === 0) return { ok: false, tool: 'none', logTail: '未配置编译命令' }
  try {
    await execFileAsync(parts[0], parts.slice(1), {
      cwd: projectDir,
      timeout: timeoutSec * 1000,
      maxBuffer: 10 * 1024 * 1024,
      signal,
    })
    return { ok: true, tool: toolLabel(parts), logTail: '编译检查通过' }
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stdout?: string; stderr?: string }
    const log = `${e.stdout ?? ''}\n${e.stderr ?? ''}`.trim()
    return { ok: false, tool: toolLabel(parts), logTail: logDigest(log || e.message) }
  }
}

export async function compileCheck(
  inputDir: string,
  command: string,
  timeoutSec: number,
  signal?: AbortSignal,
): Promise<CompileResult> {
  const projectDir = await validateProjectDir(inputDir)
  const xetex = await needsXetex(projectDir)
  const hasLatexmkrc =
    (await fileExists(path.join(projectDir, 'latexmkrc'))) ||
    (await fileExists(path.join(projectDir, '.latexmkrc')))

  const primary = adjustEngine(splitCommand(command), xetex, hasLatexmkrc)
  const first = await runCompile(primary, projectDir, timeoutSec, signal)
  if (first.ok) return first

  // 兜底：配置命令失败且需要 XeLaTeX 时，显式换 -xelatex 再试一次
  if (xetex && !hasLatexmkrc && !primary.includes('-xelatex')) {
    const fallback = splitCommand(command).map((p) => (p === '-pdf' ? '-xelatex' : p))
    const second = await runCompile(fallback, projectDir, timeoutSec, signal)
    if (second.ok) return second
  }
  return first
}

async function git(projectDir: string, args: string[]): Promise<{ stdout: string; code: number }> {
  try {
    const { stdout } = await execFileAsync('git', ['-C', projectDir, ...args], {
      maxBuffer: 10 * 1024 * 1024,
    })
    return { stdout: stdout.trim(), code: 0 }
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stdout?: string; stderr?: string; code?: number }
    return { stdout: `${e.stdout ?? ''}\n${e.stderr ?? ''}`.trim(), code: e.code ?? 1 }
  }
}

export async function currentHead(projectDir: string): Promise<string> {
  const { stdout, code } = await git(projectDir, ['rev-parse', 'HEAD'])
  if (code !== 0) {
    // 仓库还没有提交
    await git(projectDir, ['init', '-q'])
    await git(projectDir, ['config', 'user.name', 'PaperLab'])
    await git(projectDir, ['config', 'user.email', 'paperlab@local'])
    await git(projectDir, ['add', '-A'])
    await git(projectDir, ['commit', '-q', '-m', 'init: PaperLab 自动初始化'])
    const retry = await git(projectDir, ['rev-parse', 'HEAD'])
    return retry.stdout || ''
  }
  return stdout
}

export async function finishRevision(
  inputDir: string,
  summary: string,
  resolvedAnnotationIds: string[],
): Promise<FinishResult> {
  const projectDir = await validateProjectDir(inputDir)
  const dot = path.join(projectDir, '.paperlab')
  const request = await readJson<{ baseCommit?: string }>(
    path.join(dot, 'revision-request.json'),
    {},
  )
  const baseCommit = request.baseCommit || (await currentHead(projectDir))

  await git(projectDir, ['add', '-A'])
  const commit = await git(projectDir, ['commit', '-q', '-m', summary])
  let head = baseCommit
  let note = ''
  if (commit.code === 0) {
    const rev = await git(projectDir, ['rev-parse', 'HEAD'])
    head = rev.stdout || baseCommit
  } else {
    note = '没有检测到文件改动，未创建新提交。'
  }

  const diff = await git(
    projectDir,
    ['diff', '--name-only', baseCommit, head],
  )
  const changedFiles = diff.code === 0 ? diff.stdout.split('\n').filter(Boolean) : []

  // 更新批注状态
  const annFile = path.join(projectDir, 'annotations.json')
  const annotations = await readJson<AnnotationItem[]>(annFile, [])
  let resolvedCount = 0
  for (const ann of annotations) {
    if (resolvedAnnotationIds.includes(ann.id) && ann.status === 'open') {
      ann.status = 'resolved'
      ann.resolvedIn = head
      resolvedCount += 1
    }
  }
  if (annotations.length > 0) await writeJson(annFile, annotations)

  await writeJson(path.join(dot, 'revision-result.json'), {
    revisionId: head,
    summary,
    resolvedAnnotationIds,
    resolvedCount,
    changedFiles,
    baseCommit,
    headCommit: head,
    finishedAt: new Date().toISOString(),
    note,
  })

  return { revisionId: head, summary, changedFiles, resolvedCount, note }
}
