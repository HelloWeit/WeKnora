import { object, rows, text } from './shape'
import type { Entry, Fields, GuideQuestion, Material, Place, Point, Provenance } from './shape'

export function readFact(data: Fields): Fields | undefined {
  let raw = data.structured_content
  // Older gateways put the same structured fact in a text item of the MCP receipt.
  if (raw == null) {
    const item = rows(data.content_items).find(row => row.type === 'text' && typeof row.text === 'string')
    if (!item) return
    try {
      raw = JSON.parse(String(item.text))
    } catch {
      return
    }
  }
  const fact = object(raw)
  if (text(fact.status) && fact.data && object(fact.data) === fact.data &&
    fact.scope && object(fact.scope) === fact.scope) return fact
}

export function readProvenance(fact: Fields): Provenance | undefined {
  const release = text(fact.releaseId)
  const source = text(object(fact.scope).sourceId)
  const refs = rows(fact.sourceRefs).map(row => ({
    source: text(row.sourceId),
    snapshot: text(row.snapshotId),
    object: text(row.objectId),
    relation: text(row.relationId),
    mapping: text(row.mappingRevisionId),
    version: text(row.sourceVersion),
  }))
  if (release && source && refs.every(ref => ref.source === source && (ref.object || ref.relation || ref.snapshot)))
    return { release, source, refs, time: text(fact.observedAt) }
}

export function readPoint(row: Fields): Point | undefined {
  const region = object(row.region)
  const id = text(row.handlingPointId) || text(row.objectId)
  const name = text(row.name)
  const code = text(region.code)
  const regionName = text(region.name)
  const objectType = text(row.objectType)
  if (!id || !name || !code || !regionName || (row.objectId && row.objectId !== id) ||
    (objectType && !['scene_implementation', 'item_implementation'].includes(objectType))) return
  return {
    id, name, objectType: objectType || undefined,
    region: { code, name: regionName },
    standard: text(row.standardObjectId) || text(object(row.standard).objectId),
    status: text(row.itemStatus),
    availability: text(row.availability),
  }
}

export function readMaterials(value: unknown): Material[] | undefined {
  if (!Array.isArray(value)) return
  const materials = rows(value)
  if (materials.some(row => !text(row.materialName))) return
  return materials.map(row => {
    const copies = object(row.copies)
    const count = (n: unknown, label: string) =>
      typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? label + ' ' + n + ' 份' : ''
    const original = count(copies.originalCopies, '原件')
    const copy = count(copies.copyCopies, '复印件')
    return {
      name: text(row.materialName),
      form: text(row.form) || '形式未提供',
      amount: [original, copy].filter(Boolean).join('、') || '份数未提供',
      copyNotice: copy ? '' : '当前查询结果未提供复印件份数',
      outcome: row.scopeLevel === 'outcome' ? text(row.ownerObjectName) : '',
      required: row.necessity === true ? '必需'
        : row.necessity === false ? '非必需' : text(row.necessity) || '必要性未提供',
    }
  })
}

export function webEntry(input: unknown): string | undefined {
  const url = text(input)
  if (!/^https?:\/\/[^/?#]/i.test(url) || /[\s\\<>"\x00-\x1f\x7f]/.test(url)) return
  try {
    const parsed = new URL(url)
    if (parsed.hostname && !parsed.username && !parsed.password &&
      (parsed.protocol === 'http:' || parsed.protocol === 'https:')) return url
  } catch {
    // The published address is malformed.
  }
}

const onlineChannels = {
  pc: '电脑端',
  mobile: '移动端',
  wechat: '微信端',
  alipay: '支付宝',
}
export const entryChannels = ['offline', 'online', ...Object.keys(onlineChannels)]

export function readPlaces(input: unknown): Place[] {
  return rows(input).map(row => ({
    name: text(row.name),
    address: text(row.address),
    hours: text(row.officeHours),
  })).filter(place => place.name || place.address)
}

export function readEntries(entries: Fields, channel = '', missing = false) {
  const links: Entry[] = []
  const urls = object(entries.onlineUrls)
  if (urls.online !== false) {
    for (const [key, kind] of Object.entries(onlineChannels)) {
      const url = webEntry(urls[key])
      const allowed = missing ? channel !== 'online' && channel !== key
        : !channel || channel === 'online' || channel === key
      if (url && allowed) links.push({ kind, url })
    }
  }
  const places = (!channel || (channel === 'offline') !== missing) ? readPlaces(entries.handlingPlaces) : []
  return { links, places }
}

export function readConditions(value: unknown): string[] {
  return [...new Set(Array.isArray(value) ? value.map(row => text(row) || text(object(row).originalText)).filter(Boolean) : [])]
}

export function readGuideTree(input: unknown): GuideQuestion[] {
  return rows(Array.isArray(input) ? input : object(input).questions).flatMap(raw => {
    const id = text(raw.questionId)
    const question = text(raw.question)
    if (!id || !question) return []
    const options = rows(raw.options).flatMap(option => {
      const id = text(option.optionId)
      const label = text(option.optionLabel)
      if (!id || !label) return []
      const outcomes = raw.hasPublishedOutcome === false || option.hasPublishedOutcome === false ? [] :
        rows(option.outcomes).flatMap(outcome => {
          const id = text(outcome.outcomeId)
          const name = text(outcome.outcomeName)
          if (!id || !name || (outcome.status && outcome.status !== 'active')) return []
          return [{ id, name, hasMaterials: typeof outcome.hasMaterials === 'boolean' ? outcome.hasMaterials : undefined }]
        })
      return [{ id, label, outcomes }]
    })
    return [{ id, question, description: text(raw.description), options }]
  })
}
