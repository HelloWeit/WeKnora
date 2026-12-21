import type { GraphNode, Point } from './shape'

export function sampleRelations(point: Point, release: string) {
  const prefix = point.id + '-'
  const medical = point.standard === 'medical'
  const nodes: GraphNode[] = [{ id: point.id, name: point.name, type: 'scene_implementation' }]
  function node(key: string, type: string, name: string) {
    const id = prefix + key
    nodes.push({ id, type, name })
    return id
  }
  const left = node('a', 'item_implementation', medical ? '门诊费用报销' : '生活补贴申领')
  const right = node('b', 'item_implementation', medical ? '住院费用报销' : '护理补贴申领')
  const office = node('office', 'organization', point.region.name + '综合服务窗口')
  const requirementA = node('req-a', 'material_requirement', '第一项材料要求')
  const requirementB = node('req-b', 'material_requirement', '第二项材料要求')
  const form = node(
    'form',
    'material',
    (release === '样例 R04' ? '新版' : '') + point.region.name + '共用申请表',
  )
  const extra = node('extra', 'organization', '材料咨询窗口')
  const edges = [
    [point.id, 'joint_item_impl', left, '联办事项'],
    [point.id, 'joint_item_impl', right, '联办事项'],
    [point.id, 'scene_impl_lead', office, '牵头机构'],
    [left, 'item_impl_handler', office, '办理机构'],
    [right, 'item_impl_handler', office, '办理机构'],
    [requirementA, 'required_by_item_impl', left, '属于事项'],
    [requirementB, 'required_by_item_impl', right, '属于事项'],
    [requirementA, 'requires_material', form, '对应材料'],
    [requirementB, 'requires_material', form, '对应材料'],
    [right, 'item_impl_handler', extra, '办理机构'],
  ].map(([from, type, to, label]) => ({
    from,
    type,
    to,
    label,
    id: [from, type, to].join('/'),
  }))
  function around(centerId: string) {
    const visible = new Set([centerId]),
      selected = new Set<(typeof edges)[number]>()
    let frontier = new Set(visible)
    let truncated = false
    for (let hop = 0; hop < 2; hop++) {
      const next = new Set<string>()
      for (const edge of edges) {
        if (!frontier.has(edge.from) && !frontier.has(edge.to)) continue
        if (edge.to === extra && release === '样例 R03') {
          truncated = true
          continue
        }
        selected.add(edge)
        for (const id of [edge.from, edge.to])
          if (!visible.has(id)) {
            visible.add(id)
            next.add(id)
          }
      }
      frontier = next
    }
    return {
      centerId,
      depth: 2,
      truncated,
      nodes: nodes
        .filter((n) => visible.has(n.id))
        .map((n) => ({ objectId: n.id, objectType: n.type, name: n.name })),
      edges: [...selected],
    }
  }
  return { nodes, around }
}
