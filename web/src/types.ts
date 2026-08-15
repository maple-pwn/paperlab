export interface PdfTextRun {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface PdfTextPage {
  page: number
  width: number
  height: number
  runs: PdfTextRun[]
}

export interface PdfTextLayer {
  pages: PdfTextPage[]
}

export interface ProviderInfo {
  id: string
  name: string
}

export interface ModelInfo {
  id: string
  name: string
}

export interface EffortInfo {
  id: string
  name: string
}

export interface ModelSettingsData {
  current: {
    provider: string
    model: string
    reasoningEffort?: string
  }
  providers: ProviderInfo[]
  models: ModelInfo[]
  efforts: EffortInfo[]
}

export interface PresetInfo {
  id: string
  name: string
  description: string
}

export interface PresetsData {
  presets: PresetInfo[]
}

export interface ProjectInfo {
  id: string
  name: string
  dir?: string
  aiPreset?: string | null
  createdAt: string
  mainTex: string
  files: string[]
  lastCompiled: string | null
  compileOk: boolean
  compileMethod: string | null
  revisionCount: number
  revisionRunning: boolean
  annotations: number
}

export type AnnotationKind = 'suggestion' | 'issue' | 'question'

export interface Annotation {
  id: string
  pid?: string
  excerpt: string
  comment: string
  kind: AnnotationKind
  status: 'open' | 'resolved'
  createdAt: string
  resolvedIn?: string | null
  resolvedAt?: string | null
  reanchored?: boolean
  page?: number
  rect?: [number, number, number, number]
}

export interface Paragraph {
  pid: string
  text: string
}

export interface CompileResult {
  ok: boolean
  pdfTool: string
  htmlTool: string
  paragraphCount: number
  log: string
}

export interface CommitInfo {
  id: string
  shortId: string
  date: string
  subject: string
}

export interface RevisionResult {
  revisionId: string
  summary: string
  resolvedAnnotationIds: string[]
  changedFiles: string[]
  baseCommit?: string
  headCommit?: string
  finishedAt: string
  logTail?: string
  note?: string
  error?: string
}

export interface TraceEntry {
  t?: number
  kind:
    | 'text'
    | 'reasoning'
    | 'tool-call'
    | 'tool-result'
    | 'turn-start'
    | 'turn-end'
    | 'step-start'
    | 'step-end'
    | 'finish'
  text?: string
  name?: string
  callId?: string
  args?: string
  ok?: boolean
  error?: string
  turn?: number
  step?: number
  reason?: string
}

export interface TraceData {
  lines: string[]
  after: number
  done: boolean
}

export interface RevisionStatus {
  status: 'idle' | 'running' | 'done'
  request: { instruction: string; requestedAt: string } | null
  result: RevisionResult | null
  diff: string
}

export interface RevisionsData {
  commits: CommitInfo[]
  pending: { instruction: string; requestedAt: string } | null
  latestResult: RevisionResult | null
}

export interface SelectedParagraph {
  pid: string
  excerpt: string
  x: number
  y: number
}
