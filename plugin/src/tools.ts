/** 注册给 DeepSeek Harness agent 的 PaperLab 专用工具。 */
import type { Context } from '@deepseek-ai/cordis'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { defineTool } from '@deepseek-ai/dsh-tools'

import * as backend from './backend.ts'

export interface PaperLabConfig {
  triggerPort: number
  latexCommand: string
  maxCompileTimeoutSec: number
}

const renderText = (value: unknown): ContentBlock[] => [
  { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) },
]

export function registerTools(ctx: Context, config: PaperLabConfig): void {
  ctx.tools.register(
    defineTool({
      name: 'paperlab_read_state',
      description:
        '读取 PaperLab 论文项目的当前状态：所有 LaTeX/BibTeX 源文件内容、批注列表与编译状态。修改论文前必须先调用本工具。',
      parameters: {
        projectDir: {
          type: 'string',
          required: true,
          description: '论文项目的绝对路径',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            projectDir: { type: 'string', description: '项目绝对路径' },
            mainTex: { type: 'string', description: '主 tex 文件相对路径' },
            files: {
              type: 'array',
              description: '论文源文件',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  path: { type: 'string', description: '相对路径' },
                  content: { type: 'string', description: '文件内容' },
                },
              },
            },
            annotations: {
              type: 'array',
              description: '全部批注（只处理 status=open）',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  id: { type: 'string' },
                  pid: { type: 'string', description: '预览段落锚点' },
                  excerpt: { type: 'string', description: '被批注段落的文本摘要' },
                  comment: { type: 'string', description: '批注内容' },
                  kind: { type: 'string', description: 'suggestion | issue | question' },
                  status: { type: 'string', description: 'open | resolved' },
                },
              },
            },
            compileOk: { type: 'boolean', description: '最近一次编译是否成功' },
          },
        },
        render: (_args, value) => renderText(value),
      },
      async execute(args) {
        const state = await backend.readProjectState(args.projectDir)
        return {
          projectDir: state.projectDir,
          mainTex: state.mainTex,
          files: state.files,
          annotations: state.annotations.map((a) => ({
            id: a.id,
            pid: a.pid,
            excerpt: a.excerpt,
            comment: a.comment,
            kind: a.kind,
            status: a.status,
          })),
          compileOk: state.compileOk,
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'paperlab_apply_edits',
      description:
        '对论文项目中的源文件应用一组文本编辑。每条编辑的 find 必须是目标文件中的原文逐字摘录且唯一匹配；replace 为替换后的文本。工具会拒绝找不到或匹配不唯一的编辑。',
      parameters: {
        projectDir: {
          type: 'string',
          required: true,
          description: '论文项目的绝对路径',
        },
        edits: {
          type: 'array',
          required: true,
          description: '要应用的一组编辑',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              path: {
                type: 'string',
                required: true,
                description: '相对项目目录的文件路径（如 main.tex）',
              },
              find: {
                type: 'string',
                required: true,
                description: '文件中需要替换的原文（必须唯一匹配）',
              },
              replace: {
                type: 'string',
                required: true,
                description: '替换后的新文本',
              },
            },
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            appliedCount: { type: 'integer', description: '成功应用的编辑数' },
            outcomes: {
              type: 'array',
              description: '每条编辑的结果',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  path: { type: 'string' },
                  ok: { type: 'boolean' },
                  message: { type: 'string' },
                },
              },
            },
          },
        },
        render: (_args, value) => renderText(value),
      },
      async execute(args) {
        return backend.applyEdits(args.projectDir, args.edits)
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'paperlab_compile_check',
      description:
        '在论文项目目录中运行配置好的 LaTeX 编译命令（默认 latexmk -pdf），验证修改后的论文可以编译。返回是否成功以及日志尾部。',
      parameters: {
        projectDir: {
          type: 'string',
          required: true,
          description: '论文项目的绝对路径',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', description: '编译是否成功' },
            tool: { type: 'string', description: '使用的编译命令' },
            logTail: { type: 'string', description: '日志尾部（失败时用于定位错误）' },
          },
        },
        render: (_args, value) => renderText(value),
      },
      async execute(args, exec) {
        return backend.compileCheck(
          args.projectDir,
          config.latexCommand,
          config.maxCompileTimeoutSec,
          exec.signal,
        )
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'paperlab_finish_revision',
      description:
        '完成一轮论文修订：把当前所有改动提交为 git 修订，把指定批注标记为已解决，并写回工作台可读取的修订结果。summary 用中文概括本次修改。',
      parameters: {
        projectDir: {
          type: 'string',
          required: true,
          description: '论文项目的绝对路径',
        },
        summary: {
          type: 'string',
          required: true,
          description: '本次修订的中文摘要',
        },
        resolvedAnnotationIds: {
          type: 'array',
          description: '本次已解决的批注 id 列表',
          items: { type: 'string' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            revisionId: { type: 'string', description: 'git 提交 id' },
            summary: { type: 'string' },
            changedFiles: { type: 'array', items: { type: 'string' } },
            resolvedCount: { type: 'integer' },
            note: { type: 'string' },
          },
        },
        render: (_args, value) => renderText(value),
      },
      async execute(args) {
        return backend.finishRevision(
          args.projectDir,
          args.summary,
          args.resolvedAnnotationIds ?? [],
        )
      },
    }),
  )
}
