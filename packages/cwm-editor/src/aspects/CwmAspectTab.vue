<script setup lang="ts">
/**
 * An aspect view of a CWM model (see `aspects.ts`): a view split in two,
 * like the CWM documentation editor. Above, every element of the aspect in
 * the file as a tree table - the context view's rows, kept to the aspect's
 * classes (responsible parties with their business cards, the terms and
 * concepts of a taxonomy …); diagrams stay folded until asked for. Below,
 * the overview of any classifiers. A row of the overview dragged up marks
 * the fields of an element that would take it; dropping it there links it.
 * The tree on the left shows the aspect's elements in full, the rest paler.
 *
 * The relational mapping shows, instead of the rows, a tab per mapping set
 * with only its board (`MappingBoards`). The transformations show their
 * flows from the schedule down to the column (`TransformationFlows`), with
 * the chosen element in full below, as the class tabs have it.
 *
 * An aspect with class tabs (the databases) shows, instead of the rows
 * above, a tab per class: a sortable table of its objects - optionally with
 * what they own as a tree - and below it the picked object as its row in
 * full, as the rows above would show it.
 *
 * The document is the instance document the loader made for this tab, so
 * saving and validation work as in the other editors.
 *
 * In a CWM workspace the view spans all its files (`workspace`): a resource
 * filter above says which of them it shows - none chosen, all. A new object
 * goes where the filters point: inside the filter objects, in the files
 * shown; a file without a place for it yet takes it at its top level.
 */
import { privilegePlacement } from '../composables/privileges'
import { computed, inject, onBeforeUnmount, provide, ref, shallowRef, toRaw, watch } from 'tsm:vue'
import CwmContextView from '../components/CwmContextView.vue'
import ResourceFilterBar from '../components/ResourceFilterBar.vue'
import GlossaryView from '../components/GlossaryView.vue'
import MappingBoards from './MappingBoards.vue'
import TransformationFlows from './TransformationFlows.vue'
import { objectSlug } from '../composables/documentation'
import { useSplitPane } from '../composables/splitPane'
import { CWM_TAB_STATE, createTabState } from '../composables/tabState'
import { endDrag } from '../composables/dragDrop'
import { registerTabTools } from '../composables/toolbar'
import { ASPECTS, classMatches, isOfClass } from './aspects'
import { displayName } from '../composables/contextView'
import { CWM_PREFERRED_CLASS, createChild } from '../composables/childCreation'
import { containerPath, creatableClass, placementsFor, type Placement } from './placement'
import { CWM_JUMPS, createJumps } from '../composables/jumps'
import { createAtRoot } from '../composables/creation'
import { CWM_RESOURCE_FILTER, resourceFilter, setResourceFilter } from '../composables/resourceFilter'

const props = defineProps<{
  tabId: string
  aspect: string
  /** A view over all files of the workspace, with a resource filter */
  workspace?: boolean
}>()

const aspect = ASPECTS[props.aspect] ?? ASPECTS.parties!

const tsm = inject<any>('tsm')
const trees = tsm?.getService('ui.instance-tree.composables')
const contexts = tsm?.getService('ui.instance-tree.context')

const tabDocument = trees?.instanzTabDokument?.(props.tabId)
const ctx = tabDocument && contexts?.createInstanceContext ? contexts.createInstanceContext(tabDocument.instance) : null
if (ctx && contexts?.EDITOR_CONTEXT_KEY) provide(contexts.EDITOR_CONTEXT_KEY, ctx)

const TabLayout = tsm?.getService('ui.layout.components')?.EditorTabLayout ?? null
const InstanceTree = tsm?.getService('ui.instance-tree.components')?.InstanceTree ?? null

provide(CWM_TAB_STATE, createTabState())

/* Jumps to the other views of this file: rows and tables offer the aspects an object belongs to */
const jumps = createJumps(tsm, props.tabId.slice(aspect.editorId.length + 1), aspect.id, () => resource.value)
provide(CWM_JUMPS, jumps)

/** An object picked in the view that this aspect does not show: opened in the first view it belongs to */
function openElsewhere(o: any): boolean {
  const target = jumps.targetsFor(o)[0]
  if (!target) return false
  void jumps.open(target.id, o)
  return true
}

/** The files of the view: the tab's file, or all files of the workspace */
const resources = shallowRef<any[]>([])
watch(() => tabDocument?.resources?.value, list => { resources.value = [...(list ?? [])].map(r => toRaw(r)) }, { immediate: true })

const pathOf = (r: any): string => String(toRaw(r)?.getURI?.()?.toString?.() ?? '')
const fileName = (r: any): string => pathOf(r).split('/').pop() || pathOf(r)

/* ── the resource filter (workspace views): the files shown, none chosen = all ── */

const filterPaths = computed<string[]>(() => (props.workspace ? resourceFilter(props.tabId) : []))
const shownResources = computed<any[]>(() => {
  // A tab of one file shows that file - what was loaded along with it is context only
  if (!props.workspace) return resources.value.slice(0, 1)
  const paths = filterPaths.value
  return paths.length ? resources.value.filter(r => paths.includes(pathOf(r))) : resources.value
})
const shownSet = computed(() => new Set(shownResources.value))
// The reference picker starts with the files the view shows
provide(CWM_RESOURCE_FILTER, filterPaths)
const filtered = computed(() => filterPaths.value.length > 0)


/** The file the jumps and the detail fall back to: the first one shown */
const resource = computed<any>(() => shownResources.value[0] ?? null)

/** An element of the aspect - shown in full; everything else is context */
const inFocus = (o: any) => isOfClass(o, aspect.focus)

/** Inside an element of the aspect - what is created under a criticality rating belongs to the view too */
function insideFocus(o: any): boolean {
  for (let p = toRaw(o)?.eContainer?.(); p; p = p.eContainer?.()) if (inFocus(p)) return true
  return false
}

/** A row in the view above: the aspect's elements and everything they contain */
const inView = (o: any) => inFocus(o) || insideFocus(o)

/** Shown in full in the tree: the aspect's elements and what their rows show of themselves */
const treeClasses = [...aspect.focus, ...(aspect.alsoInTree ?? [])]
const inTree = (o: any) => isOfClass(o, treeClasses)
/* The insert zones of the rows offer the aspect's classes, those in its tree too (a table's columns) */
provide(CWM_PREFERRED_CLASS, (eClass: any) => treeClasses.some(r => classMatches(eClass, r)))
/** Shown in full in the tree: the aspect's classes and everything inside its elements */
const fullInTree = (o: any) => inTree(o) || insideFocus(o)
/** Offered first when adding a child in the tree: the aspect's own elements, not their parts */
const preferredClass = (eClass: any) => aspect.focus.some(r => classMatches(eClass, r))

/** The element on top of the view; the tree marks it and unfolds the way to it (PH-3) */
const topObject = shallowRef<any>(null)

const version = computed<number>(() => ctx?.version?.value ?? 0)

const contextView = ref<{
  openFieldRules: () => void
  collapseAll: () => void
  expandAll: () => void
  toggleOutline: () => void
  outlineOn: () => boolean
  objects: any[]
  modelClasses: any[]
} | null>(null)

/* ── the two halves ─────────────────────────────────────────────── */

const splitEl = ref<HTMLElement | null>(null)
const split = useSplitPane(`cwm.${aspect.id}.split`, { orientation: 'column', share: 40 })

function edit(write: () => void): void {
  write()
  ctx?.markDirty?.()
  ctx?.triggerUpdate?.()
}

function jumpTo(object: any): void {
  void tabDocument?.instance?.treeNodes?.value
  ctx?.selectObject?.(object)
}

/* The toolbar of the CWM editor works here too (field rules, folding) */
const overviewOpen = ref(true)
onBeforeUnmount(registerTabTools(props.tabId, {
  openFieldRules: () => contextView.value?.openFieldRules(),
  collapseAll: () => contextView.value?.collapseAll(),
  expandAll: () => contextView.value?.expandAll(),
  toggleOutline: () => contextView.value?.toggleOutline(),
  outlineOn: () => !!contextView.value?.outlineOn(),
  toggleOverview: () => { overviewOpen.value = !overviewOpen.value },
  overviewOpen: () => overviewOpen.value,
  // Mapping boards and transformation flows have no rows to fold, number or filter
  rows: !(aspect.boards || aspect.flows)
}))

// A drag that ends outside the window leaves no marks behind
onBeforeUnmount(endDrag)

/* ── class tabs ────────────────────────────────────────────────── */

const tabClasses = aspect.classTabs ?? []
const activeTab = ref(0)
/** Tabs opened once stay mounted (hidden), so their sorting and filters survive a switch */
const openedTabs = ref<number[]>([0])

function openTab(i: number): void {
  activeTab.value = i
  if (!openedTabs.value.includes(i)) openedTabs.value = [...openedTabs.value, i]
}

const refName = (r: (typeof tabClasses)[number]) => (typeof r === 'string' ? r : r.name)

/** The objects of the files shown - other files in the resource set are context only */
const fileObjects = computed<any[]>(() => {
  void version.value
  const files = shownSet.value
  const objects: any[] = contextView.value?.objects ?? []
  return objects.filter(o => files.has(toRaw(o)?.eResource?.()))
})

/*
 * Filters across the tabs: an object set as filter (a schema, say) narrows
 * every other tab to what lies in it or above it - the tables of the schema,
 * its catalog. Filters on objects of one class add up (this schema or that
 * one), filters on different classes all apply. A tab is not narrowed by
 * filters on its own class, so another of them can be added.
 */
const scopes = shallowRef<any[]>([])

function toggleScope(o: any): void {
  const raw = toRaw(o)
  scopes.value = scopes.value.includes(raw) ? scopes.value.filter(s => s !== raw) : [...scopes.value, raw]
}

function clearScopes(): void {
  scopes.value = []
}

/** Whether o lies inside the filter object, is it, or contains it */
function related(o: any, scope: any): boolean {
  for (let p = toRaw(o); p; p = p.eContainer?.()) if (p === scope) return true
  for (let p = scope.eContainer?.(); p; p = p.eContainer?.()) if (p === toRaw(o)) return true
  return false
}

/** The filters by class, for the tab of a class: those of other classes */
function scopeGroupsFor(tab: (typeof tabClasses)[number]): any[][] {
  const groups = new Map<any, any[]>()
  for (const s of scopes.value) {
    const c = s.eClass?.()
    if (classMatches(c, tab)) continue
    groups.set(c, [...(groups.get(c) ?? []), s])
  }
  return [...groups.values()]
}

/** The file's objects each tab shows, narrowed by the filters */
const tabObjects = computed(() => tabClasses.map(r => {
  const groups = scopeGroupsFor(r)
  if (!groups.length) return fileObjects.value
  return fileObjects.value.filter(o => groups.every(g => g.some(s => related(o, s))))
}))

/** Objects per tab, for the counts on the tabs */
const tabCounts = computed(() => tabClasses.map((r, i) => tabObjects.value[i]!.filter(o => isOfClass(o, [r])).length))

/** Until a tab is chosen, the first one with objects opens - the first class of an aspect may have none in the file */
let tabChosen = false
function chooseTab(i: number): void {
  tabChosen = true
  openTab(i)
}
watch(tabCounts, counts => {
  if (tabChosen || counts[activeTab.value]) return
  const i = counts.findIndex(n => n > 0)
  if (i >= 0) openTab(i)
}, { immediate: true })


const scopeLabel = (o: any) => `${o.eClass?.()?.getName?.() ?? ''} ${displayName(o)}`

/** All filters by class - for where a new object may go and what the tree shows in full */
const allScopeGroups = computed(() => {
  const groups = new Map<any, any[]>()
  for (const s of scopes.value) groups.set(s.eClass?.(), [...(groups.get(s.eClass?.()) ?? []), s])
  return [...groups.values()]
})

const inScopes = (o: any) => allScopeGroups.value.every(g => g.some(s => related(o, s)))

/* ── adding objects ─────────────────────────────────────────────── */

/** Several places fit: the dialog asking where the new object goes */
const placing = shallowRef<{ eClass: any; options: Placement[] } | null>(null)
const placeQuery = ref('')
const notice = ref<string | null>(null)
let noticeTimer = 0

function tell(text: string): void {
  notice.value = text
  clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => { notice.value = null }, 6000)
}

onBeforeUnmount(() => clearTimeout(noticeTimer))

/**
 * A new object of the tab's class, inside the filters: with one place for it
 * it goes there, with several the dialog asks
 */
function addTo(i: number): void {
  const ref = tabClasses[i]!
  const eClass = creatableClass(contextView.value?.modelClasses ?? [], c => classMatches(c, ref))
  if (!eClass) {
    tell(`${refName(ref)} lässt sich hier nicht anlegen — die Klasse ist nicht geladen.`)
    return
  }
  const options = placementsAcross(eClass)
  if (!options.length) {
    tell(`Kein passender Ort für ein neues ${refName(ref)}${scopes.value.length ? ' innerhalb der Filter' : ''}.`)
    return
  }
  if (options.length === 1) {
    place(eClass, options[0]!)
    return
  }
  placeQuery.value = ''
  placing.value = { eClass, options }
}

/**
 * The places for a new object in each file shown: where the filters point,
 * or where objects of the class already live in it. A file without such a
 * place - Stefan's third file without responsible parties - takes it at its
 * top level, as long as no filter object narrows the choice.
 */
function placementsAcross(eClass: any): Placement[] {
  const out: Placement[] = []
  for (const file of shownResources.value) {
    const objects = fileObjects.value.filter(o => toRaw(o)?.eResource?.() === file)
    const found = placementsFor(eClass, objects, inScopes)
    if (found.length) out.push(...found)
    else if (!scopes.value.length) out.push({ container: file, feature: null })
  }
  return out
}

function place(eClass: any, p: Placement): void {
  let created: any = null
  edit(() => { created = p.feature ? createChild(p.container, p.feature, eClass) : createAtRoot(p.container, eClass) })
  placing.value = null
  if (created) showDetail(created)
  else tell(`${eClass.getName()} ließ sich in ${displayName(p.container)} nicht anlegen.`)
}

const isResource = (o: any) => typeof toRaw(o)?.getContents === 'function' && typeof toRaw(o)?.eClass !== 'function'
/** The place in words - with its file, when the view shows several */
const placeLabel = (p: Placement) => {
  const inFile = isResource(p.container) ? p.container : toRaw(p.container)?.eResource?.()
  const where = isResource(p.container) ? 'oberste Ebene' : containerPath(p.container).map(displayName).join(' › ')
  return shownResources.value.length > 1 && inFile ? `${fileName(inFile)}: ${where}` : where
}
const placeField = (p: Placement) => (p.feature ? p.feature.getName() : 'Wurzel')

const shownPlacements = computed(() => {
  const q = placeQuery.value.trim().toLowerCase()
  const list = placing.value?.options ?? []
  return q ? list.filter(p => placeLabel(p).toLowerCase().includes(q)) : list
})

/* The tree: what lies outside the filters pales like the objects of other aspects */
const treeDimmed = computed(() => {
  const scoped = tabClasses.length > 0 && scopes.value.length > 0
  const files = filtered.value ? shownSet.value : null
  return (o: any) => !fullInTree(o) || (scoped && !inScopes(o)) || (!!files && !files.has(toRaw(o)?.eResource?.()))
})

/** The tree's resources the file filter leaves out */
const resourceDimmed = computed(() => {
  const files = filtered.value ? shownSet.value : null
  return (r: any) => !!files && !files.has(toRaw(r))
})

/** The object shown in full below the table: picked in the table or the tree */
const detail = shallowRef<any>(null)
const detailFilter = (o: any) => !!detail.value && toRaw(o) === detail.value

function showDetail(o: any): void {
  if (!o) return
  detail.value = toRaw(o)
  ctx?.selectObject?.(detail.value)
}

if (aspect.flows) {
  // A click on an element of the flows - or a selection in the tree - shows it in full below
  watch(() => ctx?.selectedObject?.value, o => { if (o) detail.value = toRaw(o) }, { immediate: true })
}

if (tabClasses.length) {
  // A selection - in the tree, or a jump from another view - shows below, on the tab of its class
  watch(() => ctx?.selectedObject?.value, o => {
    if (!o) return
    detail.value = toRaw(o)
    const i = tabClasses.findIndex(r => isOfClass(o, [r]))
    if (i >= 0 && i !== activeTab.value) openTab(i)
  }, { immediate: true })
}

function treeItemTestId(object: any): string {
  return `${aspect.testId}.Tree.TreeItem@${objectSlug(object)}`
}
</script>

<template>
  <div v-if="TabLayout && ctx" class="cwm-aspect" :data-testid="aspect.testId">
    <component
      :is="TabLayout"
      :view-id="aspect.editorId"
      left-title="Ressourcen"
      left-icon="pi pi-sitemap"
      left-dock="primary-bottom"
    >
      <template #left>
        <div class="tree" :data-testid="`${aspect.testId}.Tree`">
          <component :is="InstanceTree" v-if="InstanceTree" :context="ctx" :node-test-id="treeItemTestId" :current-object="tabClasses.length ? detail : topObject" type-as-tag :hide-type-tag="inTree" :node-dimmed="treeDimmed" :resource-dimmed="resourceDimmed" :preferred-class="preferredClass" group-by-feature :placement-rule="privilegePlacement" />
        </div>
      </template>
      <template #center>
       <div class="center-col">
        <!-- the files of the workspace the view shows: none chosen, all -->
        <ResourceFilterBar v-if="workspace" :resources="resources" :paths="filterPaths" :test-id="`${aspect.testId}.Resources`" @change="paths => setResourceFilter(tabId, paths)" />
        <div class="center-body">
        <div v-if="tabClasses.length" class="class-tabs">
          <nav class="tab-bar" role="tablist" :data-testid="`${aspect.testId}.ClassTabs`">
            <button
              v-for="(c, i) in tabClasses"
              :key="i"
              type="button"
              role="tab"
              :aria-selected="i === activeTab"
              :class="{ active: i === activeTab, empty: !tabCounts[i] }"
              :data-testid="`${aspect.testId}.ClassTabs.Tab@${refName(c)}`"
              @click="chooseTab(i)"
            >{{ refName(c) }}<span class="n">{{ tabCounts[i] }}</span></button>
          </nav>
          <div v-if="scopes.length" class="scope-bar" :data-testid="`${aspect.testId}.Scopes`">
            <i class="pi pi-filter-fill"></i>
            <span v-for="(s, n) in scopes" :key="n" class="scope-chip">
              {{ scopeLabel(s) }}
              <button type="button" title="Filter aufheben" @click="toggleScope(s)">×</button>
            </span>
            <button type="button" class="clear" :data-testid="`${aspect.testId}.Scopes.Clear`" @click="clearScopes">alle Filter aufheben</button>
          </div>
          <div v-if="notice" class="notice" role="status" :data-testid="`${aspect.testId}.Notice`">
            <i class="pi pi-info-circle"></i> {{ notice }}
            <button type="button" title="Schließen" @click="notice = null">×</button>
          </div>
          <div ref="splitEl" class="split column">
            <div class="pane main" :data-testid="`${aspect.testId}.ClassTable`">
              <template v-for="i in openedTabs" :key="i">
                <GlossaryView
                  v-show="i === activeTab"
                  :objects="tabObjects[i]!"
                  scopeable
                  :scopes="scopes"
                  :add-label="`${refName(tabClasses[i]!)} hinzufügen`"
                  @scope="toggleScope"
                  @add="addTo(i)"
                  :classes="contextView?.modelClasses ?? []"
                  :selected="detail"
                  :version="version"
                  orientation="column"
                  :preset="[tabClasses[i]!]"
                  embedded
                  @jump="showDetail"
                  @pick="showDetail"
                  @edit="edit"
                />
              </template>
            </div>
            <div class="divider" @pointerdown="split.startDrag($event, splitEl)"></div>
            <div class="pane side detail" :style="{ flexBasis: `${split.share.value}%` }" :data-testid="`${aspect.testId}.Detail`">
              <div v-if="!detail" class="hint">Eine Zeile der Tabelle wählen — hier steht dann das Element im Ganzen.</div>
              <CwmContextView
                v-if="resource"
                v-show="detail"
                ref="contextView"
                :context="ctx"
                :root="detail ?? resource"
                :row-filter="detailFilter"
                :start-outline="false"
                single
              />
            </div>
          </div>
          <Teleport to="body">
            <div v-if="placing" class="place-backdrop" @click.self="placing = null" @keydown.escape="placing = null">
              <div class="place-dialog" role="dialog" aria-label="Ablageort wählen" :data-testid="`${aspect.testId}.Place`">
                <header>
                  <strong>Wohin mit dem neuen {{ placing.eClass.getName() }}?</strong>
                  <button type="button" title="Abbrechen" @click="placing = null">×</button>
                </header>
                <p class="place-hint">{{ placing.options.length }} Orte passen{{ scopes.length ? ' zu den Filtern' : '' }}.</p>
                <input v-model="placeQuery" class="place-search" placeholder="Suchen …" aria-label="Ort suchen" autofocus />
                <ul>
                  <li v-for="(p, n) in shownPlacements" :key="n">
                    <button type="button" :data-testid="`${aspect.testId}.Place.Option@${n}`" @click="place(placing.eClass, p)">
                      <span class="place-path">{{ placeLabel(p) }}</span>
                      <span class="place-field">{{ placeField(p) }}</span>
                    </button>
                  </li>
                </ul>
              </div>
            </div>
          </Teleport>
        </div>
        <div v-else-if="aspect.boards" class="per-file">
          <section v-for="r in shownResources" :key="pathOf(r)" class="file-part">
            <header v-if="shownResources.length > 1" class="file-head"><i class="pi pi-file"></i> {{ fileName(r) }}</header>
            <MappingBoards :context="ctx" :resource="r" :test-id="`${aspect.testId}.Boards`" />
          </section>
        </div>
        <div v-else-if="aspect.flows" ref="splitEl" class="split column">
          <div class="pane main" :data-testid="`${aspect.testId}.Main`">
            <div class="per-file">
              <section v-for="r in shownResources" :key="pathOf(r)" class="file-part">
                <header v-if="shownResources.length > 1" class="file-head"><i class="pi pi-file"></i> {{ fileName(r) }}</header>
                <TransformationFlows :context="ctx" :resource="r" :test-id="`${aspect.testId}.Flows`" @top-object="topObject = $event" />
              </section>
            </div>
          </div>
          <div class="divider" @pointerdown="split.startDrag($event, splitEl)"></div>
          <div class="pane side detail" :style="{ flexBasis: `${split.share.value}%` }" :data-testid="`${aspect.testId}.Detail`">
            <div v-if="!detail" class="hint">Ein Element der Ansicht wählen — hier steht dann das Element im Ganzen.</div>
            <CwmContextView
              v-if="resource"
              v-show="detail"
              :context="ctx"
              :root="detail ?? resource"
              :row-filter="detailFilter"
              :start-outline="false"
            />
          </div>
        </div>
        <div v-else ref="splitEl" class="split" :class="split.orientation.value">
          <div class="pane main" :data-testid="`${aspect.testId}.Main`">
            <div class="per-file">
              <section v-for="(r, ri) in shownResources" :key="pathOf(r)" class="file-part">
                <header v-if="shownResources.length > 1" class="file-head"><i class="pi pi-file"></i> {{ fileName(r) }}</header>
                <CwmContextView :ref="(el: any) => { if (ri === 0) contextView = el }" :context="ctx" :root="r" :row-filter="inView" :elsewhere="openElsewhere" @top-object="topObject = $event" />
              </section>
            </div>
          </div>
          <template v-if="overviewOpen">
            <div class="divider" @pointerdown="split.startDrag($event, splitEl)"></div>
            <div class="pane side" :style="{ flexBasis: `${split.share.value}%` }" :data-testid="`${aspect.testId}.Overview`">
              <GlossaryView
                :objects="contextView?.objects ?? []"
                :classes="contextView?.modelClasses ?? []"
                :selected="ctx.selectedObject?.value ?? null"
                :version="version"
                :orientation="split.orientation.value"
                :preset="aspect.overview"
                draggable-rows
                @jump="jumpTo"
                @close="overviewOpen = false"
                @orientation="split.orientation.value = $event"
                @edit="edit"
              />
            </div>
          </template>
        </div>
        </div>
       </div>
      </template>
    </component>
  </div>
  <div v-else class="missing">CWM-{{ aspect.title }} nicht verfügbar — Instanzbaum oder Layout fehlen.</div>
</template>

<style scoped>
.cwm-aspect,
.tree {
  height: 100%;
}

/* The resource filter above, the view below */
.center-col {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.center-body {
  flex: 1 1 auto;
  min-height: 0;
}

.center-body > * {
  height: 100%;
}


/* One part per file shown, stacked */
.per-file {
  height: 100%;
  overflow: auto;
  display: flex;
  flex-direction: column;
}

.file-part {
  flex: 1 0 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.file-part > :last-child {
  flex: 1 1 auto;
  min-height: 0;
}

.file-head {
  padding: 0.3rem 0.6rem;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--text-color-secondary);
  border-bottom: 1px solid var(--surface-border);
  background: var(--surface-ground);
}

.split {
  height: 100%;
  display: flex;
  min-width: 0;
  min-height: 0;
}

.split.column {
  flex-direction: column;
}

.pane {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.pane > * {
  flex: 1 1 auto;
  min-height: 0;
}

.main {
  flex: 1 1 0;
}

.side {
  flex: 0 0 auto;
}

.divider {
  flex: 0 0 5px;
  background: var(--surface-border);
  cursor: col-resize;
}

.split.column .divider {
  cursor: row-resize;
}

.divider:hover {
  background: color-mix(in srgb, var(--primary-color) 55%, transparent);
}

.class-tabs {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.class-tabs > .split {
  flex: 1 1 auto;
  height: auto;
}

.tab-bar {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 0.15rem;
  padding: 0.3rem 0.5rem 0;
  border-bottom: 1px solid var(--surface-border);
}

.tab-bar button {
  font: inherit;
  font-size: 0.8rem;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.3rem 0.7rem;
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: 4px 4px 0 0;
  background: none;
  color: var(--text-color-secondary);
  cursor: pointer;
  margin-bottom: -1px;
}

.tab-bar button:hover {
  color: var(--text-color);
}

.tab-bar button.active {
  color: var(--text-color);
  background: var(--surface-card, var(--surface-ground));
  border-color: var(--surface-border);
}

.tab-bar button.empty:not(.active) {
  opacity: 0.55;
}

.tab-bar .n {
  font-size: 0.7rem;
  padding: 0 0.35rem;
  border-radius: 999px;
  background: color-mix(in srgb, var(--primary-color) 15%, transparent);
}

.scope-bar {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
  padding: 0.3rem 0.6rem;
  font-size: 0.78rem;
  border-bottom: 1px solid var(--surface-border);
  background: color-mix(in srgb, var(--primary-color) 6%, transparent);
}

.scope-bar > i {
  color: var(--primary-color);
  font-size: 0.7rem;
}

.scope-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  padding: 0.05rem 0.2rem 0.05rem 0.5rem;
  border-radius: 999px;
  background: color-mix(in srgb, var(--primary-color) 18%, transparent);
}

.scope-chip button,
.scope-bar .clear {
  font: inherit;
  border: none;
  background: none;
  cursor: pointer;
  color: var(--text-color-secondary);
  padding: 0 0.25rem;
}

.scope-chip button:hover,
.scope-bar .clear:hover {
  color: var(--primary-color);
}

.scope-bar .clear {
  margin-left: auto;
}

.notice {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.6rem;
  font-size: 0.78rem;
  border-bottom: 1px solid var(--surface-border);
  color: var(--text-color);
  background: color-mix(in srgb, var(--yellow-500, #e0a800) 14%, transparent);
}

.notice button {
  margin-left: auto;
  border: none;
  background: none;
  cursor: pointer;
  color: var(--text-color-secondary);
}

.place-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1100;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 12vh;
  background: rgb(0 0 0 / 0.3);
}

.place-dialog {
  width: min(36rem, calc(100vw - 2rem));
  max-height: 70vh;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding: 0.75rem;
  border-radius: 6px;
  border: 1px solid var(--surface-border);
  background: var(--surface-overlay, var(--surface-card));
  color: var(--text-color);
  font-size: 0.82rem;
  box-shadow: 0 8px 30px rgb(0 0 0 / 0.3);
}

.place-dialog header {
  display: flex;
  align-items: center;
}

.place-dialog header button {
  margin-left: auto;
  border: none;
  background: none;
  cursor: pointer;
  font-size: 1rem;
  color: var(--text-color-secondary);
}

.place-hint {
  margin: 0;
  color: var(--text-color-secondary);
}

.place-search {
  font: inherit;
  padding: 0.3rem 0.5rem;
  border: 1px solid var(--surface-border);
  border-radius: 4px;
  background: var(--surface-ground);
  color: var(--text-color);
}

.place-dialog ul {
  list-style: none;
  margin: 0;
  padding: 0;
  overflow: auto;
}

.place-dialog li button {
  font: inherit;
  width: 100%;
  display: flex;
  gap: 0.75rem;
  align-items: baseline;
  text-align: left;
  padding: 0.35rem 0.5rem;
  border: none;
  border-radius: 4px;
  background: none;
  color: var(--text-color);
  cursor: pointer;
}

.place-dialog li button:hover {
  background: color-mix(in srgb, var(--primary-color) 12%, transparent);
}

.place-field {
  margin-left: auto;
  font-size: 0.72rem;
  color: var(--text-color-secondary);
}

.detail .hint {
  padding: 1rem;
  color: var(--text-color-secondary);
}

.missing {
  padding: 1rem;
  color: var(--text-color-secondary);
}
</style>
