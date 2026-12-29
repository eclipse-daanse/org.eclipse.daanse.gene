<script setup lang="ts">
/**
 * The marks at the top right corner of a node of the Transformation view,
 * inside its SVG group: a yellow dot where a remark hangs (as in the
 * diagrams; the remark is its tooltip), a badge per language of the
 * object's core constraints (a click selects the first) and the OCL
 * validation result of the C-OCL files, when it found something (a click
 * opens the constraints of the class in the constraint editor).
 *
 * Test ids: `<testId>.Remark`, `<testId>.Constraint@<language>`,
 * `<testId>.Ocl`.
 */
import { computed, inject } from 'tsm:vue'
import { CWM_EDITING } from '../composables/editing'
import { actionRegistry, type ActionApi } from '../composables/actions'
import { constraintsOf, remarkOf } from '../composables/transformationView'

const props = defineProps<{
  object: any
  /** Width of the node: the marks sit on its right edge */
  w: number
  version?: number
  testId?: string
}>()

const editing = inject(CWM_EDITING)!

const remark = computed(() => {
  void props.version
  return props.object ? remarkOf(props.object) : ''
})

/** One badge per language, with the constraints written in it */
const badges = computed(() => {
  void props.version
  const byLanguage = new Map<string, ReturnType<typeof constraintsOf>>()
  for (const c of props.object ? constraintsOf(props.object) : []) {
    const lang = c.language || '?'
    byLanguage.set(lang, [...(byLanguage.get(lang) ?? []), c])
  }
  return [...byLanguage].map(([language, list]) => ({
    language,
    list,
    text: list.length > 1 ? `${language} ${list.length}` : language,
    title: list.map(c => `${c.name} (${language}): ${c.body}`).join('\n')
  }))
})

const issues = computed(() => {
  void props.version
  return props.object ? editing.issuesFor(props.object) : []
})
const issueKind = computed(() => (issues.value.some(i => i.severity === 'error') ? 'error' : 'warning'))
const issueTitle = computed(() =>
  `OCL: ${issues.value.map(i => `${i.severity}${(i as any).constraintName ? ` [${(i as any).constraintName}]` : ''}: ${i.message}`).join('\n')}\n– Klick öffnet die Constraints`
)

const badgeWidth = (text: string) => text.length * 6 + 12
/** Badges right to left, ending left of the remark dot */
const layout = computed(() => {
  let x = props.w - (remark.value ? 12 : 6)
  const placed: { key: string; x: number; width: number }[] = []
  const add = (key: string, text: string) => {
    const width = badgeWidth(text)
    x -= width
    placed.push({ key, x, width })
    x -= 3
  }
  if (issues.value.length) add('ocl', `OCL ${issues.value.length}`)
  for (const b of badges.value) add(b.language, b.text)
  return new Map(placed.map(p => [p.key, p]))
})

function openConstraint(list: { constraint: any }[]): void {
  if (list[0]) editing.select(list[0].constraint)
}

function openOcl(): void {
  const api: ActionApi = {
    change: editing.change,
    select: editing.select,
    selected: editing.selected.value,
    setContext: editing.setContext,
    validate: editing.validate,
    deleteObject: editing.deleteObject
  }
  const action = actionRegistry.actionsFor(props.object).find(a => a.id === 'cwm.ocl.constraints')
  if (action) action.run(props.object, api)
  else editing.validate(props.object)
}
</script>

<template>
  <g class="marks">
    <g
      v-for="b in badges"
      :key="b.language"
      class="mark-badge constraint"
      :data-testid="testId ? `${testId}.Constraint@${b.language}` : undefined"
      @click.stop="openConstraint(b.list)"
    >
      <title>{{ b.title }}</title>
      <rect :x="layout.get(b.language)!.x" y="-8" :width="layout.get(b.language)!.width" height="15" rx="7.5" />
      <text :x="layout.get(b.language)!.x + layout.get(b.language)!.width / 2" y="3">{{ b.text }}</text>
    </g>
    <g
      v-if="issues.length"
      class="mark-badge ocl"
      :class="issueKind"
      :data-testid="testId ? `${testId}.Ocl` : undefined"
      @click.stop="openOcl"
    >
      <title>{{ issueTitle }}</title>
      <rect :x="layout.get('ocl')!.x" y="-8" :width="layout.get('ocl')!.width" height="15" rx="7.5" />
      <text :x="layout.get('ocl')!.x + layout.get('ocl')!.width / 2" y="3">OCL {{ issues.length }}</text>
    </g>
    <circle
      v-if="remark"
      class="note-dot"
      :cx="w"
      cy="0"
      r="4.5"
      :data-testid="testId ? `${testId}.Remark` : undefined"
    ><title>{{ remark }}</title></circle>
  </g>
</template>

<style scoped>
/* As in the diagrams: a remark is an amber dot where its note would hang */
.note-dot {
  fill: #f59e0b;
  stroke: var(--surface-card);
  stroke-width: 1.5;
  cursor: help;
}

.mark-badge {
  cursor: pointer;
}

.mark-badge rect {
  fill: var(--surface-card);
  stroke-width: 1;
}

.mark-badge text {
  font: 600 9px var(--font-family, sans-serif);
  text-anchor: middle;
  pointer-events: none;
}

.mark-badge.constraint rect { stroke: #2563eb; }
.mark-badge.constraint text { fill: #2563eb; }
.mark-badge.ocl.warning rect { stroke: #d97706; }
.mark-badge.ocl.warning text { fill: #d97706; }
.mark-badge.ocl.error rect { stroke: #dc2626; }
.mark-badge.ocl.error text { fill: #dc2626; }

.mark-badge:hover rect {
  stroke-width: 2;
}
</style>
