<script setup lang="ts">
/**
 * WorkspaceSettingsDialog - Workspace-specific settings panel
 *
 * Master-Detail view with categories on the left and settings on the right.
 */

import { computed, ref, watch, inject } from 'tsm:vue'
import { Dropdown } from 'tsm:primevue'
import { DataTable } from 'tsm:primevue'
import { Column } from 'tsm:primevue'
import { InputNumber } from 'tsm:primevue'
import { Button } from 'tsm:primevue'
import { Dialog } from 'tsm:primevue'
import type { StorageStrategy } from 'ui-perspectives'
import type { EditorConfigService } from 'gene-app'
import type { ResolverKind } from 'gene-contracts'
import { knownResolverKinds } from '../resolverKinds'

const props = defineProps<{
  visible: boolean
  /** Preselect a settings tab when opening (e.g. 'icons') */
  initialSection?: string
  /** For the icon section: preselect a target class typeUri in the add-mapping form */
  initialTargetType?: string
}>()

const emit = defineEmits<{
  'close': []
}>()

const tsm = inject<any>('tsm')
const perspective = tsm?.getService('ui.perspectives')?.useSharedPerspective()

const workspaceSettings = computed(() => perspective?.state?.workspaceSettings)

// === Master-Detail Navigation ===
type SettingsCategory = 'icons' | 'views' | 'widgets' | 'actions' | 'events' | 'storage' | 'resolvers' | 'about'

const allCategories: { id: SettingsCategory; label: string; icon: string }[] = [
  { id: 'icons', label: 'Icon Mappings', icon: 'pi pi-palette' },
  { id: 'views', label: 'Views', icon: 'pi pi-eye' },
  // nur sichtbar, wenn das ui-uimodel-forms-Plugin aktiv ist (Service-Lookup)
  { id: 'widgets', label: 'Property Widgets', icon: 'pi pi-sliders-h' },
  { id: 'actions', label: 'Actions', icon: 'pi pi-play' },
  { id: 'events', label: 'Event Mappings', icon: 'pi pi-bolt' },
  { id: 'storage', label: 'Storage', icon: 'pi pi-database' },
  { id: 'resolvers', label: 'Package Resolvers', icon: 'pi pi-link' },
  { id: 'about', label: 'About', icon: 'pi pi-info-circle' }
]
const categories = computed(() =>
  allCategories.filter(c => c.id !== 'widgets' || OverlaySettingsPanel.value)
)

// ── About: Gene version + loaded plugin manifests ──────────────────────────
declare const __GENE_VERSION__: string
const geneVersion = typeof __GENE_VERSION__ !== 'undefined' ? __GENE_VERSION__ : 'dev'

const loadedManifests = computed(() => {
  const system: any = tsm?.getService?.('tsm.system')
  const manifests: any[] = system?.getManifests?.() || []
  return [...manifests].sort((a, b) => (a?.id || '').localeCompare(b?.id || ''))
})

const selectedCategory = ref<SettingsCategory>(
  (props.initialSection as SettingsCategory) || 'icons'
)

// === Deferred rendering ===
// Every category switch defers content rendering so the spinner paints first.
// The content render itself is what's slow (heavy computed evaluation).
const contentVisible = ref(false)

watch(selectedCategory, () => {
  contentVisible.value = false
  // Double rAF: frame 1 = Vue patches DOM (shows spinner), frame 2 = browser painted it
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      // setTimeout pushes the heavy render to a new task, after paint
      setTimeout(() => {
        contentVisible.value = true
      }, 0)
    })
  })
}, { immediate: true })

// === Services ===
// editorConfig is a stable singleton – get once, use its reactive refs directly
const editorConfig = tsm?.getService<EditorConfigService>('gene.editor.config')
const iconRegistryService = computed(() => tsm?.getService('ui.instance-tree.iconRegistry') || null)
const iconProviderRegistry = computed(() => tsm?.getService('gene.icons.registry') || null)
const getAllMappings = computed(() => iconRegistryService.value?.getAllMappings)
const MappingScope = computed(() => iconRegistryService.value?.MappingScope ?? { TYPE_ONLY: 'TYPE_ONLY', TYPE_AND_SUBTYPES: 'TYPE_AND_SUBTYPES' })
const IconLibrary = computed(() => iconRegistryService.value?.IconLibrary ?? { PRIME_ICONS: 'PRIME_ICONS', MATERIAL_SYMBOLS: 'MATERIAL_SYMBOLS', FONT_AWESOME: 'FONT_AWESOME', CUSTOM: 'CUSTOM' })

const ViewsEditorPanel = computed(() => tsm?.getService('ui.instance-tree.components')?.ViewsEditorPanel || null)
// Workspace-weite Widget-Overrides (ui-uimodel-forms, optionales Plugin)
const OverlaySettingsPanel = computed(() => tsm?.getService('ui.uimodel.forms')?.OverlaySettings || null)
const IconPickerComponent = computed(() => tsm?.getService('ui.instance-tree.components')?.IconPicker || null)

const actionComponents = computed(() => tsm?.getService('gene.action.components') || null)
const EventMappingEditor = computed(() => actionComponents.value?.EventMappingEditor || null)
const ActionEditor = computed(() => actionComponents.value?.ActionEditor || null)

// === Storage Strategy ===
const storageStrategies: { value: StorageStrategy; label: string; description: string; icon: string }[] = [
  {
    value: 'single-file',
    label: 'Single File',
    description: 'All entities are stored in one file',
    icon: 'pi pi-file'
  },
  {
    value: 'file-per-entity',
    label: 'File per Entity',
    description: 'Each entity is stored in a separate file',
    icon: 'pi pi-copy'
  }
]

function setStorageStrategy(strategy: StorageStrategy) {
  perspective?.updateWorkspaceSettings?.({ storageStrategy: strategy })
}

// === Icon Settings ===

const saving = ref(false)

// Property-Widgets-Panel: speichert seine Regeldatei selbst (defineExpose),
// wird vom globalen Save-Button mitgenommen.
const overlayPanelRef = ref<any>(null)

function getFileSystem(): any {
  return tsm?.getService('gene.filesystem')
}

async function handleSave() {
  saving.value = true
  try {
    // Property-Widgets pflegen eine EIGENE Datei im Workspace
    // (workspace-overrides.uimodel.xmi), nicht die EditorConfig — deshalb
    // vor dem .wsp-Save und unabhaengig von workspaceFileEntry.
    await overlayPanelRef.value?.save?.()

    if (!editorConfig?.workspaceFileEntry?.value) {
      console.warn('[WorkspaceSettings] No workspace file entry, cannot save editor config')
      return
    }
    const fileSystem = getFileSystem()
    console.log('[WorkspaceSettings] fileSystem:', !!fileSystem, 'writeTextFile:', !!fileSystem?.writeTextFile)
    if (fileSystem?.writeTextFile) {
      await editorConfig.saveToFileSystem(fileSystem.writeTextFile)
      console.log('[WorkspaceSettings] Saved successfully')
    }
  } catch (e) {
    console.error('[WorkspaceSettings] Failed to save:', e)
  } finally {
    saving.value = false
  }
}

function getFeatureValue(obj: any, featureName: string): any {
  if (obj[featureName] !== undefined) return obj[featureName]
  if (typeof obj.eGet === 'function') {
    const eClass = obj.eClass()
    const feature = eClass?.getEStructuralFeature(featureName)
    if (feature) return obj.eGet(feature)
  }
  return undefined
}

const mappings = computed(() => {
  // Read model shallowRef directly – gets triggerRef'd on every mutation
  editorConfig?.editorConfig?.value
  if (editorConfig?.iconMappings?.value) {
    return editorConfig.iconMappings.value.map((m: any) => {
      const targetTypeUri = getFeatureValue(m, 'targetTypeUri') || ''
      const scope = getFeatureValue(m, 'scope')
      const priority = getFeatureValue(m, 'priority') || 0
      const iconObj = getFeatureValue(m, 'icon')

      let iconLibrary = IconLibrary.value.PRIME_ICONS
      let iconName = ''
      if (iconObj) {
        const libValue = getFeatureValue(iconObj, 'library')
        iconLibrary = mapFennecLibrary(libValue?.toString())
        iconName = getFeatureValue(iconObj, 'name') || ''
      }

      return {
        targetType: targetTypeUri,
        scope: scope || MappingScope.value.TYPE_ONLY,
        priority: priority,
        icon: { library: iconLibrary, name: iconName },
        _original: m
      }
    })
  }
  return getAllMappings.value?.() || []
})

function mapFennecLibrary(fennecLib: string | undefined): any {
  if (!fennecLib) return IconLibrary.value.PRIME_ICONS
  if (fennecLib === 'MATERIAL_SYMBOLS') return IconLibrary.value.MATERIAL_SYMBOLS
  if (fennecLib === 'FONT_AWESOME') return IconLibrary.value.FONT_AWESOME
  if (fennecLib === 'CUSTOM') return IconLibrary.value.CUSTOM
  return IconLibrary.value.PRIME_ICONS
}

function mapToFennecLibrary(lib: any): string {
  switch (lib) {
    case IconLibrary.value.MATERIAL_SYMBOLS: return 'MATERIAL_SYMBOLS'
    case IconLibrary.value.FONT_AWESOME: return 'FONT_AWESOME'
    case IconLibrary.value.CUSTOM: return 'CUSTOM'
    default: return 'CUSTOM'
  }
}

// Class selection uses the shared ClassPickerDialog (via TSM service) instead of
// a bespoke dropdown, so it matches the picker used across the app.
const ClassPickerDialog = computed(() => tsm?.getService('ui.model-browser.components')?.ClassPickerDialog || null)
const classPickerVisible = ref(false)

function handleClassSelect(selection: any) {
  const nsUri = selection?.packageNsURI || ''
  const className = selection?.className || ''
  newMapping.value.targetType = `${nsUri}#${className}`
  classPickerVisible.value = false
}

const newMapping = ref({
  targetType: props.initialTargetType || '',
  icon: '',
  iconCssClass: '',
  scope: 'TYPE_ONLY',
  priority: 20,
  library: 'PRIME_ICONS'
})

const iconPickerVisible = ref(false)
const iconPickerValue = ref<any>(null)

function openIconPicker() {
  iconPickerVisible.value = true
}

function handleIconSelect(selected: any) {
  newMapping.value.icon = selected.iconName
  newMapping.value.iconCssClass = selected.cssClass
  newMapping.value.library = selected.providerId === 'primeicons' ? 'PRIME_ICONS' : 'CUSTOM'
  iconPickerVisible.value = false
}

const scopeOptions = computed(() => [
  { label: 'Nur dieser Typ', value: MappingScope.value.TYPE_ONLY },
  { label: 'Typ und Subtypen', value: MappingScope.value.TYPE_AND_SUBTYPES }
])


function addMapping() {
  if (!newMapping.value.targetType || !newMapping.value.icon) return

  if (editorConfig) {
    // Use the full CSS class from picker if available, otherwise build it
    const iconName = newMapping.value.iconCssClass || (
      newMapping.value.library === IconLibrary.value.PRIME_ICONS
        ? `pi pi-${newMapping.value.icon}`
        : newMapping.value.icon
    )

    editorConfig.addIconMapping(
      newMapping.value.targetType,
      iconName,
      {
        scope: newMapping.value.scope,
        priority: newMapping.value.priority,
        library: mapToFennecLibrary(newMapping.value.library)
      }
    )
  }

  newMapping.value = {
    targetType: '',
    icon: '',
    iconCssClass: '',
    scope: 'TYPE_ONLY',
    priority: 20,
    library: 'PRIME_ICONS'
  }
}

function removeMapping(mapping: any) {
  if (editorConfig && mapping._original) {
    editorConfig.removeIconMapping(mapping._original)
  }
}


function formatScope(scope: any): string {
  return scope === MappingScope.value.TYPE_AND_SUBTYPES || scope === 'TYPE_AND_SUBTYPES'
    ? 'Typ + Sub'
    : 'Nur Typ'
}

function formatTargetType(targetType: string): string {
  if (!targetType) return ''
  const hashIndex = targetType.lastIndexOf('#')
  return hashIndex !== -1 ? targetType.substring(hashIndex + 1) : targetType
}

function getIconClass(mapping: any): string {
  const icon = mapping.icon
  const iconName = icon?.name || ''

  if (iconName.startsWith('pi ') || iconName.startsWith('fa-')) return iconName

  const lib = icon?.library?.toString() || ''
  switch (lib) {
    case 'PRIME_ICONS':
      return `pi pi-${iconName}`
    case 'MATERIAL_SYMBOLS':
      return `material-symbols-${icon?.variant || 'outlined'}`
    case 'FONT_AWESOME':
      return `fa-${icon?.variant || 'solid'} fa-${iconName}`
    case 'CUSTOM':
      return iconName.startsWith('pi pi-') ? iconName : iconName
    default:
      return iconName
  }
}

function getIconDataUrl(mapping: any): string | undefined {
  const cssClass = getIconClass(mapping)
  if (!cssClass || !cssClass.startsWith('custom-icon custom-icon--')) return undefined
  const id = cssClass.replace('custom-icon custom-icon--', '')
  const registry = iconProviderRegistry.value
  const provider = registry?.get?.('custom-icons') as any
  return provider?.getDataUrl?.(id)
}

const hasEditorConfig = computed(() => !!editorConfig?.initialized?.value)
// Access dirty ref directly — editorConfigService.dirty is a Vue Ref
const isDirty = computed(() => !!editorConfig?.dirty?.value)
const canSave = computed(() => !!editorConfig?.workspaceFileEntry?.value)

// === Package Resolvers ===

/*
 * The kinds on offer: the local registry, and what loaded plugins provide
 * (`gene.resolver.kinds`). Without the Atlas plugin there is no Atlas kind -
 * and a resolver of that kind in the workspace is not shown either.
 */
const resolverKinds = computed<ResolverKind[]>(() => knownResolverKinds())
const resolverKindOptions = computed(() => resolverKinds.value.map((k) => ({ label: k.label, value: k.kind })))

function kindOf(kind: unknown): ResolverKind | undefined {
  return resolverKinds.value.find((k) => k.kind === String(kind))
}

/** A contributed kind comes first, as the Atlas did before; otherwise the local registry */
function freshResolver(kind?: string) {
  const chosen = kindOf(kind) ?? resolverKinds.value.find((k) => k.kind !== 'LOCAL') ?? resolverKinds.value[0]!
  const values: Record<string, string> = {}
  for (const field of chosen.fields) values[field.name] = field.initial ?? ''
  return { name: '', kind: chosen.kind, values }
}

const newResolver = ref(freshResolver())
watch(() => newResolver.value.kind, (kind) => {
  if (Object.keys(newResolver.value.values).join() !== (kindOf(kind)?.fields ?? []).map((f) => f.name).join()) {
    newResolver.value = { ...freshResolver(kind), name: newResolver.value.name }
  }
})
// A kind arriving after the dialog was built (plugin loaded later) is offered first
watch(() => resolverKinds.value.length, () => {
  if (!newResolver.value.name && !Object.values(newResolver.value.values).some(Boolean)) newResolver.value = freshResolver()
})

const newResolverIncomplete = computed(() =>
  (kindOf(newResolver.value.kind)?.fields ?? []).some((f) => f.required && !newResolver.value.values[f.name])
)

const resolversList = computed(() => {
  const ec = editorConfig as any
  if (!ec) return []

  const chain = ec.packageResolverChain?.value
  if (!chain) return []

  const rawChain = chain.__v_raw || chain
  let resolvers = rawChain.resolvers
  if (resolvers === undefined && typeof rawChain.eGet === 'function') {
    const eClass = rawChain.eClass()
    const feature = eClass?.getEStructuralFeature('resolvers')
    if (feature) resolvers = rawChain.eGet(feature)
  }

  if (!resolvers) return []
  const arr = typeof resolvers.toArray === 'function' ? resolvers.toArray() : resolvers
  return Array.from(arr)
    .map((r: any, index: number) => {
      const kind = String(getFeatureValue(r, 'kind') || 'LOCAL')
      const known = kindOf(kind)
      const values: Record<string, string> = {}
      for (const field of known?.fields ?? []) values[field.name] = String(getFeatureValue(r, field.name) ?? '')
      return {
        index,
        name: getFeatureValue(r, 'name') || '',
        kind,
        known,
        enabled: getFeatureValue(r, 'enabled') ?? true,
        details: known?.describe?.(values) ?? '',
        _original: r
      }
    })
    // A kind no loaded plugin provides is not shown; it stays in the workspace
    .filter((r) => !!r.known)
})

const autoResolveReferences = computed(() => {
  const ec = editorConfig as any
  if (!ec) return true
  const chain = ec.packageResolverChain?.value
  if (!chain) return true
  const rawChain = chain.__v_raw || chain
  return getFeatureValue(rawChain, 'autoResolveReferences') ?? true
})

const maxResolutionDepth = computed(() => {
  const ec = editorConfig as any
  if (!ec) return -1
  const chain = ec.packageResolverChain?.value
  if (!chain) return -1
  const rawChain = chain.__v_raw || chain
  return getFeatureValue(rawChain, 'maxResolutionDepth') ?? -1
})

function addResolver() {
  const ec = editorConfig as any
  if (!ec?.addPackageResolver) return

  const kind = kindOf(newResolver.value.kind)
  if (!kind) return
  const values: Record<string, string | undefined> = {}
  for (const field of kind.fields) values[field.name] = newResolver.value.values[field.name] || field.initial || undefined
  ec.addPackageResolver({
    name: newResolver.value.name || kind.defaultName,
    kind: kind.kind,
    enabled: true,
    ...values
  })

  // Reset form
  newResolver.value = freshResolver(kind.kind)
}

function removeResolver(index: number) {
  const ec = editorConfig as any
  if (!ec?.removePackageResolver) return
  ec.removePackageResolver(index)
}

function toggleResolver(resolver: any) {
  const raw = resolver._original
  if (!raw) return
  const current = getFeatureValue(raw, 'enabled') ?? true
  if (typeof raw.eSet === 'function') {
    const eClass = raw.eClass()
    const feature = eClass?.getEStructuralFeature('enabled')
    if (feature) raw.eSet(feature, !current)
  } else {
    raw.enabled = !current
  }
  const ec = editorConfig as any
  if (ec?.markDirty) ec.markDirty()
}

function formatKind(kind: string): string {
  return kindOf(kind)?.label ?? kind
}
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="settings-overlay" @click.self="emit('close')">
      <div class="settings-dialog">
        <!-- Header -->
        <div class="settings-header">
          <span class="settings-title">Workspace Settings</span>
          <button class="close-btn" @click="emit('close')">
            <i class="pi pi-times"></i>
          </button>
        </div>

        <div class="settings-body">
          <!-- Master: Category List -->
          <div class="settings-master">
            <button
              v-for="cat in categories"
              :key="cat.id"
              :data-testid="`ui-layout.WorkspaceSettingsDialog.category-${cat.id}`"
              class="category-item"
              :class="{ active: selectedCategory === cat.id }"
              @click="selectedCategory = cat.id"
            >
              <i :class="cat.icon"></i>
              <span>{{ cat.label }}</span>
            </button>
          </div>

          <!-- Detail: Settings Content -->
          <div class="settings-detail">
            <!-- Loading indicator between category switches -->
            <div v-if="!contentVisible" class="category-loading">
              <div class="loading-spinner"></div>
            </div>

            <!-- Icon Mappings -->
            <div v-else-if="selectedCategory === 'icons'" class="detail-content">
              <h3 class="detail-title">Icon Mappings</h3>
              <p class="detail-description">Configure custom icons for EClasses in the instance tree.</p>

              <!-- Status messages -->
              <div v-if="!canSave && hasEditorConfig" class="status-message info">
                <i class="pi pi-info-circle"></i>
                <span>Open a workspace file (.wsp) to save changes.</span>
              </div>
              <div v-else-if="!hasEditorConfig" class="status-message warning">
                <i class="pi pi-exclamation-triangle"></i>
                <span>EditorConfig not available.</span>
              </div>

              <!-- Add new mapping -->
              <div class="add-mapping-form">
                <div class="form-row">
                  <div class="field">
                    <label>Class</label>
                    <Button
                      v-tid="'class-picker-btn'"
                      :label="newMapping.targetType ? formatTargetType(newMapping.targetType) : 'Select class...'"
                      icon="pi pi-sitemap"
                      severity="secondary"
                      outlined
                      size="small"
                      class="class-picker-trigger"
                      @click="classPickerVisible = true"
                    />
                  </div>
                  <div class="field field-icon">
                    <label>Icon</label>
                    <Button
                      v-tid="'icon-picker-btn'"
                      :label="newMapping.icon || 'Icon wählen...'"
                      :icon="newMapping.iconCssClass || (newMapping.icon ? `pi pi-${newMapping.icon}` : 'pi pi-th-large')"
                      severity="secondary"
                      outlined
                      size="small"
                      class="icon-picker-trigger"
                      @click="openIconPicker"
                    />
                  </div>
                </div>
                <div class="form-row">
                  <div class="field">
                    <label>Scope</label>
                    <Dropdown
                      v-model="newMapping.scope"
                      :options="scopeOptions"
                      optionLabel="label"
                      optionValue="value"
                    />
                  </div>
                  <div class="field field-prio">
                    <label>Priority</label>
                    <InputNumber v-model="newMapping.priority" :min="0" :max="100" />
                  </div>
                  <div class="field-action">
                    <Button
                      v-tid="'add-icon-mapping'"
                      icon="pi pi-plus"
                      label="Add"
                      @click="addMapping"
                      :disabled="!newMapping.targetType || !newMapping.icon"
                    />
                  </div>
                </div>
              </div>

              <!-- Existing mappings -->
              <div v-tid="'mappings-table'" class="mappings-table" v-if="mappings.length > 0">
                <DataTable :value="mappings" size="small" scrollable scrollHeight="250px">
                  <Column header="" style="width: 40px">
                    <template #body="{ data }">
                      <img v-if="getIconDataUrl(data)" :src="getIconDataUrl(data)" class="custom-icon-preview" alt="" />
                      <i v-else :class="getIconClass(data)" style="font-size: 1.1rem"></i>
                    </template>
                  </Column>
                  <Column header="Class">
                    <template #body="{ data }">
                      <span :title="data.targetType">{{ formatTargetType(data.targetType) }}</span>
                    </template>
                  </Column>
                  <Column header="Scope" style="width: 90px">
                    <template #body="{ data }">
                      {{ formatScope(data.scope) }}
                    </template>
                  </Column>
                  <Column field="priority" header="Prio" style="width: 50px"></Column>
                  <Column header="" style="width: 50px">
                    <template #body="{ data }">
                      <Button
                        v-if="data._original"
                        icon="pi pi-trash"
                        text
                        rounded
                        severity="danger"
                        size="small"
                        @click="removeMapping(data)"
                      />
                    </template>
                  </Column>
                </DataTable>
              </div>
              <div v-else class="empty-hint">
                No icon mappings configured yet.
              </div>

            </div>

            <!-- Views -->
            <div v-else-if="selectedCategory === 'views'" class="detail-content views-detail">
              <h3 class="detail-title">Views</h3>
              <p class="detail-description">Configure tree views to show/hide specific types in the instance tree.</p>
              <div v-if="ViewsEditorPanel" class="views-panel-container">
                <component :is="ViewsEditorPanel" :packages="[]" />
              </div>
            </div>

            <!-- Property Widgets (workspace-weite Widget-Overrides, ui-uimodel-forms) -->
            <div v-else-if="selectedCategory === 'widgets'" class="detail-content">
              <h3 class="detail-title">Property Widgets</h3>
              <p class="detail-description">Workspace-wide widget overrides for the generic property layout (e.g. render a feature as multiline editor).</p>
              <component
                v-if="OverlaySettingsPanel"
                :is="OverlaySettingsPanel"
                ref="overlayPanelRef"
                @dirty="editorConfig?.markDirty?.()"
              />
            </div>

            <!-- Actions -->
            <div v-else-if="selectedCategory === 'actions'" class="detail-content">
              <h3 class="detail-title">Actions</h3>
              <p class="detail-description">Configure actions that appear in context menus. Map handlers to object types.</p>
              <component
                v-if="ActionEditor"
                :is="ActionEditor"
                @dirty="editorConfig?.markDirty?.()"
              />
            </div>

            <!-- Event-Action Mappings -->
            <div v-else-if="selectedCategory === 'events'" class="detail-content">
              <h3 class="detail-title">Event-Action Mappings</h3>
              <p class="detail-description">Configure automated actions triggered by events (model changes, lifecycle, plugins).</p>
              <component
                v-if="EventMappingEditor"
                :is="EventMappingEditor"
                @dirty="editorConfig?.markDirty?.()"
              />
            </div>

            <!-- Storage Strategy -->
            <div v-else-if="selectedCategory === 'storage'" class="detail-content">
              <h3 class="detail-title">Storage Strategy</h3>
              <p class="detail-description">Choose how model data is stored in the workspace.</p>

              <div class="strategy-options">
                <button
                  v-for="strategy in storageStrategies"
                  :key="strategy.value"
                  class="strategy-btn"
                  :class="{ active: workspaceSettings.storageStrategy === strategy.value }"
                  @click="setStorageStrategy(strategy.value)"
                >
                  <i :class="strategy.icon"></i>
                  <div class="strategy-info">
                    <span class="strategy-label">{{ strategy.label }}</span>
                    <span class="strategy-desc">{{ strategy.description }}</span>
                  </div>
                </button>
              </div>
            </div>

            <!-- Package Resolvers -->
            <div v-else-if="selectedCategory === 'resolvers'" class="detail-content">
              <h3 class="detail-title">Package Resolvers</h3>
              <p class="detail-description">Configure where imported EPackages are resolved from. Resolvers are tried in order.</p>

              <!-- Status -->
              <div v-if="!hasEditorConfig" class="status-message warning">
                <i class="pi pi-exclamation-triangle"></i>
                <span>EditorConfig not available.</span>
              </div>

              <!-- Add new resolver form -->
              <div class="add-mapping-form">
                <div class="form-row">
                  <div class="field">
                    <label>Kind</label>
                    <Dropdown
                      v-model="newResolver.kind"
                      :options="resolverKindOptions"
                      optionLabel="label"
                      optionValue="value"
                    />
                  </div>
                  <div class="field">
                    <label>Name</label>
                    <input
                      v-model="newResolver.name"
                      class="resolver-input"
                      placeholder="e.g. Company Server"
                    />
                  </div>
                </div>
                <div
                  v-for="field in kindOf(newResolver.kind)?.fields ?? []"
                  :key="field.name"
                  class="form-row"
                >
                  <div class="field">
                    <label>{{ field.label }}</label>
                    <input
                      v-model="newResolver.values[field.name]"
                      class="resolver-input"
                      :type="field.type ?? 'text'"
                      :placeholder="field.placeholder"
                    />
                  </div>
                </div>
                <div class="form-row">
                  <div class="field-action">
                    <Button
                      icon="pi pi-plus"
                      label="Add Resolver"
                      @click="addResolver"
                      :disabled="newResolverIncomplete"
                    />
                  </div>
                </div>
              </div>

              <!-- Chain settings -->
              <div v-if="resolversList.length > 0" class="chain-settings">
                <div class="chain-info">
                  <span class="chain-label">Auto-Resolve:</span>
                  <span :class="autoResolveReferences ? 'badge-on' : 'badge-off'">
                    {{ autoResolveReferences ? 'On' : 'Off' }}
                  </span>
                  <span class="chain-label" style="margin-left: 16px;">Max Depth:</span>
                  <span class="chain-value">{{ maxResolutionDepth === -1 ? 'Unlimited' : maxResolutionDepth }}</span>
                </div>
              </div>

              <!-- Existing resolvers -->
              <div class="resolvers-list" v-if="resolversList.length > 0">
                <div
                  v-for="(resolver, idx) in resolversList"
                  :key="idx"
                  class="resolver-item"
                  :class="{ disabled: !resolver.enabled }"
                >
                  <div class="resolver-header">
                    <div class="resolver-left">
                      <span class="resolver-order">{{ idx + 1 }}</span>
                      <i :class="resolver.known?.icon ?? 'pi pi-folder'"></i>
                      <span class="resolver-name">{{ resolver.name || formatKind(resolver.kind) }}</span>
                      <span class="resolver-kind-badge">{{ formatKind(resolver.kind) }}</span>
                    </div>
                    <div class="resolver-actions">
                      <Button
                        :icon="resolver.enabled ? 'pi pi-eye' : 'pi pi-eye-slash'"
                        text
                        rounded
                        size="small"
                        :severity="resolver.enabled ? 'secondary' : 'warning'"
                        @click="toggleResolver(resolver)"
                        v-tooltip.top="resolver.enabled ? 'Disable' : 'Enable'"
                      />
                      <Button
                        icon="pi pi-trash"
                        text
                        rounded
                        severity="danger"
                        size="small"
                        @click="removeResolver(resolver.index)"
                      />
                    </div>
                  </div>
                  <div v-if="resolver.details" class="resolver-details">
                    <span class="resolver-url">{{ resolver.details }}</span>
                  </div>
                </div>
              </div>
              <div v-else class="empty-hint">
                No package resolvers configured. Local registry is always used as default.
              </div>
            </div>

            <!-- About -->
            <div v-else-if="selectedCategory === 'about'" class="detail-content">
              <h3 class="detail-title">About</h3>
              <p class="detail-description">GenE version and the manifests of the loaded plugins.</p>

              <div class="about-version">
                <i class="pi pi-box"></i>
                <span class="about-version-name">GenE</span>
                <span class="about-version-num">v{{ geneVersion }}</span>
              </div>

              <h4 class="about-plugins-title">Loaded plugins ({{ loadedManifests.length }})</h4>
              <div class="about-plugins">
                <DataTable :value="loadedManifests" size="small" scrollable scrollHeight="360px">
                  <Column header="ID">
                    <template #body="{ data }">
                      <span class="about-plugin-id">{{ data.id }}</span>
                    </template>
                  </Column>
                  <Column header="Name">
                    <template #body="{ data }">{{ data.name || '—' }}</template>
                  </Column>
                  <Column header="Version" style="width: 110px">
                    <template #body="{ data }">{{ data.version || '—' }}</template>
                  </Column>
                  <Column header="Dependencies">
                    <template #body="{ data }">
                      <span class="about-plugin-deps">{{ (data.dependencies && data.dependencies.length) ? data.dependencies.join(', ') : '—' }}</span>
                    </template>
                  </Column>
                </DataTable>
              </div>
            </div>
          </div>
        </div>

        <!-- Icon Picker Dialog (outside v-else-if chain) -->
        <Dialog
          v-model:visible="iconPickerVisible"
          header="Icon auswählen"
          :modal="true"
          :style="{ width: '520px' }"
        >
          <component
            v-if="IconPickerComponent"
            :is="IconPickerComponent"
            v-model="iconPickerValue"
            :add-custom-icon="(editorConfig as any)?.addCustomIcon"
            @select="handleIconSelect"
          />
        </Dialog>

        <!-- Class Picker Dialog (shared component via TSM service) -->
        <component
          v-if="ClassPickerDialog"
          :is="ClassPickerDialog"
          v-model:visible="classPickerVisible"
          header="Select Class"
          @select="handleClassSelect"
        />

        <!-- Footer with Save button -->
        <div class="settings-footer">
          <div class="footer-left">
            <span v-if="isDirty" class="dirty-indicator">
              <i class="pi pi-circle-fill"></i> Unsaved changes
            </span>
          </div>
          <div class="footer-right">
            <Button
              label="Cancel"
              text
              size="small"
              @click="emit('close')"
            />
            <Button
              :label="saving ? 'Saving...' : 'Save'"
              icon="pi pi-save"
              size="small"
              :disabled="saving || !isDirty"
              :loading="saving"
              @click="handleSave"
            />
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.settings-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.settings-dialog {
  background: var(--surface-card);
  border: 1px solid var(--surface-border);
  border-radius: 12px;
  width: 900px;
  max-width: 90vw;
  height: 650px;
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 20px 40px rgba(0, 0, 0, 0.3);
  overflow: hidden;
}

.settings-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 20px;
  border-bottom: 1px solid var(--surface-border);
  flex-shrink: 0;
}

.settings-title {
  font-size: 0.875rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.8px;
  color: var(--text-color);
}

.close-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  color: var(--text-color-secondary);
  cursor: pointer;
  border-radius: 6px;
  transition: all 0.15s ease;
}

.close-btn:hover {
  color: var(--text-color);
  background: var(--surface-hover);
}

/* Master-Detail Layout */
.settings-body {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.settings-master {
  width: 180px;
  flex-shrink: 0;
  border-right: 1px solid var(--surface-border);
  background: var(--surface-ground);
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.category-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: none;
  background: transparent;
  color: var(--text-color-secondary);
  cursor: pointer;
  border-radius: 8px;
  transition: all 0.15s ease;
  text-align: left;
  font-size: 0.875rem;
}

.category-item:hover {
  color: var(--text-color);
  background: var(--surface-hover);
}

.category-item.active {
  color: var(--primary-color);
  background: color-mix(in srgb, var(--primary-color) 12%, var(--surface-card));
  font-weight: 600;
}

.category-item i {
  font-size: 1rem;
  width: 20px;
  text-align: center;
}

.settings-detail {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
}

.detail-content {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.about-version {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--surface-ground, rgba(127, 127, 127, 0.08));
}

.about-version i {
  color: var(--primary-color, #6366f1);
  font-size: 1.1rem;
}

.about-version-name {
  font-weight: 700;
}

.about-version-num {
  margin-left: auto;
  font-family: monospace;
  color: var(--text-color-secondary);
}

.about-plugins-title {
  margin: 4px 0 0;
  font-size: 0.9rem;
  font-weight: 600;
}

.about-plugin-id {
  font-family: monospace;
  font-size: 0.8125rem;
  color: var(--primary-color, #6366f1);
}

.about-plugin-deps {
  font-family: monospace;
  font-size: 0.75rem;
  color: var(--text-color-secondary);
}

.detail-title {
  margin: 0;
  font-size: 1.1rem;
  font-weight: 600;
  color: var(--text-color);
}

.detail-description {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--text-color-secondary);
}

/* Status messages */
.status-message {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  border-radius: 6px;
  font-size: 0.8125rem;
}

.status-message.warning {
  background: color-mix(in srgb, var(--yellow-500) 15%, transparent);
  color: var(--yellow-600);
}

.status-message.info {
  background: color-mix(in srgb, var(--blue-500) 15%, transparent);
  color: var(--blue-600);
}

/* Add mapping form */
.add-mapping-form {
  padding: 12px;
  background: var(--surface-ground);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.form-row {
  display: flex;
  gap: 10px;
  align-items: flex-end;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-width: 0;
}

.field label {
  font-size: 0.7rem;
  color: var(--text-color-secondary);
  text-transform: uppercase;
  letter-spacing: 0.3px;
}

.field-icon {
  flex: 0.6;
}

.field.field-prio {
  flex: 0 0 100px;
  min-width: 100px;
}

.field.field-prio :deep(.p-inputnumber),
.field.field-prio :deep(.p-inputnumber-input) {
  width: 100%;
}

.field-action {
  flex: 0 0 auto;
  min-width: fit-content;
}

.field-action :deep(.p-button) {
  height: 2.375rem;
}

.class-option {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  gap: 8px;
}

.class-option .class-name {
  font-weight: 500;
}

.class-option .package-name {
  font-size: 0.7rem;
  color: var(--text-color-secondary);
}

.icon-option {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.icon-picker-trigger {
  width: 100%;
  justify-content: flex-start;
}

.custom-icon-preview {
  width: 1.1rem;
  height: 1.1rem;
  object-fit: contain;
}

:root.p-dark .custom-icon-preview,
.dark-theme .custom-icon-preview {
  filter: invert(0.85);
}

/* Mappings table */
.mappings-table {
  border: 1px solid var(--surface-border);
  border-radius: 6px;
  overflow: hidden;
}

:deep(.p-datatable) {
  font-size: 0.8125rem;
  background: var(--surface-card);
}

:deep(.p-datatable .p-datatable-thead > tr > th) {
  padding: 0.5rem;
  font-size: 0.75rem;
  background: #e8e8e8;
  color: var(--text-color);
  border-color: var(--surface-border);
}

:deep(.p-datatable .p-datatable-tbody > tr) {
  background: var(--surface-card);
  color: var(--text-color);
}

:deep(.p-datatable .p-datatable-tbody > tr:hover) {
  background: var(--surface-hover);
}

:deep(.p-datatable .p-datatable-tbody > tr > td) {
  padding: 0.4rem 0.5rem;
  border-color: var(--surface-border);
}

.empty-hint {
  font-size: 0.8125rem;
  color: var(--text-color-secondary);
  font-style: italic;
  padding: 12px 0;
}

/* Section divider within a category */
.section-divider {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 1.25rem 0 0.75rem;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--text-color-secondary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.section-divider::before,
.section-divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--surface-border);
}

/* File input */
.file-input {
  font-size: 0.8125rem;
  padding: 4px 0;
  color: var(--text-color);
  background: transparent;
  border: none;
  cursor: pointer;
}

/* Generic text input used in custom icon form */
.text-input {
  width: 100%;
  padding: 6px 8px;
  font-size: 0.8125rem;
  background: var(--surface-b, var(--surface-section));
  border: 1px solid var(--surface-border);
  border-radius: 4px;
  color: var(--text-color);
}
.text-input:focus {
  outline: none;
  border-color: var(--primary-color);
}

/* Required field marker */
.required {
  color: var(--red-500, #ef4444);
  margin-left: 2px;
}

/* Icon preview in upload form */
.field-icon-preview {
  display: flex;
  align-items: flex-end;
  padding-bottom: 2px;
}
.icon-preview-sm {
  width: 32px;
  height: 32px;
  object-fit: contain;
  border: 1px solid var(--surface-border);
  border-radius: 4px;
  padding: 2px;
  background: var(--surface-section);
}

/* Category loading */
.category-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
}

.loading-spinner {
  width: 28px;
  height: 28px;
  border: 2.5px solid var(--surface-border);
  border-top-color: var(--primary-color);
  border-radius: 50%;
  animation: settings-spin 0.7s linear infinite;
}

@keyframes settings-spin {
  to { transform: rotate(360deg); }
}

/* Empty state (for missing modules) */
.empty-state {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 1rem;
  color: var(--text-color-secondary);
  font-size: 0.8125rem;
}

/* Views panel container */
.views-detail {
  height: 100%;
}

.views-panel-container {
  flex: 1;
  min-height: 0;
  border: 1px solid var(--surface-border);
  border-radius: 8px;
  overflow: hidden;
}

/* Dialog Footer */
.settings-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 20px;
  border-top: 1px solid var(--surface-border);
  background: #e8e8e8;
  flex-shrink: 0;
}

.footer-left {
  display: flex;
  align-items: center;
}

.footer-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dirty-indicator {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.75rem;
  color: var(--orange-500);
}

.dirty-indicator i {
  font-size: 0.5rem;
}

/* Strategy options */
.strategy-options {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.strategy-btn {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 14px 16px;
  border: 1px solid var(--surface-border);
  background: var(--surface-ground);
  color: var(--text-color-secondary);
  cursor: pointer;
  border-radius: 8px;
  transition: all 0.15s ease;
  text-align: left;
}

.strategy-btn:hover {
  color: var(--text-color);
  background: var(--surface-hover);
}

.strategy-btn.active {
  color: var(--primary-color);
  border-color: var(--primary-color);
  background: color-mix(in srgb, var(--primary-color) 10%, var(--surface-ground));
}

.strategy-btn > i {
  font-size: 1.5rem;
  margin-top: 2px;
  flex-shrink: 0;
}

.strategy-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.strategy-label {
  font-size: 0.9375rem;
  font-weight: 600;
}

.strategy-desc {
  font-size: 0.8125rem;
  opacity: 0.8;
}

/* Resolver styles */
.resolver-input {
  width: 100%;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--surface-border);
  border-radius: 6px;
  background: var(--surface-card);
  color: var(--text-color);
  font-size: 0.8125rem;
  outline: none;
  transition: border-color 0.15s ease;
}

.resolver-input:focus {
  border-color: var(--primary-color);
}

.resolver-input::placeholder {
  color: var(--text-color-secondary);
  opacity: 0.6;
}

.chain-settings {
  padding: 8px 12px;
  background: var(--surface-ground);
  border-radius: 6px;
  font-size: 0.8125rem;
}

.chain-info {
  display: flex;
  align-items: center;
  gap: 6px;
}

.chain-label {
  color: var(--text-color-secondary);
  font-size: 0.75rem;
  text-transform: uppercase;
  letter-spacing: 0.3px;
}

.chain-value {
  color: var(--text-color);
  font-weight: 500;
}

.badge-on {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 10px;
  font-size: 0.7rem;
  font-weight: 600;
  background: color-mix(in srgb, var(--green-500) 20%, transparent);
  color: var(--green-600);
}

.badge-off {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 10px;
  font-size: 0.7rem;
  font-weight: 600;
  background: color-mix(in srgb, var(--red-500) 20%, transparent);
  color: var(--red-500);
}

.resolvers-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.resolver-item {
  border: 1px solid var(--surface-border);
  border-radius: 8px;
  padding: 10px 14px;
  background: var(--surface-card);
  transition: opacity 0.15s ease;
}

.resolver-item.disabled {
  opacity: 0.5;
}

.resolver-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.resolver-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.resolver-order {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--primary-color) 15%, transparent);
  color: var(--primary-color);
  font-size: 0.7rem;
  font-weight: 700;
  flex-shrink: 0;
}

.resolver-name {
  font-weight: 600;
  font-size: 0.875rem;
  color: var(--text-color);
}

.resolver-kind-badge {
  font-size: 0.65rem;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--surface-ground);
  color: var(--text-color-secondary);
  text-transform: uppercase;
  letter-spacing: 0.3px;
}

.resolver-actions {
  display: flex;
  gap: 2px;
}

.resolver-details {
  margin-top: 6px;
  padding-left: 30px;
  font-size: 0.75rem;
  color: var(--text-color-secondary);
  display: flex;
  align-items: center;
  gap: 4px;
}

.resolver-url {
  font-family: monospace;
}

.resolver-sep {
  opacity: 0.4;
}

.resolver-scope {
  font-weight: 500;
  color: var(--text-color);
}

.resolver-stage {
  font-style: italic;
}
</style>

<style>
/* Dark mode overrides (unscoped for Teleport) */
.dark-theme .settings-dialog .p-datatable .p-datatable-thead > tr > th {
  background: #535353 !important;
}

.dark-theme .settings-dialog .settings-footer {
  background: #323232 !important;
}
</style>
