import { toRaw } from 'vue'
import { applyFact, factTool, selectCandidate } from './facts'
import { sanitizePublicText } from './publicText'
import { emptyState, object, rows, text } from './shape'
import type { Context, Fields, HistoryMessage, Prompt, State, Turn, Wire } from './shape'

interface StreamTurn {
  previous: Context
  answers: Map<string, string>
  calls: Map<string, { tool: ReturnType<typeof factTool>; args: Fields }>
}
const streams = new WeakMap<Turn, StreamTurn>()

export function startTurn(state: State, question: string, id: string) {
  const previous = state.current
  state.current = { ...previous, notice: '' }
  state.turns.push({ id, question, answer: '', cards: [] })
  const turn = state.turns.at(-1)!
  streams.set(toRaw(turn), { previous, answers: new Map(), calls: new Map() })
  selectCandidate(state.current, turn, [question])
  return turn
}

function exactStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string' && item.trim()) : []
}

export function guidePrompt(data: Fields, current: Context): Prompt | undefined {
  const id = text(data.pending_id)
  const request = object(data.request)
  const question = text(request.question)
  if (data.kind !== 'ask_user' || !id || !question) return

  const points = current.point ? [...current.candidates, current.point] : current.candidates
  const trusted = new Set(points.flatMap(point => [
    point.region.code, point.region.name, point.region.name + '（' + point.region.code + '）', point.name,
  ]))
  for (const node of current.guideTree) {
    for (const option of node.options) {
      for (const outcome of option.outcomes) trusted.add(outcome.name)
    }
  }
  const published = (choices: string[]) => [...new Set(choices.filter(choice => trusted.has(choice)))]
  const offered = exactStrings(request.options)
  const offeredFields = rows(request.fields)
  if (offered.length && offeredFields.length) return

  // Anonymous guidance supports published choices and a conversation reply.
  // The native form has no typing metadata for which text fields collect personal data.
  const fields: Prompt['fields'] = []
  for (const field of offeredFields) {
    const name = text(field.name)
    const options = published(exactStrings(field.options))
    const required = field.required === true
    if (field.type !== 'select' || !name || !options.length) {
      if (required) return
      continue
    }
    fields.push({ name, label: sanitizePublicText(text(field.label)) || '请选择', options, required })
  }
  const options = published(offered)
  const free = !offeredFields.length && (!offered.length || request.allow_free_text === true)
  if (!options.length && !fields.length && !free) return
  return {
    id, question: sanitizePublicText(question), options, fields, free,
    multiple: options.length > 1 && request.multi_select === true,
  }
}

export function confirmChoice(state: State, turn: Turn, answer: Fields) {
  const values = [...exactStrings(answer.selected), ...exactStrings([answer.text, ...Object.values(object(answer.values))])]
  const aliases = state.current.candidates.filter(point =>
    values.includes(point.region.name + '（' + point.region.code + '）'))
  selectCandidate(state.current, turn, [...values, ...aliases.map(point => point.region.code)])
}

export function dismissPrompt(turn: Turn, id: string) {
  if (turn.prompt?.id === id) turn.prompt = undefined
  if (turn.closedPromptId !== id) return
  turn.closedPromptId = undefined
  turn.cards = turn.cards.filter(card => card.status !== 'guide_clarification')
}

export function interruptTurn(state: State, turn: Turn) {
  if (turn.completed || turn.interrupted) return
  const stream = streams.get(toRaw(turn))
  if (stream) state.current = stream.previous
  streams.delete(toRaw(turn))
  Object.assign(turn, { cards: [], answer: '', interrupted: true, prompt: undefined, closedPromptId: undefined })
}

function requirePrompt(state: State, turn: Turn, data: Fields) {
  turn.prompt = guidePrompt(data, state.current)
  if (!turn.prompt && data.kind === 'ask_user' && text(data.pending_id)) {
    turn.closedPromptId = text(data.pending_id)
    turn.cards.push({
      kind: 'notice', title: '请继续补充导办信息', status: 'guide_clarification',
      note: '可以用自己的话说明办理事项、地点或情形。',
    })
  }
}

export function applyEvent(state: State, turn: Turn, event: Wire) {
  if (turn.interrupted || turn.completed) return
  const data = object(event.data)
  const assistantId = text(event.assistant_message_id || data.assistant_message_id)
  if (assistantId) turn.id = assistantId
  const stream = streams.get(toRaw(turn))
  const target = object(data.target)
  const tool = factTool(target.tool_name) || factTool(data.tool_name)
  const callId = text(data.tool_call_id)

  switch (event.response_type) {
    case 'answer': {
      const key = event.id || 'answer'
      if (!stream) turn.answer += event.content || ''
      else {
        stream.answers.set(key, (stream.answers.get(key) || '') + (event.content || ''))
        turn.answer = [...stream.answers.values()].join('')
      }
      break
    }
    case 'progress':
      if (event.id && stream?.answers.delete(event.id)) turn.answer = [...stream.answers.values()].join('')
      break
    case 'tool_call':
      if (data.tool_name !== 'open_page') {
        stream?.answers.clear()
        turn.answer = ''
      }
      if (tool && callId) stream?.calls.set(callId, { tool, args: object(target.args ?? data.arguments) })
      return tool
    case 'tool_result': {
      if (data.tool_name === 'ask_user' && data.answered === true) {
        confirmChoice(state, turn, object(data.answer))
        break
      }
      const call = stream?.calls.get(callId)
      stream?.calls.delete(callId)
      const args = object(target.args ?? data.arguments ?? (call?.tool === tool ? call?.args : undefined))
      applyFact(state.current, turn, tool, data.success === true, data, args)
      return tool
    }
    case 'agent_prompt_required':
      requirePrompt(state, turn, data)
      break
    case 'agent_prompt_resolved': {
      const id = text(data.pending_id)
      if (id && (turn.prompt?.id === id || turn.closedPromptId === id)) {
        if (data.answered === true) confirmChoice(state, turn, object(data.response))
        dismissPrompt(turn, id)
      }
      break
    }
    case 'error':
    case 'stop':
      interruptTurn(state, turn)
      break
    case 'complete':
      // The native Embed completion carries the content saved in signed history.
      if (typeof data.final_content === 'string') turn.answer = data.final_content
      if (!data.suspended) {
        turn.completed = true
        streams.delete(toRaw(turn))
      }
      break
  }
}

export function replay(history: HistoryMessage[]): State {
  const state = emptyState()
  let turn: Turn | undefined
  for (const message of history) {
    if (message.role === 'user') {
      if (turn) interruptTurn(state, turn)
      turn = startTurn(state, message.content, message.id)
      continue
    }
    if (message.role !== 'assistant') continue
    turn ??= startTurn(state, '', message.id)
    turn.id = message.id
    turn.answer = message.content || ''
    for (const step of rows(message.agent_steps)) {
      for (const call of rows(step.tool_calls)) {
        if (!call.result) continue
        const result = object(call.result)
        const target = object(call.target)
        const data = object(result.data)
        const tool = factTool(target.tool_name) || factTool(call.name)
        if (call.name === 'ask_user' && result.success === true && data.answered === true)
          confirmChoice(state, turn, object(data.answer))
        else
          applyFact(state.current, turn, tool, result.success === true, data, object(target.args ?? call.args))
      }
    }
    const pending = object(message.pending_prompt)
    if (message.is_completed) {
      turn.completed = true
      streams.delete(toRaw(turn))
    } else if (message.run_state === 'awaiting_input' && text(pending.id)) {
      requirePrompt(state, turn, { ...pending, pending_id: pending.id })
    } else interruptTurn(state, turn)
    turn = undefined
  }
  if (turn) interruptTurn(state, turn)
  return state
}
