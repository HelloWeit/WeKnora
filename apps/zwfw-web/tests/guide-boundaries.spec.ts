import { describe, expect, it } from 'vitest'
import { selectedQuery } from '../src/guide/publicText'
import { readPoint } from '../src/guide/receipts'
import { SampleClient, disability, firstArea, medical, secondArea } from '../src/guide/sample'
import { emptyContext, emptyState, type Fields } from '../src/guide/shape'
import { applyEvent, guidePrompt, replay, startTurn } from '../src/guide/transcript'
import { call, east, historyTurn, receipt, west } from './receipts.fixture'

const home = firstArea
const office = secondArea
const candidate = readPoint({ ...east, name: disability, handlingPointId: 'access-02', region: office })!
const shortcut = '我想了解残疾人服务一件事，应在哪里办理？'
const residence = '我住在青川测试区，想了解残疾人服务一件事。'
const prompt = (request: Fields) => ({ kind: 'ask_user', pending_id: 'p', request })

describe('原生澄清按协议信号和已发布选项展示', () => {
  it('按原生自由文本类型处理自然问句，无需命中任何词表', () => {
    const question = '您希望我从哪个部分开始说明？'
    expect(guidePrompt(prompt({ question }), emptyContext())).toMatchObject({ question, free: true, options: [] })
  })

  it('只渲染可回溯到本体候选的选项，不采用未核验的文字候选', () => {
    const current = { ...emptyContext(), candidates: [candidate] }
    const question = '这次以哪里为准？'
    expect(guidePrompt(prompt({ question, options: [office.name, '不存在的办理点'] }), current)).toMatchObject({
      question, options: [office.name], free: false,
    })
    expect(guidePrompt(prompt({ question, options: [office.name] }), emptyContext())).toBeUndefined()
  })

  it('没有机器可验证的选项时不展示原生任意表单；已发布区划的 select 可以使用', () => {
    const current = { ...emptyContext(), candidates: [candidate] }
    const question = '补充必要的信息'
    const requiredText = { name: 'model-defined', type: 'text', required: true }
    expect(guidePrompt(prompt({ question, fields: [requiredText] }), current)).toBeUndefined()
    expect(guidePrompt(prompt({ question, fields: [{ name: 'target', label: '请选择办理区划',
      type: 'select', required: true, options: [office.name, '未发布选项'] }] }), current))
      .toMatchObject({ fields: [{ name: 'target', options: [office.name] }] })
    expect(guidePrompt({ kind: 'tool_approval', pending_id: 'p', request: { question } }, current)).toBeUndefined()
  })

  it('签名历史能恢复原生挂起的澄清和当时的候选', () => {
    const raw = call('search_handleable', receipt({ candidates: [west, east] }))
    const history = historyTurn('a', '这个怎么申请？', '', [raw])
    history[1] = { ...history[1], is_completed: false,
      run_state: 'awaiting_input', pending_prompt: { id: 'p', kind: 'ask_user',
        request: { question: '您想在哪里办理？', options: [east.region.name] } } }
    const replayed = replay(history)
    const state = emptyState()
    const turn = startTurn(state, '这个怎么申请？', 'a')
    applyEvent(state, turn, { response_type: 'tool_result',
      data: { tool_name: 'search_handleable', success: true, ...raw.result.data } })
    applyEvent(state, turn, { response_type: 'agent_prompt_required',
      data: prompt({ question: '您想在哪里办理？', options: [east.region.name] }) })
    expect(replayed).toEqual(state)
  })
})

function storage() {
  const values = new Map<string, string>()
  return {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, value: string) => {
      values.set(k, value)
    },
  }
}
function send(client: SampleClient, question: string) {
  return client.stream(question, () => {}, new AbortController().signal)
}

describe('固定样例办理范围和同标签刷新', () => {
  it.each([shortcut, residence])(
    '选云溪后连续查询、换区及刷新都保留群众原句顺序：%s',
    async (question) => {
      const saved = storage(),
        client = new SampleClient('clarify', saved)
      const waiting = send(client, question)
      await client.resolve('sample-area', { selected: [office.name] })
      await waiting
      const entry = selectedQuery(candidate, '查看办理入口')
      const switchDistrict = '我在青川测试区办理残疾人服务一件事，请查本区划的办理点。'
      await send(client, entry)
      await send(client, switchDistrict)
      const history = await new SampleClient('clarify', saved).history()
      expect(history.filter((m) => m.role === 'user').map((m) => m.content)).toEqual([
        question,
        entry,
        switchDistrict,
      ])
      expect(replay(history).current).toMatchObject({
        point: { id: 'access-01', region: home },
        links: [],
        provenance: { release: '样例 R03' },
      })
      expect(replay(history).current.materials?.[0].amount).toBe('原件 1 份')
    },
  )
  it.each([office.name, office.code])(
    '医疗事项在 %s 未命中后清掉原办理点',
    async (region) => {
      const saved = storage(),
        client = new SampleClient('medical', saved)
      const initial = replay(await client.history()).current
      await send(client, selectedQuery(initial.point!, '查看办理入口'))
      expect(replay(await client.history()).current.links).toHaveLength(1)
      const query = '我在' + region + '办理' + medical + '，请查本区划的办理点。'
      const events: import('../src/guide/shape').Wire[] = []
      await client.stream(query, (e) => events.push(e), new AbortController().signal)
      expect(events.find((e) => e.response_type === 'answer')?.content).toContain(
        '没有这个事项的固定样例',
      )
      const history = await new SampleClient('medical', saved).history()
      expect(history.filter((m) => m.role === 'user').at(-1)?.content).toBe(query)
      const { current, turns } = replay(history)
      expect(turns.at(-1)?.cards.at(-1)?.note).toContain('没有匹配')
      expect(current.materials).toBeUndefined()
      expect(current.links).toEqual([])
      expect(current.point).toBeUndefined()
    },
  )
  it('旧版的不可还原原话留空，已确定的云溪区划和材料仍可回放', async () => {
    const saved = storage()
    saved.setItem('zwfw.fixed:clarify', JSON.stringify(['ask', 'second']))
    const history = await new SampleClient('clarify', saved).history()
    expect(history.filter((m) => m.role === 'user').map((m) => m.content)).toEqual([''])
    expect(replay(history).current.point?.region).toEqual(office)
    expect(replay(history).current.materials?.length).toBe(1)
  })
  it('未匹配的输入不会作为样例提问写入或在回放中出现', async () => {
    const saved = storage(),
      client = new SampleClient('clarify', saved)
    const unsupported = '这个非样例问题不应保存'
    expect(client.validateQuestion(unsupported)).toBeTruthy()
    await expect(send(client, unsupported)).rejects.toThrow()
    expect(saved.getItem('zwfw.fixed:clarify')).toBeNull()
    expect(await client.history()).toEqual([])
  })
})
