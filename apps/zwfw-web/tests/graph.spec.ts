import { describe, expect, it } from 'vitest'
import { applyFact } from '../src/guide/facts'
import { readPoint } from '../src/guide/receipts'
import { readGraph } from '../src/guide/graph'
import { sampleRelations } from '../src/guide/sampleGraph'
import { applyEvent, replay, startTurn } from '../src/guide/transcript'
import { emptyState, type Fields, type HistoryMessage } from '../src/guide/shape'

const row = {
  handlingPointId: 'point',
  standardObjectId: 'standard',
  name: '合成事项',
  objectType: 'scene_implementation',
  region: { code: '990101', name: '青川测试区' },
  itemStatus: 'active',
  availability: 'ok',
}
const point = readPoint(row)!
const fixture = sampleRelations(point, '样例 R03')
const root = () => fixture.around(point.id)
const ask = '我在青川测试区办理合成事项，有哪些联办事项？'
function fact(data: Fields, patch: Fields = {}) {
  return {
    status: 'ok',
    scope: { sourceId: 'source', region: point.region.code },
    releaseId: 'R1',
    sourceRefs: [{ sourceId: 'source', snapshotId: 'snap', objectId: point.id }],
    data,
    ...patch,
  }
}
const search = fact({ candidates: [row] })
const entry = fact({
  handlingPoint: {
    ...row,
    entries: { onlineUrls: { pc: 'https://example.invalid/pc' } },
  },
})
function run(question = ask) {
  const state = emptyState()
  let turn = startTurn(state, question, 'a')
  function send(name: string, f: Fields, success = true) {
    applyFact(state.current, turn, name, success, { structured_content: f })
  }
  send('search_handleable', search)
  return {
    state,
    send,
    get turn() {
      return turn
    },
    next(q: string) {
      turn = startTurn(state, q, 'b')
    },
  }
}
describe('已发布关系、原始方向和实际可达的范围', () => {
  it('中心在终点也按发布方向显示，保留材料要求中间节点', () => {
    const child = point.id + '-a'
    const g = readGraph(fixture.around(child), point, child)!
    const edges = g.groups.flatMap((group) => group.edges)
    expect(
      edges.some((e) => e.from.id === point.id && e.to.id === child && e.label === '联办事项'),
    ).toBe(true)
    expect(edges.some((e) => e.from.id.endsWith('req-a') && e.to.id === child)).toBe(true)
    expect(edges.some((e) => e.from.id.endsWith('req-a') && e.to.id.endsWith('form'))).toBe(true)
  })
  it('只有已返回的两个独立事项引用同一材料才标记共用', () => {
    const center = point.id + '-form',
      data = fixture.around(center)
    expect(readGraph(data, point, center)?.sharedMaterials.map((n) => n.id)).toEqual([center])
    const partial = {
      ...data,
      edges: data.edges.filter((e) => e.to !== point.id + '-b'),
    }
    expect(readGraph(partial, point, center)?.sharedMaterials).toEqual([])
    const sameName = {
      ...data.nodes.find((n) => n.objectId === center)!,
      objectId: 'different',
    }
    const split = {
      ...data,
      nodes: [...data.nodes, sameName],
      edges: data.edges.map((e) =>
        e.from.endsWith('req-b') && e.type === 'requires_material' ? { ...e, to: 'different' } : e,
      ),
    }
    expect(readGraph(split, point, center)?.sharedMaterials).toEqual([])
  })
  it('经办机构和联办分组均沿用返回边', () => {
    const g = readGraph(root(), point)!
    expect(g.groups.map((x) => x.name)).toEqual(['联办事项', '材料关联', '经办机构'])
    expect(g.groups[2].edges.every((e) => e.to.type === 'organization')).toBe(true)
    expect(g.truncated).toBe(true)
    const byType = root()
    byType.edges = byType.edges.map((e) =>
      e.type === 'item_impl_handler'
        ? { ...e, type: 'handled_by', label: 'custom_agency_label' }
        : e,
    )
    const gByType = readGraph(byType, point)!
    expect(
      gByType.groups.find((x) => x.name === '经办机构')?.edges.some((e) => e.type === 'handled_by'),
    ).toBe(true)
  })
  it.each([0, 3, '2'])('拒绝深度 %s', (depth) => {
    expect(readGraph({ ...root(), depth }, point)).toBeUndefined()
  })
  it.each([{ centerId: 'unknown' }, { nodes: null }, { edges: {} }, { truncated: 'true' }])(
    '拒绝无效图 %j',
    (patch) => {
      expect(readGraph({ ...root(), ...patch }, point)).toBeUndefined()
    },
  )
  it('一跳和不连通的支路均不能把范围外的边带入视图', () => {
    const data = root(),
      g = readGraph({ ...data, depth: 1 }, point)!
    expect(
      g.groups.flatMap((x) => x.edges).every((e) => e.from.id === point.id || e.to.id === point.id),
    ).toBe(true)
    expect(g.nodes.some((n) => n.id.endsWith('req-a'))).toBe(false)
  })
  it('未知端点和其他区划的实施对象不补边，仍可展示已核对部分', () => {
    const data = root()
    const nodes = data.nodes.map((n) =>
      n.objectId.endsWith('-a') ? { ...n, region: { code: '990102' } } : n,
    )
    const g = readGraph(
      {
        ...data,
        nodes,
        edges: [...data.edges, { from: point.id, to: 'missing', type: 'joint_item_impl' }],
      },
      point,
    )!
    expect(g.incomplete).toBe(true)
    expect(g.nodes.some((n) => n.id === 'missing' || n.id.endsWith('-a'))).toBe(false)
  })
  it('重复 ID 不冒充中心，无边与截断分开表达', () => {
    const data = root()
    expect(readGraph({ ...data, nodes: [...data.nodes, data.nodes[0]] }, point)).toBeUndefined()
    const g = readGraph({ ...data, edges: [], truncated: false }, point)!
    expect([g.center.id, g.groups, g.truncated]).toEqual([point.id, [], false])
  })
  it('标准对象为中心时须有与当前实施点相连的真实实施关系', () => {
    const data = root(),
      standard = {
        objectId: point.standard,
        name: '标准事项',
        objectType: 'scene',
      }
    const graph = {
      ...data,
      centerId: standard.objectId,
      nodes: [...data.nodes, standard],
    }
    expect(readGraph(graph, point)).toBeUndefined()
    const edge = {
      from: point.id,
      to: point.standard,
      type: 'scene_impl_of',
      label: '实施',
    }
    expect(readGraph({ ...graph, edges: [...graph.edges, edge] }, point)?.center.id).toBe(
      point.standard,
    )
  })
})

describe('关系回执的实时与历史兼容', () => {
  it('旧网关 JSON 文本回执与历史代理名可用，关系保留独立引用', () => {
    const r = run()
    const encoded = { content_items: [{ type: 'text', text: JSON.stringify(fact(root())) }] }
    applyEvent(r.state, r.turn, { response_type: 'tool_result',
      data: { tool_name: 'mcp_x_query_ontology_graph', success: true, ...encoded } })
    const history: HistoryMessage[] = [
      { id: 'u', role: 'user', content: ask },
      { id: 'a', role: 'assistant', content: '', is_completed: true, agent_steps: [{ tool_calls: [
        { name: 'search_handleable', result: { success: true, data: { structured_content: search } } },
        { name: 'call_mcp_tool', target: { tool_name: 'query_ontology_graph' }, result: { success: true, data: encoded } },
      ] }] },
    ]
    expect(replay(history).turns[0].cards).toEqual(r.turn.cards)
    expect(r.state.current.graph?.center.id).toBe(point.id)
    expect(r.turn.cards.at(-1)?.provenance?.refs[0].snapshot).toBe('snap')
  })

  it.each([
    { releaseId: '' }, { releaseId: 'old' }, { scope: { sourceId: 'other' } },
    { sourceRefs: [] }, { sourceRefs: [{ sourceId: 'other', snapshotId: 'outsider' }] },
    { scope: { sourceId: 'source', region: '990102' } },
  ])('拒绝区划或溯源不符的图谱 %j', patch => {
    const r = run()
    r.send('query_ontology_graph', fact(root(), patch))
    expect(r.state.current.graph).toBeUndefined()
    expect(r.turn.cards.at(-1)?.status).toBe('invalid')
  })

  it('新发布搜索清空历史图与入口，只有新版同点的图可以显示', () => {
    const r = run()
    r.send('query_ontology_graph', fact(root()))
    r.send('get_handling_entry', entry)
    r.next('重新核对')
    r.send('search_handleable', { ...search, releaseId: 'R2' })
    expect(r.state.current.graph).toBeUndefined()
    expect(r.state.current.links).toEqual([])
    r.send('query_ontology_graph', fact(root(), { releaseId: 'R2' }))
    expect(r.turn.cards.at(-1)?.provenance?.release).toBe('R2')
    r.send('get_handling_entry', entry)
    expect(r.state.current.links).toEqual([])
  })

  it('只接受当前办理点、关联标准或已核验的图节点作为追问中心', () => {
    const r = run()
    const child = fixture.nodes[1]
    r.send('query_ontology_graph', fact(fixture.around(child.id)))
    expect(r.state.current.graph).toBeUndefined()
    r.send('query_ontology_graph', fact(root()))
    r.next('说明这个关联对象')
    r.send('query_ontology_graph', fact(fixture.around(child.id)))
    expect(r.state.current.graph?.center.id).toBe(child.id)
  })

  it.each(['suspended', 'cancelled', 'unknown'])('同一办理点节点状态 %s 关闭原入口', status => {
    const r = run()
    r.send('get_handling_entry', entry)
    const graph = root()
    r.send('query_ontology_graph', fact({ ...graph,
      nodes: graph.nodes.map(node => node.objectId === point.id ? { ...node, status } : node) }))
    expect(r.state.current.links).toEqual([])
    expect(r.state.current.point).toBeUndefined()
    expect(r.turn.cards.at(-1)?.status).toBe(status === 'unknown' ? 'status_unknown' : status)
  })

  it('渠道缺失只显示该回执实际返回的其他安全入口', () => {
    const r = run()
    r.send('get_handling_entry', fact({
      handlingPoint: {
        ...row, availability: 'entry_unavailable',
        entries: { onlineUrls: { pc: 'https://example.invalid/other', wechat: 'https://example.invalid/stale' },
          actions: [{ url: 'https://example.invalid/action' }] },
      },
    }, {
      status: 'entry_unavailable', scope: { sourceId: 'source', region: '990101', channel: 'wechat' },
    }))
    expect(r.state.current.links.map(link => link.url)).toEqual(['https://example.invalid/other'])
    expect(r.state.current.notice).toContain('所选渠道')
  })
})
