<script setup lang="ts">
/**
 * One element in full, over the whole pane - the detail below a class tab.
 * Not a row of the context view: a head with icon, name, class and path; an
 * action bar for a new child or sibling, with the classes it offers at once;
 * then the content as cards in a grid that fills the width - fields,
 * references, columns, privileges, "Siehe auch" and what the element holds.
 *
 * Test id: `cwm.Editor.ElementDetail`.
 */
import { computed, inject, nextTick, ref, toRaw } from 'tsm:vue'
import { CWM_EDITING } from '../composables/editing'
import { displayName, parentOf, pathTo, shownByTable } from '../composables/contextView'
import { attr, className, isTable, many, remarks, tableView } from '../composables/documentation'
import { setColumnDescription } from '../composables/columnsEdit'
import { fieldFor, hiddenFieldCount, setAttributeFromText } from '../composables/rowContent'
import { headAttributeName } from '../composables/fieldDefaults'
import { hiddenReferenceCount } from '../composables/references'
import { CWM_PREFERRED_CLASS, containmentFeatures, createChild, suggestedClasses } from '../composables/childCreation'
import type { ClassSuggestion } from '../composables/childCreation'
import ColumnsTable from './ColumnsTable.vue'
import CreateChildDialog from './CreateChildDialog.vue'
import ReferencesTable from './ReferencesTable.vue'
import RowFields from './RowFields.vue'
import RowPrivileges from './RowPrivileges.vue'
import RowReferenceFields from './RowReferenceFields.vue'
import RowTextView from './RowTextView.vue'

const props = defineProps<{
  object: any
  version?: number
}>()

const emit = defineEmits<{ select: [object: any] }>()

const editing = inject(CWM_EDITING)!
const preferredClass = inject(CWM_PREFERRED_CLASS, undefined)

const id = 'cwm.Editor.ElementDetail'
const o = computed(() => toRaw(props.object))

/* ── head ─────────────────────────────────────────────────────────── */

const icon = computed(() => {
  try {
    return editing.iconFor(o.value)
  } catch {
    return null
  }
})
const name = computed(() => {
  void props.version
  return displayName(o.value) || '(ohne Namen)'
})
const kind = computed(() => className(o.value))
const crumbs = computed(() => {
  void props.version
  return pathTo(o.value).map(x => ({ object: x, name: displayName(x) || className(x) }))
})
const issues = computed(() => {
  void props.version
  return editing.issuesFor(o.value)
})

const nameFeature = computed(() => o.value?.eClass?.()?.getEStructuralFeature?.(headAttributeName(o.value)) ?? null)
const renaming = ref(false)
const nameDraft = ref('')
const nameInput = ref<HTMLInputElement | null>(null)

async function startRename(): Promise<void> {
  if (!nameFeature.value) return
  nameDraft.value = String(fieldFor(o.value, nameFeature.value).value ?? '')
  renaming.value = true
  await nextTick()
  nameInput.value?.select()
}

function finishRename(): void {
  if (!renaming.value) return
  renaming.value = false
  const value = nameDraft.value.trim()
  if (!nameFeature.value || value === String(fieldFor(o.value, nameFeature.value).value ?? '')) return
  editing.change(() => setAttributeFromText(o.value, nameFeature.value, value))
  editing.validate(o.value)
}

/* ── new child, new sibling ───────────────────────────────────────── */

interface InsertTarget {
  parent: any
  features: any[]
  index?: number
  like?: any
}

const childTarget = computed<InsertTarget | null>(() => {
  void props.version
  const features = containmentFeatures(o.value)
  return features.length ? { parent: o.value, features } : null
})

const siblingTarget = computed<InsertTarget | null>(() => {
  void props.version
  const parent = parentOf(o.value)
  const feature = o.value?.eContainingFeature?.()
  if (!parent || !feature?.isMany?.()) return null
  return { parent, features: [feature], index: parent.eGet(feature).indexOf(o.value) + 1, like: o.value }
})

const suggest = (t: InsertTarget | null): ClassSuggestion[] =>
  t ? suggestedClasses(t.parent, t.features, editing.objects.value, t.like, preferredClass) : []

const childSuggestions = computed(() => {
  void props.version
  return suggest(childTarget.value)
})
const siblingSuggestions = computed(() => {
  void props.version
  return suggest(siblingTarget.value)
})

/** Suggestions by the feature they go into, in their order */
function byFeature(list: ClassSuggestion[]): { name: string; items: ClassSuggestion[] }[] {
  const groups: { name: string; items: ClassSuggestion[] }[] = []
  for (const s of list) {
    const name = String(s.feature?.getName?.() ?? '')
    let g = groups.find(x => x.name === name)
    if (!g) groups.push((g = { name, items: [] }))
    g.items.push(s)
  }
  return groups
}

function classIcon(c: any): { iconClass?: string; iconDataUrl?: string } | null {
  try {
    return editing.iconFor({ eClass: () => c })
  } catch {
    return null
  }
}

function quickCreate(t: InsertTarget | null, s: ClassSuggestion): void {
  if (!t) return
  let created: any = null
  editing.change(() => { created = createChild(t.parent, s.feature, s.eClass, t.index) })
  if (created) editing.select(created)
}

/** The dialog with every class: a child (feature to choose) or a sibling (its list) */
const creating = ref<{ parent: any; feature?: any; index?: number } | null>(null)

function openDialog(t: InsertTarget | null, sibling: boolean): void {
  if (!t) return
  creating.value = sibling ? { parent: t.parent, feature: t.features[0], index: t.index } : { parent: t.parent }
}

/* ── content ──────────────────────────────────────────────────────── */

/** The table this element is a column of - it keeps the column's remark - or null */
const remarkTable = computed(() => {
  void props.version
  const parent = toRaw(o.value)?.eContainer?.()
  return parent && isTable(parent) && toRaw(o.value).eContainingFeature?.()?.getName?.() === 'feature' ? parent : null
})

/** The column's remark text, as the columns table shows it */
const remark = computed(() => {
  void props.version
  const t = remarkTable.value
  if (!t) return ''
  const d = many(t.eContents?.()).find((x: any) => remarks(x, toRaw(o.value)))
  return d ? String(attr(d, 'body') ?? '') : ''
})

function onRemark(event: Event): void {
  const t = remarkTable.value
  if (!t) return
  const body = (event.target as HTMLInputElement).value.trim()
  editing.change(() => setColumnDescription(t, o.value, body, editing.descriptionClass.value))
}


const table = computed(() => {
  void props.version
  return isTable(o.value) ? tableView(o.value) : null
})

/** What the columns table shows stays out of the references and the contents */
const shown = computed(() => {
  void props.version
  return isTable(o.value) ? shownByTable(o.value) : new Set<any>()
})

const showAll = ref(false)
const hiddenCount = computed(() => {
  void props.version
  return hiddenFieldCount(o.value) + hiddenReferenceCount(o.value, shown.value)
})

/** What the element holds, by containment feature - each entry opens that element here */
const contents = computed(() => {
  void props.version
  const out: { name: string; items: { object: any; name: string; kind: string }[] }[] = []
  for (const f of many(o.value?.eClass?.()?.getEAllContainments?.())) {
    if (f.isDerived?.() || f.isTransient?.()) continue
    const value = o.value.eGet(f)
    const list = (f.isMany?.() ? many(value) : value ? [toRaw(value)] : []).filter((x: any) => !shown.value.has(x))
    if (list.length) out.push({ name: f.getName(), items: list.map((x: any) => ({ object: x, name: displayName(x) || '(ohne Namen)', kind: className(x) })) })
  }
  return out
})
</script>

<template>
  <div class="element-detail" :data-testid="id">
    <header class="head">
      <div class="head-icon" :title="kind">
        <img v-if="icon?.iconDataUrl" :src="icon.iconDataUrl" alt="" />
        <i v-else :class="icon?.iconClass || 'pi pi-box'"></i>
      </div>
      <div class="head-text">
        <nav v-if="crumbs.length" class="crumbs" aria-label="Pfad">
          <template v-for="(c, n) in crumbs" :key="n">
            <button type="button" class="crumb" @click="emit('select', c.object)">{{ c.name }}</button>
            <i class="pi pi-angle-right"></i>
          </template>
        </nav>
        <div class="title">
          <input
            v-if="renaming"
            ref="nameInput"
            v-model="nameDraft"
            class="name-input"
            aria-label="Name"
            @keydown.enter.prevent="finishRename"
            @keydown.esc.prevent="renaming = false"
            @blur="finishRename"
          />
          <h2 v-else class="name" :title="nameFeature ? 'Doppelklick: umbenennen' : undefined" @dblclick="startRename">{{ name }}</h2>
          <button v-if="nameFeature && !renaming" type="button" class="icon-btn" title="Umbenennen" @click="startRename"><i class="pi pi-pencil"></i></button>
          <span class="kind-tag">{{ kind }}</span>
          <span v-if="issues.length" class="issues" :title="issues.map((i: { message: string }) => i.message).join('\n')">
            <i class="pi pi-exclamation-triangle"></i> {{ issues.length }}
          </span>
        </div>
      </div>
    </header>

    <div class="cards">
      <section class="card" :data-testid="`${id}.Fields`">
        <button
          v-if="hiddenCount || showAll"
          type="button"
          class="icon-btn card-tool"
          :title="showAll ? 'Nur gefüllte Felder' : `Alle Felder (+${hiddenCount})`"
          @click="showAll = !showAll"
        ><i :class="showAll ? 'pi pi-eye-slash' : 'pi pi-eye'"></i></button>
        <RowFields :object="o" :test-id="`${id}.Fields.Body`" :version="version" :show-all="showAll" />
        <RowTextView :object="o" :test-id="`${id}.Text`" :version="version" />
        <!-- A column's remark: the table keeps it as a Description; shown and edited here as well -->
        <label v-if="remarkTable" class="remark">
          <span class="remark-label">Remark</span>
          <input :value="remark" placeholder="–" aria-label="Remark" :data-testid="`${id}.Remark`" @change="onRemark($event)" />
        </label>
      </section>

      <section class="card refs" :data-testid="`${id}.References`">
        <RowReferenceFields :object="o" :shown="shown" :show-all="showAll" :test-id="`${id}.References.Body`" :version="version" />
        <ReferencesTable :object="o" :shown="shown" :test-id="`${id}.SeeAlso`" :version="version" />
      </section>

      <section v-if="table" class="card wide" :data-testid="`${id}.Columns`">
        <header class="card-head"><span>Spalten</span></header>
        <ColumnsTable :table="table" :test-id="`${id}.Columns.Body`" />
      </section>

      <section class="card" :data-testid="`${id}.Privileges`">
        <RowPrivileges :object="o" :test-id="`${id}.Privileges.Body`" :version="version" />
      </section>

      <section v-if="contents.length" class="card" :data-testid="`${id}.Contents`">
        <header class="card-head"><span>Enthält</span></header>
        <div v-for="g in contents" :key="g.name" class="group">
          <div class="group-name">{{ g.name }} <span class="count">{{ g.items.length }}</span></div>
          <button v-for="(it, n) in g.items" :key="n" type="button" class="item" @click="emit('select', it.object)">
            <img v-if="editing.iconFor(it.object)?.iconDataUrl" :src="editing.iconFor(it.object)!.iconDataUrl" class="s-icon" alt="" />
            <i v-else :class="editing.iconFor(it.object)?.iconClass || 'pi pi-file'" class="s-icon"></i>
            <span class="item-name">{{ it.name }}</span>
            <span class="item-kind">{{ it.kind }}</span>
          </button>
        </div>
      </section>
    </div>

    <div v-if="childTarget || siblingTarget" class="actions" :data-testid="`${id}.Actions`">
      <div v-if="childTarget" class="action-group">
        <button type="button" class="action main" title="Neues Kind anlegen - Klasse wählen" :data-testid="`${id}.NewChild`" @click="openDialog(childTarget, false)">
          <i class="pi pi-plus"></i> Kind
        </button>
        <!-- By the feature they go into: it says where the new element hangs -->
        <span v-for="g in byFeature(childSuggestions)" :key="`c-${g.name}`" class="feature-group">
          <span class="feature-name" :title="`Feld „${g.name}“`">{{ g.name }}</span>
          <button
            v-for="s in g.items"
            :key="`c-${g.name}-${s.eClass.getName()}`"
            type="button"
            class="action suggestion"
            :title="`Neues ${s.eClass.getName()} in ${s.feature.getName()}`"
            @click="quickCreate(childTarget, s)"
          >
            <img v-if="classIcon(s.eClass)?.iconDataUrl" :src="classIcon(s.eClass)!.iconDataUrl" class="s-icon" alt="" />
            <i v-else :class="classIcon(s.eClass)?.iconClass || 'pi pi-file'" class="s-icon"></i>
            {{ s.eClass.getName() }}
          </button>
        </span>
      </div>
      <div v-if="siblingTarget" class="action-group">
        <button type="button" class="action main" title="Neues Geschwister danach - Klasse wählen" :data-testid="`${id}.NewSibling`" @click="openDialog(siblingTarget, true)">
          <i class="pi pi-plus"></i> Geschwister
        </button>
        <!-- By the feature they go into: it says where the new element hangs -->
        <span v-for="g in byFeature(siblingSuggestions)" :key="`s-${g.name}`" class="feature-group">
          <span class="feature-name" :title="`Feld „${g.name}“`">{{ g.name }}</span>
          <button
            v-for="s in g.items"
            :key="`s-${g.name}-${s.eClass.getName()}`"
            type="button"
            class="action suggestion"
            :title="`Neues ${s.eClass.getName()} in ${s.feature.getName()}`"
            @click="quickCreate(siblingTarget, s)"
          >
            <img v-if="classIcon(s.eClass)?.iconDataUrl" :src="classIcon(s.eClass)!.iconDataUrl" class="s-icon" alt="" />
            <i v-else :class="classIcon(s.eClass)?.iconClass || 'pi pi-file'" class="s-icon"></i>
            {{ s.eClass.getName() }}
          </button>
        </span>
      </div>
    </div>

    <CreateChildDialog
      v-if="creating"
      :parent="creating.parent"
      :feature="creating.feature"
      :index="creating.index"
      @close="creating = null"
    />
  </div>
</template>

<style scoped>
.element-detail {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 0.75rem 1rem 0;
  /* Fills the rest of the pane below the header, so the action bar lands at its foot */
  flex: 1 0 auto;
  box-sizing: border-box;
}

/* ── head ── */
.head {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.head-icon {
  flex: 0 0 2.25rem;
  height: 2.25rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: color-mix(in srgb, var(--primary-color) 10%, transparent);
  color: var(--primary-color);
}

.head-icon img {
  width: 1.25rem;
  height: 1.25rem;
  object-fit: contain;
}

.head-icon i {
  font-size: 1.1rem;
}

.head-text {
  min-width: 0;
  flex: 1 1 auto;
}

.crumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.15rem;
  font-size: var(--cwm-fs-small, 0.72rem);
  color: var(--text-color-secondary);
}

.crumbs i {
  font-size: 0.6rem;
}

.crumb {
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  color: inherit;
  cursor: pointer;
}

.crumb:hover {
  color: var(--primary-color);
  text-decoration: underline;
}

.title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.name {
  margin: 0;
  font-size: var(--cwm-fs-title-1, 1.15rem);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.name-input {
  font: inherit;
  font-size: var(--cwm-fs-title-1, 1.15rem);
  font-weight: 600;
  padding: 0.1rem 0.35rem;
  border: 1px solid var(--primary-color);
  border-radius: 4px;
  min-width: 16rem;
}

.kind-tag {
  padding: 0.05rem 0.5rem;
  border-radius: 999px;
  font-size: var(--cwm-fs-small, 0.72rem);
  font-weight: 600;
  color: var(--primary-color);
  background: color-mix(in srgb, var(--primary-color) 10%, transparent);
}

.issues {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-size: var(--cwm-fs-small, 0.72rem);
  color: var(--red-500, #e24c4c);
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: none;
  color: var(--text-color-secondary);
  cursor: pointer;
}

.icon-btn:hover {
  color: var(--primary-color);
  background: color-mix(in srgb, var(--primary-color) 10%, transparent);
}

/* ── actions: at the foot of the pane, staying in sight while it scrolls ── */
.actions {
  position: sticky;
  bottom: 0;
  z-index: 2;
  /* Flush with the pane's foot and sides */
  margin: auto -1rem 0;
  border-top: 1px solid var(--surface-border, #dee2e6);
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1.25rem;
  padding: 0.5rem 1rem;
  background: var(--surface-ground, #f8f9fa);
}

.action-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
}

.action {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  height: 1.6rem;
  padding: 0 0.65rem;
  font: inherit;
  font-size: var(--cwm-fs-small, 0.72rem);
  border-radius: 999px;
  cursor: pointer;
}

.action.main {
  font-weight: 600;
  color: var(--primary-color-text, #fff);
  background: var(--primary-color);
  border: 1px solid var(--primary-color);
}

.action.main i {
  font-size: 0.65rem;
}

.action.main:hover {
  filter: brightness(1.08);
}

.action.suggestion {
  color: var(--text-color);
  background: var(--surface-card, #fff);
  border: 1px solid var(--surface-border, #dee2e6);
}

.action.suggestion:hover {
  color: var(--primary-color);
  border-color: var(--primary-color);
}

.feature-group {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding-left: 0.5rem;
  border-left: 1px solid var(--surface-border, #dee2e6);
}

/* The feature, ahead of its classes: where they hang */
.feature-name {
  font-size: var(--cwm-fs-small, 0.72rem);
  font-style: italic;
  color: var(--text-color-secondary);
}

.s-icon {
  width: 0.85rem;
  height: 0.85rem;
  font-size: 0.75rem;
  object-fit: contain;
  color: var(--text-color-secondary);
}

/* ── cards: as many columns as the width takes ── */
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(22rem, 1fr));
  gap: 0.75rem;
  align-items: start;
}

.card {
  position: relative;
  min-width: 0;
  /* Hover backgrounds and wide content stay inside the card - no scrollbar */
  overflow: hidden;
  padding: 0.6rem 0.8rem 0.75rem;
  border: 1px solid var(--surface-border, #dee2e6);
  border-radius: 8px;
  background: var(--surface-card, #fff);
}

/* The parts bring their own headings (Eigenschaften, Referenzen, Siehe auch, Privileges): the first one heads the card */
.card :deep(.section-title:first-child),
.card > :deep(:first-child .section-title:first-child) {
  margin-top: 0;
}

/* The eye of the fields card, at its heading's end */
.card-tool {
  position: absolute;
  top: 0.35rem;
  right: 0.5rem;
}

/* The columns table takes the whole width */
.card.wide {
  grid-column: 1 / -1;
}

/* A card whose part has nothing to show (e.g. privileges where none apply) */
.card:empty {
  display: none;
}

/* The reference's type is in its tooltip; as a column it only crowds the card */
.refs :deep(.col-type) {
  display: none;
}

/*
 * "Siehe auch" in a card: too narrow for its five columns - one block per
 * entry instead: the name on its own line, path, description and type small below.
 */
.refs :deep(.references thead) {
  display: none;
}

.refs :deep(.references table),
.refs :deep(.references tbody),
.refs :deep(.references tr) {
  display: block;
}

.refs :deep(.references tr) {
  padding: 0.3rem 0;
  border-bottom: 1px solid var(--surface-border);
}

.refs :deep(.references tr:last-child) {
  border-bottom: none;
}

.refs :deep(.references td) {
  display: inline;
  padding: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}

.refs :deep(.references td.name) {
  display: block;
}

.refs :deep(.references td.path),
.refs :deep(.references td.desc),
.refs :deep(.references td.type),
.refs :deep(.references td.jump-cell) {
  font-size: var(--cwm-fs-small, 0.72rem);
  color: var(--text-color-secondary);
}

.refs :deep(.references td.path:not(:empty))::after,
.refs :deep(.references td.desc:not(:empty))::after {
  content: ' · ';
}

/* Reference rows: the name stays whole, the values wrap - nothing runs out of the card */
.refs :deep(.ref-field .col-name) {
  white-space: nowrap;
}

.refs :deep(.ref-field .col-targets) {
  overflow-wrap: anywhere;
}

.remark {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-top: 0.5rem;
  font-size: var(--cwm-fs-text, 0.85rem);
}

.remark-label {
  min-width: 7rem;
  color: var(--text-color-secondary);
}

.remark input {
  flex: 1;
  font: inherit;
  padding: 0.15rem 0.35rem;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--text-color);
}

.remark input:hover,
.remark input:focus {
  border-color: var(--surface-border);
  background: var(--surface-ground);
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.4rem;
  font-size: var(--cwm-fs-small, 0.72rem);
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--text-color-secondary);
}

.group + .group {
  margin-top: 0.5rem;
}

.group-name {
  font-size: var(--cwm-fs-small, 0.72rem);
  color: var(--text-color-secondary);
  margin-bottom: 0.2rem;
}

.count {
  margin-left: 0.25rem;
  padding: 0 0.35rem;
  border-radius: 999px;
  background: var(--surface-ground, #f1f3f5);
}

.item {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  width: 100%;
  padding: 0.3rem 0.4rem;
  border: none;
  border-radius: 4px;
  background: none;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.item:hover {
  background: color-mix(in srgb, var(--primary-color) 7%, transparent);
}

.item-name {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-kind {
  font-size: var(--cwm-fs-small, 0.72rem);
  color: var(--text-color-secondary);
}
</style>
