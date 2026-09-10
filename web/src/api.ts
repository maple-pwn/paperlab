const BASE = import.meta.env.VITE_API_BASE ?? '/api'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  if (resp.status === 204) {
    return undefined as T
  }
  const text = await resp.text()
  let body: unknown = null
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
  }
  if (!resp.ok) {
    const detail =
      typeof body === 'object' && body !== null && 'detail' in body
        ? String((body as { detail: unknown }).detail)
        : String(body ?? resp.statusText)
    throw new Error(detail)
  }
  return body as T
}

const filePath = (relpath: string) =>
  relpath.split('/').map(encodeURIComponent).join('/')

export const api = {
  health: () => request<{ status: string; pluginReachable: boolean }>('/health'),

  listProjects: () => request<import('./types').ProjectInfo[]>('/projects'),
  createProject: (name?: string) =>
    request<import('./types').ProjectInfo>('/projects', {
      method: 'POST',
      body: JSON.stringify({ name: name ?? null }),
    }),
  getProject: (pid: string) =>
    request<import('./types').ProjectInfo>(`/projects/${pid}`),
  deleteProject: (pid: string) =>
    request<{ id: string; name: string; dir: string; deleted: boolean }>(
      `/projects/${pid}`,
      { method: 'DELETE' },
    ),

  readFile: (pid: string, relpath: string) =>
    request<{ path: string; content: string }>(
      `/projects/${pid}/files/${filePath(relpath)}`,
    ),
  writeFile: (pid: string, relpath: string, content: string) =>
    request<{ path: string; bytes: number }>(
      `/projects/${pid}/files/${filePath(relpath)}`,
      { method: 'PUT', body: JSON.stringify({ content }) },
    ),

  compile: (pid: string) =>
    request<import('./types').CompileResult>(`/projects/${pid}/compile`, {
      method: 'POST',
    }),
  upload: async (pid: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    const resp = await fetch(`${BASE}/projects/${pid}/upload`, {
      method: 'POST',
      body: form,
    })
    const text = await resp.text()
    let body: unknown = null
    if (text) {
      try {
        body = JSON.parse(text)
      } catch {
        body = text
      }
    }
    if (!resp.ok) {
      throw new Error(typeof body === 'string' ? body : String(body))
    }
    return body as import('./types').ProjectInfo
  },
  fetchPreview: async (pid: string): Promise<string> => {
    const resp = await fetch(`${BASE}/projects/${pid}/preview`)
    if (!resp.ok) {
      const text = await resp.text()
      throw new Error(text || resp.statusText)
    }
    return resp.text()
  },
  paragraphs: (pid: string) =>
    request<import('./types').Paragraph[]>(`/projects/${pid}/paragraphs`),
  pdfTextLayer: (pid: string) =>
    request<import('./types').PdfTextLayer>(`/projects/${pid}/pdf/text`),

  listAnnotations: (pid: string) =>
    request<import('./types').Annotation[]>(`/projects/${pid}/annotations`),
  createAnnotation: (
    pid: string,
    payload: {
      pid: string
      excerpt: string
      comment: string
      kind: string
      page?: number
      rect?: number[]
    },
  ) =>
    request<import('./types').Annotation>(`/projects/${pid}/annotations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAnnotation: (
    pid: string,
    aid: string,
    patch: Partial<import('./types').Annotation>,
  ) =>
    request<import('./types').Annotation>(
      `/projects/${pid}/annotations/${aid}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
    ),
  deleteAnnotation: (pid: string, aid: string) =>
    request<void>(`/projects/${pid}/annotations/${aid}`, { method: 'DELETE' }),

  revisions: (pid: string) =>
    request<import('./types').RevisionsData>(`/projects/${pid}/revisions`),
  revisionDetail: (pid: string, rev: string) =>
    request<{ commit: string; diff: string }>(`/projects/${pid}/revisions/${rev}`),
  revertRevision: (pid: string, rev: string) =>
    request<{ ok: boolean; head: string; message: string }>(
      `/projects/${pid}/revisions/${rev}/revert`,
      { method: 'POST' },
    ),
  startRevision: (pid: string, instruction: string) =>
    request<{ accepted: boolean; message: string; checkpoint: string | null }>(
      `/projects/${pid}/revisions`,
      { method: 'POST', body: JSON.stringify({ instruction }) },
    ),
  latestRevision: (pid: string) =>
    request<import('./types').RevisionStatus>(`/projects/${pid}/revisions/latest`),
  revisionTrace: (pid: string, after: number) =>
    request<import('./types').TraceData>(`/projects/${pid}/revisions/trace?after=${after}`),

  modelSettings: () =>
    request<import('./types').ModelSettingsData>('/settings/model'),
  saveModelSettings: (payload: {
    provider?: string
    model?: string
    reasoningEffort?: string
  }) =>
    request<{ current: { provider: string; model: string; reasoningEffort?: string } }>(
      '/settings/model',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  listModels: (provider: string) =>
    request<{ models: import('./types').ModelInfo[] }>(
      `/settings/models?provider=${encodeURIComponent(provider)}`,
    ),
  listEfforts: (provider: string, model: string) =>
    request<{ efforts: import('./types').EffortInfo[] }>(
      `/settings/efforts?provider=${encodeURIComponent(provider)}&model=${encodeURIComponent(model)}`,
    ),
  listPresets: () => request<import('./types').PresetsData>('/settings/presets'),
  saveProjectSettings: (pid: string, preset: string | null) =>
    request<import('./types').ProjectInfo>(`/projects/${pid}/settings`, {
      method: 'POST',
      body: JSON.stringify({ preset }),
    }),
}
