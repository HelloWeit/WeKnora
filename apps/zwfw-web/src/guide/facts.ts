import { emptyContext, object, rows, text } from './shape'
import type { Card, Context, Fields, GuideQuestion, Point, Provenance, Turn } from './shape'
import { readGraph, readGraphQuestion } from './graph'
import { entryChannels, readConditions, readEntries, readFact, readGuideTree, readMaterials, readPlaces, readPoint, readProvenance } from './receipts'

const tools = [
  'search_handleable', 'get_guide_overview', 'list_materials', 'get_handling_entry',
  'get_scene', 'get_item', 'query_ontology_graph',
] as const
type FactTool = (typeof tools)[number]

export function factTool(name: unknown): FactTool | undefined {
  const value = text(name)
  const direct = tools.find(tool => tool === value)
  if (direct || !value.startsWith('mcp_')) return direct
  const normalized = value.replace(/_[0-9a-f]{16}$/i, '')
  return tools.find(tool => normalized.endsWith('_' + tool))
}

const reasons: Readonly<Record<string, string>> = {
  no_match: '本次查询范围内没有匹配的已发布事项。',
  not_found: '当前发布范围内未找到该对象。',
  suspended: '该办理点已暂停办理。',
  cancelled: '该办理点已取消办理。',
  status_unknown: '办理状态尚未明确，暂不提供入口。',
  entry_unavailable: '所选渠道没有已发布的办理入口。',
  needs_clarification: '请补充实际办理地、事项或情形。',
  unavailable: '上游暂时无法查询，请稍后重试。',
}
const inactive = ['suspended', 'cancelled', 'status_unknown']

export function samePoint(a: Point | undefined, b: Point) {
  return a?.id === b.id && a.region.code === b.region.code
}
function samePublication(a: Provenance | undefined, b: Provenance) {
  return a?.release === b.release && a.source === b.source
}
const administrativeSuffixes = new Set('省市县区旗州盟')
function regionNameMatches(value: unknown, name: string) {
  if (value === name) return true
  // Search may echo a suffix-free name in a structured region field.
  return typeof value === 'string' && value === name.slice(0, -1) &&
    administrativeSuffixes.has(name.slice(-1)) && !administrativeSuffixes.has(value.slice(-1)) &&
    /^\p{Script=Han}{2,}$/u.test(value)
}
function regionMatches(value: unknown, point: Point) {
  if (value == null || value === '') return true
  const { code, name } = point.region
  const region = object(value)
  return value === code || regionNameMatches(value, name) ||
    (region.code === code && (!region.name || regionNameMatches(region.name, name)))
}
function clearPoint(ctx: Context) {
  Object.assign(ctx, emptyContext(), {
    point: undefined, provenance: undefined, candidateProvenance: undefined,
    materials: undefined, situation: undefined, outcomeId: undefined, graph: undefined,
  })
}
function acceptPoint(ctx: Context, turn: Turn, point: Point, prov: Provenance) {
  const previous = ctx.provenance
  if (samePoint(ctx.point, point) && samePublication(previous, prov) && previous) {
    point = { ...point, standard: point.standard || ctx.point!.standard }
    const refs = new Map([...previous.refs, ...prov.refs].map(ref => [JSON.stringify(ref), ref]))
    prov = { ...prov, refs: [...refs.values()] }
  } else {
    clearPoint(ctx)
    turn.cards = turn.cards.filter(card => card.kind === 'notice')
  }
  Object.assign(ctx, { point, provenance: prov, candidates: [], candidateProvenance: undefined })
}

export function selectCandidate(ctx: Context, turn: Turn, values: string[]) {
  const points = ctx.candidates.filter(point =>
    values.includes(point.region.code) || values.includes(point.region.name))
  if (points.length === 1 && ctx.candidateProvenance) acceptPoint(ctx, turn, points[0], ctx.candidateProvenance)
}

function appendChoices(turn: Turn, questions: GuideQuestion[], selected: string | undefined, basis: Partial<Card>) {
  for (const question of questions) {
    const published = question.options.flatMap(option => option.outcomes)
    const outcomes = [...new Map(published.map(outcome => [outcome.id, outcome])).values()]
    if (outcomes.length < 2 && !outcomes.some(outcome => outcome.id === selected)) continue
    turn.cards.push({ ...basis, kind: 'situations', title: question.question, note: question.description, outcomes })
  }
}

export function applyFact(ctx: Context, turn: Turn, name: unknown, success: boolean, payload: Fields, args: Fields = {}) {
  const tool = factTool(name)
  if (!tool || turn.interrupted || turn.completed) return
  function notice(status: string, note: string, provenance?: Provenance) {
    if (status !== 'no_match' && status !== 'not_found') ctx.notice = note
    turn.cards = turn.cards.filter(card => card.kind !== 'notice' || card.status === 'guide_clarification')
    turn.cards.push({ kind: 'notice', title: '查询提示', status, note, provenance })
  }
  const invalid = (note = '本次结果缺少可核对的发布事实，请重新查询。') => notice('invalid', note)
  if (!success) return notice('query_failed', '这次暂时无法查询，可以重新查询。')
  const fact = readFact(payload)
  if (!fact) return invalid()
  const data = object(fact.data)
  const scope = object(fact.scope)
  const prov = readProvenance(fact)
  const status = text(fact.status)
  if (args.sourceId && args.sourceId !== scope.sourceId) return invalid()
  const inScope = (point: Point) => regionMatches(scope.region, point) && regionMatches(args.region, point)
  // Older history can omit the call arguments. Search echoes regionHint in its receipt scope.
  const scopeRegion = object(scope.region)
  const searchRegion = text(args.regionHint) || text(scope.region) ||
    text(scopeRegion.code) || text(scopeRegion.name)
  const channel = text(scope.channel) || text(args.channel)
  const missingChannel = tool === 'get_handling_entry' && status === 'entry_unavailable' && entryChannels.includes(channel)

  if (status !== 'ok' && !(tool === 'search_handleable' && status === 'needs_clarification') && !missingChannel) {
    if (tool === 'search_handleable' && status === 'no_match' && ctx.point &&
      searchRegion && !regionMatches(searchRegion, ctx.point)) {
      clearPoint(ctx)
      turn.cards = turn.cards.filter(card => card.kind === 'notice')
    }
    if (prov && inactive.includes(status) && ctx.point && inScope(ctx.point)) {
      const rowsWithStatus = [object(data.handlingPoint), object(data.item),
        ...rows(data.implementations), ...rows(data.unavailableMatches)]
      if (rowsWithStatus.some(row => {
        const point = readPoint(row)
        return point && samePoint(ctx.point, point) && point.status !== 'active'
      })) {
        clearPoint(ctx)
        turn.cards = turn.cards.filter(card => card.kind === 'notice')
      }
    }
    return notice(status, Object.hasOwn(reasons, status) ? reasons[status] : '当前办理状态无法核实。', prov)
  }
  if (!prov) {
    if (status === 'needs_clarification' && !rows(data.candidates).length)
      return notice(status, reasons[status])
    return invalid()
  }

  function publish(card: Card) {
    ctx.notice = ''
    turn.cards = turn.cards.filter(old => old.kind !== card.kind &&
      (old.kind !== 'notice' || old.status === 'guide_clarification'))
    turn.cards.push(card)
  }
  const basis = (point: Point) => ({
    targetId: point.id, regionCode: point.region.code, regionName: point.region.name, provenance: prov,
  })

  if (tool === 'search_handleable') {
    const candidates = rows(data.candidates)
    const points = candidates.map(readPoint).filter((point): point is Point =>
      !!point && point.status === 'active' && point.availability === 'ok' &&
      inScope(point) && regionMatches(args.regionHint, point))
    if (!points.length) return status === 'needs_clarification'
      ? notice(status, reasons[status], prov) : invalid('返回的候选缺少可核对的办理点或区划。')
    const [first] = points
    const single = candidates.length === 1 && (data.candidateCount === undefined || data.candidateCount === 1)
    const selected = single && (!!searchRegion || samePoint(ctx.point, first))
    if (selected) acceptPoint(ctx, turn, first, prov)
    else Object.assign(ctx, { candidates: points, candidateProvenance: prov })
    return publish({
      kind: 'candidates', title: selected ? '已匹配办理事项' : '请选择办理点',
      note: selected ? '' : '可以点选办理点，也可以补充办理地。',
      status: selected ? undefined : 'needs_clarification', points, provenance: prov,
    })
  }

  const handling = object(data.handlingPoint)
  if (tool === 'get_guide_overview') {
    const point = readPoint(handling)
    // A pending candidate needs an explicit matching region in the tool arguments.
    if (point && !ctx.point && ctx.candidates.length > 0 &&
      (!args.region || !regionMatches(args.region, point))) return
    if (!point || !prov.refs.length || !inScope(point) || point.status !== 'active' ||
      !['ok', 'entry_unavailable'].includes(point.availability) ||
      (args.handlingPointId && args.handlingPointId !== point.id)) return invalid('本次办理概览与发布范围无法核对。')
    acceptPoint(ctx, turn, point, prov)
    ctx.conditions = readConditions(data.conditions)
    ctx.guideTree = readGuideTree(data.guideTree)
    const entries = readEntries(point.availability === 'ok' ? object(data.entries) : {})
    Object.assign(ctx, entries)
    turn.cards = turn.cards.filter(card => !['candidates', 'situations', 'details', 'entry'].includes(card.kind))
    publish({
      ...basis(point), kind: 'overview', title: '已发布办理概览', note: '', points: [point],
      lines: ctx.conditions, ...entries,
    })
    appendChoices(turn, ctx.guideTree, ctx.outcomeId, basis(point))
    return
  }

  const point = ctx.point
  if (!point || !inScope(point) || !samePublication(ctx.provenance, prov))
    return invalid(point ? '本次结果与当前办理点、区划或发布版本不一致。' : '请先核对办理点与办理区划。')

  if (tool === 'list_materials') {
    const target = text(object(data.target).objectId)
    const requestedTarget = text(args.handlingPointId) || text(args.sceneId) || text(args.itemId)
    const outcome = text(args.selectedOutcomeId)
    const scoped = !!scope.region
    const list = readMaterials(data.materials)
    if (!list || !target || (requestedTarget && requestedTarget !== target) ||
      (target !== point.id && !(scoped && target === point.standard)) ||
      (args.expectedReleaseId && args.expectedReleaseId !== prov.release) ||
      (outcome && (args.expectedReleaseId !== prov.release || args.handlingPointId !== point.id ||
        !scoped || rows(data.materials).some(row => row.scopeLevel === 'outcome' && row.ownerObjectId !== outcome))))
      return invalid('材料结果与当前办理点或情形无法核对，请重新查询。')
    acceptPoint(ctx, turn, point, prov)
    ctx.materials = list
    ctx.outcomeId = outcome || undefined
    ctx.situation = outcome ? list.find(row => row.outcome)?.outcome ||
      ctx.guideTree.flatMap(question => question.options.flatMap(option => option.outcomes))
        .find(option => option.id === outcome)?.name : undefined
    return publish({
      ...basis(point), kind: 'materials', title: '材料清单',
      note: list.length ? '' : '本次查询未列出材料。', materials: list,
    })
  }

  if (tool === 'get_handling_entry') {
    const published = readPoint(handling)
    if (!published || !samePoint(point, published) || published.status !== 'active' ||
      published.availability !== (missingChannel ? 'entry_unavailable' : 'ok') ||
      (args.handlingPointId && args.handlingPointId !== point.id) ||
      (channel && !entryChannels.includes(channel)) || (args.channel && args.channel !== channel))
      return invalid('当前办理点或渠道状态无法核实，暂不提供本次跳转。')
    acceptPoint(ctx, turn, { ...published, availability: point.availability }, prov)
    const entries = readEntries(object(handling.entries), channel, missingChannel)
    const note = missingChannel || (!entries.links.length && !entries.places.length) ? reasons.entry_unavailable : ''
    Object.assign(ctx, entries)
    publish({ ...basis(point), kind: 'entry', title: '办理窗口与入口', status, note, ...entries })
    ctx.notice = note
    return
  }

  if (tool === 'query_ontology_graph') {
    const center = text(data.centerId)
    if (!prov.refs.length || (args.objectId && args.objectId !== center))
      return invalid('本次关系与当前对象或发布依据无法核对。')
    const member = rows(data.nodes).find(node => node.objectId === point.id)
    if (member && member.status && member.status !== 'active' && regionMatches(member.region, point)) {
      const reason = inactive.includes(text(member.status)) ? text(member.status) : 'status_unknown'
      clearPoint(ctx)
      turn.cards = turn.cards.filter(card => card.kind === 'notice')
      return notice(reason, reasons[reason], prov)
    }
    const question = readGraphQuestion(data, point)
    if (question) {
      acceptPoint(ctx, turn, point, prov)
      ctx.guideTree = [...ctx.guideTree.filter(row => row.id !== question.id), question]
      turn.cards = turn.cards.filter(card => card.kind !== 'situations')
      return appendChoices(turn, ctx.guideTree, ctx.outcomeId, basis(point))
    }
    const known = ctx.graph?.nodes.find(node => node.id === center)
    const graph = readGraph(data, point, known?.id)
    if (!graph) {
      const treeNodes = ctx.guideTree.flatMap(row => row.options.flatMap(option =>
        [option.id, ...option.outcomes.map(outcome => outcome.id)]))
      if (!treeNodes.includes(center)) invalid('本次关系与当前对象、办理区划或发布依据无法核对。')
      return
    }
    acceptPoint(ctx, turn, point, prov)
    if (!ctx.places.length && member?.status === 'active' && object(member.region).code === point.region.code)
      ctx.places = readPlaces(object(member.properties).handlingPlaces)
    ctx.graph = graph
    return publish({ ...basis(point), kind: 'graph', title: '已发布关系', note: '', graph })
  }

  const main = object(data[tool === 'get_item' ? 'item' : 'scene'])
  const requested = tool === 'get_item' ? args.itemId : args.sceneId
  const implementation = [main, ...rows(data.implementations)].find(row => {
    const parsed = readPoint(row)
    return parsed && samePoint(point, parsed) && parsed.status === 'active'
  })
  if (!implementation || (requested && requested !== main.objectId) ||
    (main.objectId && main.objectId !== point.id && point.standard && main.objectId !== point.standard))
    return invalid('详情与当前办理点的状态无法核对。')
  const standard = main.objectId === point.standard ? main : {}
  const lines = readConditions([implementation.acceptCondition, ...rows(implementation.publishedConditions),
    standard.acceptCondition, ...rows(standard.publishedConditions)])
  acceptPoint(ctx, turn, point, prov)
  ctx.conditions = lines
  publish({
    ...basis(point), kind: 'details', title: '办理条件',
    note: lines.length ? '供办理前自查。' : '本次结果未提供条件原文。', lines,
  })
}
