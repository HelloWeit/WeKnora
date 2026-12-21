<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Button as TButton } from 'tdesign-vue-next/es/button'
import {
  ArrowRightIcon,
  ArrowUpIcon,
  BookOpenIcon,
  ChatIcon,
  ChevronRightIcon,
  CompassIcon,
  FileIcon,
  InfoCircleIcon,
  LayersIcon,
  LocationIcon,
  AddIcon,
  SecuredIcon,
  StopCircleIcon,
  SwapIcon,
} from 'tdesign-icons-vue-next'
import { graphIntent } from '../guide/graph'
import { object, quickActionLabels, type GraphNode, type GuideOutcome, type GuideSuggestion, type Point, type QuickAction, type SessionTransport, type Turn } from '../guide/shape'
import { citizenText, selectedQuery, situationQuery, visibleAnswer, visibleQuestion } from '../guide/publicText'
import { useGuide } from '../guide/store'
import FactCard from './FactCard.vue'
import PromptForm from './PromptForm.vue'
import { guideMarkdown } from './markdown'
const props = defineProps<{
  open: () => Promise<SessionTransport>
  samples?: Record<string, string>
  sampleAreas?: string[]
  sampleSuggestions?: (GuideSuggestion & { example: string })[]
  selected?: string
}>()
const guide = useGuide(),
  query = ref(''),
  editArea = ref(false),
  area = ref(''),
  feed = ref<HTMLElement>(),
  composerInput = ref<HTMLTextAreaElement>(),
  regionBox = ref<HTMLInputElement>()
const context = computed(() => guide.state.current)
const point = computed(() => context.value.point)
const prov = computed(() => context.value.provenance)
const waitingForReply = computed(() => guide.latest?.prompt?.id || guide.latest?.closedPromptId)
const canSend = computed(() => guide.ready && !guide.answering && (!guide.busy || !!waitingForReply.value))
const blocked = computed(() => !guide.ready || guide.busy || guide.answering || !!waitingForReply.value)
const canSubmit = computed(() => canSend.value && !!query.value.trim())
const pinned = ref(true)
const media = window.matchMedia('(width < 1024px)')
const narrow = ref(media.matches),
  expanded = ref(false)
const summaryButton = ref<HTMLButtonElement>(),
  closeButton = ref<HTMLButtonElement>(),
  graphHeading = ref<HTMLElement>(),
  evidence = ref<HTMLDetailsElement>()
let opener: HTMLElement | undefined

// Signed history stores the request only. The tab keeps labels and an origin marker for typed turns.
const questionLabelStorage = 'zwfw.guide.questionLabels:' + location.pathname + ':' + (props.selected || '')
const questionLabels = ref<Record<string, unknown>>({})
function questionLabelFor(turn: Turn) {
  if (turn.questionLabel !== undefined) return turn.questionLabel
  const saved = questionLabels.value[turn.id]
  return saved === null || typeof saved === 'string' ? saved : undefined
}
watch(() => [guide.latest?.id, guide.latest?.questionLabel] as const, ([id, label]) => {
  if (!id || label === undefined) return
  questionLabels.value = { ...questionLabels.value, [id]: label }
  try {
    sessionStorage.setItem(questionLabelStorage, JSON.stringify(questionLabels.value))
  } catch { /* Current turns retain their own labels. */ }
}, { flush: 'sync' })
const graphCard = computed(() => {
  const graph = context.value.graph
  if (graph) return guide.state.turns.slice().reverse().flatMap(turn => turn.cards).find(card => card.graph === graph)
})
const replies = computed(() => guide.state.turns.map(turn => ({
  turn,
  question: visibleQuestion(turn.question, questionLabelFor(turn)),
  blocks: guideMarkdown(visibleAnswer(turn)),
})))
function shownCards(turn: Turn) {
  return turn.cards.filter(card => card.kind !== 'graph' &&
    (card.kind !== 'candidates' || card.status === 'needs_clarification'))
}
function layoutChanged() {
  narrow.value = media.matches
  expanded.value = false
}
async function openPanel(trigger: HTMLElement, showGraph = false) {
  opener = trigger
  if (narrow.value) expanded.value = true
  await nextTick()
  if (showGraph && evidence.value) evidence.value.open = true
  const el = showGraph ? graphHeading.value : closeButton.value
  el?.focus()
  el?.scrollIntoView({ block: 'nearest' })
}
function closePanel() {
  expanded.value = false
  nextTick(() => (opener?.isConnected ? opener : summaryButton.value)?.focus())
}
function inspect(node: GraphNode) {
  if (!point.value || blocked.value || !context.value.graph?.nodes.some((n) => n.id === node.id))
    return
  if (narrow.value) closePanel()
  follow(point.value, graphIntent(node), '查看关联对象「' + node.name + '」的已发布关系')
}
const suggestions = computed(() => props.sampleSuggestions ??
  guide.options.suggestions?.map(suggestion => ({ ...suggestion, example: '' })) ?? [])
const quickActions = computed<QuickAction[]>(() => props.samples
  ? ['conditions', 'materials', 'entry', 'relations']
  : guide.options.quickActions ?? [])

const checklistStorage = 'zwfw.guide.checklist'
const checked = ref<number[]>([])
const copyStatus = ref('')
const checklistKey = computed(() => context.value.materials?.length
  ? JSON.stringify([point.value?.id, point.value?.region.code, prov.value?.source, prov.value?.release,
    context.value.situation, context.value.materials])
  : '')
watch(checklistKey, (identity) => {
  checked.value = []
  copyStatus.value = ''
  if (!identity) return
  try {
    const saved = JSON.parse(sessionStorage.getItem(checklistStorage) || 'null')
    if (saved?.identity === identity && Array.isArray(saved.checked))
      checked.value = saved.checked.filter((index: unknown) => Number.isInteger(index))
  } catch { /* The checklist still works for the current view. */ }
})
function toggleMaterial(index: number, event: Event) {
  const input = event.target as HTMLInputElement
  checked.value = input.checked ? [...checked.value, index] : checked.value.filter(value => value !== index)
  try {
    sessionStorage.setItem(checklistStorage, JSON.stringify({ identity: checklistKey.value, checked: checked.value }))
  } catch { /* The checkbox remains usable when storage is disabled. */ }
}
async function copyChecklist() {
  const identity = checklistKey.value
  const lines = context.value.materials?.map(m => citizenText([m.name, m.required, m.amount, m.copyNotice].filter(Boolean).join(' · ')))
  if (!lines?.length) return
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    if (identity === checklistKey.value) copyStatus.value = '已复制'
  } catch {
    if (identity === checklistKey.value) copyStatus.value = '复制失败，可选中文字复制。'
  }
}
onMounted(() => {
  try {
    questionLabels.value = object(JSON.parse(sessionStorage.getItem(questionLabelStorage) || 'null'))
  } catch { /* The current session can label new turns in memory. */ }
  media.addEventListener('change', layoutChanged)
  guide.connect(props.open)
})
onBeforeUnmount(() => {
  media.removeEventListener('change', layoutChanged)
  guide.dispose()
})
watch(
  () => [
    guide.state.turns.length,
    guide.latest?.answer,
    guide.latest?.cards.length,
    guide.latest?.prompt?.id,
    guide.progressText,
  ],
  async () => {
    if (!pinned.value) return
    await nextTick()
    if (feed.value) feed.value.scrollTop = feed.value.scrollHeight
  },
)
function send(value: string, chosen?: Point, buttonLabel?: string) {
  if (!canSend.value || !value.trim()) return
  pinned.value = true
  void guide.say(value, chosen, buttonLabel)
}
function submit() {
  if (!canSubmit.value) return
  send(query.value)
  query.value = ''
}
function choose(p: Point) {
  const sameRegion = context.value.candidates.filter(candidate =>
    candidate.region.code === p.region.code || candidate.region.name === p.region.name)
  if (!props.samples && sameRegion.length === 1) {
    send(p.region.name, p)
    return
  }
  const intent = props.samples ? '查看材料清单' : '我选择这个办理点，请继续。'
  send(selectedQuery(p, intent), p, selectedQuery(p, intent, 'label'))
}
function chooseSituation(outcome: GuideOutcome) {
  const current = point.value
  if (current && !blocked.value)
    send(situationQuery(current, outcome), undefined, situationQuery(current, outcome, 'label'))
}
async function newConversation() {
  query.value = ''
  editArea.value = false
  checked.value = []
  copyStatus.value = ''
  pinned.value = true
  expanded.value = false
  if (evidence.value) evidence.value.open = false
  questionLabels.value = {}
  try {
    sessionStorage.removeItem(questionLabelStorage)
    sessionStorage.removeItem(checklistStorage)
  } catch { /* The current conversation still resets in memory. */ }
  await guide.resetSession()
  if (guide.ready) nextTick(() => composerInput.value?.focus())
}
function key(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault()
    submit()
  }
}
function follow(p: Point, intent: string, label = intent) {
  send(selectedQuery(p, intent), undefined, selectedQuery(p, label, 'label'))
}
function startArea() {
  area.value = ''
  editArea.value = true
  nextTick(() => regionBox.value?.focus())
}
function confirmArea() {
  if (!area.value.trim() || blocked.value) return
  if (props.sampleAreas && !props.sampleAreas.includes(area.value.trim())) {
    send('查询样例范围外区划有无此事项的固定样例。')
    editArea.value = false
    return
  }
  send(props.samples
    ? '我在' + area.value.trim() + '办理' + (point.value?.name || '该事项') + '，请查本区划的办理点。'
    : '改到' + area.value.trim() + '办理。')
  editArea.value = false
}
function pickCase(key: string) {
  const url = new URL(location.href)
  url.searchParams.set('case', key)
  location.assign(url.href)
}
function scrolled() {
  const el = feed.value
  if (el) pinned.value = el.scrollHeight - el.scrollTop - el.clientHeight < 85
}
</script>
<template>
  <header class="mast">
    <div class="mast-inner">
      <div class="identity">
        <span class="brand"><CompassIcon /></span><strong>政务服务导办</strong
        ><span class="brand-divider"></span><span class="product">WeKnora</span>
      </div>
      <div class="mast-tools">
        <label v-if="samples" class="sample-picker"
          ><span>固定样例</span
          ><select
            aria-label="切换固定样例"
            :value="selected"
            @change="pickCase(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="(label, key) in samples" :key="key" :value="key">
              {{ label }}
            </option>
          </select></label
        ><span class="anon"><SecuredIcon />匿名导办</span>
      </div>
    </div>
  </header>
  <main class="workspace">
    <section class="workhead">
      <div><h1>办事咨询台</h1></div>
      <div class="scope-note"><InfoCircleIcon />登录和申报在相应业务系统完成</div>
    </section>
    <div class="columns">
      <button
        v-if="narrow"
        ref="summaryButton"
        type="button"
        class="status-summary"
        aria-controls="guide-status"
        :aria-expanded="expanded"
        @click="expanded ? closePanel() : openPanel($event.currentTarget as HTMLElement)"
      >
        <BookOpenIcon /><span
          ><b>办事备忘单</b> · {{ citizenText(point?.region.name || '区划待确认')
          }}<template v-if="prov?.release"> · {{ citizenText(prov.release) }}</template></span
        >
        <span>{{ expanded ? '收起' : '展开' }}</span>
      </button>
      <div id="narrow-companion"></div>
      <section class="conversation pane" aria-label="导办对话">
        <header class="pane-head">
          <div>
            <ChatIcon />
            <h2>导办对话</h2>
          </div>
          <div class="conversation-tools">
          <span class="connection" :class="{ online: guide.ready }"
            ><i></i
            >{{
              !guide.ready
                ? guide.error
                  ? '通道未连接'
                  : '正在连接'
                : samples
                  ? '样例会话'
                  : '匿名会话'
            }}</span
          >
          <button class="subtle-button new-conversation" type="button" :disabled="!guide.ready" @click="newConversation">
            <AddIcon />新对话
          </button>
          </div>
        </header>
        <div ref="feed" class="feed" @scroll="scrolled">
          <div v-if="guide.error" role="alert" class="alert">
            <InfoCircleIcon />
            <div>
              <strong>{{ guide.error }}</strong
              ><button v-if="!guide.ready" @click="guide.connect(open)">重试连接</button>
            </div>
          </div>
          <div v-if="!guide.state.turns.length && !guide.error" class="welcome">
            <span class="welcome-symbol"><CompassIcon /></span>
            <h2>您想咨询什么事项？</h2>
            <p>告诉我办理事项和办理地区，我帮您查找已发布的条件、材料和入口。</p>
            <div v-if="suggestions.length" class="suggestions">
              <button
                v-for="s in suggestions"
                :key="s.title + s.ask"
                :disabled="blocked"
                @click="samples && selected !== s.example ? pickCase(s.example) : send(s.ask)"
              >
                <CompassIcon /><span>{{ citizenText(s.title) }}</span
                ><ArrowRightIcon />
              </button>
            </div>
          </div>
          <article v-for="({ turn, question, blocks }, index) in replies" :key="index" class="turn">
            <div v-if="question" class="user-line">
              <span>{{ question }}</span>
            </div>
            <div class="assistant-title">
              <span class="assistant-mark"><CompassIcon /></span><b>政务导办助手</b>
            </div>
            <div class="response">
              <div v-if="blocks.length" class="answer">
                <component v-for="(block, number) in blocks" :key="number" :is="block.tag" :start="block.start">
                  <template v-for="(line, position) in block.lines" :key="position">
                    <component :is="block.tag === 'p' ? 'span' : 'li'">
                      <template v-for="(run, runIndex) in line" :key="runIndex">
                        <strong v-if="run.strong">{{ run.text }}</strong>
                        <template v-else>{{ run.text }}</template>
                      </template>
                    </component>
                    <br v-if="block.tag === 'p' && position < block.lines.length - 1" />
                  </template>
                </component>
              </div>
              <FactCard
                v-for="(card, k) in shownCards(turn)"
                :key="k"
                :card="card"
                :current="context"
                :active="index === guide.state.turns.length - 1"
                :busy="blocked"
                :can-choose="canSend"
                @choose="choose"
                @choose-situation="chooseSituation"
              />
              <button v-if="turn === guide.latest && graphCard && !guide.busy" type="button" class="graph-open"
                @click="openPanel($event.currentTarget as HTMLElement, true)">
                查看关联服务 <ChevronRightIcon />
              </button>
              <PromptForm
                v-if="turn.prompt && index === guide.state.turns.length - 1"
                :key="turn.prompt.id"
                :prompt="turn.prompt"
                :busy="guide.answering"
                @answer="guide.reply"
              />
              <p v-if="turn.interrupted" class="interrupted">
                <InfoCircleIcon />上一轮未取得完整结果，可重新提问。
              </p>
              <button
                v-if="
                  index === guide.state.turns.length - 1 &&
                  turn.question &&
                  !blocked &&
                  (turn.interrupted ||
                    turn.cards.at(-1)?.status === 'unavailable' ||
                    turn.cards.at(-1)?.status === 'query_failed' ||
                    turn.cards.at(-1)?.status === 'invalid')
                "
                class="retry-query"
                @click="send(turn.question, undefined, questionLabelFor(turn) ?? undefined)"
              >
                重新查询
              </button>
              <p
                v-if="
                  guide.busy &&
                  index === guide.state.turns.length - 1 &&
                  !turn.prompt
                "
                class="query-progress" role="status" aria-live="polite"
              >
                {{ guide.progressText || '正在查询…' }}
              </p>
            </div>
          </article>
        </div>
        <div class="composer-wrap">
          <div v-if="point && !blocked && quickActions.length" class="followups">
            <button
              v-for="action in quickActions"
              :key="action"
              @click="follow(point, quickActionLabels[action])"
            >
              {{ quickActionLabels[action] }}<ChevronRightIcon />
            </button>
          </div>
          <form class="composer" :aria-busy="(guide.busy && !waitingForReply) || guide.answering" @submit.prevent="submit">
            <textarea
              ref="composerInput"
              v-model="query"
              rows="2"
              aria-label="输入导办问题"
              placeholder="输入问题，或补充办理地和要办的事…"
              @keydown="key"
            ></textarea>
            <div class="composer-bar">
              <span role="status">{{ waitingForReply ? '可以直接输入补充说明。' : guide.busy ? '可以先输入补充说明。' : '请勿填写身份信息或申报资料' }}</span
              ><TButton
                v-if="guide.busy && guide.latest?.id"
                variant="outline"
                size="small"
                @click="guide.stop()"
                ><StopCircleIcon />停止</TButton
              ><TButton
                type="submit"
                theme="primary"
                :disabled="!canSubmit"
                size="small"
                >发送 <ArrowUpIcon
              /></TButton>
            </div>
          </form>
        </div>
      </section>
      <Teleport defer to="#narrow-companion" :disabled="!narrow">
        <aside
          v-show="!narrow || expanded"
          id="guide-status"
          class="companion pane"
          aria-label="办事备忘单"
          @keydown.esc="narrow && expanded && closePanel()"
        >
          <header class="pane-head">
            <div>
              <BookOpenIcon />
              <h2>办事备忘单</h2>
            </div>
            <button
              v-if="narrow"
              ref="closeButton"
              type="button"
              class="panel-close"
              @click="closePanel"
            >
              收起备忘单
            </button>
          </header>
          <div class="companion-body">
            <div class="context-block">
              <div class="mini-label"><LocationIcon />办理地</div>
              <div class="area-line">
                <strong>{{ citizenText(point?.region.name || '尚未确认') }}</strong
                ><button v-if="point && !editArea" :disabled="blocked" @click="startArea">
                  <SwapIcon />切换
                </button>
              </div>
              <small v-if="point" class="code">区划代码 {{ citizenText(point.region.code) }}</small>
              <form v-if="editArea" class="change-area" @submit.prevent="confirmArea">
                <input
                  ref="regionBox"
                  aria-label="新办理区划"
                  v-model="area"
                  placeholder="输入完整办理区划"
                  maxlength="60"
                /><button :disabled="!area.trim() || blocked">确认</button
                ><button type="button" @click="editArea = false">取消</button>
              </form>
            </div>
            <section class="side-section">
              <h3><CompassIcon />当前事项</h3>
              <p :class="point ? 'matter' : 'muted'">
                {{ citizenText(point?.name || '确认办理地后显示事项。') }}
              </p>
              <p v-if="context.situation" class="situation-label">{{ citizenText(context.situation) }}</p>
            </section>
            <section class="side-section">
              <h3>
                <FileIcon />材料自查<span v-if="context.materials" class="count"
                  >{{ context.materials.length }} 项</span>
              </h3>
              <ul v-if="context.materials?.length" class="summary-list">
                <li v-for="(m, i) in context.materials" :key="i">
                  <label>
                    <input type="checkbox" :checked="checked.includes(i)" @change="toggleMaterial(i, $event)" />
                    <span><strong>{{ citizenText(m.name) }}</strong>
                      <small>{{ citizenText(m.required) }} · {{ citizenText(m.amount) }}</small>
                      <small v-if="m.copyNotice">{{ citizenText(m.copyNotice) }}</small>
                    </span>
                  </label>
                </li>
              </ul>
              <p v-else class="muted">
                {{ context.materials ? '本次未列出材料。' : '核验后显示材料清单。' }}
              </p>
              <div v-if="context.materials?.length" class="checklist-tools">
                <button type="button" class="subtle-button" @click="copyChecklist">复制材料清单</button>
                <small role="status">{{ copyStatus }}</small>
              </div>
            </section>
            <section v-if="context.places.length" class="side-section window-section">
              <h3><LocationIcon />办事窗口</h3>
              <div v-for="(place, index) in context.places" :key="index" class="window-address">
                <strong v-if="place.name">{{ citizenText(place.name) }}</strong>
                <p v-if="place.address">{{ citizenText(place.address) }}</p>
                <p v-if="place.hours" class="muted">{{ citizenText(place.hours) }}</p>
              </div>
            </section>
            <section v-if="prov" class="side-section provenance">
              <details ref="evidence" class="evidence">
                <summary><LayersIcon />查看政务数据依据 <span v-if="prov.release" class="release">{{ citizenText(prov.release) }}</span></summary>
                <dl>
                  <dt>发布版本</dt><dd>{{ citizenText(prov.release || '未提供') }}</dd>
                  <dt>数据来源</dt><dd>{{ citizenText(prov.source || '未提供') }}</dd>
                </dl>
                <ul v-if="prov.refs.length" class="evidence-list">
                  <li v-for="(s, i) in prov.refs" :key="i">
                    {{ citizenText([s.source, s.snapshot, s.object, s.relation, s.mapping, s.version].filter(Boolean).join(' · ')) }}
                  </li>
                </ul>
                <small v-else>来源依据未提供</small>
                <section v-if="graphCard" class="graph-panel">
                  <h3 ref="graphHeading" tabindex="-1">已发布关联服务</h3>
                  <FactCard :card="graphCard" :current="context" :active="true" :busy="blocked" @inspect="inspect" />
                </section>
              </details>
            </section>
            <p v-if="context.notice" class="side-notice"><InfoCircleIcon />{{ citizenText(context.notice) }}</p>
          </div>
        </aside>
      </Teleport>
    </div>
  </main>
</template>
