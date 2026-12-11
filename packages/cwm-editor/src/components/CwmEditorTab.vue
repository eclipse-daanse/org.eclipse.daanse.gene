<script setup lang="ts">
/**
 * One CWM file as a tab: its instance tree on the left, the context view in
 * the middle (one row per object below the context object), the models on
 * the right - the overall view of a CWM model. The tree marks the object on
 * top of the context view (PH-3).
 *
 * The document is the same kind the instance editor uses - loaded by the same
 * loader into the tab's own document - so saving, validation and the model
 * browser work unchanged. Beside either view - on demand - the glossary
 * (split side by side or one above the other).
 *
 * In a CWM workspace the overall view spans all its files (`workspace`):
 * without a resource filter it shows every file, one part each with the file
 * as context; filtered to one file, that file is the context and picking an
 * object of another file in the tree moves the filter there.
 */
import { privilegePlacement } from '../composables/privileges'
import { computed, inject, onBeforeUnmount, provide, ref, shallowRef, toRaw, watch } from 'tsm:vue'
import CwmContextView from './CwmContextView.vue'
import ResourceFilterBar from './ResourceFilterBar.vue'
import { CWM_RESOURCE_FILTER, resourceFilter, setResourceFilter } from '../composables/resourceFilter'
import GlossaryView from './GlossaryView.vue'
import { objectSlug } from '../composables/documentation'
import { useSplitPane } from '../composables/splitPane'
import { CWM_TAB_STATE, createTabState } from '../composables/tabState'
import { registerTabTools } from '../composables/toolbar'

const props = defineProps<{
  tabId: string
  /** The overall view of all files of the workspace, one of them the context */
  workspace?: boolean
}>()

const tsm = inject<any>('tsm')
const trees = tsm?.getService('ui.instance-tree.composables')
const contexts = tsm?.getService('ui.instance-tree.context')

const tabDocument = trees?.instanzTabDokument?.(props.tabId)
const ctx = tabDocument && contexts?.createInstanceContext ? contexts.createInstanceContext(tabDocument.instance) : null
if (ctx && contexts?.EDITOR_CONTEXT_KEY) provide(contexts.EDITOR_CONTEXT_KEY, ctx)

const TabLayout = tsm?.getService('ui.layout.components')?.EditorTabLayout ?? null
const InstanceTree = tsm?.getService('ui.instance-tree.components')?.InstanceTree ?? null
const ModelBrowser = tsm?.getService('ui.model-browser.components')?.ModelBrowser ?? null

/** The object on top of the context view; the tree marks it (PH-3) */
const topObject = shallowRef<any>(null)

const tabState = createTabState()
provide(CWM_TAB_STATE, tabState)

const contextView = ref<{
  setContext: (object: any) => void
  openFieldRules: () => void
  collapseAll: () => void
  expandAll: () => void
  toggleOutline: () => void
  outlineOn: () => boolean
  objects: any[]
  modelClasses: any[]
} | null>(null)

const activeView = contextView

/* ── the resource filter (workspace): which file is the context ── */

const resources = shallowRef<any[]>([])
watch(() => tabDocument?.resources?.value, list => { resources.value = [...(list ?? [])].map(r => toRaw(r)) }, { immediate: true })
const pathOf = (r: any): string => String(toRaw(r)?.getURI?.()?.toString?.() ?? '')
const fileName = (r: any): string => pathOf(r).split('/').pop() || pathOf(r)
const filterPaths = computed<string[]>(() => (props.workspace ? resourceFilter(props.tabId) : []))
/** The files shown: those the filter names, none named - all */
const shown = computed<any[]>(() => {
  const paths = filterPaths.value
  return paths.length ? resources.value.filter(r => paths.includes(pathOf(r))) : resources.value
})
const shownSet = computed(() => new Set(shown.value))
/** One view with a free context - outside a workspace always, in it when one file is shown */
const single = computed(() => !props.workspace || shown.value.length === 1)
/** In the workspace, the one file shown as context */
const current = computed<any>(() => (props.workspace && shown.value.length === 1 ? shown.value[0] : null))
provide(CWM_RESOURCE_FILTER, filterPaths)

/* The tree: in the workspace, the resources the filter leaves out pale, their objects too */
const resourceDimmed = (r: any): boolean => !!props.workspace && filterPaths.value.length > 0 && !shownSet.value.has(toRaw(r))
const objectDimmed = (o: any): boolean => resourceDimmed(toRaw(o)?.eResource?.())

/** Set when the filter follows a selection - the context then is the selection's, not the file's */
let followingSelection = false
/** An object to become the context once the view of its file is there */
let pendingContext: any = null
if (props.workspace) {
  watch([current, contextView], ([res, view]) => {
    if (!res || !view) return
    if (pendingContext) { view.setContext(pendingContext); pendingContext = null; followingSelection = false; return }
    if (followingSelection) { followingSelection = false; return }
    view.setContext(res)
  }, { immediate: true })
  // Filtered to one file, a pick in another moves the filter there; showing all, every file has its part
  watch(() => ctx?.selectedObject?.value, o => {
    const res = toRaw(o)?.eResource?.()
    if (!res || !current.value || res === current.value) return
    followingSelection = true
    setResourceFilter(props.tabId, [pathOf(res)])
  })
}

/** Makes an object the context; in the workspace the filter moves to its file first */
function showAsContext(object: any): void {
  const res = toRaw(object)?.eResource?.()
  if (props.workspace && res && res !== current.value) {
    pendingContext = object
    setResourceFilter(props.tabId, [pathOf(res)])
    return
  }
  activeView.value?.setContext(object)
}

/* ── glossary beside the view ────────────────────────────────────── */

const GLOSSARY_OPEN_KEY = 'cwm.editor.glossary.open'
const glossaryOpen = ref((() => {
  try { return localStorage.getItem(GLOSSARY_OPEN_KEY) === 'on' } catch { return false }
})())
watch(glossaryOpen, on => { try { localStorage.setItem(GLOSSARY_OPEN_KEY, on ? 'on' : 'off') } catch { /* no storage */ } })
const glossary = useSplitPane('cwm.editor.glossary', { orientation: 'row', share: 40 })
const orientation = glossary.orientation
const share = glossary.share

const version = computed<number>(() => ctx?.version?.value ?? 0)

/* The toolbar's overview, field rules and mode act on this tab while it is in front */
onBeforeUnmount(registerTabTools(props.tabId, {
  openFieldRules: () => activeView.value?.openFieldRules(),
  collapseAll: () => contextView.value?.collapseAll(),
  expandAll: () => contextView.value?.expandAll(),
  toggleOutline: () => contextView.value?.toggleOutline(),
  outlineOn: () => !!contextView.value?.outlineOn(),
  toggleOverview: () => { glossaryOpen.value = !glossaryOpen.value },
  overviewOpen: () => glossaryOpen.value
}))

const splitEl = ref<HTMLElement | null>(null)

/** Dragging the divider sets the glossary's share */
function startDrag(event: PointerEvent): void {
  glossary.startDrag(event, splitEl.value)
}

/** A change made in the glossary: written like one in the context view */
function edit(write: () => void): void {
  write()
  ctx?.markDirty?.()
  ctx?.triggerUpdate?.()
}

/** A jump from the glossary works like a click in the tree: the row moves to the top */
function jumpTo(object: any): void {
  ctx?.selectObject?.(object)
}

/** The tree's context menu offers to show an object as context object */
function treeMenuExtras(object: any) {
  return [{
    label: 'Als Kontextobjekt setzen',
    icon: 'pi pi-sitemap',
    command: () => showAsContext(object)
  }]
}

/** Test id of a tree entry (PH-C1) */
function treeItemTestId(object: any): string {
  return `cwm.Editor.Tree.TreeItem@${objectSlug(object)}`
}
</script>

<template>
  <div v-if="TabLayout && ctx" class="cwm-editor" data-testid="cwm.Editor">
    <component
      :is="TabLayout"
      view-id="cwm"
      left-title="Ressourcen"
      left-icon="pi pi-sitemap"
      left-dock="primary-bottom"
      right-title="Modelle"
      right-icon="pi pi-box"
      right-dock="secondary"
    >
      <template #left>
        <div class="tree" data-testid="cwm.Editor.Tree" data-wire-kind="REGION">
          <component
            :is="InstanceTree"
            v-if="InstanceTree"
            :context="ctx"
            :node-test-id="treeItemTestId"
            :current-object="topObject"
            :context-menu-extras="treeMenuExtras"
            :node-dimmed="workspace ? objectDimmed : undefined"
            :resource-dimmed="workspace ? resourceDimmed : undefined"
            group-by-feature
            :placement-rule="privilegePlacement"
          />
        </div>
      </template>
      <template #center>
       <div class="center-col">
        <ResourceFilterBar v-if="workspace" :resources="resources" :paths="filterPaths" test-id="cwm.Editor.Resources" @change="paths => setResourceFilter(tabId, paths)" />
        <div ref="splitEl" class="split" :class="orientation">
          <div class="pane main">
            <CwmContextView v-if="single" ref="contextView" :context="ctx" @top-object="topObject = $event" />
            <div v-else class="per-file">
              <section v-for="(r, ri) in shown" :key="pathOf(r)" class="file-part">
                <header class="file-head"><i class="pi pi-file"></i> {{ fileName(r) }}</header>
                <CwmContextView :ref="(el: any) => { if (ri === 0) contextView = el }" :context="ctx" :root="r" @top-object="topObject = $event" />
              </section>
            </div>
          </div>
          <template v-if="glossaryOpen">
            <div class="divider" @pointerdown="startDrag"></div>
            <div class="pane side" :style="{ flexBasis: `${share}%` }">
              <GlossaryView
                :objects="activeView?.objects ?? []"
                :classes="activeView?.modelClasses ?? []"
                :selected="ctx.selectedObject?.value ?? null"
                :version="version"
                :orientation="orientation"
                @jump="jumpTo"
                @close="glossaryOpen = false"
                @orientation="orientation = $event"
                @edit="edit"
              />
            </div>
          </template>
        </div>
       </div>
      </template>
      <template v-if="ModelBrowser" #right>
        <component :is="ModelBrowser" :context="ctx" />
      </template>
    </component>
  </div>
  <div v-else class="missing">CWM-Editor nicht verfügbar — Instanzbaum oder Layout fehlen.</div>
</template>

<style scoped>
.center-col {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.center-col > .split {
  flex: 1 1 auto;
  min-height: 0;
}

.cwm-editor,
.tree {
  height: 100%;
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
  /* The panes fill their share in both directions, so their content scrolls inside */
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

/* Showing all files: one part per file, stacked */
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

.missing {
  padding: 1rem;
  color: var(--text-color-secondary);
}
</style>
