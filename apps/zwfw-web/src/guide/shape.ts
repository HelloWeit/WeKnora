export type Fields = Record<string, unknown>

export function object(value: unknown): Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Fields)
    : {}
}
export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}
export function rows(value: unknown): Fields[] {
  return Array.isArray(value) ? value.map(object) : []
}
export function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : []
}

export interface Region {
  code: string
  name: string
}
export interface Point {
  id: string
  objectType?: string
  standard: string
  name: string
  region: Region
  status: string
  availability: string
}
export interface Material {
  name: string
  form: string
  amount: string
  copyNotice: string
  outcome: string
  required: string
}
export interface Entry {
  kind: string
  url: string
}
export interface Place {
  name: string
  address: string
  hours: string
}
export interface Source {
  source: string
  snapshot: string
  object: string
  relation: string
  mapping: string
  version: string
}
export interface Provenance {
  release: string
  source: string
  refs: Source[]
  time: string
}
export interface GraphNode {
  id: string
  name: string
  type: string
}
export interface GraphEdge {
  from: GraphNode
  to: GraphNode
  label: string
  type: string
}
export interface PublishedGraph {
  center: GraphNode
  nodes: GraphNode[]
  groups: { name: string; edges: GraphEdge[] }[]
  sharedMaterials: GraphNode[]
  depth: number
  truncated: boolean
  incomplete: boolean
}
export interface GuideOutcome {
  id: string
  name: string
  hasMaterials?: boolean
}
export interface GuideOption {
  id: string
  label: string
  outcomes: GuideOutcome[]
}
export interface GuideQuestion {
  id: string
  question: string
  description: string
  options: GuideOption[]
}
export interface Card {
  kind: 'candidates' | 'overview' | 'details' | 'materials' | 'entry' | 'situations' | 'notice' | 'graph'
  title: string
  note: string
  graph?: PublishedGraph
  status?: string
  targetId?: string
  regionCode?: string
  regionName?: string
  points?: Point[]
  lines?: string[]
  materials?: Material[]
  links?: Entry[]
  places?: Place[]
  outcomes?: GuideOutcome[]
  provenance?: Provenance
}
export interface Prompt {
  id: string
  question: string
  options: string[]
  multiple: boolean
  free: boolean
  fields: PromptField[]
}
export interface PromptField {
  name: string
  label: string
  options: string[]
  required: boolean
}
export interface PromptAnswer {
  selected?: string[]
  text?: string
  values?: Record<string, string>
  declined?: boolean
}
export interface Turn {
  id: string
  question: string
  questionLabel?: string | null
  answer: string
  cards: Card[]
  completed?: boolean
  closedPromptId?: string
  prompt?: Prompt
  interrupted?: boolean
}
export interface Context {
  point?: Point
  provenance?: Provenance
  candidates: Point[]
  candidateProvenance?: Provenance
  materials?: Material[]
  situation?: string
  outcomeId?: string
  conditions: string[]
  guideTree: GuideQuestion[]
  graph?: PublishedGraph
  links: Entry[]
  places: Place[]
  notice: string
}
export interface State {
  turns: Turn[]
  current: Context
}
export const emptyContext = (): Context => ({
  candidates: [],
  conditions: [],
  guideTree: [],
  links: [],
  places: [],
  notice: '',
})
export const emptyState = (): State => ({ turns: [], current: emptyContext() })

export interface Wire {
  response_type: string
  id?: string
  content?: string
  assistant_message_id?: string
  data?: Fields
}
export interface HistoryMessage {
  id: string
  role: string
  content: string
  created_at?: string
  is_completed?: boolean
  run_state?: string
  pending_prompt?: unknown
  agent_steps?: unknown
}
export interface GuideSuggestion {
  title: string
  ask: string
}
export const quickActionLabels = {
  conditions: '查看办理条件',
  materials: '查看材料清单',
  entry: '查看办理入口',
  relations: '查看已发布关系',
} as const
export type QuickAction = keyof typeof quickActionLabels
export interface GuideOptions {
  suggestions?: GuideSuggestion[]
  quickActions?: QuickAction[]
}
export interface SessionTransport {
  options?: GuideOptions
  validateQuestion?(query: string): string | undefined
  history(): Promise<HistoryMessage[]>
  stream(query: string, onEvent: (event: Wire) => void, signal: AbortSignal): Promise<void>
  resolve(id: string, answer: PromptAnswer): Promise<boolean>
  stop(id: string): Promise<void>
  reset?(): Promise<void>
}
