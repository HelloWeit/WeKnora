import { readPoint } from './receipts'
import { selectedQuery } from './publicText'
import { graphIntent } from './graph'
import { sampleRelations } from './sampleGraph'
import {
  object,
  text,
  type Fields,
  type HistoryMessage,
  type PromptAnswer,
  type SessionTransport,
  type Wire,
} from './shape'

export const examples = {
  medical: '就医报销 · 材料清单',
  graph: '就医报销 · 联办关系',
  clarify: '残疾人服务 · 办理地区澄清',
  newer: '就医报销 · 另一发布版本',
  suspended: '事项暂停',
  cancelled: '事项取消',
  noMatch: '暂无匹配事项',
  noEntry: '渠道无入口',
  down: '上游暂不可用',
  pending: '刷新未完成的对话',
}
export type Example = keyof typeof examples
export const firstArea = { code: '990101', name: '青川测试区' },
  secondArea = { code: '990102', name: '云溪测试区' }
export const medical = '就医费用报销一件事',
  disability = '残疾人服务一件事'
export const sampleSuggestions = [
  { title: medical, example: 'medical', ask: '我想了解就医费用报销一件事，需要准备哪些材料？' },
  { title: disability, example: 'clarify', ask: '我想了解残疾人服务一件事，应在哪里办理？' },
]
const defaultQuestion = '在青川测试区办理就医费用报销一件事，需要准备哪些材料？'
const requestRegion = '我住在青川测试区，想了解残疾人服务一件事。'
const government = 'F1 合成事项库'
const areaRequest = { question: '请选择办理区划', options: [firstArea.name, secondArea.name] }
function point(isMedical: boolean, other = false) {
  return {
    name: isMedical ? medical : disability,
    objectType: 'scene_implementation',
    handlingPointId: (isMedical ? 'medical' : 'access') + (other ? '-02' : '-01'),
    standardObjectId: isMedical ? 'medical' : 'access',
    region: other ? secondArea : firstArea,
    itemStatus: 'active',
    availability: 'ok',
  }
}
function response(
  tool: string,
  data: Fields,
  release = '样例 R03',
  region = firstArea.code,
  status = 'ok',
  success = true,
  channel = '',
) {
  const payload = {
    status,
    releaseId: release,
    observedAt: '2026-12-05T09:00:00+08:00',
    scope: { sourceId: government, region, channel },
    sourceRefs: [
      {
        sourceId: government,
        snapshotId: release === '样例 R04' ? 'F1-S04' : 'F1-S03',
        objectId: tool === 'query_ontology_graph' ? text(data.centerId) : 'test-' + tool,
        sourceVersion: release,
      },
    ],
    data,
  }
  return {
    name: 'mcp_ontology_' + tool,
    result: { success, data: success ? { structured_content: payload } : {} },
  }
}
type Call = ReturnType<typeof response>
interface RecordTurn {
  answer: string
  calls: Call[]
  pending?: boolean
}
type Action =
  | 'main'
  | 'entry'
  | 'details'
  | 'materials'
  | 'graph'
  | 'ask'
  | 'first'
  | 'second'
  | 'unsupported'
  | 'noSample'
function transcript(example: Example, action: Action, other = false, query = ''): RecordTurn {
  const isMedical = example !== 'clarify',
    p = point(isMedical, other),
    region = p.region.code
  const release = example === 'newer' ? '样例 R04' : '样例 R03'
  const search = (points: Fields[], status = 'ok') =>
    response(
      'search_handleable',
      { candidates: points, candidateCount: points.length },
      release,
      points.length === 1 ? region : '',
      status,
    )
  if (action === 'noSample')
    return {
      answer: '所选办理区划没有这个事项的固定样例。',
      calls: [
        response(
          'search_handleable',
          { candidates: [], candidateCount: 0 },
          release,
          query.includes(secondArea.name) || query.includes(secondArea.code) ? secondArea.code : '',
          'no_match',
        ),
      ],
    }
  if (action === 'unsupported')
    return {
      answer: '当前为固定样例。请选择示例事项或卡片中的查询操作。',
      calls: [],
    }
  if (action === 'ask' || (example === 'clarify' && action === 'main'))
    return {
      answer: '请确认您实际办理该事项的区划。',
      calls: [search([point(false), point(false, true)], 'needs_clarification')],
      pending: true,
    }
  if (example === 'pending') return { answer: '', pending: true, calls: [] }
  if (example === 'down')
    return {
      answer: '暂时查不到本次材料信息，请稍后重新查询。',
      calls: [response('list_materials', {}, release, region, 'unavailable')],
    }
  if (example === 'noMatch')
    return {
      answer: '当前办理区划内未查到匹配的已发布事项。',
      calls: [search([], 'no_match')],
    }
  if (example === 'suspended' || example === 'cancelled')
    return {
      answer: example === 'suspended' ? '该办理点已暂停。' : '该办理点已取消。',
      calls: [
        response(
          'search_handleable',
          {
            unavailableMatches: [{ ...p, itemStatus: example, availability: example }],
          },
          release,
          region,
          example,
        ),
      ],
    }
  const calls = [search([p])]
  const check = { objectId: p.standardObjectId, name: p.name }
  if (action === 'graph' || (example === 'graph' && action === 'main')) {
    const current = readPoint(p)!
    const fixture = sampleRelations(current, release)
    const picked = fixture.nodes.find((node) => selectedQuery(current, graphIntent(node)) === query)
    calls.push(
      response('query_ontology_graph', fixture.around(picked?.id || current.id), release, region),
    )
    return { answer: '已取得该对象在本次发布中的关联记录。', calls }
  }
  if (action === 'details') {
    calls.push(
      response(
        'get_scene',
        {
          scene: check,
          implementations: [
            {
              ...p,
              acceptCondition: '在已发布实施点办理相应事项，具体适用条件由受理系统核对。',
            },
          ],
        },
        release,
        region,
      ),
    )
    return { answer: '以下为本次发布的条件原文，可用于办理前自查。', calls }
  }
  if (action === 'entry' || example === 'noEntry') {
    const ok = example !== 'noEntry'
    const entries = {
      onlineUrls: {
        pc: 'https://example.invalid/zwfw-sample/' + p.handlingPointId,
      },
    }
    calls.push(
      response(
        'get_handling_entry',
        {
          handlingPoint: {
            ...p,
            availability: ok ? 'ok' : 'entry_unavailable',
            entries: ok ? entries : {},
          },
        },
        release,
        region,
        ok ? 'ok' : 'entry_unavailable',
        true,
        'pc',
      ),
    )
    return {
      answer: ok
        ? '样例已发布电脑端入口。该链接使用保留示例域名。'
        : '该办理点未发布所选渠道的入口。',
      calls,
    }
  }
  const byVersion = example === 'newer'
  const names = isMedical
    ? [byVersion ? '费用明细补充表（样例）' : '费用报销申请表（样例）', '医疗费用清单（样例）']
    : ['辅助服务申请说明（样例）']
  calls.push(
    response(
      'list_materials',
      {
        target: { objectId: p.handlingPointId, name: p.name },
        materials: names.map((name, i) => ({
          materialName: name,
          form: i ? '纸质复印件' : '纸质原件',
          copies: i ? { copyCopies: 1 } : { originalCopies: byVersion ? 2 : 1 },
          necessity: true,
        })),
      },
      release,
      region,
    ),
  )
  return {
    answer: '已按' + p.region.name + '的发布记录查到以下材料。可继续查看办理条件或办理入口。',
    calls,
  }
}

type Choice = 'first' | 'second'
interface SampleTurn {
  action: Action
  question: string
  choice?: Choice | 'skipped'
}

function queryCatalog(example: Example, other: boolean) {
  const medicalCase = example !== 'clarify'
  const current = readPoint(point(medicalCase, other))!
  const allowed = new Map<string, Action>([
    ['查询样例范围外区划有无此事项的固定样例。', 'noSample'],
    [selectedQuery(current, '查看已发布关系'), 'graph'],
    [selectedQuery(current, '查看办理条件'), 'details'],
    [selectedQuery(current, '查看材料清单'), 'materials'],
    [selectedQuery(current, '查看办理入口'), 'entry'],
  ])
  for (const node of sampleRelations(current, example === 'newer' ? '样例 R04' : '样例 R03').nodes)
    allowed.set(selectedQuery(current, graphIntent(node)), 'graph')
  if (example === 'graph')
    allowed.set('在青川测试区办理就医费用报销一件事，有哪些联办事项？', 'main')
  if (medicalCase) {
    allowed.set(defaultQuestion, 'main')
    allowed.set('我想了解就医费用报销一件事，需要准备哪些材料？', 'main')
  } else {
    allowed.set(requestRegion, 'ask')
    allowed.set('我想了解残疾人服务一件事，应在哪里办理？', 'ask')
  }
  for (const [choice, area] of [
    ['first', firstArea],
    ['second', secondArea],
  ] as const) {
    const available = !medicalCase || choice === 'first'
    for (const region of [area.name, area.code]) {
      allowed.set(
        '我在' + region + '办理' + current.name + '，请查本区划的办理点。',
        available ? choice : 'noSample',
      )
    }
    if (available && area.code !== current.region.code) {
      allowed.set(
        selectedQuery(readPoint(point(medicalCase, choice === 'second'))!, '查看材料清单'),
        choice,
      )
    }
  }
  return allowed
}

function nextArea(other: boolean, turn: SampleTurn) {
  const choice = turn.choice || turn.action
  return choice === 'first' || choice === 'second' ? choice === 'second' : other
}

export class SampleClient implements SessionTransport {
  private turns: SampleTurn[] = []
  private key: string
  private choice?: (value: string) => void
  constructor(
    readonly example: Example,
    private storage: Pick<Storage, 'getItem' | 'setItem'>,
  ) {
    this.key = 'zwfw.fixed:' + example
    try {
      const saved: unknown = JSON.parse(storage.getItem(this.key) || 'null')
      if (Array.isArray(saved)) {
        this.restore(saved)
        return
      }
    } catch {
      /* An unreadable record starts at the initial fixture. */
    }
    if (example !== 'clarify')
      this.turns.push({
        action: 'main',
        question:
          example === 'graph'
            ? '在青川测试区办理就医费用报销一件事，有哪些联办事项？'
            : defaultQuestion,
      })
  }
  private restore(list: unknown[]) {
    let other = false
    for (const item of list) {
      const previous = this.turns.at(-1),
        legacy = typeof item === 'string'
      const record = object(item),
        action = legacy ? item : text(record.action)
      if (
        ![
          'main',
          'entry',
          'details',
          'materials',
          'graph',
          'ask',
          'first',
          'second',
          'unsupported',
          'noSample',
        ].includes(action)
      )
        continue
      if (this.example !== 'clarify' && (action === 'second' || action === 'ask')) continue
      if (
        legacy &&
        previous?.action === 'ask' &&
        !previous.choice &&
        (action === 'first' || action === 'second')
      ) {
        previous.choice = action
        other = nextArea(other, previous)
        continue
      }
      const turn: SampleTurn = { action: action as Action, question: '' }
      if (legacy) {
        // Some older codes represented several questions. Never invent missing citizen text.
        if (action === 'main' && !this.turns.length && this.example !== 'clarify')
          turn.question = defaultQuestion
        if (action === 'entry' || action === 'details' || action === 'materials') {
          const p = readPoint(point(this.example !== 'clarify', other))!
          const intent = {
            entry: '查看办理入口',
            details: '查看办理条件',
            materials: '查看材料清单',
          }[action]
          turn.question = selectedQuery(p, intent)
        }
      } else {
        const question = text(record.question)
        if (question && queryCatalog(this.example, other).get(question) !== action) continue
        turn.question = question
        if (
          action === 'ask' &&
          (record.choice === 'first' || record.choice === 'second' || record.choice === 'skipped')
        )
          turn.choice = record.choice
      }
      this.turns.push(turn)
      other = nextArea(other, turn)
    }
  }
  private save() {
    // Only questions matched verbatim against the finite public fixture are persisted.
    this.storage.setItem(this.key, JSON.stringify(this.turns))
  }
  private action(query: string) {
    return queryCatalog(this.example, this.turns.reduce(nextArea, false)).get(query)
  }
  validateQuestion(query: string) {
    if (!this.action(query))
      return '这句话不在当前固定样例内。请选择样例事项、测试区划或卡片中的查询操作。'
  }
  async history(): Promise<HistoryMessage[]> {
    let other = false
    const messages: HistoryMessage[] = []
    for (const [id, turn] of this.turns.entries()) {
      if (turn.action === 'first' || turn.action === 'second') other = turn.action === 'second'
      const t = transcript(this.example, turn.action, other, turn.question)
      const calls: unknown[] = [...t.calls]
      let answer = t.answer
      if (turn.choice === 'first' || turn.choice === 'second') {
        other = turn.choice === 'second'
        const area = other ? secondArea : firstArea
        calls.push({
          name: 'ask_user',
          result: {
            success: true,
            data: { answered: true, answer: { selected: [area.name] } },
          },
        })
        const follow = transcript(this.example, turn.choice, other)
        calls.push(...follow.calls)
        answer += follow.answer
      }
      messages.push(
        { id: 'q' + id, role: 'user', content: turn.question },
        {
          id: 'a' + id,
          role: 'assistant',
          content: answer,
          is_completed: !t.pending || !!turn.choice,
          ...(t.pending && !turn.choice && this.example === 'clarify'
            ? { run_state: 'awaiting_input', pending_prompt: {
                id: 'sample-area', kind: 'ask_user', request: areaRequest,
              } }
            : {}),
          agent_steps: [{ tool_calls: calls }],
        },
      )
    }
    return messages
  }
  private emit(t: RecordTurn, id: string, send: (e: Wire) => void) {
    send({ response_type: 'agent_query', assistant_message_id: id })
    for (const call of t.calls)
      send({
        response_type: 'tool_result',
        data: {
          tool_name: call.name,
          success: call.result.success,
          ...call.result.data,
        },
      })
    if (t.answer) send({ response_type: 'answer', content: t.answer })
  }
  async stream(query: string, send: (e: Wire) => void, signal: AbortSignal) {
    const action = this.action(query)
    if (!action) throw new Error('这句话不在当前固定样例内。')
    const turn: SampleTurn = { action, question: query }
    this.turns.push(turn)
    this.save()
    const t = transcript(this.example, action, this.turns.reduce(nextArea, false), query)
    const id = 'a' + (this.turns.length - 1)
    this.emit(t, id, send)
    if (t.pending && this.example === 'clarify') {
      send({
        response_type: 'agent_prompt_required',
        data: {
          kind: 'ask_user',
          pending_id: 'sample-area',
          request: areaRequest,
        },
      })
      const result = await new Promise<string>((resolve) => {
        this.choice = resolve
        signal.addEventListener('abort', () => resolve(''), { once: true })
      })
      this.choice = undefined
      if (result === 'skipped') {
        turn.choice = 'skipped'
        this.save()
      }
      if (!signal.aborted && (result === firstArea.name || result === secondArea.name)) {
        const answer = result === secondArea.name ? 'second' : 'first'
        turn.choice = answer
        this.save()
        send({
          response_type: 'agent_prompt_resolved',
          data: {
            pending_id: 'sample-area',
            kind: 'ask_user',
            answered: true,
            response: { selected: [result] },
          },
        })
        this.emit(transcript(this.example, answer, answer === 'second'), id, send)
      }
    }
    if (!signal.aborted) send({ response_type: 'complete' })
  }
  async resolve(_id: string, answer: PromptAnswer) {
    const selected = answer.declined ? 'skipped' : answer.selected?.[0] || ''
    if (this.choice) {
      this.choice(selected)
      return false
    }
    const current = this.turns.at(-1)
    if (current?.action !== 'ask' || current.choice) return false
    if (selected !== 'skipped' && !areaRequest.options.includes(selected)) return false
    current.choice = selected === 'skipped' ? 'skipped' : selected === secondArea.name ? 'second' : 'first'
    this.save()
    return true
  }
  async stop() {
    this.choice?.('')
  }
  async reset() {
    this.turns = []
    this.save()
  }
}
