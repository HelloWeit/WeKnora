import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { GuideOptions, Point, PromptAnswer, SessionTransport, Wire } from './shape'
import { emptyState, object } from './shape'
import { applyEvent, confirmChoice, dismissPrompt, interruptTurn, replay, startTurn } from './transcript'

const toolProgress = {
  search_handleable: '正在核对办理事项与办理地…',
  get_guide_overview: '正在读取办理指引与适用情形…',
  query_ontology_graph: '正在核对适用办理情形…',
  list_materials: '正在查询已发布材料清单…',
  get_scene: '正在查询已发布办理条件…',
  get_item: '正在查询已发布办理条件…',
  get_handling_entry: '正在查询网上及窗口办理入口…',
}

export const useGuide = defineStore('guide', () => {
  const state = ref(emptyState()),
    error = ref(''),
    ready = ref(false),
    busy = ref(false),
    answering = ref(false),
    options = ref<GuideOptions>({}),
    progressText = ref('')
  const latest = computed(() => state.value.turns.at(-1))
  let transport: SessionTransport | undefined
  let controller: AbortController | undefined
  let streamFinished: Promise<void> | undefined
  let suspended = false
  let generation = 0
  const message = (err: unknown) => (err instanceof Error ? err.message : '当前无法连接导办服务。')

  async function connect(factory: () => Promise<SessionTransport>) {
    const run = ++generation
    controller?.abort()
    controller = undefined
    streamFinished = undefined
    ready.value = false
    busy.value = false
    answering.value = false
    error.value = ''
    progressText.value = ''
    state.value = emptyState()
    options.value = {}
    transport = undefined
    try {
      const client = await factory()
      const saved = await client.history()
      if (run !== generation) return
      transport = client
      options.value = client.options || {}
      state.value = replay(saved)
      suspended = !!(latest.value?.prompt || latest.value?.closedPromptId)
      ready.value = true
    } catch (err) {
      if (run === generation) error.value = message(err)
    }
  }

  async function resetSession() {
    const client = transport
    if (!ready.value || !client?.reset) return
    const id = latest.value?.id
    if (id && controller) void client.stop(id).catch(() => {})
    await connect(async () => {
      await client.reset?.()
      return client
    })
  }

  async function ask(query: string, buttonLabel?: string) {
    if (!ready.value || !transport || busy.value || latest.value?.prompt || latest.value?.closedPromptId || !query.trim()) return
    const invalid = transport.validateQuestion?.(query)
    if (invalid) {
      error.value = invalid
      return
    }
    const run = generation
    const abort = new AbortController()
    controller = abort
    error.value = ''
    progressText.value = '正在查询…'
    busy.value = true
    suspended = false
    const turn = startTurn(state.value, query, '')
    turn.questionLabel = buttonLabel ?? null
    let streamError: Wire | undefined
    function event(event: Wire) {
      if (run !== generation || controller !== abort || abort.signal.aborted) return
      // The server can still send and persist a final response after an error event.
      if (event.response_type === 'error') {
        streamError = event
        return
      }
      if (event.response_type === 'run_suspended' || (event.response_type === 'complete' && event.data?.suspended))
        suspended = true
      const tool = applyEvent(state.value, turn, event)
      if (tool) progressText.value = toolProgress[tool]
    }
    try {
      streamFinished = transport.stream(query, event, abort.signal)
      await streamFinished
      if (run === generation && controller === abort && !turn.completed) {
        if (streamError) applyEvent(state.value, turn, streamError)
        else if (!suspended && !turn.prompt && !turn.closedPromptId) interruptTurn(state.value, turn)
      }
    } catch (err) {
      if (run === generation && controller === abort && !abort.signal.aborted && !turn.completed) {
        error.value = message(err)
        interruptTurn(state.value, turn)
      }
    } finally {
      if (run === generation && controller === abort) {
        busy.value = false
        progressText.value = ''
        controller = undefined
        streamFinished = undefined
      }
    }
  }

  async function reply(answer: PromptAnswer) {
    const turn = latest.value
    const client = transport
    const run = generation
    const id = turn?.prompt?.id || (answer.declined ? turn?.closedPromptId : undefined)
    if (!turn || !id || !client || answering.value) return false
    answering.value = true
    error.value = ''
    try {
      const resumed = await client.resolve(id, answer)
      if (run !== generation) return false
      if (!answer.declined) confirmChoice(state.value, turn, { ...answer })
      dismissPrompt(turn, id)
      if (resumed || suspended) {
        busy.value = true
        progressText.value = '正在根据补充信息查询…'
        // A detached Embed run resumes on the server. Its signed history carries the result.
        for (let i = 0; i < 120; i++) {
          const saved = await client.history()
          if (run !== generation) return false
          const current = saved.find(row => row.role === 'assistant' && row.id === turn.id)
          if (current?.is_completed || (current?.run_state === 'awaiting_input' && current.pending_prompt &&
            object(current.pending_prompt).id !== id)) {
            state.value = replay(saved)
            suspended = !!(latest.value?.prompt || latest.value?.closedPromptId)
            return true
          }
          await new Promise(resolve => setTimeout(resolve, 1000))
          if (run !== generation) return false
        }
        interruptTurn(state.value, turn)
        error.value = '澄清已送达，暂未取得完整结果。可刷新查看本会话记录。'
        return false
      }
      return true
    } catch (err) {
      if (run === generation) error.value = message(err)
      return false
    } finally {
      if (run === generation) {
        answering.value = false
        if (!controller) {
          busy.value = false
          progressText.value = ''
        }
      }
    }
  }

  async function say(input: string, point?: Point, buttonLabel?: string) {
    const prompt = latest.value?.prompt
    if (!input.trim()) return
    if (!prompt && !latest.value?.closedPromptId) return ask(input, buttonLabel)
    const option = point && prompt?.options.find(label =>
      [point.region.name, point.region.code, point.region.name + '（' + point.region.code + '）'].includes(label))
    if (option && !prompt?.multiple) return reply({ selected: [option] })
    if (prompt?.free) return reply({ text: input })
    const run = generation
    const currentStream = streamFinished
    if (!await reply({ declined: true })) return
    await currentStream?.catch(() => {})
    if (run === generation) await ask(input, buttonLabel)
  }

  async function stop() {
    const turn = latest.value
    const active = controller
    const run = generation
    if (!turn?.id || !transport || !active) return
    try {
      await transport.stop(turn.id)
      if (run !== generation || controller !== active || latest.value !== turn) return
      interruptTurn(state.value, turn)
      active.abort()
      controller = undefined
      streamFinished = undefined
      busy.value = false
      progressText.value = ''
    } catch (err) {
      if (run === generation && controller === active) error.value = message(err)
    }
  }

  function dispose() {
    generation++
    controller?.abort()
  }

  return { state, error, ready, options, busy, progressText, answering, latest,
    connect, resetSession, ask, say, reply, stop, dispose }
})
