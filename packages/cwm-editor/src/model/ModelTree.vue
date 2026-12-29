<script setup lang="ts">
/**
 * The model tree of the CWM model editor. Under an element its children
 * stand in fixed sections - descriptions, packages, classes and data types,
 * relationships, attributes, constraints, the rest - so a package with
 * forty children still reads at a glance. Noise (tagged values,
 * multiplicities, expressions) stays out.
 *
 * A click selects, a double click renames in place, the right mouse button
 * and the "+" at the row open the guide. The selection in the editor's
 * context marks the row and unfolds the way to it.
 *
 * In a CWM workspace the tree shows several files, one under the other;
 * the files the resource filter leaves out stand paler (`dimmed`).
 */
import { computed, inject, nextTick, ref, shallowReactive, shallowRef, toRaw, watch } from 'tsm:vue'
import { CWM_EDITING } from '../composables/editing'
import { attr, className, many, objectSlug } from '../composables/documentation'
import { displayName, isResource, pathTo } from '../composables/contextView'
import { inherits } from '../composables/attributes'
import { setAttributeFromText } from '../composables/rowContent'
import { headAttributeName } from '../composables/fieldDefaults'

const props = defineProps<{
  /** The file shown - or, over the workspace, the files */
  resource: any
  version?: number
  /** Files shown paler: those the resource filter leaves out */
  dimmed?: (resource: any) => boolean
}>()

/** The files shown, one under the other */
const files = computed<any[]>(() => (Array.isArray(props.resource) ? props.resource : props.resource ? [props.resource] : []).map(r => toRaw(r)))

const emit = defineEmits<{ menu: [object: any, event: MouseEvent] }>()

const editing = inject(CWM_EDITING)!

/* ── what the tree shows ─────────────────────────────────────────── */

const NOISE = new Set(['TaggedValue', 'Multiplicity', 'MultiplicityRange', 'Expression', 'BooleanExpression', 'ProcedureExpression'])

interface Section { key: string; label: string; test: (o: any) => boolean }

const SECTIONS: Section[] = [
  { key: 'docs', label: 'Beschreibungen', test: o => className(o) === 'Description' || className(o) === 'Document' },
  { key: 'packages', label: 'Pakete', test: o => ['Package', 'Model', 'Subsystem'].includes(className(o)) },
  { key: 'classifiers', label: 'Klassen & Datentypen', test: o => inherits(o, 'Classifier') && !['Association'].includes(className(o)) },
  { key: 'relations', label: 'Beziehungen', test: o => ['Association', 'Generalization', 'Dependency'].includes(className(o)) },
  { key: 'attributes', label: 'Attribute', test: o => className(o) === 'Attribute' || className(o) === 'AssociationEnd' },
  { key: 'literals', label: 'Literale', test: o => className(o) === 'EnumerationLiteral' },
  { key: 'constraints', label: 'Constraints', test: o => className(o) === 'Constraint' },
  { key: 'parties', label: 'Verantwortliche', test: o => ['ResponsibleParty', 'Contact'].includes(className(o)) },
  { key: 'other', label: 'Sonstiges', test: () => true }
]

export interface Row {
  key: string
  object: any | null
  /** A section header */
  section?: string
  label: string
  kind: string
  /** The feature the object hangs on, shown in grey */
  feature: string
  depth: number
  hasChildren: boolean
  count?: number
}

/** The children of an object the tree shows - all containments, noise left out */
function childrenOf(o: any): any[] {
  const raw = toRaw(o)
  if (isResource(raw)) return many(raw.getContents())
  return many(raw.eContents?.()).filter((c: any) => !NOISE.has(className(c)))
}

/** An element with sections: a namespace - packages, classes, models, parties; others list their children directly */
function sectioned(o: any): boolean {
  return !isResource(o) && inherits(o, 'Namespace')
}

const expanded = shallowReactive(new Set<string>())

/* Stable keys for the rows: the object itself, numbered on first sight - a rename or a move keeps it */
const keys = new WeakMap<object, number>()
let nextKey = 1

function keyOf(o: any, section?: string): string {
  const raw = toRaw(o)
  let base = 'resource'
  if (!isResource(raw)) {
    let k = keys.get(raw)
    if (!k) { k = nextKey++; keys.set(raw, k) }
    base = `n${k}`
  }
  return section ? `${base}/${section}` : base
}

const rows = computed<Row[]>(() => {
  void props.version
  const out: Row[] = []
  const visit = (o: any, depth: number, feature: string) => {
    const key = keyOf(o)
    const kids = childrenOf(o)
    out.push({ key, object: o, label: displayName(o) || (isResource(o) ? 'Datei' : `(${className(o)})`), kind: isResource(o) ? '' : className(o), feature, depth, hasChildren: kids.length > 0 })
    if (!expanded.has(key)) return
    if (sectioned(o)) {
      for (const s of SECTIONS) {
        const members = kids.filter(s.test)
        if (!members.length) continue
        for (const m of members) kids.splice(kids.indexOf(m), 1)
        const skey = keyOf(o, s.key)
        out.push({ key: skey, object: null, section: s.key, label: s.label, kind: '', feature: '', depth: depth + 1, hasChildren: true, count: members.length })
        if (expanded.has(skey)) for (const m of members) visit(m, depth + 2, featureName(m))
      }
    } else {
      for (const c of kids) visit(c, depth + 1, featureName(c))
    }
  }
  for (const file of files.value) visit(file, 0, '')
  return out
})

/** Whether the row lies in a file the resource filter leaves out */
function isDimmed(row: { object: any }): boolean {
  if (!props.dimmed || !row.object) return false
  const raw = toRaw(row.object)
  return props.dimmed(isResource(raw) ? raw : raw.eResource?.())
}

/** The test key of a file row: "file" alone, its name among several */
function fileTestKey(o: any): string {
  if (files.value.length < 2 || !o) return 'file'
  const uri = String(toRaw(o).getURI?.()?.toString?.() ?? '')
  return `file@${uri.split('/').pop() || uri}`
}

function featureName(o: any): string {
  return String(toRaw(o).eContainingFeature?.()?.getName?.() ?? '')
}

function toggle(row: Row): void {
  if (expanded.has(row.key)) expanded.delete(row.key)
  else expanded.add(row.key)
}

/* The file and its roots start open; the selection's way is unfolded whenever it changes */
watch(files, list => {
  for (const r of list) {
    expanded.add(keyOf(r))
    for (const root of childrenOf(r)) expanded.add(keyOf(root))
  }
}, { immediate: true })

const selected = computed(() => editing.selected.value)

function unfoldTo(o: any): void {
  const raw = toRaw(o)
  for (const p of pathTo(raw)) {
    expanded.add(keyOf(p))
    if (sectioned(p)) {
      // The section the next element down lies in
      const next = pathTo(raw)[pathTo(raw).indexOf(p) + 1] ?? raw
      const s = SECTIONS.find(x => x.test(next))
      if (s) expanded.add(keyOf(p, s.key))
    }
  }
  const resource = raw.eResource?.()
  if (resource) expanded.add(keyOf(resource))
}

const listEl = ref<HTMLElement | null>(null)

watch(selected, async o => {
  if (!o) return
  unfoldTo(o)
  await nextTick()
  listEl.value?.querySelector<HTMLElement>(`[data-key="${CSS.escape(keyOf(o))}"]`)?.scrollIntoView({ block: 'nearest' })
}, { immediate: true })

/* ── renaming in place ───────────────────────────────────────────── */

// Shallow: the object stays raw, so the row's `renaming === row.object` holds
const renaming = shallowRef<any>(null)
const nameDraft = ref('')
const nameInput = ref<HTMLInputElement | null>(null)
/** When the input appeared: a blur right after (the context menu closing) does not end the renaming */
let renameStarted = 0

async function startRename(o: any): Promise<void> {
  const raw = toRaw(o)
  const f = raw?.eClass?.()?.getEStructuralFeature?.(headAttributeName(raw))
  if (!f) return
  nameDraft.value = String(attr(raw, f.getName()) ?? '')
  renaming.value = raw
  renameStarted = performance.now()
  await nextTick()
  nameInput.value?.focus()
  nameInput.value?.select()
}

function onNameBlur(): void {
  if (performance.now() - renameStarted < 250) { nameInput.value?.focus(); return }
  finishRename()
}

function finishRename(): void {
  const o = renaming.value
  if (!o) return
  renaming.value = null
  const f = o.eClass().getEStructuralFeature(headAttributeName(o))
  const value = nameDraft.value.trim()
  if (!f || value === String(attr(o, f.getName()) ?? '')) return
  editing.change(() => setAttributeFromText(o, f, value))
}

function icon(o: any) {
  return isResource(o) ? null : editing.iconFor(o)
}

function onKeydown(e: KeyboardEvent): void {
  const o = selected.value
  if (!o || renaming.value) return
  if (e.key === 'F2') { e.preventDefault(); void startRename(o) }
}

/** Unfolds the way to an object - its containers and their sections - and the object itself */
function expand(o: any): void {
  unfoldTo(o)
  expanded.add(keyOf(o))
}

defineExpose({ startRename, expand })
</script>

<template>
  <div ref="listEl" class="model-tree" role="tree" tabindex="0" data-testid="cwm.Model.Tree" @keydown="onKeydown">
    <div
      v-for="row in rows"
      :key="row.key"
      class="row"
      :class="{ section: !!row.section, selected: row.object && row.object === selected, file: row.object && isResource(row.object), dimmed: isDimmed(row) }"
      :style="{ paddingLeft: `${0.4 + row.depth * 1.1}rem` }"
      :data-key="row.key"
      :data-testid="row.section ? `cwm.Model.Tree.Section@${row.section}` : `cwm.Model.Tree.Item@${row.object && !isResource(row.object) ? objectSlug(row.object) : fileTestKey(row.object)}`"
      role="treeitem"
      :aria-expanded="row.hasChildren ? expanded.has(row.key) : undefined"
      @click="row.object ? editing.select(row.object) : toggle(row)"
      @dblclick="row.object && !isResource(row.object) ? startRename(row.object) : toggle(row)"
      @contextmenu.prevent="row.object && !isResource(row.object) && emit('menu', row.object, $event)"
    >
      <button
        type="button"
        class="chevron"
        :class="{ hidden: !row.hasChildren }"
        :aria-label="expanded.has(row.key) ? 'Zuklappen' : 'Aufklappen'"
        tabindex="-1"
        @click.stop="toggle(row)"
      ><i :class="expanded.has(row.key) ? 'pi pi-chevron-down' : 'pi pi-chevron-right'"></i></button>
      <template v-if="row.section">
        <span class="section-label">{{ row.label }}</span>
        <span class="count">{{ row.count }}</span>
      </template>
      <template v-else>
        <span class="icon">
          <img v-if="icon(row.object)?.iconDataUrl" :src="icon(row.object)!.iconDataUrl" alt="" />
          <i v-else-if="icon(row.object)?.iconClass" :class="icon(row.object)!.iconClass"></i>
          <i v-else :class="isResource(row.object) ? 'pi pi-file' : 'pi pi-circle'"></i>
        </span>
        <input
          v-if="renaming && renaming === row.object"
          ref="nameInput"
          v-model="nameDraft"
          class="name-input"
          aria-label="Name"
          data-testid="cwm.Model.Tree.NameInput"
          @click.stop
          @keydown.enter.prevent="finishRename"
          @keydown.esc.prevent="renaming = null"
          @blur="onNameBlur"
        />
        <span v-else class="label">{{ row.label }}</span>
        <span v-if="row.kind" class="kind">{{ row.kind }}</span>
        <span v-if="row.feature && row.feature !== 'ownedElement'" class="feature">{{ row.feature }}</span>
        <button
          v-if="row.object && !isResource(row.object)"
          type="button"
          class="more"
          title="Nächste Schritte"
          tabindex="-1"
          :data-testid="`cwm.Model.Tree.Item@${objectSlug(row.object)}.More`"
          @click.stop="emit('menu', row.object, $event)"
        ><i class="pi pi-plus"></i></button>
      </template>
    </div>
    <div v-if="!rows.length" class="empty">Keine Datei geladen.</div>
  </div>
</template>

<style scoped>
.row.dimmed {
  opacity: 0.5;
}

.model-tree {
  height: 100%;
  overflow: auto;
  outline: none;
  font-size: 0.85rem;
  padding: 0.3rem 0;
}

.row {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  padding-right: 0.4rem;
  min-height: 1.6rem;
  cursor: pointer;
  white-space: nowrap;
}

.row:hover {
  background: color-mix(in srgb, var(--primary-color) 7%, transparent);
}

.row.selected {
  background: color-mix(in srgb, var(--primary-color) 18%, transparent);
}

.row.file .label {
  font-weight: 600;
}

.chevron {
  flex: 0 0 1.1rem;
  width: 1.1rem;
  height: 1.1rem;
  border: 0;
  background: transparent;
  color: var(--text-color-secondary);
  cursor: pointer;
  padding: 0;
  font-size: 0.65rem;
}

.chevron.hidden {
  visibility: hidden;
}

.icon img,
.icon i {
  width: 1rem;
  height: 1rem;
  display: inline-block;
  vertical-align: middle;
  font-size: 0.85rem;
}

.label {
  overflow: hidden;
  text-overflow: ellipsis;
}

.kind,
.feature,
.count {
  color: var(--text-color-secondary);
  font-size: 0.68rem;
}

.feature::before {
  content: '·';
  margin-right: 0.3rem;
}

.section-label {
  font-size: 0.68rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-color-secondary);
}

.row.section {
  min-height: 1.3rem;
}

.more {
  margin-left: auto;
  width: 1.2rem;
  height: 1.2rem;
  border: 1px solid transparent;
  border-radius: 3px;
  background: transparent;
  color: var(--text-color-secondary);
  cursor: pointer;
  font-size: 0.65rem;
  visibility: hidden;
}

.row:hover .more,
.row.selected .more {
  visibility: visible;
}

.more:hover {
  border-color: var(--primary-color);
  color: var(--primary-color);
}

.name-input {
  font: inherit;
  padding: 0 0.3rem;
  border: 1px solid var(--primary-color);
  border-radius: 3px;
  background: var(--surface-card, var(--surface-ground));
  color: var(--text-color);
  min-width: 8rem;
}

.empty {
  padding: 1rem;
  color: var(--text-color-secondary);
}
</style>
