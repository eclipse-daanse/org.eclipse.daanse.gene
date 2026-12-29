<script setup lang="ts">
/**
 * The CWM modeling editor as a tab: the instance tree on the left, the
 * drawing area with its palette in the middle, the generic properties
 * panel on the right - every attribute and reference of the selected
 * element, nothing hidden, all editable.
 *
 * The document is the instance document the loader made for this tab, so
 * saving, validation and the model browser work as in the other editors.
 *
 * In a CWM workspace the editor spans all its files (`workspace`), the
 * drawing area one of them at a time: the resource filter above picks it,
 * the others stand paler in the tree; picking an object of another file in
 * the tree moves the filter there.
 */
import { privilegePlacement } from '../composables/privileges'
import { computed, inject, onBeforeUnmount, provide, ref, toRaw, watch } from 'tsm:vue'
import ModelingCanvas from './ModelingCanvas.vue'
import { setCreatedHook } from '../composables/creation'
import { backendDefaults } from '../composables/fieldDefaults'
import { applyBackendDefaults } from '../composables/rowContent'
import { registerModelingTools } from './modelingToolbar'
import ResourceFilterBar from '../components/ResourceFilterBar.vue'
import { CWM_RESOURCE_FILTER, pathOf, useWorkspaceResources } from '../composables/resourceFilter'

const props = defineProps<{
  tabId: string
  /** The editor over all files of the workspace, drawing one at a time */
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
const PropertiesPanel = tsm?.getService('ui.properties-panel.components')?.PropertiesPanel ?? null

// New objects get their xmi:id by the instance tree's rules and the backend defaults of the field rules
setCreatedHook(o => {
  trees?.assignXmiId?.(o)
  applyBackendDefaults(o, backendDefaults(o))
})

/* The files: the tab's one, or - over the workspace - the one the filter names (else the first) */
const ws = useWorkspaceResources(tabDocument, props.tabId, !!props.workspace)
provide(CWM_RESOURCE_FILTER, ws.filterPaths)
const resource = computed<any>(() => (props.workspace ? ws.shown.value[0] ?? ws.resources.value[0] ?? null : ws.shown.value[0] ?? null))
/** In the tree, the files besides the one drawn pale */
const resourceDimmed = (r: any): boolean => !!props.workspace && !!resource.value && toRaw(r) !== resource.value
const objectDimmed = (o: any): boolean => resourceDimmed(toRaw(o)?.eResource?.())

// Over the workspace: a pick in another file draws that file
if (props.workspace) {
  watch(() => ctx?.selectedObject?.value, o => {
    const res = toRaw(o)?.eResource?.()
    if (res && res !== resource.value) ws.setFilter([pathOf(res)])
  })
}

const canvas = ref<{ fit: () => void; relayout: () => void } | null>(null)

onBeforeUnmount(registerModelingTools(props.tabId, {
  relayout: () => canvas.value?.relayout(),
  fit: () => canvas.value?.fit()
}))
</script>

<template>
  <div v-if="TabLayout && ctx" class="cwm-modeling-tab" data-testid="cwm.ModelingEditor">
    <component
      :is="TabLayout"
      view-id="cwm-modeling"
      left-title="Ressourcen"
      left-icon="pi pi-sitemap"
      left-dock="primary-bottom"
      right-title="Eigenschaften"
      right-icon="pi pi-list"
      right-dock="secondary"
      :default-right="360"
    >
      <template #left>
        <div class="tree" data-testid="cwm.ModelingEditor.Tree">
          <component
            :is="InstanceTree"
            v-if="InstanceTree"
            :context="ctx"
            :node-dimmed="workspace ? objectDimmed : undefined"
            :resource-dimmed="workspace ? resourceDimmed : undefined"
            group-by-feature
            :placement-rule="privilegePlacement"
          />
        </div>
      </template>
      <template #center>
        <div class="center-col">
          <ResourceFilterBar v-if="workspace" single :resources="ws.resources.value" :paths="resource ? [pathOf(resource)] : []" test-id="cwm.ModelingEditor.Resources" @change="ws.setFilter" />
          <ModelingCanvas :key="resource ? pathOf(resource) : ''" ref="canvas" :context="ctx" :resource="resource" />
        </div>
      </template>
      <template v-if="PropertiesPanel" #right>
        <div class="properties" data-testid="cwm.ModelingEditor.Properties">
          <component :is="PropertiesPanel" :context="ctx" />
        </div>
      </template>
    </component>
  </div>
  <div v-else class="missing">CWM-Modellierung nicht verfügbar — Instanzbaum oder Layout fehlen.</div>
</template>

<style scoped>
.cwm-modeling-tab,
.tree,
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

.center-col > :last-child {
  flex: 1 1 auto;
  min-height: 0;
}

.missing {
  padding: 1rem;
  color: var(--text-color-secondary);
}
</style>
