import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import { useGuide } from '../src/guide/store'
import type { SessionTransport, Wire } from '../src/guide/shape'
import { historyTurn, materials, overview } from './receipts.fixture'

function held() {
  let release!: () => void
  const promise = new Promise<void>(resolve => { release = resolve })
  return { promise, release }
}
function transport(overrides: Partial<SessionTransport>): SessionTransport {
  return {
    history: async () => [], stop: async () => {}, resolve: async () => false, stream: async () => {},
    ...overrides,
  }
}
async function connect(client: SessionTransport) {
  setActivePinia(createPinia())
  const store = useGuide()
  await store.connect(async () => client)
  return store
}

describe('F3 保留的进度、新对话和中断', () => {
  it('显示概览与材料的分步进度；流式答复随后按原话出现', async () => {
    const overviewReady = held(), materialsReady = held()
    const store = await connect(transport({
      async stream(_query, emit) {
        emit({ response_type: 'agent_query', assistant_message_id: 's' })
        emit({ response_type: 'tool_call', data: { tool_name: 'get_guide_overview' } })
        await overviewReady.promise
        emit({ response_type: 'tool_call', data: { tool_name: 'list_materials' } })
        await materialsReady.promise
        emit({ response_type: 'answer', content: '请先确认适用于您的情形。' })
        emit({ response_type: 'complete' })
      },
    }))
    const request = store.ask('说明一下流程')
    expect(store.progressText).toBe('正在读取办理指引与适用情形…')
    overviewReady.release()
    await Promise.resolve()
    expect(store.progressText).toBe('正在查询已发布材料清单…')
    materialsReady.release()
    await request
    expect(store.latest?.answer).toBe('请先确认适用于您的情形。')
    expect(store.progressText).toBe('')
  })

  it('新对话重置当前范围和材料，旧运行稍后发送的事件也无效', async () => {
    let saved = historyTurn('old', '此前的疑问', '已确认', [overview(), materials()])
    let late!: (event: Wire) => void
    let reset = 0
    const hold = held()
    const store = await connect(transport({
      history: async () => saved,
      reset: async () => { reset++; saved = [] },
      async stream(_query, emit) {
        late = emit
        emit({ response_type: 'agent_query', assistant_message_id: 'old-active' })
        await hold.promise
      },
    }))
    expect(store.state.current.materials).toHaveLength(2)
    const running = store.ask('先查一下其他情形')
    await store.resetSession()
    expect(reset).toBe(1)
    expect(store.state.turns).toEqual([])
    expect(store.state.current.materials).toBeUndefined()
    late({ response_type: 'tool_result', data: { tool_name: 'get_guide_overview', success: true, ...overview().result.data } })
    late({ response_type: 'answer', content: '旧会话输出' })
    hold.release()
    await running
    expect(store.state.turns).toEqual([])
    expect(store.state.current.point).toBeUndefined()
    expect(store.ready).toBe(true)
  })

  it('协议完成帧用服务端已保存的正文收口，包括前有错误帧的响应', async () => {
    const content = '核对后的正式答复。'
    const store = await connect(transport({
      async stream(_query, emit) {
        emit({ response_type: 'agent_query', assistant_message_id: 'a' })
        emit({ response_type: 'error', data: { stage: 'compose' } })
        emit({ response_type: 'answer', content: '正在输出' })
        emit({ response_type: 'complete', data: { final_content: content } })
      },
    }))
    await store.ask('先说说办理范围')
    expect(store.latest?.answer).toBe(content)
    expect(store.latest?.completed).toBe(true)
    expect(store.latest?.interrupted).toBeUndefined()
  })

  it('等待中的停止响应不能打断新轮，也不能用上一轮回执覆盖新轮', async () => {
    const first = held(), second = held(), stopped = held()
    let queries = 0
    const store = await connect(transport({
      stop: () => stopped.promise,
      async stream(_query, emit) {
        const order = ++queries
        emit({ response_type: 'agent_query', assistant_message_id: 'a' + order })
        await (order === 1 ? first : second).promise
        emit({ response_type: 'answer', content: '完成' + order })
        emit({ response_type: 'complete' })
      },
    }))
    const original = store.ask('上一轮')
    const stop = store.stop()
    first.release()
    await original
    const fresh = store.ask('下一轮')
    stopped.release()
    await stop
    expect(store.busy).toBe(true)
    expect(store.latest?.interrupted).toBeUndefined()
    second.release()
    await fresh
    expect(store.latest?.answer).toBe('完成2')
  })

  it('当前中断仅退回此前完整回执，允许重试并核验新的结果', async () => {
    let fail = true
    const store = await connect(transport({
      history: async () => historyTurn('old', '此前', '已查到', [overview()]),
      async stream(_query, emit) {
        emit({ response_type: 'agent_query', assistant_message_id: 'a' })
        emit({ response_type: 'tool_result', data: {
          tool_name: 'list_materials', success: true, ...materials().result.data,
        } })
        emit({ response_type: fail ? 'error' : 'complete' })
      },
    }))
    await store.ask('请核对材料')
    expect(store.latest?.interrupted).toBe(true)
    expect(store.state.current.materials).toBeUndefined()
    expect(store.state.current.point).toBeDefined()
    fail = false
    await store.ask(store.latest!.question)
    expect(store.latest?.completed).toBe(true)
    expect(store.state.current.materials).toHaveLength(2)
  })
})
