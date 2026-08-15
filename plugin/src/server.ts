/** dsh-paperlab 内嵌 HTTP 触发服务器：接收工作台发来的修订请求。 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

export interface RevisionRequest {
  projectDir: string
  instruction: string
}

export interface RevisionAcceptance {
  accepted: boolean
  sessionId?: string
  message: string
}

export interface TriggerServerOptions {
  port: number
  onRevise: (req: RevisionRequest) => Promise<RevisionAcceptance>
  onLog: (level: 'info' | 'error', message: string) => void
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body, null, 2)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
  })
  res.end(text)
}

async function readBody(req: IncomingMessage, limit = 1_000_000): Promise<string> {
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buf.length
    if (size > limit) throw new Error('请求体过大')
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export function startTriggerServer(options: TriggerServerOptions) {
  const server = createServer(async (req, res) => {
    const url = req.url ?? '/'
    try {
      if (req.method === 'GET' && url.startsWith('/api/health')) {
        sendJson(res, 200, { ok: true, plugin: 'dsh-paperlab', version: '0.1.0' })
        return
      }
      if (req.method === 'POST' && url === '/api/revisions') {
        const raw = await readBody(req)
        let payload: RevisionRequest
        try {
          payload = JSON.parse(raw) as RevisionRequest
        } catch {
          sendJson(res, 400, { detail: '请求体不是合法 JSON' })
          return
        }
        if (typeof payload?.projectDir !== 'string' || !payload.projectDir) {
          sendJson(res, 400, { detail: '缺少 projectDir' })
          return
        }
        const acceptance = await options.onRevise({
          projectDir: payload.projectDir,
          instruction: typeof payload.instruction === 'string' ? payload.instruction : '',
        })
        if (!acceptance.accepted) {
          sendJson(res, 409, { detail: acceptance.message })
          return
        }
        sendJson(res, 202, acceptance)
        return
      }
      sendJson(res, 404, { detail: `未知端点：${req.method} ${url}` })
    } catch (err) {
      options.onLog('error', err instanceof Error ? err.message : String(err))
      sendJson(res, 500, { detail: err instanceof Error ? err.message : String(err) })
    }
  })

  server.on('error', (err) => {
    options.onLog('error', `HTTP 触发服务器异常：${err.message}`)
  })
  server.listen(options.port, '127.0.0.1', () => {
    options.onLog('info', `HTTP 触发端点已就绪：http://127.0.0.1:${options.port}/api/revisions`)
  })

  return server
}
