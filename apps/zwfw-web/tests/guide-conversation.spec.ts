import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import { sanitizePublicText, selectedQuery, situationQuery, stripLegacyEnvelope, visibleAnswer, visibleQuestion } from '../src/guide/publicText'
import { readPoint } from '../src/guide/receipts'
import { emptyState, type SessionTransport } from '../src/guide/shape'
import { useGuide } from '../src/guide/store'
import { applyEvent, replay, startTurn } from '../src/guide/transcript'
import { guideMarkdown } from '../src/ui/markdown'
import { call, east, historyTurn, liveTurn, materials, overview, panelHash, receipt, search, west } from './receipts.fixture'

describe('原样对话与安全 Markdown', () => {
  it('透传完整原话和前后空白，连续补充不推断先前目的', async () => {
    const inputs = [
      '  我在西安看的病，回黄陵老家能报吗，要带啥？\n  不确定是家附近，还是要回原来的经办点。  ',
      '先别把这个当结论。我想换个问法，可以把流程按时间捋一遍吗？',
    ]
    const sent: string[] = []
    const transport: SessionTransport = {
      history: async () => [], stop: async () => {}, resolve: async () => false,
      async stream(query, emit) {
        sent.push(query)
        emit({ response_type: 'agent_query', assistant_message_id: 'a-' + sent.length })
        emit({ response_type: 'answer', content: '可以接着说明。' })
        emit({ response_type: 'complete' })
      },
    }
    setActivePinia(createPinia())
    const store = useGuide()
    await store.connect(async () => transport)
    for (const input of inputs) await store.say(input)
    expect(sent).toEqual(inputs)
    expect(store.state.turns.map(turn => turn.question)).toEqual(inputs)
  })

  it('按钮发完整结构化请求且气泡只显示名称，手输同一文本保留原有括号', async () => {
    const point = readPoint({ ...west, handlingPointId: 'point-test', name: '事项（本地办理）' })!
    const outcome = { id: 'outcome-test', name: '首次（线下）' }
    const action = '查看材料清单'
    const actionQuery = selectedQuery(point, action)
    const actionLabel = selectedQuery(point, action, 'label')
    const outcomeQuery = situationQuery(point, outcome)
    const outcomeLabel = situationQuery(point, outcome, 'label')
    expect(actionQuery).toBe('办理区划：青川测试区（990101）。事项：事项（本地办理）（办理点 point-test）。查看材料清单')
    expect(outcomeQuery).toContain('（情形结果 outcome-test）')
    expect(actionLabel).toBe('办理区划：青川测试区。事项：事项（本地办理）。查看材料清单')
    expect(outcomeLabel).toBe('办理区划：青川测试区。事项：事项（本地办理）。我选择「首次（线下）」。')

    const sent: string[] = []
    const transport: SessionTransport = {
      history: async () => [], stop: async () => {}, resolve: async () => false,
      async stream(input, emit) {
        sent.push(input)
        emit({ response_type: 'agent_query', assistant_message_id: 'a-' + sent.length })
        emit({ response_type: 'complete' })
      },
    }
    setActivePinia(createPinia())
    const store = useGuide()
    await store.connect(async () => transport)
    await store.say(actionQuery, undefined, actionLabel)
    await store.say(outcomeQuery, undefined, outcomeLabel)
    await store.say(outcomeQuery)
    expect(sent).toEqual([actionQuery, outcomeQuery, outcomeQuery])
    expect(store.state.turns.map(turn => visibleQuestion(turn.question, turn.questionLabel)))
      .toEqual([actionLabel, outcomeLabel, outcomeQuery])
    expect(visibleQuestion(selectedQuery(readPoint(west)!, action), null))
      .toBe(selectedQuery(readPoint(west)!, action))
    expect(visibleQuestion(selectedQuery(readPoint(west)!, action))).not.toContain(west.handlingPointId)
    expect(visibleQuestion('  我打听窗口（编号 990101），还想确认两步（先申请，再预约）。  ', null))
      .toBe('  我打听窗口（编号 990101），还想确认两步（先申请，再预约）。  ')
  })

  it('材料卡、条件和窗口并列显示时，保留模型的原段落、列表和完整问句', () => {
    const state = emptyState()
    const markdown = '可以先向窗口核实受理手续。如果您已经去过一趟，可以告诉我遇到了什么问题。\n\n' +
      '1. **对照材料**，看是否还缺一项。\n2. 窗口下午也会办理，建议先核对时间。\n\n您是自己申请，还是帮家人办理？'
    const turn = liveTurn(state, 'a', '窗口和材料怎么办？', markdown, [overview(), materials()])
    expect(visibleAnswer(turn)).toBe(markdown)
    expect(guideMarkdown(visibleAnswer(turn)).map(block => block.tag)).toEqual(['p', 'ol', 'p'])
    expect(turn.cards.map(card => card.kind)).toContain('materials')
  })

  it('没有回执的模型正文不会变成材料、份数、办理窗口、按钮或可点击入口', () => {
    const state = emptyState()
    const answer = '您打算在哪个区办理？\n\n- A 区\n- B 区\n材料可能要两份。入口 https://unverified.invalid/app。'
    const turn = liveTurn(state, 'a', '怎么申请？', answer, [])
    expect(visibleAnswer(turn)).toBe('您打算在哪个区办理？\n\n- A 区\n- B 区\n材料可能要两份。入口 〔链接已隐藏〕。')
    expect(turn.cards).toEqual([])
    expect(state.current.materials).toBeUndefined()
    expect(state.current.links).toEqual([])
    expect(state.current.places).toEqual([])
  })

  it('兼容旧 guide_reply 外壳及没有结束标签的旧历史，自然语句原样保留', () => {
    const input = '这两步可以分开做。\n\n**先核对办理地**。'
    for (const raw of [input, '<guide_reply>' + input, '<guide_reply question="' + panelHash + '">' + input + '</guide_reply>']) {
      expect(stripLegacyEnvelope(raw)).toBe(input)
      const state = replay(historyTurn('a', '然后呢？', raw, []))
      expect(visibleAnswer(state.turns[0])).toBe(input)
      expect(state.turns[0].cards).toEqual([])
    }
  })

  it('仅掩码内部哈希、字段和裸链接，Markdown 将原始标签作为普通文本且不生成链接', () => {
    const answer = '保留这句话。' + panelHash + ' ' + 'a'.repeat(32) + ' handlingPointId。\n\n' +
      '**继续补充**，见 [说明](https://unverified.invalid/)。' +
      ' <strong>这也是有效正文</strong>。<img src="local-fixture">'
    const publicAnswer = sanitizePublicText(answer)
    expect(publicAnswer).not.toContain(panelHash)
    expect(publicAnswer).not.toContain('a'.repeat(32))
    expect(publicAnswer).not.toContain('handlingPointId')
    expect(publicAnswer).not.toContain('https://')
    const blocks = guideMarkdown(publicAnswer)
    expect(blocks[1].lines[0]).toEqual([
      { strong: true, text: '继续补充' },
      { strong: false, text: '，见 说明。 <strong>这也是有效正文</strong>。<img src="local-fixture">' },
    ])
    expect(blocks.every(block => ['p', 'ol', 'ul'].includes(block.tag))).toBe(true)
  })
})

describe('SSE 与签名历史', () => {
  it('同一组通过原生工具 SSE 与签名历史解析后，回放和实时状态完全一致', () => {
    const state = emptyState()
    const first = [search(), overview(), materials()]
    const miss = [call('search_handleable', receipt({ candidates: [] }, {}, { status: 'no_match' }))]
    const next = [overview(east)]
    const plain = '您可以按照下方窗口说明办理。'
    const legacy = '<guide_reply question="' + panelHash + '">可以接着补充情况。</guide_reply>'
    liveTurn(state, 'one', '想办一项业务', plain, first)
    liveTurn(state, 'two', '另一项有没有？', plain, miss)
    liveTurn(state, 'three', '得回另一个区办理，怎么去窗口？', legacy, next)
    const rebuilt = replay([
      ...historyTurn('one', '想办一项业务', plain, first),
      ...historyTurn('two', '另一项有没有？', plain, miss),
      ...historyTurn('three', '得回另一个区办理，怎么去窗口？', legacy, next),
    ])
    expect(rebuilt).toEqual(state)
    expect(rebuilt.current.point?.id).toBe(east.handlingPointId)
    expect(rebuilt.current.materials).toBeUndefined()
    expect(visibleAnswer(rebuilt.turns[2])).toBe('可以接着补充情况。')
  })

  it.each([
    { args: { regionHint: east.region.name }, scope: {} },
    { args: {}, scope: { region: east.region.code } },
  ])('异区划搜索未命中时实时和刷新都清除旧事实 %j', ({ args, scope }) => {
    const state = emptyState()
    const verified = [overview(west), materials(west)]
    const miss = [call('search_handleable', receipt({}, scope, { status: 'no_match' }), args)]
    liveTurn(state, 'old', '先核对这些办理信息。', '已核对。', verified)
    liveTurn(state, 'new', '这里也能办吗？', '本次未找到。', miss)
    const rebuilt = replay([
      ...historyTurn('old', '先核对这些办理信息。', '已核对。', verified),
      ...historyTurn('new', '这里也能办吗？', '本次未找到。', miss),
    ])
    expect(rebuilt).toEqual(state)
    expect(rebuilt.current).toEqual(emptyState().current)
    expect(rebuilt.turns[0].cards.some(card => card.kind === 'materials')).toBe(true)
    expect(rebuilt.turns[1].cards).toMatchObject([{ kind: 'notice', status: 'no_match' }])
  })

  it('协议撤回的进度片段不会成为最终正文；普通流式文本在完成前可见', () => {
    const state = emptyState()
    const turn = startTurn(state, '怎么办？', 'one')
    applyEvent(state, turn, { response_type: 'answer', id: 'draft', content: '暂时内容' })
    expect(visibleAnswer(turn)).toBe('暂时内容')
    applyEvent(state, turn, { response_type: 'progress', id: 'draft' })
    applyEvent(state, turn, { response_type: 'answer', id: 'public', content: '我先确认办理范围，' })
    applyEvent(state, turn, { response_type: 'answer', id: 'public', content: '您打算在哪办理？' })
    expect(visibleAnswer(turn)).toBe('我先确认办理范围，您打算在哪办理？')
  })

  it('未完成轮次的材料和入口在实时中断与刷新后均不可见，上一轮核验状态仍有效', () => {
    const state = emptyState()
    const baseline = [overview(), materials()]
    liveTurn(state, 'first', '先查这一处', '已查到', baseline)
    const pending = startTurn(state, '核对另一处', 'second')
    applyEvent(state, pending, { response_type: 'tool_result',
      data: { tool_name: 'get_guide_overview', success: true, ...overview(east).result.data } })
    expect(state.current.point?.id).toBe(east.handlingPointId)
    applyEvent(state, pending, { response_type: 'error' })
    expect(state.current.point?.id).toBe(west.handlingPointId)
    expect(pending.cards).toEqual([])
    const history = [...historyTurn('first', '先查这一处', '已查到', baseline),
      ...historyTurn('second', '核对另一处', '', [overview(east)])]
    history[3].is_completed = false
    expect(replay(history)).toEqual(state)
  })
})
