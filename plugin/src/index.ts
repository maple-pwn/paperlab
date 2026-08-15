/** dsh-paperlab：DeepSeek Harness 论文迭代修改插件。 */
import { randomUUID } from 'node:crypto'
import { access, appendFile, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { installModelSelection } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import { createUserMessage, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-tools'

import * as backend from './backend.ts'
import { buildRevisionPrompt, SYSTEM_PROMPT_SECTION } from './prompt.ts'
import { startTriggerServer } from './server.ts'
import { registerTools } from './tools.ts'

export const name = 'dsh-paperlab'
export const inject = ['tools', 'systemPrompt', 'agents', 'agentDefaultModel', 'llm'] as const

export interface Config {
  /** 工作台（FastAPI）触发 AI 修订的 HTTP 端口。 */
  triggerPort: number
  /** 编译检查命令（在论文项目目录内执行）。 */
  latexCommand: string
  /** 编译检查超时（秒）。 */
  maxCompileTimeoutSec: number
}

export const Config = Schema.object({
  triggerPort: Schema.number().default(3923),
  latexCommand: Schema.string().default(
    'latexmk -pdf -interaction=nonstopmode -halt-on-error -file-line-error -quiet',
  ),
  maxCompileTimeoutSec: Schema.number().default(240),
})

async function readJson(file: string): Promise<Record<string, unknown>> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>
  } catch {
    return {}
  }
}

interface TurnEndLike {
  type?: string
  data?: {
    reason?: {
      kind?: string
      error?: { message?: string }
      blockedReason?: string
    }
  }
}

/** 会话最后一轮是否以错误结束；是则返回错误信息。 */
function lastTurnError(events: readonly unknown[]): string | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i] as TurnEndLike
    if (ev.type !== 'turn/end') continue
    const reason = ev.data?.reason
    if (reason?.kind === 'error') {
      return reason.error?.message || reason.blockedReason || '模型请求失败'
    }
    return null
  }
  return null
}

async function appendTrace(file: string, entry: unknown): Promise<void> {
  try {
    await appendFile(file, `${JSON.stringify(entry)}\n`, 'utf8')
  } catch {
    /* trace 写入失败不影响修订 */
  }
}

/** 把 dsh session 事件转成前端可读的轻量轨迹条目。 */
function toTraceEntry(event: unknown, callNames: Map<string, string>): Record<string, unknown> | null {
  const ev = event as {
    type?: string
    data?: Record<string, unknown>
  }
  const data = ev.data ?? {}
  switch (ev.type) {
    case 'assistant/chunk': {
      const chunk = data.chunk as
        | { type?: string; text?: string; reason?: { kind?: string } }
        | undefined
      if (!chunk) return null
      if (chunk.type === 'text-delta' && chunk.text) return { kind: 'text', text: chunk.text }
      if (chunk.type === 'reasoning-delta' && chunk.text) return { kind: 'reasoning', text: chunk.text }
      if (chunk.type === 'finish') return { kind: 'finish', reason: chunk.reason?.kind ?? 'done' }
      return null
    }
    case 'tool/call': {
      const callId = String(data.callId ?? '')
      const name = String(data.name ?? '')
      callNames.set(callId, name)
      return {
        kind: 'tool-call',
        callId,
        name,
        args: String(data.arguments ?? '').slice(0, 2000),
      }
    }
    case 'tool/result': {
      const message = data.message as
        | { callId?: unknown; content?: { type?: string; text?: unknown }[] }
        | undefined
      const callId = String(message?.callId ?? '')
      const name = callNames.get(callId) ?? 'tool'
      const text = Array.isArray(message?.content)
        ? message.content
            .filter((block) => block?.type === 'text')
            .map((block) => String(block.text ?? ''))
            .join('\n')
            .slice(0, 2000)
        : ''
      const error = data.error as { name?: unknown; code?: unknown } | undefined
      return {
        kind: 'tool-result',
        callId,
        name,
        ok: !error,
        error: error ? String(error.code ?? error.name) : undefined,
        text,
      }
    }
    case 'turn/start':
      return { kind: 'turn-start', turn: data.turn }
    case 'turn/end': {
      const reason = data.reason as
        | { kind?: string; error?: { message?: unknown }; blockedReason?: unknown }
        | undefined
      return {
        kind: 'turn-end',
        reason: reason?.kind,
        error: reason?.error?.message ?? reason?.blockedReason,
      }
    }
    case 'step/start':
      return { kind: 'step-start', turn: data.turn, step: data.step }
    case 'step/end':
      return { kind: 'step-end', turn: data.turn, step: data.step }
    default:
      return null
  }
}

/** 扫描 dsh 自带与用户目录里的 agent presets（编排模式）。 */
async function listPresetDirectories(): Promise<{ id: string; name: string; description: string }[]> {
  const roots: string[] = []

  const addRoot = async (candidate: string) => {
    if (!candidate || roots.includes(candidate)) return
    try {
      await access(candidate)
      roots.push(candidate)
    } catch {
      /* 不存在则跳过 */
    }
  }

  // 1) 从 dsh 进程入口反推安装目录（兼容符号链接启动）
  try {
    const entry = await realpath(process.argv[1] ?? '')
    let dir = path.dirname(entry)
    for (let i = 0; i < 10; i++) {
      await addRoot(path.join(dir, 'node_modules', '@deepseek-ai', 'dsh', 'config', 'agent-presets'))
      const parent = path.dirname(dir)
      if (parent === dir) break
      dir = parent
    }
  } catch {
    /* argv[1] 不可读 */
  }

  // 2) npx 缓存安装形态
  const npxRoot = path.join(homedir(), '.npm', '_npx')
  try {
    for (const entry of await readdir(npxRoot)) {
      await addRoot(
        path.join(npxRoot, entry, 'node_modules', '@deepseek-ai', 'dsh', 'config', 'agent-presets'),
      )
    }
  } catch {
    /* 无 npx 缓存 */
  }

  // 3) 显式指定（冒号分隔）
  for (const custom of (process.env.PAPERLAB_PRESET_ROOTS ?? '').split(path.delimiter)) {
    await addRoot(custom)
  }

  // 4) 用户预设目录（$DSH_HOME/.agent-presets）
  await addRoot(
    path.join(process.env.DSH_HOME ?? path.join(homedir(), '.dsh'), '.agent-presets'),
  )

  const seen = new Set<string>()
  const presets: { id: string; name: string; description: string }[] = []
  for (const root of roots) {
    let entries
    try {
      entries = await readdir(root, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || seen.has(entry.name)) continue
      seen.add(entry.name)
      let meta: { name?: string; description?: string } = {}
      try {
        const text = await readFile(path.join(root, entry.name, 'preset.yml'), 'utf8')
        const name = /^name:\s*(.+)$/m.exec(text)
        const description = /^description:\s*(.+)$/m.exec(text)
        meta = {
          name: name?.[1]?.trim(),
          description: description?.[1]?.trim(),
        }
      } catch {
        /* 没有 preset.yml 就用目录名 */
      }
      presets.push({
        id: entry.name,
        name: meta.name ?? entry.name,
        description: meta.description ?? '',
      })
    }
  }
  return presets.sort((a, b) => a.name.localeCompare(b.name))
}

export function apply(ctx: Context, config: Config) {
  const logger = ctx.logger(name)

  // 1) 系统提示词：告诉 agent 论文修订的标准流程与硬性规则
  ctx.systemPrompt.section({
    name: 'paperlab-workflow',
    order: 150,
    text: SYSTEM_PROMPT_SECTION,
  })

  // 2) 工具：读状态 / 应用编辑 / 编译检查 / 提交修订
  registerTools(ctx, config)

  // 3) HTTP 触发端点：工作台把「批注 → 修订」请求发给这里
  const running = new Set<string>()

  const getModelSettings = async () => {
    const current = ctx.agentDefaultModel.currentSelection()
    const providers = ctx.llm.listProviders().map((p) => ({ id: p.id, name: p.name }))
    let models: { id: string; name: string }[] = []
    try {
      models = (await ctx.llm.listModels(current.provider)).map((m) => ({ id: m.id, name: m.name }))
    } catch {
      /* 某些 adapter 不提供目录，允许手填 */
    }
    let efforts: { id: string; name: string }[] = []
    try {
      const resolved = await ctx.llm.resolveModelInfo(current.provider, current.model)
      efforts = (resolved.reasoning?.efforts ?? []).map((e) => ({ id: e.id, name: e.name }))
    } catch {
      /* 无 reasoning 元数据 */
    }
    return {
      current: {
        provider: current.provider,
        model: current.model,
        reasoningEffort: current.reasoningEffort,
      },
      providers,
      models,
      efforts,
    }
  }

  const setModelSettings = async (body: Record<string, unknown>) => {
    const current = ctx.agentDefaultModel.currentSelection()
    const provider = typeof body.provider === 'string' && body.provider ? body.provider : current.provider
    const model = typeof body.model === 'string' && body.model ? body.model : current.model
    const effortRaw = body.reasoningEffort
    const reasoningEffort =
      typeof effortRaw === 'string' && effortRaw
        ? ReasoningEffortId(effortRaw)
        : undefined // 空字符串 = 清空，使用模型默认思考强度
    const next = { provider, model, reasoningEffort }
    await ctx.agentDefaultModel.saveSelection(next)
    return { current: next }
  }

  const listModels = async (provider: string) => {
    try {
      return {
        models: (await ctx.llm.listModels(provider)).map((m) => ({ id: m.id, name: m.name })),
      }
    } catch {
      return { models: [] }
    }
  }

  const listEfforts = async (provider: string, model: string) => {
    try {
      const resolved = await ctx.llm.resolveModelInfo(provider, model)
      return {
        efforts: (resolved.reasoning?.efforts ?? []).map((e) => ({ id: e.id, name: e.name })),
      }
    } catch {
      return { efforts: [] }
    }
  }

  const listPresets = async () => ({ presets: await listPresetDirectories() })

  const server = startTriggerServer({
    port: config.triggerPort,
    onLog: (level, message) => {
      logger[level](message)
    },
    onGetModelSettings: getModelSettings,
    onSetModelSettings: setModelSettings,
    onListModels: listModels,
    onListEfforts: listEfforts,
    onListPresets: listPresets,
    onRevise: async (req) => {
      const projectDir = await backend.validateProjectDir(req.projectDir)
      if (running.has(projectDir)) {
        return { accepted: false, message: '该项目已有一轮修订正在进行' }
      }

      const sessionId = SessionId(`paperlab-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`)
      const dot = path.join(projectDir, '.paperlab')
      await mkdir(dot, { recursive: true })

      // 记录修订基线，提交工具据此计算 changedFiles 与 diff
      const baseCommit = await backend.currentHead(projectDir)
      const requestFile = path.join(dot, 'revision-request.json')
      const existing = await readJson(requestFile)
      await writeFile(
        requestFile,
        JSON.stringify(
          { ...existing, projectDir, instruction: req.instruction, baseCommit },
          null,
          2,
        ),
        'utf8',
      )

      const selection = ctx.agentDefaultModel.currentSelection()
      const handle = await ctx.agents.create({
        sessionId,
        meta: {
          cwd: projectDir,
          ...(req.preset ? { agentPreset: req.preset } : {}),
        },
        agentOptions: {
          provider: selection.provider,
          model: selection.model,
        },
        // 把 dsh 里保存的完整模型选择（含 reasoning effort/思考强度）
        // 安装到本次修订 agent 的请求组装上，而不是只复制 provider/model。
        setup: (agentCtx) => {
          installModelSelection(agentCtx, {
            current: selection,
            assembled: selection,
          })
        },
      })

      // 实时轨迹：把该 session 的事件流写入 .paperlab/revision-trace.jsonl
      const traceFile = path.join(dot, 'revision-trace.jsonl')
      await writeFile(traceFile, '', 'utf8')
      const callNames = new Map<string, string>()
      const offTrace = ctx.on('session/event', (session, event) => {
        if (session.id !== sessionId) return
        const entry = toTraceEntry(event, callNames)
        if (entry) void appendTrace(traceFile, { t: Date.now(), ...entry })
      })

      running.add(projectDir)
      handle.agent.followup(
        createUserMessage({
          content: [
            { type: 'text', text: buildRevisionPrompt(projectDir, req.instruction) },
          ],
          source: { kind: 'user' },
        }),
      )
      logger.info(`修订开始：${projectDir}（session ${sessionId}）`)

      void (async () => {
        const resultFile = path.join(dot, 'revision-result.json')
        try {
          await handle.agent.whenIdle()

          // agent 未调用 paperlab_finish_revision 时自动收尾
          try {
            await access(resultFile)
          } catch {
            const turnError = lastTurnError(handle.agent.session.events)
            const head = await backend.currentHead(projectDir)
            await writeFile(
              resultFile,
              JSON.stringify(
                turnError
                  ? {
                      revisionId: '',
                      summary: '',
                      error: turnError,
                      resolvedAnnotationIds: [],
                      changedFiles: [],
                      baseCommit,
                      headCommit: baseCommit,
                      finishedAt: new Date().toISOString(),
                      note: 'turn-error',
                    }
                  : {
                      revisionId: head,
                      summary: 'AI 修订完成（agent 未显式调用提交工具，已自动收尾）',
                      resolvedAnnotationIds: [],
                      changedFiles: [],
                      baseCommit,
                      headCommit: head,
                      finishedAt: new Date().toISOString(),
                      note: 'auto-finish',
                    },
                null,
                2,
              ),
              'utf8',
            )
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          logger.error(`修订失败：${message}`)
          await writeFile(
            resultFile,
            JSON.stringify(
              {
                revisionId: '',
                summary: '',
                error: message,
                resolvedAnnotationIds: [],
                changedFiles: [],
                baseCommit,
                headCommit: baseCommit,
                finishedAt: new Date().toISOString(),
              },
              null,
              2,
            ),
            'utf8',
          )
        } finally {
          running.delete(projectDir)
          offTrace()
          await handle.dispose().catch(() => undefined)
          logger.info(`修订会话结束：${sessionId}`)
        }
      })()

      return {
        accepted: true,
        sessionId,
        message: `已受理，DeepSeek agent 开始修订（session ${sessionId}）`,
      }
    },
  })

  ctx.effect(() => () => {
    server.close()
  })
}
