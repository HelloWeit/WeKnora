import { applyEvent, startTurn } from '../src/guide/transcript'
import type { Fields, HistoryMessage, State, Turn } from '../src/guide/shape'

export const source = 'public-fixture'
export const panelHash = 'e'.repeat(64)
export const west = {
  handlingPointId: 'a'.repeat(64),
  objectType: 'scene_implementation',
  standardObjectId: 'sample-standard',
  name: '测试公共服务',
  region: { code: '990101', name: '青川测试区' },
  itemStatus: 'active',
  availability: 'ok',
}
export const east = {
  ...west,
  handlingPointId: 'b'.repeat(64),
  region: { code: '990102', name: '云溪测试区' },
}
export const question = {
  questionId: panelHash,
  question: '您这次属于哪种办理情形？',
  description: '请选择对应的发布情形。',
  options: [
    { optionId: 'first', optionLabel: '首次申请', outcomes: [
      { outcomeId: 'first-result', outcomeName: '首次办理', hasMaterials: true },
    ] },
    { optionId: 'second', optionLabel: '更新申请', outcomes: [
      { outcomeId: 'second-result', outcomeName: '更新记录', hasMaterials: false },
      { outcomeId: 'inactive', outcomeName: '过期办理', status: 'suspended', hasMaterials: true },
    ] },
    { optionId: 'missing', optionLabel: '情况待核实', outcomes: [] },
  ],
}
export const deadEnd = {
  questionId: 'missing-question', question: '未覆盖的情形',
  hasPublishedOutcome: false, options: [question.options[0]],
}

export function receipt(data: Fields, scope: Fields = {}, patch: Fields = {}) {
  return {
    structured_content: {
      status: 'ok',
      releaseId: 'V5',
      observedAt: '2026-12-10T08:00:00Z',
      scope: { sourceId: source, ...scope },
      sourceRefs: [{ sourceId: scope.sourceId || source, snapshotId: panelHash, objectId: panelHash }],
      data, ...patch,
    },
  }
}
export const overviewData = (point = west) => ({
  handlingPoint: point,
  conditions: ['已发布条件原文', { originalText: '适用范围自查' }, '已发布条件原文'],
  entries: {
    onlineUrls: { pc: 'https://example.invalid/' + point.region.code, mobile: 'not-a-web-address' },
    handlingPlaces: [{ name: point.region.name + '政务窗口', address: '测试地址', officeHours: '工作日 9:00—17:00' }],
  },
  guideTree: { questions: [question, deadEnd] },
})
export const materialData = (point = west) => ({
  target: { objectId: point.handlingPointId },
  materials: [
    { materialName: '合成申请表', form: '纸质', necessity: true, copies: { originalCopies: 2, copyCopies: 0 } },
    { materialName: '申请补充说明', necessity: false, copies: { originalCopies: 1 } },
  ],
})
export function call(tool: string, data: Fields, args: Fields = {}, success = true) {
  return {
    name: 'mcp_facts_' + tool + '_0123456789abcdef',
    target: { tool_name: tool, args },
    result: { success, data },
  }
}
export type ToolCall = ReturnType<typeof call>
export const search = (point = west) => call('search_handleable',
  receipt({ candidates: [point] }, { region: point.region.code }), { regionHint: point.region.code })
export const overview = (point = west, patch: Fields = {}) => call('get_guide_overview',
  receipt(overviewData(point), { region: point.region.code }, patch),
  { handlingPointId: point.handlingPointId, region: point.region.code })
export const materials = (point = west) => call('list_materials',
  receipt(materialData(point), { region: point.region.code }), { handlingPointId: point.handlingPointId })

export function toolEvent(state: State, turn: Turn, call: ToolCall, withTarget = true) {
  applyEvent(state, turn, { response_type: 'tool_call',
    data: { tool_name: call.name, tool_call_id: call.name, arguments: call.target.args } })
  applyEvent(state, turn, { response_type: 'tool_result', data: {
    tool_name: call.name, tool_call_id: call.name, success: call.result.success, ...call.result.data,
    ...(withTarget ? { target: call.target } : {}),
  } })
}

export function historyTurn(id: string, input: string, answer: string, calls: ToolCall[]): HistoryMessage[] {
  return [
    { id: 'question-' + id, role: 'user', content: input },
    { id, role: 'assistant', content: answer, is_completed: true, agent_steps: [{ tool_calls: calls }] },
  ]
}
export function liveTurn(state: State, id: string, input: string, answer: string, calls: ToolCall[]) {
  const turn = startTurn(state, input, id)
  for (const result of calls) toolEvent(state, turn, result, false)
  applyEvent(state, turn, { response_type: 'answer', content: answer })
  applyEvent(state, turn, { response_type: 'complete' })
  return turn
}
