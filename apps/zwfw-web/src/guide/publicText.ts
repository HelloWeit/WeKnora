import type { GuideOutcome, Point, Turn } from './shape'

export function stripLegacyEnvelope(raw: string) {
  return raw.replace(/<\/?guide_reply(?=[\s>])[^<>\r\n]*>/gi, '')
}

export function citizenText(raw: string) {
  return raw.replace(/[a-f0-9]{64,}|(?<![a-f0-9])[a-f0-9]{32}(?![a-f0-9])/gi, '…')
}

export function sanitizePublicText(raw: string) {
  return citizenText(stripLegacyEnvelope(raw))
    .replace(/(?:https?:\/\/|ftp:\/\/|javascript:|www\.|(?<![:/])\/\/(?=[a-z0-9]))[^\s<>"'\u0060)\]}，。；！？、）】》]*/gi, '〔链接已隐藏〕')
    .replace(/\b(?:handlingPointId|selectedOutcomeId|expectedReleaseId|sourceId|releaseId|traceId|snapshotId|standardObjectId|objectId|ownerObjectId|sceneId|itemId|questionId|optionId|outcomeId|requirementId|materialId|relationId|mappingRevisionId|regionHint|sourceRefs|structured_content|originalCopies|copyCopies|search_handleable|get_guide_overview|query_ontology_graph|list_materials|get_handling_entry|get_scene|get_item)\b/gi, '…')
}

export function visibleAnswer(turn: Turn) {
  return turn.interrupted ? '' : sanitizePublicText(turn.answer)
}

export function visibleQuestion(question: string, label?: string | null) {
  // Null explicitly marks typed input. Older history lacks an origin marker.
  return label === null ? question : citizenText(label ?? question)
}

type QueryStyle = 'request' | 'label'

// Explicit controls can build a readable label from the same data as the outgoing query.
export function selectedQuery(point: Point, action: string, style: QueryStyle = 'request') {
  const regionCode = style === 'request' ? '（' + point.region.code + '）' : ''
  const handlingPoint = style === 'request' ? '（办理点 ' + point.id + '）' : ''
  return '办理区划：' + point.region.name + regionCode +
    '。事项：' + point.name + handlingPoint + '。' + action
}

export function situationQuery(point: Point, outcome: GuideOutcome, style: QueryStyle = 'request') {
  const outcomeId = style === 'request' ? '（情形结果 ' + outcome.id + '）' : ''
  return selectedQuery(point, '我选择「' + outcome.name + '」' + outcomeId + '。', style)
}
