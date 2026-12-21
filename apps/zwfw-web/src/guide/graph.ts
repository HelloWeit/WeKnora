import { object, rows, text } from './shape'
import type { Fields, GraphEdge, GraphNode, GuideQuestion, Point, PublishedGraph } from './shape'

const categories = ['联办事项', '材料关联', '经办机构'] as const
function category(edge: GraphEdge) {
  if (['joint_item_impl', 'scene_impl_of', 'implements'].includes(edge.type)) return categories[0]
  if (
    [
      'requires_material',
      'required_by_item_impl',
      'required_by_scene',
      'required_by_outcome',
    ].includes(edge.type)
  )
    return categories[1]
  if (
    ['scene_impl_lead', 'handled_by'].includes(edge.type) ||
    ['经办机构', '办理机构', '牵头机构'].includes(edge.label)
  )
    return categories[2]
}
export function graphIntent(node: GraphNode) {
  return '查看关联对象「' + node.name + '」（对象 ' + node.id + '）的已发布关系'
}

// A material is shared only if returned requirement edges identify distinct owners of the same ID.
function sharedMaterials(edges: GraphEdge[]) {
  const ownersByRequirement = new Map<string, Set<string>>()
  for (const edge of edges) {
    if (
      edge.from.type !== 'material_requirement' ||
      edge.type !== 'required_by_item_impl' ||
      edge.to.type !== 'item_implementation'
    )
      continue
    const owners = ownersByRequirement.get(edge.from.id) ?? new Set<string>()
    owners.add(edge.to.id)
    ownersByRequirement.set(edge.from.id, owners)
  }
  const materials = new Map<string, { node: GraphNode; owners: Set<string> }>()
  for (const edge of edges) {
    if (edge.type !== 'requires_material' || edge.to.type !== 'material') continue
    const material = materials.get(edge.to.id) ?? {
      node: edge.to,
      owners: new Set<string>(),
    }
    for (const owner of ownersByRequirement.get(edge.from.id) ?? []) material.owners.add(owner)
    materials.set(edge.to.id, material)
  }
  return [...materials.values()].filter((m) => m.owners.size > 1).map((m) => m.node)
}

export function readGraph(data: Fields, point: Point, focus?: string): PublishedGraph | undefined {
  const centerId = text(data.centerId)
  if (
    !centerId ||
    (data.depth !== 1 && data.depth !== 2) ||
    typeof data.truncated !== 'boolean' ||
    !Array.isArray(data.nodes) ||
    !Array.isArray(data.edges)
  )
    return
  const nodes = new Map<string, GraphNode>()
  const excluded = new Set<string>()
  let incomplete = false
  for (const row of rows(data.nodes)) {
    const id = text(row.objectId),
      name = text(row.name),
      type = text(row.objectType)
    const region = object(row.region)
    const location = text(region.code) || text(region.name) || text(row.region)
    if (
      !id ||
      !name ||
      !type ||
      nodes.has(id) ||
      (location && location !== point.region.code && location !== point.region.name)
    ) {
      incomplete = true
      excluded.add(id)
      continue
    }
    nodes.set(id, { id, name, type })
  }
  for (const id of excluded) nodes.delete(id)
  const center = nodes.get(centerId)
  if (
    !center ||
    (focus ? center.id !== focus : center.id !== point.id && center.id !== point.standard)
  )
    return
  if (
    center.id === point.id &&
    !['scene_implementation', 'item_implementation'].includes(center.type)
  )
    return
  if (center.id === point.standard && !['scene', 'item'].includes(center.type)) return
  const edges: GraphEdge[] = []
  for (const row of rows(data.edges)) {
    const from = nodes.get(text(row.from)),
      to = nodes.get(text(row.to)),
      type = text(row.type)
    if (!from || !to || !type) {
      incomplete = true
      continue
    }
    const edge = { from, to, type, label: text(row.label) || type }
    if (category(edge)) edges.push(edge)
  }
  // Read in both directions to find neighbors, but keep each published edge in its original direction.
  const visited = new Set([center.id])
  let frontier = new Set(visited)
  const visible = new Set<GraphEdge>()
  for (let hop = 0; hop < data.depth; hop++) {
    const next = new Set<string>()
    for (const edge of edges) {
      if (!frontier.has(edge.from.id) && !frontier.has(edge.to.id)) continue
      visible.add(edge)
      for (const node of [edge.from, edge.to]) {
        if (!visited.has(node.id)) {
          visited.add(node.id)
          next.add(node.id)
        }
      }
    }
    frontier = next
  }
  if (
    !focus &&
    center.id === point.standard &&
    ![...visible].some(
      (e) =>
        e.from.id === point.id &&
        e.to.id === center.id &&
        ['scene_impl_of', 'implements'].includes(e.type),
    )
  )
    return
  const shown = [...visible]
  return {
    center,
    nodes: [...visited].map((id) => nodes.get(id)!),
    depth: data.depth,
    groups: categories
      .map((name) => ({
        name,
        edges: shown.filter((e) => category(e) === name),
      }))
      .filter((group) => group.edges.length),
    sharedMaterials: sharedMaterials(shown),
    truncated: data.truncated,
    incomplete,
  }
}

export function readGraphQuestion(data: Fields, point: Point): GuideQuestion | undefined {
  const id = text(data.centerId)
  const nodes = rows(data.nodes)
  const edges = rows(data.edges)
  const active = (node: Fields) => !node.status || node.status === 'active'
  const question = nodes.find(node => node.objectId === id && node.objectType === 'guide_question' && active(node))
  if (!question || !text(question.name) || data.truncated !== false ||
    readGraph(data, point, id)?.incomplete !== false) return
  const treeIds = edges.filter(edge => edge.type === 'uses_tree' && edge.from === point.id)
    .map(edge => edge.to)
  const tree = nodes.find(node => node.objectType === 'guide_tree' && active(node) && treeIds.includes(node.objectId) &&
    edges.some(edge => edge.type === 'question_of_tree' && edge.from === id && edge.to === node.objectId))
  const member = nodes.find(node => node.objectId === point.id && node.status === 'active' &&
    object(node.region).code === point.region.code)
  if (!tree || !member) return
  const options = nodes.flatMap(node => {
    const id = text(node.objectId), label = text(node.name)
    if (!id || !label || node.objectType !== 'guide_option' || !active(node) ||
      !edges.some(edge => edge.type === 'has_option' && edge.from === question.objectId && edge.to === id))
      return []
    const outcomes = nodes.flatMap(outcome => {
      const id = text(outcome.objectId), name = text(outcome.name)
      if (!id || !name || outcome.objectType !== 'guide_outcome' || !active(outcome) ||
        !edges.some(edge => edge.type === 'from_option' && edge.from === id && edge.to === node.objectId))
        return []
      return [{ id, name }]
    })
    return [{ id, label, outcomes }]
  })
  return { id, question: text(question.name), description: text(object(question.properties).description), options }
}
