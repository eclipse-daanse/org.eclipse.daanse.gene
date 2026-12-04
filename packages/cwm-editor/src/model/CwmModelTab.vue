<script setup lang="ts">
/**
 * The CWM model editor: the model tree as the main area, the properties of
 * the selected element on the right (every attribute and reference, nothing
 * hidden), and below the tree - on demand - the text of a description or
 * the class diagram of a package. The guide (context menu, "+" at a row)
 * leads through the modeling: model, descriptions, packages, classes.
 *
 * The document is the instance document the loader made for this tab, so
 * saving and validation work as in the other editors.
 *
 * In a CWM workspace the editor spans all its files (`workspace`): the tree
 * shows the files the resource filter names (none named: all), the others
 * paler; the guide works in the file of what it is used on.
 */
import { computed, inject, onBeforeUnmount, provide, ref, shallowRef, toRaw, watch } from 'tsm:vue'
import { ContextMenu } from 'tsm:primevue'
import ModelTree from './ModelTree.vue'
import PickObjectDialog from './PickObjectDialog.vue'
import CwmDiagram from '../components/CwmDiagram.vue'
import RowTextView from '../components/RowTextView.vue'
import RowFields from '../components/RowFields.vue'
import CreateChildDialog from '../components/CreateChildDialog.vue'
import FieldRulesHost from '../components/FieldRulesHost.vue'
import { provideCwmEditing } from '../composables/editingProvider'
import { className, isDescription } from '../composables/documentation'
import { displayName } from '../composables/contextView'
import { isDrawablePackage, isPackage, packageOf, topPackages } from '../modeling/coreTools'
import { guideFor, runStep, type GuideStep } from './guide'
import { registerModelTools } from './modelToolbar'
import ResourceFilterBar from '../components/ResourceFilterBar.vue'
import { CWM_RESOURCE_FILTER, useWorkspaceResources } from '../composables/resourceFilter'

const props = defineProps<{
  tabId: string
  /** The editor over all files of the workspace, filtered by resource */
  workspace?: boolean
}>()

const tsm = inject<any>('tsm')
const trees = tsm?.getService('ui.instance-tree.composables')
const contexts = tsm?.getService('ui.instance-tree.context')

const tabDocument = trees?.instanzTabDokument?.(props.tabId)
const ctx = tabDocument && contexts?.createInstanceContext ? contexts.createInstanceContext(tabDocument.instance) : null
if (ctx && contexts?.EDITOR_CONTEXT_KEY) provide(contexts.EDITOR_CONTEXT_KEY, ctx)

const TabLayout = tsm?.getService('ui.layout.components')?.EditorTabLayout ?? null
const PropertiesPanel = tsm?.getService('ui.properties-panel.components')?.PropertiesPanel ?? null

/* The files: the tab's one, or - over the workspace - those the filter shows */
const ws = useWorkspaceResources(tabDocument, props.tabId, !!props.workspace)
provide(CWM_RESOURCE_FILTER, ws.filterPaths)

const version = computed<number>(() => ctx?.version?.value ?? 0)
const selected = computed(() => toRaw(ctx?.selectedObject?.value ?? null))

/** The file worked in: the selection's, if shown, else the first shown */
const resource = computed<any>(() => {
  const own = selected.value?.eResource?.()
  return own && ws.shownSet.value.has(toRaw(own)) ? toRaw(own) : ws.shown.value[0] ?? null
})

/**
 * Selects like a click in the instance tree. The tree's node cache is a
 * computed nobody reads in this tab, so it is read here first - otherwise a
 * new element is not found and the selection stays where it was.
 */
function select(o: any): void {
  if (!o) return
  void tabDocument?.instance?.treeNodes?.value
  ctx?.selectObject?.(toRaw(o))
}

/* The editing context the tree, the text view and the dialogs share (CWM_EDITING) */
const fieldRulesHost = ref<{ open: (o?: any, attributeName?: string, from?: { path: string; name: string } | null) => void } | null>(null)
const { editing, modelClasses, ruleSource } = provideCwmEditing(ctx ?? {}, {
  contextObject: resource,
  setContext: () => {},
  select,
  openFieldRules: (o?: any, attributeName?: string) => fieldRulesHost.value?.open(o, attributeName, ruleSource(o))
})

/* ── the middle: a description's text, or the class diagram of the selection's package ─ */

type Panel = { kind: 'text'; object: any } | { kind: 'diagram'; object: any } | null
const panel = shallowRef<Panel>(null)

/** The package whose diagram stands for an object; a Model or Subsystem is not drawn itself - its first package stands for it */
function diagramPackageOf(o: any): any | null {
  if (!o) return null
  const pkg = isPackage(o) && !isDrawablePackage(o) ? topPackages(o)[0] ?? null : packageOf(o)
  return pkg ? toRaw(pkg) : null
}

// The middle follows the selection: a description shows its text, anything else the diagram of its package
watch(selected, o => {
  if (!o) return
  if (isDescription(o)) { panel.value = { kind: 'text', object: o }; return }
  const pkg = diagramPackageOf(o)
  if (pkg && !(panel.value?.kind === 'diagram' && panel.value.object === pkg)) panel.value = { kind: 'diagram', object: pkg }
  else if (!pkg && panel.value?.kind === 'text') panel.value = null
}, { immediate: true })

// Without a selection: the first package of the file
watch(resource, r => {
  if (panel.value || !r) return
  const pkg = topPackages(r)[0] ?? null
  if (pkg) panel.value = { kind: 'diagram', object: toRaw(pkg) }
}, { immediate: true })

function showDiagram(o?: any): void {
  const pkg = diagramPackageOf(o ?? selected.value)
  if (pkg) panel.value = { kind: 'diagram', object: pkg }
}

const panelTitle = computed(() => {
  const p = panel.value
  if (!p) return ''
  return p.kind === 'text' ? `Beschreibung: ${displayName(p.object)}` : `Klassendiagramm: ${displayName(p.object)}`
})

/* ── the guide: context menu, picker, "more" ─────────────────────── */

const tree = ref<{ startRename: (o: any) => void; expand: (o: any) => void } | null>(null)
const contextMenu = ref<any>(null)
const menuObject = shallowRef<any>(null)
const menuItems = ref<any[]>([])

function openMenu(o: any, event: MouseEvent): void {
  menuObject.value = toRaw(o)
  menuItems.value = guideFor(o).map((step: GuideStep) => step.kind === 'separator'
    ? { separator: true }
    : { label: step.label, icon: step.icon, command: () => { void runStep(step, menuObject.value, host) } })
  contextMenu.value?.show(event)
}

const picking = ref<{ title: string; candidates: any[]; resolve: (o: any | null) => void } | null>(null)
const creating = ref<any>(null)

const host = {
  change: (write: () => void) => editing.change(write),
  select: (o: any) => {
    // The tree takes a new element up with the next version; selecting it right away would miss it
    void Promise.resolve().then(() => setTimeout(() => { select(o); tree.value?.expand(o) }, 0))
  },
  pick: (title: string, candidates: any[]) => new Promise<any | null>(resolve => { picking.value = { title, candidates, resolve } }),
  openText: (d: any) => { panel.value = { kind: 'text', object: toRaw(d) }; select(d) },
  showDiagram: (o: any) => showDiagram(o),
  // After the menu has closed, so its closing does not blur the input away
  rename: (o: any) => { select(o); setTimeout(() => tree.value?.startRename(o), 120) },
  remove: (o: any) => {
    if (!window.confirm(`${className(o)} ${displayName(o)} löschen?`)) return
    editing.deleteObject(o)
  },
  more: (o: any) => { creating.value = toRaw(o) }
}

function pickDone(o: any | null): void {
  picking.value?.resolve(o)
  picking.value = null
}

onBeforeUnmount(registerModelTools(props.tabId, {
  showDiagram: () => showDiagram()
}))
</script>

<template>
  <div v-if="TabLayout && ctx" class="cwm-model-tab" data-testid="cwm.ModelEditor">
    <component
      :is="TabLayout"
      view-id="cwm-model"
      left-title="Modell"
      left-icon="pi pi-sitemap"
      left-dock="primary-bottom"
      right-title="Eigenschaften"
      right-icon="pi pi-list"
      right-dock="secondary"
      :default-right="380"
    >
      <template #left>
        <ModelTree ref="tree" :resource="workspace ? ws.resources.value : resource" :dimmed="workspace ? ws.resourceDimmed : undefined" :version="version" @menu="openMenu" />
      </template>
      <template #center>
       <div class="center-col">
        <ResourceFilterBar v-if="workspace" :resources="ws.resources.value" :paths="ws.filterPaths.value" test-id="cwm.ModelEditor.Resources" @change="ws.setFilter" />
        <div class="pane" data-testid="cwm.ModelEditor.Panel">
          <template v-if="panel">
            <div class="panel-head">
              <i :class="panel.kind === 'text' ? 'pi pi-align-left' : 'pi pi-sitemap'"></i>
              <span>{{ panelTitle }}</span>
            </div>
            <div class="panel-body">
              <template v-if="panel.kind === 'text'">
                <RowFields :object="panel.object" test-id="cwm.ModelEditor.Panel.Fields" :version="version" />
                <RowTextView :object="panel.object" test-id="cwm.ModelEditor.Panel.Text" :version="version" />
              </template>
              <CwmDiagram v-else :object="panel.object" :highlight="selected" fill @select="select" />
            </div>
          </template>
          <div v-else class="hint">
            <i class="pi pi-sitemap"></i>
            <p>Noch kein Paket. Im Modellbaum links über „+“ oder die rechte Maustaste ein Paket anlegen – hier erscheint dann sein Klassendiagramm.</p>
          </div>
        </div>
       </div>
      </template>
      <template v-if="PropertiesPanel" #right>
        <div class="properties" data-testid="cwm.ModelEditor.Properties">
          <component :is="PropertiesPanel" :context="ctx" />
        </div>
      </template>
    </component>

    <ContextMenu ref="contextMenu" :model="menuItems" data-testid="cwm.ModelEditor.Guide" />
    <PickObjectDialog v-if="picking" :title="picking.title" :candidates="picking.candidates" @pick="pickDone" @close="pickDone(null)" />
    <CreateChildDialog v-if="creating" :parent="creating" @close="creating = null" />
    <FieldRulesHost ref="fieldRulesHost" :classes="() => modelClasses" />
  </div>
  <div v-else class="missing">CWM-Modell nicht verfügbar — Instanzbaum oder Layout fehlen.</div>
</template>

<style scoped>
.cwm-model-tab,
.properties {
  height: 100%;
}

.properties {
  overflow: auto;
}

.center-col {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.center-col > .pane {
  flex: 1 1 auto;
  height: auto;
}

.pane {
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.panel-head {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.6rem;
  border-bottom: 1px solid var(--surface-border);
  background: var(--surface-ground);
  font-size: 0.8rem;
}

.panel-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 0.5rem 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.panel-body > :deep(.cwm-diagram) {
  flex: 1 1 auto;
  min-height: 12rem;
}

.hint {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 2rem;
  color: var(--text-color-secondary);
  text-align: center;
}

.hint i {
  font-size: 2rem;
}

.missing {
  padding: 1rem;
  color: var(--text-color-secondary);
}
</style>
