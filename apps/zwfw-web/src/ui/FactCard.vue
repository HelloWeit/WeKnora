<script setup lang="ts">
import { computed } from 'vue'
import {
  FileIcon,
  LocationIcon,
  ChevronRightIcon,
  InfoCircleIcon,
  BookOpenIcon,
  JumpIcon,
  LayersIcon,
} from 'tdesign-icons-vue-next'
import { samePoint } from '../guide/facts'
import { citizenText } from '../guide/publicText'
import type { Card, Context, GraphNode, GuideOutcome, Point } from '../guide/shape'
const props = defineProps<{
  card: Card
  active: boolean
  current: Context
  busy: boolean
  canChoose?: boolean
}>()
const emit = defineEmits<{
  choose: [point: Point]
  chooseSituation: [outcome: GuideOutcome]
  inspect: [node: GraphNode]
}>()
const nodeTypes: Record<string, string> = {
  scene: '一件事',
  scene_implementation: '办理点',
  item: '事项',
  item_implementation: '联办事项',
  guide_outcome: '办理情形',
  material: '材料',
  material_requirement: '材料要求',
  organization: '经办机构',
  region: '区划',
}
function nodeType(node: GraphNode) {
  if (props.card.graph?.nodes.some(n => n.id !== node.id && n.name === node.name))
    return nodeTypes[node.type] || '关联对象'
}
function nodeLabel(node: GraphNode) {
  return [citizenText(node.name), nodeType(node)].filter(Boolean).join(' · ')
}
const canInspect = computed(
  () => props.active && !props.busy && props.card.graph === props.current.graph,
)
const icon = computed(
  () =>
    ({
      graph: LayersIcon,
      candidates: LocationIcon,
      overview: BookOpenIcon,
      situations: LayersIcon,
      materials: FileIcon,
      details: BookOpenIcon,
      entry: JumpIcon,
      notice: InfoCircleIcon,
    })[props.card.kind],
)
const currentBasis = computed(() =>
  !!props.card.provenance &&
  props.card.targetId === props.current.point?.id &&
  props.card.regionCode === props.current.point?.region.code &&
  props.card.provenance?.release === props.current.provenance?.release &&
  props.card.provenance.source === props.current.provenance?.source,
)
const authoritative = computed(() => ['overview', 'details', 'materials', 'entry', 'situations'].includes(props.card.kind))
const currentLinks = computed(() =>
  currentBasis.value ? props.card.links?.filter((l) =>
        props.current.links.some((c) => c.kind === l.kind && c.url === l.url),
      )
    : [],
)
</script>
<template>
  <section class="fact-card" :class="['fact-' + card.kind, card.status && 'status-' + card.status]">
    <header>
      <component :is="icon" />
      <h3>{{ citizenText(card.title) }}</h3>
      <span v-if="card.provenance?.release" class="release">版本 {{ citizenText(card.provenance.release) }}</span>
    </header>
    <p v-if="authoritative" class="fact-authority">以已发布政务事实为准<template v-if="card.regionName && card.kind !== 'overview'"> · {{ citizenText(card.regionName) }}</template></p>
    <p v-if="card.note" class="fact-note">{{ citizenText(card.note) }}</p>
    <div v-if="card.graph" class="graph-content">
      <p class="graph-center">
        <b>{{ citizenText(card.graph.center.name) }}</b
        ><span>{{ card.graph.depth }} 跳关系</span>
      </p>
      <p v-if="card.graph.truncated" class="graph-limit">本次仅返回部分关系。</p>
      <p v-if="card.graph.incomplete" class="graph-limit">部分关系的端点无法核对，已略去。</p>
      <p v-if="!card.graph.groups.length" class="fact-note">
        本次查询未返回可展示的联办、材料或机构关系。
      </p>
      <template v-else>
        <p v-for="material in card.graph.sharedMaterials" :key="material.id" class="graph-shared">
          共用材料 · {{ nodeLabel(material) }}
        </p>
        <details v-for="group in card.graph.groups" :key="group.name" class="graph-group" open>
          <summary>
            {{ group.name }} <span>{{ group.edges.length }} 条</span>
          </summary>
          <ol>
            <li v-for="(edge, index) in group.edges" :key="index" class="graph-edge">
              <button
                v-if="canInspect"
                :aria-label="'追问' + nodeLabel(edge.from)"
                @click="emit('inspect', edge.from)"
              >
                {{ citizenText(edge.from.name) }} <small v-if="nodeType(edge.from)" class="node-type">{{ nodeType(edge.from) }}</small>
              </button>
              <span v-else>{{ nodeLabel(edge.from) }}</span>
              <span class="graph-direction">→ {{ citizenText(edge.label) }} →</span>
              <button
                v-if="canInspect"
                :aria-label="'追问' + nodeLabel(edge.to)"
                @click="emit('inspect', edge.to)"
              >
                {{ citizenText(edge.to.name) }} <small v-if="nodeType(edge.to)" class="node-type">{{ nodeType(edge.to) }}</small>
              </button>
              <span v-else>{{ nodeLabel(edge.to) }}</span>
            </li>
          </ol>
        </details>
      </template>
    </div>
    <div v-for="p in card.points" :key="p.id + ':' + p.region.code" class="point-row">
      <span
        ><strong>{{ citizenText(p.name) }}</strong
        ><small>{{ citizenText(p.region.name) }} · {{ citizenText(p.region.code) }}</small></span
      >
      <button
        v-if="
          active &&
          current.candidates.some((c) => samePoint(c, p)) &&
          !samePoint(current.point, p)
        "
        :disabled="!(canChoose ?? !busy)"
        :aria-label="'选择' + citizenText(p.region.name) + ' · ' + citizenText(p.name)"
        @click="emit('choose', p)"
      >
        选择 <ChevronRightIcon />
      </button>
    </div>
    <div v-if="card.outcomes?.length" class="choices situation-choice" role="group" aria-label="选择办理情形">
      <button v-for="outcome in card.outcomes" :key="outcome.id" type="button"
        :disabled="!active || busy || !currentBasis"
        @click="emit('chooseSituation', outcome)">{{ citizenText(outcome.name) }}</button>
    </div>
    <h4 v-if="card.kind === 'overview' && card.lines?.length">办理条件</h4>
    <ul v-if="card.lines?.length">
      <li v-for="l in card.lines" :key="l">{{ citizenText(l) }}</li>
    </ul>
    <div v-for="(m, i) in card.materials" :key="i" class="material-row">
      <span class="doc-icon"><FileIcon /></span
      ><span
        ><strong>{{ citizenText(m.name) }}</strong
        ><small>{{ citizenText(m.form) }} · {{ citizenText(m.required) }}</small>
        <small v-if="m.outcome">{{ citizenText(m.outcome) }}</small>
        <small v-if="m.copyNotice">{{ citizenText(m.copyNotice) }}</small></span
      ><b>{{ citizenText(m.amount) }}</b>
    </div>
    <h4 v-if="card.kind === 'overview' && (card.places?.length || card.links?.length)">办理窗口与入口</h4>
    <a
      v-for="link in currentLinks"
      :key="link.kind"
      class="entry-link"
      :href="link.url"
      target="_blank"
      rel="noopener noreferrer"
      referrerpolicy="no-referrer"
      >前往{{ link.kind }}办理入口 <JumpIcon
    /></a>
    <p v-if="card.links?.length && !currentLinks?.length" class="fact-note">
      历史入口，请按当前办理点重新查询。
    </p>
    <template v-if="card.kind === 'entry' || card.kind === 'overview'">
      <p v-for="(place, i) in card.places" :key="i">
        {{ citizenText([place.name, place.address, place.hours].filter(Boolean).join(' · ')) }}
      </p>
    </template>
    <details v-if="card.provenance && !['candidates', 'graph'].includes(card.kind)" class="card-sources">
      <summary><LayersIcon /> 查看政务数据依据</summary>
      <div v-if="!card.provenance.refs.length">来源依据未提供</div>
      <div v-for="(s, i) in card.provenance.refs" :key="i">
        {{
          citizenText([s.source, s.snapshot, s.object, s.relation, s.mapping, s.version]
            .filter(Boolean)
            .join(' · ')) || '来源依据未提供'
        }}
      </div>
    </details>
  </section>
</template>
