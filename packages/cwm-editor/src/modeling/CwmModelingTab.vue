<script setup lang="ts">
/**
 * The CWM modeling editor as a tab: the instance tree on the left, the
 * drawing area with its palette in the middle, the generic properties
 * panel on the right - every attribute and reference of the selected
 * element, nothing hidden, all editable.
 *
 * The document is the instance document the loader made for this tab, so
 * saving, validation and the model browser work as in the other editors.
 */
import { inject, onBeforeUnmount, provide, ref, shallowRef, watch } from 'tsm:vue'
import ModelingCanvas from './ModelingCanvas.vue'
import { setCreatedHook } from '../composables/creation'
import { backendDefaults } from '../composables/fieldDefaults'
import { applyBackendDefaults } from '../composables/rowContent'
import { registerModelingTools } from './modelingToolbar'

const props = defineProps<{ tabId: string }>()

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

/** The tab's resource: the first the document holds */
const resource = shallowRef<any>(null)
watch(() => tabDocument?.resources?.value, list => { resource.value = list?.[0] ?? null }, { immediate: true })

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
      left-title="Instanzen"
      left-icon="pi pi-sitemap"
      left-dock="primary-bottom"
      right-title="Eigenschaften"
      right-icon="pi pi-list"
      right-dock="secondary"
      :default-right="360"
    >
      <template #left>
        <div class="tree" data-testid="cwm.ModelingEditor.Tree">
          <component :is="InstanceTree" v-if="InstanceTree" :context="ctx" />
        </div>
      </template>
      <template #center>
        <ModelingCanvas ref="canvas" :context="ctx" :resource="resource" />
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

.missing {
  padding: 1rem;
  color: var(--text-color-secondary);
}
</style>
