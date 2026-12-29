<script setup lang="ts">
/**
 * Gene Application Root Component
 *
 * Two-stage EMF Editor with perspective switching:
 * 1. File Explorer Perspective - browse local filesystem, open workspace.xmi files
 * 2. Model Editor Perspective - edit EMF instances with model browser and properties panel
 */

import { ref, inject, computed, onMounted, shallowRef, watch, watchEffect, type Component, type ComputedRef, markRaw, toRaw, defineComponent, h, provide, nextTick } from 'tsm:vue'
import type { TsmPluginSystem } from '@/tsm'
import type { Resource } from 'tsm:emfts'
import { Dialog, InputText, Dropdown, Button } from 'tsm:primevue'
import type { File, Repository } from 'storage-core'
import { getGlobalEditorConfig, parseEditorConfig } from '@/services/useEditorConfig'
import { constraintFilesBeside, loadConstraintFilesBeside } from './services/workspaceConstraints'
import { addableFiles, buildWorkspaceOverview, readFeature, type OverviewEntry, type WorkspaceOverview } from './services/workspaceOverview'
import { collectOpenEditors, restoreOpenEditors } from './services/openEditors'
import { addModels } from './services/addModels'
import WorkspaceEditor, { type AddableFile, type SectionKind } from './workspace/WorkspaceEditor.vue'
import { mayLeaveWorkspace, openDecision, unloadWorkspace, workspaceTabs, type LeaveChoice } from './services/workspaceSwitch'
import { createEditorLoading } from './services/editorLoading'
import { createMetamodelResolver, nsUrisDeclaredIn } from './services/metamodelResolver'
import { createProjectMetamodels } from './services/projectMetamodels'
import { ProblemsPanel, useSharedProblemsService } from 'ui-problems-panel'
import { SearchDialog, setViewsService } from 'ui-search'
import type { CommandRegistryImpl } from 'ui-actions'

const OCL_SOURCES = ['http://www.eclipse.org/fennec/m2x/ocl/1.0', 'http://www.eclipse.org/emf/2002/Ecore/OCL', 'http://www.eclipse.org/OCL/Pivot']
function isOclSource(s: string | null | undefined): boolean { return !!s && OCL_SOURCES.includes(s) }
import type { PerspectiveManager } from 'ui-perspectives'
import { registerWorkspaceActions } from './services/WorkspaceActionService'
import { createEditorFront, type EditorFrontService } from './layout/editorFront'
import { prepareMetamodelConverter } from './services/metamodelConverter'
import { registerUsedModels } from './services/usedModels'
import { instanceTemplates, metamodelSources, workspaceFileTags, workspacePanels, workspaceSections } from './services/contributions'
import { PROJECT_METAMODELS, RESOLVER_KINDS, type ContributionRegistry, type InstanceTemplate, type ResolverKind, type WorkspaceFileTag, type WorkspacePanelProps, type WorkspaceSectionAction, WORKSPACE_NEW_RESOURCE } from 'gene-contracts'
import type { WorkspaceActionService, FileEntryLike } from './services/WorkspaceActionService'

// EditorContext injection key (matches the one in editorContext.ts)
const EDITOR_CONTEXT_KEY = Symbol.for('gene:editorContext')

// Initialize OCL service
const problemsService = useSharedProblemsService()

// Get TSM instance from Vue injection
const tsm = inject<TsmPluginSystem>('tsm')!

// Layout component
const GeneLayout = shallowRef<Component | null>(null)

// Service refs
const layoutStateService = shallowRef<{ useLayoutState: () => any } | null>(null)
const perspectiveService = shallowRef<{
  usePerspective: () => any
  useSharedPerspective: () => any
  loadXMI?: (content: string, filePath: string) => Promise<any>
  saveToXMI?: (resource: any) => string
  useXMILoader?: () => any
} | null>(null)

// New registry-based perspective manager
const perspectiveManager = shallowRef<PerspectiveManager | null>(null)

// File explorer components
const fileExplorerComponents = shallowRef<{
  FileExplorer: Component
  WorkspacePreview: Component
} | null>(null)

// Model browser components
const modelBrowserComponents = shallowRef<{
  ModelBrowser: Component
} | null>(null)

// Instance tree components
const instanceTreeComponents = shallowRef<{
  InstanceTree: Component
} | null>(null)

// Properties panel components
const propertiesPanelComponents = shallowRef<{
  PropertiesPanel: Component
} | null>(null)

// Metamodeler components (MetamodelerEditor for editing EClass/EAttribute/EReference properties)
const metamodelerComponents = shallowRef<{
  MetamodelerEditor: Component
  MetamodelerTree: Component
  MetamodelerPerspective: Component
} | null>(null)


// Atlas Browser components (only AtlasUploadDialog needed for App-level overlay)
const atlasBrowserComponents = shallowRef<{
  AtlasUploadDialog?: Component
} | null>(null)

// Atlas Upload Dialog state
const showAtlasUploadDialog = ref(false)
const atlasUploadContent = ref('')
const atlasUploadFilename = ref('')
const atlasUploadKind = ref<'schema' | 'object'>('schema')

function openAtlasUploadDialog(
  content: string,
  filename: string,
  kind: 'schema' | 'object' = 'schema'
) {
  // Die Dialog-Komponente kommt aus dem Atlas-Browser-Plugin. Sie wird sonst
  // nur vom Service-Polling eingesammelt, das stoppt, sobald die Kern-Module
  // stehen — lädt atlas-browser danach, blieb der Dialog für immer leer und
  // „Publish to Atlas" wirkungslos. Deshalb hier nachziehen.
  if (!atlasBrowserComponents.value) {
    const abc = tsm.getService<any>('ui.atlas-browser.components')
    if (abc) atlasBrowserComponents.value = abc
  }
  if (!atlasBrowserComponents.value?.AtlasUploadDialog) {
    console.warn('[App] Atlas Browser plugin not loaded — cannot open upload dialog')
    return
  }
  atlasUploadContent.value = content
  atlasUploadFilename.value = filename
  atlasUploadKind.value = kind
  showAtlasUploadDialog.value = true
}

// Register as TSM service for cross-plugin access
tsm.registerService('gene.atlas.openUpload', openAtlasUploadDialog)

// Metamodelle per nsURI - die eine Kette (Registry, Workspace, beigetragene Quellen) fuer alle Plugins
const metamodelResolver = createMetamodelResolver({
  fileSystem: () => tsm.getService('gene.filesystem'),
  workspaceSourceId: () => currentWorkspaceEntry.value?.sourceId,
  modelBrowser: () => (modelBrowserComposables.value as any) ?? tsm.getService('ui.model-browser.composables'),
  sources: () => metamodelSources.items.value
})
tsm.registerService('gene.metamodel.resolver', metamodelResolver)

// Which metamodels belong to the open project - what editors offer to create instances of
const projectMetamodels = createProjectMetamodels({
  workspaceKind: () => {
    const path = currentWorkspaceEntry.value?.path
    return path ? (/\.cws$/i.test(path) ? 'cwm' : 'emf') : null
  },
  sources: () => metamodelSources.items.value,
  modelLocations: () => toArray(getGlobalEditorConfig()?.modelSources?.value)
    .filter((source) => readFeature(source, 'enabled') !== false)
    .map((source) => String(readFeature(source, 'location') ?? ''))
    .filter(Boolean),
  workspacePath: () => currentWorkspaceEntry.value?.path ?? null,
  registryPackages: () => ((modelBrowserComposables.value as any) ?? tsm.getService<any>('ui.model-browser.composables'))
    ?.useSharedModelRegistry?.()?.allPackages?.value ?? [],
  resolve: (nsURIs) => metamodelResolver.resolve(nsURIs)
})
tsm.registerService(PROJECT_METAMODELS, projectMetamodels)

// XMI Load result type
interface XMILoadResult {
  loadedCount: number
  errors: Array<{ message: string; line?: number; column?: number }>
}

// Instance loading state type
interface InstanceLoadingState {
  isLoading: { value: boolean }
  loadingName: { value: string }
}

// Instance tree composables (for setSharedResource, useSharedInstanceTree, and loadInstancesFromXMI)
const instanceTreeComposables = shallowRef<{
  setSharedResource: (resource: any) => void
  getSharedResource: () => any
  useSharedInstanceTree: () => ReturnType<typeof import('ui-instance-tree').useInstanceTree>
  loadInstancesFromXMI: (xmiContent: string, filePath: string) => Promise<XMILoadResult>
  getInstanceLoadingState?: () => InstanceLoadingState
} | null>(null)

// Model browser composables (for loadEcoreFile)
const modelBrowserComposables = shallowRef<{
  loadEcoreFile: (content: string, path: string) => Promise<any>
} | null>(null)

// Metamodeler composables
const metamodelerComposables = shallowRef<{
  useSharedMetamodeler: () => any
} | null>(null)

// Editor context service (from instance-tree): the registry of file views
const editorContextService = shallowRef<{
  createMetamodelContext: (metamodeler: any) => any
} | null>(null)

// Workspace components (legacy)
const workspaceComponentsService = shallowRef<{ WorkspaceExplorer: Component } | null>(null)
const workspaceComposablesService = shallowRef<{
  useWorkspace: () => any
  useSharedWorkspace: () => any
} | null>(null)

// Get perspective state (legacy)
const perspective = computed(() => {
  const service = perspectiveService.value
  if (service) {
    return service.useSharedPerspective()
  }
  return null
})

// Current perspective ID - prefer perspectiveManager, fallback to legacy
const currentPerspective = computed(() => {
  if (perspectiveManager.value) {
    return perspectiveManager.value.state.currentPerspectiveId ?? 'explorer'
  }
  return perspective.value?.state.currentPerspective ?? 'explorer'
})

// Get workspace using the TSM-provided composable
const workspace = computed(() => {
  const composables = workspaceComposablesService.value
  if (composables) {
    return composables.useSharedWorkspace()
  }
  return null
})

// Selected file in file explorer (for workspace preview)
const selectedFile = ref<any | null>(null)

// --- WorkspaceActionService (singleton, available to all components) ---
// Note: isWorkspaceOpen computed is created lazily (currentWorkspaceEntry defined below)
let _isWorkspaceOpen: ComputedRef<boolean> | null = null
const workspaceActionsService: WorkspaceActionService = {
  loadModel: (entry, content) => handleModelAdd(entry, content),
  loadModels: (items, unreadable) => handleModelsAdd(items, unreadable),
  loadInstances: (entry, content, mode) => withEditorLoading(entry?.name, () => handleInstanceAdd(entry, content, mode)),
  openWorkspace: (entry, content) => handleOpenWorkspace(entry, content),
  openMetamodelInEditor: (entry, content) => withEditorLoading(entry?.name, () => handleMetamodelEdit(entry, content)),
  loadCoclFile: (entry, content) => handleCoclAdd(entry, content),
  loadTransformation: (entry, content) => handleTransformationLoad(entry, content),
  loadDmnFile: (entry, content) => handleDmnLoad(entry, content),
  openXmlFile: (entry, content) => handleXmlOpen(entry, content),
  openPdfFile: (entry) => handlePdfOpen(entry),
  openMdFile: (entry, content) => handleMdOpen(entry, content),
  openCwmEditor: (entry, content) => handleCwmOpen(entry, content),
  openCwmModelingEditor: (entry, content) => handleCwmModelingOpen(entry, content),
  openCwmModelEditor: (entry, content) => handleCwmModelOpen(entry, content),
  openCwmAspectEditor: (aspect, entry, content) => handleCwmAspectOpen(aspect, entry, content),
  instanceTemplates: () => (currentWorkspaceEntry.value ? templatesForWorkspace(currentWorkspaceEntry.value.path) : []),
  createInstanceFromTemplate: (templateId, name, folder, sourceId) => createInstanceFromTemplate(templateId, name, folder, sourceId),
  publishToAtlas: (entry, content) => handleAtlasPublish(entry, content),
  selectObject: (obj) => handleObjectSelect(obj),
  selectFile: (file) => handleFileSelect(file),
  showProblemsPanel: () => handleShowProblems(),
  openSearchDialog: (options) => {
    if (options) {
      handleReferenceSearch(options.feature, options.resource, options.callback, options.candidates)
    } else {
      if (vordereInstanzResource()) showSearchDialog.value = true
    }
  },
  createInstance: (classInfo) => handleCreateInstance(classInfo),
  merkeEditorWahl: (zuordnung) => {
    const editorConfig = getGlobalEditorConfig()
    if (!editorConfig?.merkeEditorWahl?.(zuordnung)) return
    // Die Registry arbeitet sofort damit, gespeichert wird mit dem Workspace
    tsm.getService<any>('gene.editor.context')?.setEditorZuordnungen?.(
      editorConfig.editorBindings?.value ?? []
    )
  },
  get isWorkspaceOpen() {
    if (!_isWorkspaceOpen) {
      _isWorkspaceOpen = computed(() => !!currentWorkspaceEntry.value)
    }
    return _isWorkspaceOpen
  }
}
registerWorkspaceActions(workspaceActionsService, tsm)

/*
 * Die Dateiansichten stehen nicht mehr hier.
 *
 * Jede ist eine Komponente in `./editors` und meldet sich unter
 * `gene.editor.art` an; die Sammelstelle in ui-instance-tree nimmt sie. Damit
 * entfaellt auch das Warten auf den Kontext-Dienst: Eine Anmeldung, die auf
 * einen noch fehlenden Dienst traf, fiel bisher still aus.
 */

// Command Palette
const commandPaletteRef = ref<any>(null)
const commandRegistryRef = shallowRef<CommandRegistryImpl | null>(null)

// Action Approval Dialog
const approvalDialogRef = ref<any>(null)
const approvalDialogProps = ref<{
  resultStatus: string
  resultMessage: string
  actions: Array<{ commandId: string; label: string; description?: string; args?: string; autoExecute?: boolean }>
}>({ resultStatus: '', resultMessage: '', actions: [] })
const pendingArtifacts = ref<any[]>([])

// XMI Import Dialog
const xmiImportDialogRef = ref<any>(null)
/*
 * The import dialog component, as a ref so the template reacts when ui-actions
 * registers it. A `tsm.getService(...)` inside `v-if` is evaluated once per
 * render and never again on its own - with fewer reasons to re-render, the
 * dialog simply never appeared.
 */
const xmiImportDialogComponent = shallowRef<Component | null>(null)
tsm.whenService<any>('gene.action.components', (components: any) => {
  xmiImportDialogComponent.value = components?.XmiImportDialog ? markRaw(components.XmiImportDialog) : null
})
const xmiImportProps = ref<{ xmiContent: string; name: string }>({ xmiContent: '', name: '' })

// Save-validation confirm dialog (Metamodeler): shown when saving with errors
const saveConfirmVisible = ref(false)
const saveConfirmInfo = ref<{ errorCount: number; totalCount: number }>({ errorCount: 0, totalCount: 0 })
let saveConfirmResolve: ((proceed: boolean) => void) | null = null

// A file opened that the open workspace does not list yet: take it in or not
const addToWorkspaceVisible = ref(false)
const addToWorkspaceName = ref('')
let addToWorkspaceResolve: ((add: boolean) => void) | null = null

/**
 * Whether the file belongs in the workspace: no workspace open, the workspace
 * still loading (its own files open then), listed already, or the user says so.
 */
function wantsInWorkspace(editorConfig: any, entry: any): Promise<boolean> {
  if (!currentWorkspaceEntry.value || isLoadingWorkspace.value || listedInWorkspace(editorConfig, entry.path)) return Promise.resolve(true)
  return new Promise<boolean>((resolve) => {
    addToWorkspaceResolve?.(false)
    addToWorkspaceName.value = entry.name || entry.path
    addToWorkspaceResolve = resolve
    addToWorkspaceVisible.value = true
  })
}

/** Whether the workspace lists the file - its locations are relative to the workspace or to the source */
function listedInWorkspace(editorConfig: any, path: string): boolean {
  if (workspaceFileHeld(path) || editorConfig.findInstanceSourceByLocation?.(path)) return true
  const sources: any[] = toRaw(editorConfig.instanceSources?.value ?? []) as any[]
  return sources.some((source) => {
    const location = String(source?.location ?? source?.getLocation?.() ?? '')
    return !!location && findWorkspaceFile(location)?.path === path
  })
}

function resolveAddToWorkspace(add: boolean): void {
  addToWorkspaceVisible.value = false
  const resolve = addToWorkspaceResolve
  addToWorkspaceResolve = null
  resolve?.(add)
}

// Unsaved workspace changes before another workspace opens: save, discard or stay
const leaveWorkspaceVisible = ref(false)
const leaveWorkspaceName = ref('')
let leaveWorkspaceResolve: ((choice: LeaveChoice) => void) | null = null

const leaveWorkspaceFiles = ref<string[]>([])

function askLeaveWorkspace(name: string, unsavedFiles: string[]): Promise<LeaveChoice> {
  leaveWorkspaceResolve?.('cancel')
  leaveWorkspaceName.value = name
  leaveWorkspaceFiles.value = unsavedFiles
  leaveWorkspaceVisible.value = true
  return new Promise((resolve) => { leaveWorkspaceResolve = resolve })
}

// Opening another workspace while one is open: close it first?
const switchWorkspaceVisible = ref(false)
const switchWorkspaceNext = ref('')
let switchWorkspaceResolve: ((proceed: boolean) => void) | null = null

function askSwitchWorkspace(nextName: string): Promise<boolean> {
  switchWorkspaceResolve?.(false)
  switchWorkspaceNext.value = nextName
  switchWorkspaceVisible.value = true
  return new Promise((resolve) => { switchWorkspaceResolve = resolve })
}

/*
 * Closing an instance tab whose unsaved changes another open file still
 * refers to (K5): save, discard or keep the tab open.
 */
type CloseChoice = 'save' | 'discard' | 'cancel'
const closeTabVisible = ref(false)
const closeTabFiles = ref<string[]>([])
let closeTabResolve: ((choice: CloseChoice) => void) | null = null

function askCloseTab(files: string[]): Promise<CloseChoice> {
  closeTabResolve?.('cancel')
  closeTabFiles.value = files
  closeTabVisible.value = true
  return new Promise((resolve) => { closeTabResolve = resolve })
}

function resolveCloseTab(choice: CloseChoice) {
  closeTabVisible.value = false
  const resolve = closeTabResolve
  closeTabResolve = null
  resolve?.(choice)
}

/** Writes a resource to its file in the workspace's source */
async function saveResourceToFile(resource: any): Promise<void> {
  const fileSystem = tsm.getService<any>('gene.filesystem')
  const sourceId = currentWorkspaceEntry.value?.sourceId
  const path = String(resource.getURI?.() ?? '')
  const entry = sourceId ? fileSystem?.getFileByPath?.(sourceId, path) : undefined
  if (!entry) throw new Error(`Datei nicht gefunden: ${path}`)
  await fileSystem.writeTextFile(entry, resource.saveToString())
  resource.setModified?.(false)
}

/**
 * Saving in a CWM workspace writes all its files: every resource of the
 * workspace document to its file, the views of one file included - they share
 * its resource. Asked by the save request instead of the save dialog.
 */
async function saveAllWorkspaceFiles(): Promise<void> {
  const itc: any = instanceTreeComposables.value
  if (!itc?.offeneInstanzTabIds?.().includes(itc.WORKSPACE_DOCUMENT_ID)) return
  const failed: string[] = []
  for (const resource of (itc.getSharedResources?.(itc.workspaceDokument()) ?? []) as any[]) {
    try {
      await saveResourceToFile(resource)
    } catch (e) {
      console.warn('[App] Saving failed:', resource.getURI?.(), e)
      failed.push(String(resource.getURI?.() ?? ''))
    }
  }
  itc.workspaceDokument().instance.triggerUpdate?.()
  // The workspace file too, when changed - e.g. the project's aspects
  if (getGlobalEditorConfig()?.dirty?.value) {
    try {
      await saveWorkspace()
    } catch (e) {
      console.warn('[App] Saving the workspace file failed:', e)
      failed.push(currentWorkspaceEntry.value?.path ?? 'Workspace')
    }
  }
  if (failed.length) {
    problemsService.addIssue({ severity: 'error', message: `Nicht gespeichert: ${failed.join(', ')}`, source: 'general', objectLabel: 'Workspace', eClassName: 'Speichern' })
  }
}

tsm.registerService('gene.instances.saveAll', {
  /** A CWM workspace saves all its files at once - no dialog */
  handles: () => !!currentWorkspaceEntry.value && /\.cws$/i.test(currentWorkspaceEntry.value.path ?? ''),
  save: saveAllWorkspaceFiles,
})

/** K5: may the tab close? Asks when it would lose changes others refer to */
async function mayCloseTab(tabId: string): Promise<boolean> {
  const itc: any = instanceTreeComposables.value
  const lost: any[] = itc?.instanzTabUngesichertReferenziert?.(tabId) ?? []
  if (lost.length === 0) return true
  const choice = await askCloseTab(lost.map((r) => String(r.getURI?.() ?? '')))
  if (choice === 'cancel') return false
  if (choice === 'save') {
    try {
      for (const resource of lost) await saveResourceToFile(resource)
    } catch (e) {
      console.warn('[App] Saving before close failed:', e)
      return false
    }
  }
  return true
}

function resolveSwitchWorkspace(proceed: boolean) {
  switchWorkspaceVisible.value = false
  const resolve = switchWorkspaceResolve
  switchWorkspaceResolve = null
  resolve?.(proceed)
}

function resolveLeaveWorkspace(choice: LeaveChoice) {
  leaveWorkspaceVisible.value = false
  const resolve = leaveWorkspaceResolve
  leaveWorkspaceResolve = null
  resolve?.(choice)
}

function resolveSaveConfirm(proceed: boolean) {
  saveConfirmVisible.value = false
  const resolve = saveConfirmResolve
  saveConfirmResolve = null
  resolve?.(proceed)
}

// Metamodel load-error feedback + legacy-ecore repair prompt
const repairPromptVisible = ref(false)
const repairPromptName = ref('')
let repairPending: { entry: any; content: string; fileHandle?: any } | null = null
const metamodelLoadErrorVisible = ref(false)
const metamodelLoadError = ref<{ name: string; message: string }>({ name: '', message: '' })

// User chose to repair a legacy .ecore (absolute self-hrefs) and reload it.
async function resolveRepairPrompt(doRepair: boolean) {
  repairPromptVisible.value = false
  const pending = repairPending
  repairPending = null
  if (!doRepair || !pending) return

  const mb = modelBrowserComposables.value as any
  const mm = metamodelerComposables.value as any
  try {
    const repaired = mb.repairLegacyEcoreHrefs(pending.content)
    // Clear stale registrations (local + global) for this file first, so the
    // fresh parse of the repaired content builds a fully-local object graph
    // instead of reusing the old (foreign) package instances — otherwise the
    // re-serialized model would still emit absolute nsURI hrefs.
    try { mb.unregisterModelBySourceFile?.(pending.entry.path) } catch { /* no-op */ }
    // Into the tab's own instance - the tab component shows exactly that one
    const tabId: string = mm.tabIdFuer?.(pending.entry.path) ?? `metamodel:${pending.entry.path}`
    const metamodeler = mm.metamodelerFuerTab?.(tabId) ?? mm.useSharedMetamodeler()
    const info = await metamodeler.loadFromEcoreString(repaired, pending.entry.path, pending.fileHandle)
    if (info) {
      // Repaired only in memory — mark dirty so the user can persist the clean form.
      try { metamodeler.dirty.value = true } catch { /* no-op */ }
      oeffneMetamodellTab(tabId, pending.entry.name || 'Metamodell')
    } else {
      showMetamodelLoadError(pending.entry, 'Reparatur hat das Laden nicht ermöglicht.')
    }
  } catch (e: any) {
    showMetamodelLoadError(pending.entry, String(e?.message ?? e))
  }
}

function showMetamodelLoadError(entry: any, message: string) {
  metamodelLoadError.value = { name: entry?.name || entry?.path || 'Metamodell', message }
  metamodelLoadErrorVisible.value = true
}

// Registers the styled confirm handler on the metamodeler composable so that
// saving a metamodel with validation errors prompts the user instead of using
// the native confirm(). Safe to call repeatedly.
function registerMetamodelerSaveConfirm() {
  const comp = metamodelerComposables.value as any
  if (!comp?.setMetamodelerConfirmSaveHandler) return
  comp.setMetamodelerConfirmSaveHandler((info: { errorCount: number; totalCount: number }) => {
    return new Promise<boolean>((resolve) => {
      // Resolve any previous pending prompt as cancelled
      saveConfirmResolve?.(false)
      saveConfirmInfo.value = info
      saveConfirmResolve = resolve
      saveConfirmVisible.value = true
    })
  })
}

function getCommandContext() {
  const pm = perspectiveManager.value
  return {
    perspectiveId: pm?.state?.currentPerspectiveId || 'explorer',
    hasWorkspace: !!pm?.state?.workspace,
    hasSelection: false,
    editorMode: 'instance'
  }
}

// Listen for gene:openCommandPalette event
onMounted(() => {
  document.addEventListener('gene:openCommandPalette', () => {
    commandPaletteRef.value?.open()
  })
})

function handleProposedActions(data: any) {
  approvalDialogProps.value = {
    resultStatus: data.resultStatus || 'SUCCESS',
    resultMessage: data.resultMessage || 'Action completed',
    actions: data.proposedActions || []
  }
  pendingArtifacts.value = data.artifacts || []
  setTimeout(() => approvalDialogRef.value?.open(), 50)
}

function handleShowImportDialog(data: any) {
  xmiImportProps.value = {
    xmiContent: data.xmiContent || '',
    name: data.name || 'Action Result'
  }
  setTimeout(() => xmiImportDialogRef.value?.open(), 50)
}

/*
 * The command registry and the palette come from ui-actions, which loads
 * after the app. A watchEffect over `tsm.getService` ran once and never again -
 * the registry is no reactive source - so the palette was never rendered and
 * Ctrl+Shift+P opened nothing. Wait for the services instead.
 */
tsm.whenService<any>('gene.command.registry', (cr: any) => {
  commandRegistryRef.value = cr
})
const commandPaletteComponent = shallowRef<Component | null>(null)
tsm.whenService<any>('gene.action.components', (components: any) => {
  commandPaletteComponent.value = components?.CommandPalette ? markRaw(components.CommandPalette) : null
})

// Register the styled metamodeler save-confirm handler as soon as the
// composables are available (earlier than perspective setup) so even a
// restore-time save shows the dialog instead of the native fallback.
watchEffect(() => {
  if (metamodelerComposables.value) registerMetamodelerSaveConfirm()
})

// Search dialog visibility
const showSearchDialog = ref(false)

// Reference search state
const referenceSearchCallback = ref<((obj: any) => void) | null>(null)
const referenceSearchFeature = ref<any>(null)
const referenceSearchSourceObject = ref<any>(null)
const referenceSearchOclConstraint = ref<string | null>(null)
const searchResource = ref<any>(null)
const referenceSearchCandidates = ref<any[] | null>(null)

/**
 * Extract OCL referenceFilter annotation from an EReference
 * Looks for annotation with source="http://www.eclipse.org/emf/2002/OCL" and key="referenceFilter"
 */
function getOclReferenceFilter(reference: any): string | null {
  try {
    const annotations = reference.getEAnnotations?.() || []

    for (const annotation of annotations) {
      // Get source using eGet (for DynamicEObject)
      const eClass = annotation.eClass?.()
      let source: string | undefined

      if (eClass) {
        const sourceFeature = eClass.getEStructuralFeature?.('source')
        if (sourceFeature) {
          source = annotation.eGet?.(sourceFeature) as string
        }
      }

      // Fallback to direct access
      if (!source) {
        source = annotation.getSource?.() ?? (annotation as any).source
      }

      if (isOclSource(source)) {
        // Get details using eGet
        let details: any = null
        if (eClass) {
          const detailsFeature = eClass.getEStructuralFeature?.('details')
          if (detailsFeature) {
            details = annotation.eGet?.(detailsFeature)
          }
        }

        // Fallback to direct access
        if (!details) {
          details = annotation.getDetails?.() ?? (annotation as any).details
        }

        if (details) {
          // Get entries from details.data (EList structure)
          const entries = details.data ?? details

          if (Array.isArray(entries)) {
            for (const entry of entries) {
              // The entry has eSettings Map with 'key' and 'value'
              const eSettings = entry?.eSettings
              if (eSettings instanceof Map) {
                const key = eSettings.get('key')
                const value = eSettings.get('value')

                if (key === 'referenceFilter') {
                  return value
                }
              }
            }
          }
        }
      }
    }
  } catch (e) {
    console.warn('[App] Error getting OCL referenceFilter:', e)
  }
  return null
}

// Add repository dialog
const showAddRepoDialog = ref(false)
const repoName = ref('')
const repoType = ref('indexeddb')

// Model loading state
const isLoadingModel = ref(false)
const loadingModelName = ref('')

// Instance loading state (mirrored for reactivity)
const isLoadingInstance = ref(false)
const loadingInstanceName = ref('')

// Editor loading state: from "open with" until the editor's tab has drawn
const editorLoading = createEditorLoading()
const isLoadingEditor = editorLoading.active
const loadingEditorName = editorLoading.name
const withEditorLoading = editorLoading.run

// Workspace loading state: from opening the .wsp until its models and instances are in
const isLoadingWorkspace = ref(false)
const loadingWorkspaceName = ref('')

// Combined loading state (for central overlay)
const isLoading = computed(() => {
  // A question the loading waits for must not lie under the overlay (it is above every dialog)
  if (addToWorkspaceVisible.value || leaveWorkspaceVisible.value || saveConfirmVisible.value) return false
  const loading = isLoadingWorkspace.value || isLoadingModel.value || isLoadingInstance.value || isLoadingEditor.value
  if (loading) {
    console.log('[App] isLoading computed:', loading, 'model:', isLoadingModel.value, 'instance:', isLoadingInstance.value)
  }
  return loading
})

const loadingText = computed(() => {
  if (isLoadingModel.value) {
    return { title: 'Modell wird geladen', name: loadingModelName.value }
  }
  if (isLoadingInstance.value) {
    // A CWM workspace speaks of resources, not instances
    return { title: /\.cws$/i.test(currentWorkspaceEntry.value?.path ?? '') ? 'Ressourcen werden geladen' : 'Instanzen werden geladen', name: loadingInstanceName.value }
  }
  if (isLoadingWorkspace.value) {
    return { title: 'Workspace wird geladen', name: loadingWorkspaceName.value }
  }
  if (isLoadingEditor.value) {
    return { title: 'Editor wird geladen', name: loadingEditorName.value }
  }
  return { title: 'Wird geladen …', name: '' }
})

const repoTypes = [
  { label: 'Browser (IndexedDB)', value: 'indexeddb' },
  { label: 'GitHub', value: 'github' }
]

async function handleAddRepository() {
  if (!repoName.value || !workspace.value) return

  if (repoType.value === 'indexeddb') {
    await workspace.value.addLocalRepository(repoName.value)
  }

  repoName.value = ''
  showAddRepoDialog.value = false
}

// Handle file selection in file explorer
function handleFileSelect(file: any) {
  console.log('App.vue handleFileSelect received:', file)
  selectedFile.value = file
  // The preview lives in the workspace tab - it may have been closed
  const layout = layoutStateService.value?.useLayoutState?.()
  if (layout && !hasWorkspaceTab(layout)) zeigeWorkspaceVorschau(layout)
}

function hasWorkspaceTab(layout: any): boolean {
  return (layout.state.editorTabs ?? []).some((t: any) => t.id === 'workspace-preview')
}

/** Brings the workspace tab forward, reopening it if it was closed */
function zeigeWorkspaceTab(): void {
  const layout = layoutStateService.value?.useLayoutState?.()
  if (!layout) return
  selectedFile.value = null
  if (hasWorkspaceTab(layout)) layout.selectEditor('workspace-preview')
  else zeigeWorkspaceVorschau(layout)
}

// Handle opening a workspace (switch to model perspective)
/**
 * Register actions and event mappings from EditorConfig into the ActionRegistry/EventDispatcher
 */
function registerWorkspaceActionsFromConfig(editorConfig: any) {
  const actionRegistry = tsm.getService('gene.action.registry')
  const eventDispatcher = tsm.getService('gene.action.events')
  if (!actionRegistry) return

  // Unregister previous workspace actions
  actionRegistry.unregisterBySource('workspace')

  // Register actions from EditorConfig (both legacy quickActions and new actions)
  const config = editorConfig.config?.value
  if (!config) return

  const actions = config.actions || []
  const quickActions = config.quickActions || []

  for (const action of [...actions, ...quickActions]) {
    if (action.actionId) {
      actionRegistry.register({
        definition: action,
        source: 'workspace'
      })
    }
  }

  // Load event mappings
  if (eventDispatcher) {
    const mappings = config.eventMappings || []
    eventDispatcher.loadMappings(mappings)
  }

  console.log(`[App] Registered ${actions.length + quickActions.length} workspace actions, ${config.eventMappings?.length || 0} event mappings`)
}

/**
 * Leaves the loaded workspace: asks about unsaved changes first, then unloads
 * everything it brought - models, constraints, tabs, connections. False when
 * the user cancelled. Used when another workspace opens and when it is closed.
 */
async function leaveWorkspace(): Promise<boolean> {
  const leaving = getGlobalEditorConfig()
  const layoutState = layoutStateService.value?.useLayoutState?.()
  const closingTabs = workspaceTabs(layoutState?.state.editorTabs ?? [], isWorkspaceFileTab)
  const mayLeave = await mayLeaveWorkspace({
    loaded: !!currentWorkspaceEntry.value,
    dirty: !!leaving?.dirty?.value,
    unsavedFiles: [...new Set([
      ...closingTabs
        .filter((tab) => tab.dirty || instanceTabModified(tab.id))
        .map((tab) => tab.title),
      // Changes made in a view since closed stay in the workspace document
      ...unsavedWorkspaceFiles(),
    ])],
    name: (leaving as any)?.editorConfig?.value?.name || currentWorkspaceEntry.value?.name || 'Workspace',
    ask: askLeaveWorkspace,
    save: async () => {
      const fileSystem = tsm.getService<any>('gene.filesystem')
      await leaving!.saveToFileSystem((file: any, text: string) => fileSystem.writeTextFile(file, text))
    },
  })
  if (!mayLeave) return false

  // Nothing of the old workspace may stay behind - models, constraints, tabs, connections
  if (currentWorkspaceEntry.value) {
    unloadWorkspace({
      tabIds: closingTabs.map((tab) => tab.id),
      // Asked already - the tabs close without asking again
      closeTab: (tabId) => { layoutState?.closeEditor(tabId, { force: true }) },
      clearInstances: () => instanceTreeComposables.value?.setSharedResource?.(null),
      unloadModels: () => tsm.getService<any>('ui.model-browser.composables')?.unloadUserModels?.(),
      resetOcl: () => {
        problemsService.reset()
        loadedConstraintFiles.value = new Set()
      },
      disconnectAtlas: () => {
        const atlas = tsm.getService<any>('gene.atlas.browser')
        for (const connection of [...(atlas?.connections?.value ?? [])]) atlas.disconnect(connection.id)
      },
    })
    releaseDocumentsWithoutTab(layoutState)
    ;(instanceTreeComposables.value as any)?.setWorkspaceFile?.(null)
  }
  return true
}

/** The files of the workspace document with changes not yet written */
function unsavedWorkspaceFiles(): string[] {
  const itc: any = instanceTreeComposables.value
  if (!itc?.offeneInstanzTabIds?.().includes(itc.WORKSPACE_DOCUMENT_ID)) return []
  return ((itc.getSharedResources?.(itc.workspaceDokument()) ?? []) as any[])
    .filter((r) => !!r.isModified?.())
    .map((r) => String(r.getURI?.() ?? '').split('/').pop() || '')
    .filter(Boolean)
}

/**
 * Lets go of instance documents whose tab is gone - their files leave the
 * ResourceSet. Nothing of a left workspace may stay counted as open.
 */
function releaseDocumentsWithoutTab(layoutState: any): void {
  const itc: any = instanceTreeComposables.value
  const open = new Set((layoutState?.state.editorTabs ?? []).map((t: any) => t.id))
  for (const tabId of [...(itc?.offeneInstanzTabIds?.() ?? [])]) {
    if (!open.has(tabId)) itc.instanzTabGeschlossen?.(tabId)
  }
}

/**
 * Closes the workspace and goes back to the start view: the recent workspaces
 * and the storage locations, the explorer showing only workspace files.
 */
async function closeWorkspace(): Promise<void> {
  if (!currentWorkspaceEntry.value) return
  if (!(await leaveWorkspace())) return
  const editorConfig = getGlobalEditorConfig()
  editorConfig?.setOpenEditorsSource?.(null)
  editorConfig?.reset?.()
  currentWorkspaceEntry.value = null
  workspaceContent.value = null
  createError.value = null
  selectedFile.value = null
  // The explorer's selection is shared: the start view must not preview a file of the closed workspace
  const fileSystem = tsm.getService<any>('gene.filesystem')
  if (fileSystem?.selectedFile) fileSystem.selectedFile.value = null
  tsm.getService<any>('gene.action.registry')?.unregisterBySource?.('workspace')
  tsm.getService<any>('gene.editor.context')?.setEditorZuordnungen?.([])
  tsm.getService<any>('gene.editor.context')?.setWorkspaceKind?.(null)
  perspective.value?.closeWorkspace?.()
  perspectiveManager.value?.setWorkspace?.(null, null)
}

async function handleOpenWorkspace(entry: any, content: string) {
  console.log('Opening workspace:', entry.name, 'content length:', content?.length)

  if (!perspective.value) {
    console.warn('Perspective service not available')
    return
  }

  // Another workspace opens only once the open one is closed - the user is asked
  const decision = openDecision(currentWorkspaceEntry.value?.path, entry.path)
  if (decision === 'same') {
    zeigeWorkspaceTab()
    return
  }
  if (decision === 'ask' && !(await askSwitchWorkspace(entry.name))) return

  // The loaded workspace is replaced - its unsaved changes are asked about first
  if (!(await leaveWorkspace())) return

  loadingWorkspaceName.value = entry.name
  isLoadingWorkspace.value = true
  try {
    console.log('XMI Content preview:', content?.substring(0, 200))

    // Load EditorConfig from workspace file
    const editorConfig = getGlobalEditorConfig()
    if (editorConfig) {
      try {
        await editorConfig.loadFromString(content, entry.path, entry)
        // Saving records which files are open in which editor
        editorConfig.setOpenEditorsSource(currentOpenEditors)
        console.log('EditorConfig loaded from workspace:', entry.path)

        // Register workspace actions and event mappings from EditorConfig
        registerWorkspaceActionsFromConfig(editorConfig)

        /*
         * Welche Ansicht welche Datei oeffnet, steht im Workspace. Die Registry
         * entscheidet sonst selbst — ein Eintrag hier ist die Entscheidung des
         * Nutzers und geht vor.
         */
        const ctxSvc = tsm.getService<any>('gene.editor.context')
        ctxSvc?.setEditorZuordnungen?.(editorConfig.editorBindings?.value ?? [])
        // Which views are offered, and which first: by the workspace's kind (.cws = CWM)
        ctxSvc?.setWorkspaceKind?.(/\.cws$/i.test(entry.path) ? 'cwm' : 'emf')

        // Notify plugins that workspace has been loaded
        window.dispatchEvent(new CustomEvent('gene:workspace-loaded'))
      } catch (e) {
        console.warn('Failed to load EditorConfig from workspace (may be empty or different format):', e)
        // Create new config if loading fails
        editorConfig.createNewConfig(entry.path)
        editorConfig.setFileEntry(entry)
      }
    } else {
      console.warn('EditorConfig service not available')
    }

    // Parse XMI content using emfts (for workspace metadata)
    const perspService = perspectiveService.value
    if (perspService?.loadXMI) {
      const resource = await perspService.loadXMI(content, entry.path)
      console.log('Loaded Workspace Resource:', resource)
      console.log('Root objects:', resource.getContents().length)

      // Store workspace in perspective state (NOT in instance tree!)
      // The Instance Tree is for USER model instances, not workspace metadata
      perspective.value.openWorkspace(resource, entry.path)

      /*
       * Nur der Workspace, keine Perspektive: Ein geoeffneter Workspace ist
       * nichts, was die Ansicht wechselt — der Explorer bleibt stehen, und was
       * daraus geoeffnet wird, erscheint als Tab.
       */
      perspectiveManager.value?.setWorkspace(resource, entry.path)

      // Clear the instance tree - it should start empty for user instances
      if (instanceTreeComposables.value?.setSharedResource) {
        instanceTreeComposables.value.setSharedResource(null)
      }
    } else {
      console.warn('loadXMI not available in perspective service')
      perspective.value.openWorkspace(null, entry.path)

      perspectiveManager.value?.setWorkspace(null, entry.path)
    }

    // Store workspace content and entry for later use (saving)
    workspaceContent.value = content
    currentWorkspaceEntry.value = entry
    // A CWM workspace: its aspect views span all its files, named by the workspace file
    ;(instanceTreeComposables.value as any)?.setWorkspaceFile?.(/\.cws$/i.test(entry.path ?? '') ? entry.path : null)

    /*
     * Kein Aufbau mehr beim Oeffnen: Die Flaeche steht seit dem Start. Was der
     * Workspace mitbringt, sind Groessen und Sichtbarkeiten — die werden
     * angewandt, mehr nicht.
     */
    if (layoutStateService.value) {
      const layout = layoutStateService.value.useLayoutState()
      baueArbeitsflaeche(layout)

      // Apply layout from EditorConfig (after perspective is set up)
      const editorConfigInstance = getGlobalEditorConfig()
      if (editorConfigInstance) {
        const layoutValues = editorConfigInstance.getLayoutValues()
        if (layoutValues) {
          console.log('[App] Applying layout from workspace:', layoutValues)
          layout.applyLayoutValues(
            layoutValues.dimensions,
            layoutValues.visibility,
            layoutValues.activeActivityId,
            layoutValues.panelPositions
          )
        }
      }
    }

    // Load models from EditorConfig (after perspective is set up)
    await loadModelsFromEditorConfig(entry)

    // A CWM workspace comes with all its metamodels - the bundled CWM ones,
    // a workspace file standing in where it has one - before the instances
    try {
      await projectMetamodels.ensureLoaded()
    } catch (e) {
      console.warn('[App] Loading the project metamodels failed:', e)
    }

    // The constraint files beside the workspace - before the instances, so
    // their first validation already has the reference filters
    await loadWorkspaceConstraintFiles(entry)

    // Configure cascaded package resolver if configured
    await configureCascadeResolver()

    // Load instances from EditorConfig (after models are loaded)
    await loadInstancesFromEditorConfig(entry)

    // The tabs open when it was saved - or, if none was in front, the workspace itself
    await reopenWorkspaceEditors()
  } catch (e: any) {
    console.error('Failed to open workspace:', e)
  } finally {
    isLoadingWorkspace.value = false
  }
}

/**
 * Loads the `.c-ocl` files in the workspace's folder (see workspaceConstraints).
 */
async function loadWorkspaceConstraintFiles(workspaceEntry: any) {
  const fileSystem = tsm.getService<any>('gene.filesystem')
  const tree = workspaceEntry?.sourceId ? fileSystem?.filesBySource?.get(workspaceEntry.sourceId) : null
  if (!tree || !workspaceEntry?.path) return
  const loaded = await loadConstraintFilesBeside(workspaceEntry.path, tree, {
    read: (file: any) => fileSystem.readTextFile(file),
    load: (content: string, path: string) => problemsService.loadCoclFile(content, path),
  })
  loadedConstraintFiles.value = new Set(loaded)
  if (loaded.length > 0) console.log('[App] Constraint files of the workspace loaded:', loaded.join(', '))
}

/**
 * Load models that were saved in EditorConfig.modelSources
 * Uses the file system to find and read the .ecore files
 */
async function loadModelsFromEditorConfig(workspaceEntry: any) {
  const editorConfig = getGlobalEditorConfig()
  if (!editorConfig) {
    console.log('[App] EditorConfig not available, skipping model loading')
    return
  }

  const modelSources = editorConfig.modelSources.value
  if (!modelSources || modelSources.length === 0) {
    console.log('[App] No model sources in EditorConfig')
    return
  }

  console.log('[App] Loading', modelSources.length, 'model(s) from EditorConfig')

  // Get the file system service
  const fileSystem = tsm.getService('gene.filesystem')
  if (!fileSystem) {
    console.warn('[App] File system not available for model loading')
    return
  }

  // Get the source ID from the workspace entry
  const sourceId = workspaceEntry.sourceId
  if (!sourceId) {
    console.warn('[App] No source ID on workspace entry')
    return
  }

  // Helper to get feature value from EObject
  function getFeatureValue(obj: any, featureName: string): any {
    if (obj[featureName] !== undefined) return obj[featureName]
    if (typeof obj.eGet === 'function') {
      const eClass = obj.eClass()
      const feature = eClass?.getEStructuralFeature(featureName)
      if (feature) return obj.eGet(feature)
    }
    return undefined
  }

  // Relative locations (RELATIVE_TO_CONFIG) lie next to the workspace file - as for the instances
  const workspacePath = String(workspaceEntry.path ?? '')
  const lastSlash = workspacePath.lastIndexOf('/')
  const workspaceParentPath = lastSlash > 0 ? workspacePath.substring(0, lastSlash) : ''

  // Load each model source
  for (const source of modelSources) {
    const location = getFeatureValue(source, 'location')
    const enabled = getFeatureValue(source, 'enabled')

    if (!location || enabled === false) {
      console.log('[App] Skipping disabled or invalid model source:', location)
      continue
    }

    try {
      console.log('[App] Loading model from:', location)

      // Find the file entry by path: next to the workspace file, else from the source's root
      const besideWorkspace = !location.startsWith('/') && workspaceParentPath ? `${workspaceParentPath}/${location}` : location
      const fileEntry = fileSystem.getFileByPath(sourceId, besideWorkspace) ?? fileSystem.getFileByPath(sourceId, location)
      if (!fileEntry) {
        console.warn('[App] File not found:', besideWorkspace)
        continue
      }

      // Read the file content
      const content = await fileSystem.readTextFile(fileEntry)

      // Load the ecore file
      if (modelBrowserComposables.value?.loadEcoreFile) {
        const packageInfo = await modelBrowserComposables.value.loadEcoreFile(content, location)
        if (packageInfo) {
          console.log('[App] Model loaded from EditorConfig:', packageInfo.name)

          // Register package with OCL service for constraint validation
          if (packageInfo.ePackage) {
            await problemsService.registerPackage(packageInfo.ePackage)
            console.log('[App] Package registered with OCL service:', packageInfo.name)
          }
        }
      }
    } catch (e) {
      console.error('[App] Failed to load model:', location, e)
    }
  }
}

/**
 * Load instances that were saved in EditorConfig.instanceSources
 * Uses the file system to find and read the XMI files
 */
async function loadInstancesFromEditorConfig(workspaceEntry: any) {
  const editorConfig = getGlobalEditorConfig()
  if (!editorConfig) {
    console.log('[App] EditorConfig not available, skipping instance loading')
    return
  }

  // Get instanceSources from EditorConfig
  const instanceSources = editorConfig.instanceSources?.value
  if (!instanceSources || instanceSources.length === 0) {
    console.log('[App] No instance sources in EditorConfig')
    return
  }

  console.log('[App] Loading', instanceSources.length, 'instance file(s) from EditorConfig')

  // Get the file system service
  const fileSystem = tsm.getService('gene.filesystem')
  if (!fileSystem) {
    console.warn('[App] File system not available for instance loading')
    return
  }

  // Get the source ID from the workspace entry
  const sourceId = workspaceEntry.sourceId
  if (!sourceId) {
    console.warn('[App] No source ID on workspace entry')
    return
  }

  // Get workspace parent path for resolving relative paths
  const workspacePath = workspaceEntry.path
  const lastSlash = workspacePath?.lastIndexOf('/')
  const workspaceParentPath = lastSlash > 0 ? workspacePath.substring(0, lastSlash) : ''

  console.log('[App] Instance loading debug:', {
    workspacePath,
    lastSlash,
    workspaceParentPath,
    sourceId
  })

  // Wire the referenced-resource file reader so a "standalone" load can auto-load
  // cross-referenced instance resources on demand (multi-resource, Phase 3).
  const itc: any = instanceTreeComposables.value
  if (itc?.setInstanceFileReader) {
    itc.setInstanceFileReader(async (uri: string): Promise<string | null> => {
      try {
        const clean = String(uri).replace(/^file:\/\//, '')
        const absolutePath = clean.startsWith('/')
          ? clean
          : (workspaceParentPath ? `${workspaceParentPath}/${clean}` : clean)
        let fileEntry = fileSystem.getFileByPath(sourceId, absolutePath)
        if (!fileEntry) {
          const filename = absolutePath.split('/').pop()
          if (filename) fileEntry = fileSystem.getFileByPath(sourceId, filename)
        }
        if (!fileEntry) return null
        return await fileSystem.readTextFile(fileEntry)
      } catch (e) {
        console.warn('[App] Referenced instance file reader failed for', uri, e)
        return null
      }
    })
  }

  // Debug: List available files in source
  const availableFiles = fileSystem.filesBySource?.get(sourceId)
  console.log('[App] Available files in source:', availableFiles?.map((f: any) => f.path))

  // Helper to get feature value from EObject
  function getFeatureValue(obj: any, featureName: string): any {
    if (obj[featureName] !== undefined) return obj[featureName]
    if (typeof obj.eGet === 'function') {
      const eClass = obj.eClass()
      const feature = eClass?.getEStructuralFeature(featureName)
      if (feature) return obj.eGet(feature)
    }
    return undefined
  }

  // The last document loaded into - validation attaches to it afterwards
  let letztesDokument: any = undefined
  const inCwmWorkspace = /\.cws$/i.test(workspacePath ?? '')

  // Load each instance source
  for (const source of instanceSources) {
    const location = getFeatureValue(source, 'location') || getFeatureValue(source, 'path')
    const enabled = getFeatureValue(source, 'enabled')

    if (!location || enabled === false) {
      console.log('[App] Skipping disabled or invalid instance source:', location)
      continue
    }

    try {
      // Resolve relative path to absolute path
      const absolutePath = location.startsWith('/')
        ? location
        : workspaceParentPath
          ? `${workspaceParentPath}/${location}`
          : location

      console.log('[App] Loading instances from:', location, '-> resolved to:', absolutePath)

      // Find the file entry by path
      console.log('[App] Calling getFileByPath with sourceId:', sourceId, 'path:', absolutePath)
      let fileEntry = fileSystem.getFileByPath(sourceId, absolutePath)
      console.log('[App] getFileByPath result:', fileEntry)

      // addInstanceSource writes paths relative to the source, not to the workspace
      if (!fileEntry && absolutePath !== location) {
        fileEntry = fileSystem.getFileByPath(sourceId, location)
      }

      // Fallback: if not found and path has directory component, try just the filename
      if (!fileEntry && absolutePath.includes('/')) {
        const filename = absolutePath.split('/').pop()
        console.log('[App] Trying fallback with just filename:', filename)
        fileEntry = fileSystem.getFileByPath(sourceId, filename!)
        console.log('[App] Fallback getFileByPath result:', fileEntry)
      }

      if (!fileEntry) {
        console.warn('[App] Instance file not found:', absolutePath)
        continue
      }

      // Read the file content
      const content = await fileSystem.readTextFile(fileEntry)

      // Load the XMI file into the instance tree
      if (instanceTreeComposables.value?.loadInstancesFromXMI) {
        // Clear previous errors for this file
        problemsService.clearIssuesForFile(location)

        // Where the loader may fetch missing metamodels from
        const resolution = await prepareMetamodelResolution(fileEntry, location)
        await resolveDeclaredMetamodels(content, fileEntry)

        /*
         * Auch eine Datei, die der Workspace selbst mitbringt, ist eine offene
         * Datei und gehoert in einen Tab.
         *
         * Vorher landete sie nur im gemeinsamen Baum, und die Perspektive zeigte
         * ihn — seit die untere Haelfte links dem vorderen Tab gehoert, zeigte
         * sie niemand mehr. Dieselbe Reihenfolge wie beim Oeffnen aus dem
         * Explorer: Dokument anlegen, hinein laden, Tab oeffnen.
         */
        /*
         * A CWM workspace keeps all its files in one document - the overview
         * reads it, every view of a file shares the file's resource there.
         * No tab opens for them; the saved editors open afterwards.
         */
        const tabId: string | null = inCwmWorkspace ? null : (itc?.instanzTabIdFuer?.(location) ?? null)
        const dokument = inCwmWorkspace ? itc?.workspaceDokument?.() : (tabId ? itc.instanzTabDokument?.(tabId) : undefined)
        letztesDokument = dokument

        // Under the file's path in its source - as a view opened from the explorer names it
        const resourcePath: string = inCwmWorkspace ? fileEntry.path : location
        // Held already (e.g. a view opened before) - shared, not loaded a second time
        const held = inCwmWorkspace ? itc?.heldResource?.(resourcePath) : null
        if (held && dokument) {
          dokument.instance.addResource(held)
          dokument.instance.triggerUpdate()
          continue
        }

        try {
          const result = await instanceTreeComposables.value.loadInstancesFromXMI(content, resourcePath, dokument)
          reportMissingPackages((result as any)?.missingPackages, resolution.searched, fileEntry, location)
          await registerMetamodelsAsModels(location)
          if (tabId) oeffneInstanzTab(tabId, location.split('/').pop() || location)
          console.log('[App] Instances loaded from:', location)
        } catch (loadErr: any) {
          console.error('[App] XMI parsing error:', location, loadErr)

          // Parse error message for line/column info
          const errorMsg = loadErr.message || String(loadErr)
          const lines = errorMsg.split('\n')

          for (const line of lines) {
            const trimmed = line.trim()
            if (!trimmed) continue

            const lineColMatch = trimmed.match(/\[Line\s*(\d+),?\s*Col\s*(\d+)\]\s*(.*)/i)
            if (lineColMatch) {
              problemsService.addIssue({
                severity: 'error',
                message: lineColMatch[3] || trimmed,
                source: 'xmi-parser',
                objectLabel: location.split('/').pop() || location,
                eClassName: 'XMI Parser',
                filePath: location,
                line: parseInt(lineColMatch[1], 10),
                column: parseInt(lineColMatch[2], 10)
              })
            } else {
              problemsService.addIssue({
                severity: 'error',
                message: trimmed,
                source: 'xmi-parser',
                objectLabel: location.split('/').pop() || location,
                eClassName: 'XMI Parser',
                filePath: location
              })
            }
          }
        }
      } else {
        console.warn('[App] loadInstancesFromXMI not available')
      }
    } catch (e) {
      console.error('[App] Failed to load instances:', location, e)
    }
  }

  // Enable live OCL validation after all instances are loaded
  await enableLiveOclValidation(letztesDokument)
}

/**
 * Configure cascaded package resolver from EditorConfig.packageResolverChain.
 * Sets up URIConverter on the ecore ResourceSet and resolves proxies.
 */
async function configureCascadeResolver() {
  const editorConfig = getGlobalEditorConfig()
  if (!editorConfig) return

  const cascadeResolver = tsm.getService('gene.atlas.cascadeResolver')
  if (!cascadeResolver) {
    console.log('[CascadeResolver] Atlas plugin not loaded, skipping')
    return
  }

  const mbComposables = modelBrowserComposables.value
  const getRS = (mbComposables as any)?.getEcoreResourceSet
  if (!getRS) {
    console.warn('[CascadeResolver] getEcoreResourceSet not available')
    return
  }

  await cascadeResolver.configure(editorConfig, getRS())
}

/**
 * Enable live OCL validation on loaded instances.
 * Called after instance loading in loadInstancesFromEditorConfig-flow.
 */
async function enableLiveOclValidation(dokument?: any) {
  // Enable live OCL validation on all loaded instances
  console.log('[App] Attempting to enable live OCL validation...')
  console.log('[App] instanceTreeComposables.value:', !!instanceTreeComposables.value)
  console.log('[App] getSharedResource exists:', !!instanceTreeComposables.value?.getSharedResource)

  if (instanceTreeComposables.value?.getSharedResource) {
    const resource = instanceTreeComposables.value.getSharedResource(dokument ?? vorderesInstanzDokument() ?? undefined)
    console.log('[App] Got resource:', resource, 'contents:', resource?.getContents?.()?.length)
    if (resource) {
      // Attach live validation and run initial validation immediately
      const attached = await problemsService.attachTo(resource, { validateImmediately: true })
      console.log('[App] attachTo result:', attached)
      if (attached) {
        console.log('[App] Live OCL validation enabled for loaded instances')

        // Open Problems panel if there are errors
        if (problemsService.hasErrors.value) {
          console.log('[App] Validation errors found, opening Problems panel')
          if (layoutStateService.value) {
            const layout = layoutStateService.value.useLayoutState()
            layout.setPanelAreaVisible(true)
          }
        }
      }
      // Check for unresolved proxy references
      const proxyCount = await problemsService.checkUnresolvedProxies(resource)
      if (proxyCount > 0) {
        console.warn(`[App] Found ${proxyCount} unresolved proxy references`)
      }
    } else {
      console.warn('[App] No resource available for live validation')
    }
  }
}

// Workspace content (for later parsing)
const workspaceContent = ref<string | null>(null)

// Current workspace entry (for saving)
const currentWorkspaceEntry = ref<any | null>(null)

// Handle perspective change from activity bar
function handlePerspectiveChange(perspectiveId: string) {
  console.log('handlePerspectiveChange:', perspectiveId)

  if (!layoutStateService.value) {
    console.warn('Layout state service not available')
    return
  }

  const layout = layoutStateService.value.useLayoutState()

  // Update perspective manager state using proper method
  if (perspectiveManager.value) {
    perspectiveManager.value.setCurrentPerspectiveId(perspectiveId)
  }

  // Also update legacy perspective service
  if (perspective.value) {
    perspective.value.switchTo(perspectiveId)
  }

  /*
   * Eine Perspektive waehlt nur noch den Navigator oben links. Sie baut nichts
   * auf: Die Flaeche steht, und was in ihr zu sehen ist, bestimmt der Tab.
   */
  // Chosen by hand: what the perspective puts in the middle comes forward too
  waehleNavigator(layout, perspectiveId, true)
}

/**
 * Welcher Navigator oben links steht — mehr entscheidet eine Perspektive nicht.
 *
 * Welches Panel das ist, sagt die Perspektive selbst: das erste, das sie links
 * haben wollte. Der Explorer ist die Ausnahme, weil er der Anwendung gehoert
 * und nicht aus der Registry kommt.
 */
function waehleNavigator(layout: any, perspectiveId: string, mitteNachVorn = false): void {
  /*
   * Eine abgeloeste Perspektive ist keine mehr.
   *
   * `model-editor` fuehrt in ihrem Layout den Instanzbaum links und die
   * Eigenschaften in der Mitte. Wird sie noch irgendwo aktiviert — ein
   * Workspace, der sich oeffnet, ein Plugin, das umschaltet —, dann wanderte
   * der Baum nach oben links und ein Properties-Tab trat neben die Datei. Die
   * Ansicht, die sie abloest, sagt selbst, dass es diese Perspektive nicht
   * mehr gibt; also wird sie hier auch nicht mehr aufgebaut.
   */
  const abgeloest: string[] = tsm.getService<any>('gene.editor.context')?.abgeloestePerspektiven?.() ?? []
  if (abgeloest.includes(perspectiveId)) return

  const navigatorId = perspectiveId === 'explorer'
    ? 'file-explorer'
    : navigatorPanelId(perspectiveId)
  if (!navigatorId) return

  holePanelNachOben(layout, perspectiveId, navigatorId)
  oeffnePerspektivMitte(layout, perspectiveId, mitteNachVorn)

  // Nur was wirklich oben links liegt — sonst zeigt die Auswahl ins Leere
  const obenLinks = (layout.state.panels ?? []).find((p: any) => p.id === navigatorId)
  if (obenLinks?.location !== 'primary') return
  layout.selectPanel(navigatorId, 'primary')
  layout.setPrimarySidebarVisible(true)
}

/**
 * Opens a file in a view that brings its own tab component.
 *
 * The plugin keeps the file's document per tab and shows it from there; the
 * opener only hands the document over and names the tab. No service per file
 * type any more - with one, the second file of a kind overwrote the first - and
 * no perspective to switch.
 *
 * @returns true when a tab came to be.
 */
function oeffneAnsichtTab(opts: {
  editorId: string
  tabId: string
  titel: string
  icon: string
  componentsService: string
  component: string
  composablesService: string
  document: unknown
}): boolean {
  const layout = layoutStateService.value?.useLayoutState()
  const Tab = tsm.getService<any>(opts.componentsService)?.[opts.component]
  const store = tsm.getService<any>(opts.composablesService)
  if (!layout || !Tab || !store?.setTabDocument) {
    console.warn('[App] Ansicht nicht verfuegbar', {
      editor: opts.editorId, layout: !!layout, tab: !!Tab, store: !!store?.setTabDocument
    })
    return false
  }

  store.setTabDocument(opts.tabId, opts.document)
  verdrahteTabSchliessen(layout)
  holeEditorFront().bindTab(opts.tabId, opts.editorId, (opts.document as { filePath?: string } | null)?.filePath)

  layout.openEditor({
    id: opts.tabId,
    title: opts.titel,
    icon: opts.icon,
    component: markRaw(Tab),
    props: { tabId: opts.tabId }
  })
  return true
}

/**
 * Was eine Perspektive in die Mitte stellen wollte, wird ein Tab.
 *
 * Der Atlas zeigt, warum: Seine Transitions, der Schema-Explorer und die
 * Details sind drei Ansichten nebeneinander — als Perspektive waren sie an
 * einen Aufbau gebunden, der alles andere mitriss. Als Tabs stehen sie neben
 * dem, was sonst offen ist.
 *
 * Ein schon offener Tab wird nicht nach vorn geholt: Wer die Perspektive
 * wechselt, will den Navigator, nicht zwingend einen anderen Tab.
 */
function oeffnePerspektivMitte(layout: any, perspectiveId: string, nachVorn = false): void {
  const perspektive = perspectiveManager.value?.registry?.get?.(perspectiveId)
  const mitte: string[] = perspektive?.defaultLayout?.center ?? []
  if (mitte.length === 0) return

  const panelRegistry = tsm.getService('ui.registry.panels') as any
  const verfuegbar = panelRegistry?.getForPerspective?.(perspectiveId) ?? []
  const offen = new Set((layout.state.editorTabs ?? []).map((t: any) => t.id))
  const zuvorAktiv = layout.state.activeEditorTabId

  for (const panelId of mitte) {
    if (offen.has(panelId)) continue
    const panel = verfuegbar.find((p: any) => p.id === panelId)
    if (!panel) continue
    layout.openEditor({
      id: panel.id,
      title: panel.title,
      icon: panel.icon,
      component: markRaw(panel.component),
      closable: panel.closable ?? true
    })
  }

  if (nachVorn) {
    // Chosen by hand: the perspective's own tab comes forward
    const erster = mitte.find((id: string) => (layout.state.editorTabs ?? []).some((t: any) => t.id === id))
    if (erster) layout.selectEditor?.(erster)
    return
  }
  // openEditor brought the new tab forward - not wanted when only the navigator changed
  if (zuvorAktiv) layout.selectEditor?.(zuvorAktiv)
}

/** Das Panel, das eine Perspektive links stehen haben wollte. */
function navigatorPanelId(perspectiveId: string): string | undefined {
  const perspektive = perspectiveManager.value?.registry?.get?.(perspectiveId)
  return perspektive?.defaultLayout?.left?.[0]
}

/**
 * Das Navigator-Panel eines Plugins in die Flaeche holen.
 *
 * Bisher tat das `switchTo`, und zwar mit `clearAll()` davor — damit war die
 * uebrige Flaeche weg. Hier wird nur ergaenzt; `registerPanel` ersetzt bei
 * gleicher Id, ein zweiter Aufruf kostet also nichts.
 */
function holePanelNachOben(layout: any, perspectiveId: string, panelId: string): void {
  if (layout.state.panels?.some((p: any) => p.id === panelId)) return
  const panelRegistry = tsm.getService('ui.registry.panels') as any
  const panel = panelRegistry?.getForPerspective?.(perspectiveId)?.find((p: any) => p.id === panelId)
  if (!panel) return
  layout.registerPanel({
    id: panel.id,
    title: panel.title,
    icon: panel.icon,
    component: markRaw(panel.component),
    location: 'primary'
  })
}

// Handle object selection in instance tree
function handleObjectSelect(obj: any) {
  // Properties panel updates automatically via shared state
}

// Handle search result selection - navigate to object or set reference
function handleSearchNavigate(hit: any) {
  // SearchHit has .object property with the actual EObject
  const obj = hit?.object || hit
  console.log('[App] Navigating to search result:', obj)

  // If this is reference search mode, call the callback instead of navigating
  if (referenceSearchCallback.value) {
    referenceSearchCallback.value(obj)
    referenceSearchCallback.value = null
    referenceSearchFeature.value = null
    referenceSearchSourceObject.value = null
    referenceSearchOclConstraint.value = null
    searchResource.value = null
    referenceSearchCandidates.value = null
    showSearchDialog.value = false
    return
  }

  // Regular navigation - in the instance file in front
  vorderesInstanzDokument()?.instance?.selectObject?.(obj)
}

// Handle reference search request from PropertiesPanel
async function handleReferenceSearch(feature: any, resource: any, callback: (obj: any) => void, candidates?: any[]) {
  console.log('[App] Opening search for reference:', feature.getName())
  referenceSearchFeature.value = feature
  referenceSearchCallback.value = callback
  searchResource.value = resource
  referenceSearchCandidates.value = candidates ? markRaw(candidates) : null

  // The source object (whose reference is being set): the selection of the file in front
  referenceSearchSourceObject.value =
    vorderesInstanzDokument()?.instance?.selectedObject?.value
    ?? vorderesMetamodell()?.selectedElement?.value
    ?? null

  // OCL referenceFilter: from the annotation on the reference, else from a
  // loaded constraint file (.c-ocl, role REFERENCE_FILTER) for the owner's class
  referenceSearchOclConstraint.value =
    getOclReferenceFilter(feature) ?? (await coclReferenceFilterFor(referenceSearchSourceObject.value, feature))
  if (referenceSearchOclConstraint.value) {
    console.log('[App] Found OCL referenceFilter:', referenceSearchOclConstraint.value)
  }

  showSearchDialog.value = true
}

/**
 * The reference filter a constraint file declares for this reference of the
 * owner's class - tried with the qualified name (package.Class) first.
 */
async function coclReferenceFilterFor(owner: any, feature: any): Promise<string | null> {
  const eClass = owner?.eClass?.()
  const featureName = feature?.getName?.()
  if (!eClass || !featureName || !problemsService.getCoclReferenceFilter) return null
  const className = eClass.getName?.()
  const packageName = eClass.getEPackage?.()?.getName?.()
  const qualified = packageName ? `${packageName}.${className}` : className
  return (await problemsService.getCoclReferenceFilter(qualified, featureName))
    ?? (await problemsService.getCoclReferenceFilter(className, featureName))
    ?? null
}

// Handle show problems request (from OCL blocked assignment)
function handleShowProblems() {
  console.log('[App] Show problems panel requested')
  // Open bottom panel area and select problems tab
  if (layoutStateService.value) {
    const layout = layoutStateService.value.useLayoutState()
    layout.setPanelAreaVisible(true)
    layout.selectPanel('ocl-problems', 'panel')
  }
}

// Handle creating an instance from a class in Model Browser
function handleCreateInstance(classInfo: any) {
  console.log('Creating instance of class:', classInfo.name)

  if (!classInfo.eClass) {
    console.error('No eClass in classInfo')
    return
  }

  const eClass = classInfo.eClass

  // Create instance using factory
  const factory = eClass.getEPackage().getEFactoryInstance()
  const newObj = factory.create(eClass)

  console.log('Created instance:', newObj)

  // Into the instance file in front
  const dokument = vorderesInstanzDokument()
  if (dokument?.instance?.addRootObject) dokument.instance.addRootObject(newObj)
  else console.warn('[App] Keine Instanzdatei vorn - nichts, wohin die Instanz gehoert')
}

// Handle adding a model (.ecore file) to the workspace
function handleModelAdd(entry: FileEntryLike, content: string): Promise<void> {
  return handleModelsAdd([{ entry, content }])
}

/**
 * Adds models (.ecore) to the workspace - one or many. All are loaded before
 * any is declared, the workspace is saved once, and what failed shows up in
 * the problems panel instead of only on the console.
 */
async function handleModelsAdd(items: { entry: FileEntryLike; content: string }[], unreadable: string[] = []) {
  const loadEcoreFile = modelBrowserComposables.value?.loadEcoreFile
  if (!loadEcoreFile) {
    console.warn('Model browser composables not available')
    return
  }
  const editorConfig = getGlobalEditorConfig()
  const registry = tsm.getService<any>('ui.model-browser.composables')?.useSharedModelRegistry?.()
  const isLoaded = (path: string) =>
    ((registry?.userPackages?.value ?? []) as any[]).some((info) => info.sourceFile === path)

  isLoadingModel.value = true
  loadingModelName.value = items[0]?.entry.name ?? ''
  // Wait for Vue to render the loading overlay
  await new Promise(resolve => setTimeout(resolve, 100))

  try {
    const result = await addModels(items, {
      // Declared and loaded: nothing to do. Declared but not loaded is loaded again.
      isDeclared: (path) => !!editorConfig?.findModelSourceByLocation?.(path) && isLoaded(path),
      load: (content, path) => loadEcoreFile(content, path),
      register: (ePackage) => problemsService.registerPackage(ePackage as any),
      declare: (path, name) => {
        editorConfig?.addModelSource(path, name, { registerPackages: true, enabled: true })
      },
      save: async () => {
        const geneFS = tsm.getService('gene.filesystem')
        if (!geneFS || !editorConfig?.workspaceFileEntry?.value) return
        try {
          await editorConfig.saveToFileSystem(async (fileEntry: any, content: string) => {
            await geneFS.writeTextFile(fileEntry, content)
          })
        } catch (e) {
          console.warn('Failed to auto-save workspace:', e)
        }
      },
      reloadInstances: async (sourceIds) => {
        for (const sourceId of sourceIds) await reloadFailedInstanceFiles(sourceId)
      },
      onProgress: (position, total, name) => {
        loadingModelName.value = total > 1 ? `${position}/${total} ${name}` : name
      },
    })
    console.log('[App] Models added:', result.added.length, 'skipped:', result.skipped.length, 'failed:', result.failed.length)

    const failed = [
      ...unreadable.map((path) => ({ path, error: 'Datei nicht lesbar' })),
      ...result.failed,
    ]
    for (const { path, error } of failed) {
      problemsService.addIssue({
        severity: 'error',
        message: `Modell nicht hinzugefügt: ${error}`,
        source: 'general',
        objectLabel: path.split('/').pop() || path,
        eClassName: 'Modell',
        filePath: path,
      })
    }
    if (failed.length > 0) handleShowProblems()
  } catch (e: any) {
    console.error('Failed to add models:', e)
  } finally {
    isLoadingModel.value = false
    loadingModelName.value = ''
  }
}

// Handle opening .ecore file in Metamodeler
let schliessenVerdrahtet = false

/**
 * Gibt Instanz und Kontext frei, wenn ein Dateitab wirklich geschlossen wird.
 *
 * Bewusst am Ereignis und nicht am Zustand: ein Perspektivwechsel raeumt die
 * Leiste ebenfalls (clearAll), die Dateien bleiben dabei aber offen.
 */
/*
 * Which tab is in front, and which view carries it - for commands and the
 * menu bar, never for panels. Resolved per call: the context service comes
 * from ui-instance-tree and may arrive after this surface.
 */
let editorFront: EditorFrontService | null = null
function holeEditorFront(): EditorFrontService {
  if (!editorFront) {
    editorFront = createEditorFront({
      editorArtById: (editorId) =>
        tsm.getService<any>('gene.editor.context')?.alleEditorArten?.().find((a: any) => a.id === editorId)
    })
    tsm.registerService('gene.editor.front', editorFront)
  }
  return editorFront
}

/**
 * The document of the instance tab in front - for commands, never for panels.
 *
 * Search, validation, "create instance", "show the object of this problem"
 * act on the file in front. They ask here, explicitly, at the moment they run.
 * Nothing is switched: the front service knows the tab, the tab knows its
 * document.
 */
/**
 * Whether a tab shows a file of the workspace - those close when it is left.
 * Files are bound to the front service when opened; the instance builder's
 * object tabs are not, they are recognised by their id.
 */
function isWorkspaceFileTab(tabId: string): boolean {
  return holeEditorFront().editorIdOf(tabId) !== undefined
    || tabId.startsWith('instance-') || tabId.startsWith('new-instance-')
}

/** Whether an instance tab holds changes not yet written to its file. */
function instanceTabModified(tabId: string): boolean {
  const itc: any = instanceTreeComposables.value
  if (!itc?.offeneInstanzTabIds?.().includes(tabId)) return false
  const resources: any[] = itc.getSharedResources?.(itc.instanzTabDokument?.(tabId)) ?? []
  return resources.some((r) => !!r.isModified?.())
}

function vorderesInstanzDokument(): any | null {
  const front = holeEditorFront()
  const tabId = front.frontTabId()
  const itc: any = instanceTreeComposables.value
  // Any tab that holds an instance document - the instance editor's, the CWM editor's
  if (!tabId || !itc?.offeneInstanzTabIds?.().includes(tabId)) return null
  return itc.instanzTabDokument?.(tabId) ?? null
}

/** The metamodeler of the metamodel tab in front - for commands, see above. */
function vorderesMetamodell(): any | null {
  const front = holeEditorFront()
  const tabId = front.frontTabId()
  if (!tabId || front.editorIdOf(tabId) !== 'metamodel') return null
  return (metamodelerComposables.value as any)?.metamodelerFuerTab?.(tabId) ?? null
}

/** The primary resource of the instance file in front, if any. */
function vordereInstanzResource(): any | null {
  const dokument = vorderesInstanzDokument()
  if (!dokument) return null
  return (instanceTreeComposables.value as any)?.getSharedResource?.(dokument) ?? null
}

/** The loaded resource of a file, in whichever open tab it lives. */
function findeResourceZurDatei(filePath: string): any | null {
  const itc: any = instanceTreeComposables.value
  if (!itc) return null
  const dokumente = [
    ...((itc.offeneInstanzTabIds?.() ?? []) as string[]).map((id) => itc.instanzTabDokument?.(id)),
    undefined
  ]
  for (const dokument of dokumente) {
    const treffer = (itc.getSharedResources?.(dokument) ?? []).find(
      (r: any) => String(r.getURI?.() ?? '') === filePath
    )
    if (treffer) return treffer
  }
  return null
}

function verdrahteTabSchliessen(layout: any): void {
  if (schliessenVerdrahtet || !layout.onEditorClosed) return
  schliessenVerdrahtet = true
  layout.onBeforeEditorClose?.((tabId: string) => {
    const itc: any = instanceTreeComposables.value
    // Synchronous for every tab that loses nothing - no dialog, no delay
    if (!(itc?.instanzTabUngesichertReferenziert?.(tabId)?.length > 0)) return true
    return mayCloseTab(tabId)
  })
  layout.onEditorClosed((tabId: string) => {
    metamodelerComposables.value?.tabGeschlossen?.(tabId)
    ;(instanceTreeComposables.value as any)?.instanzTabGeschlossen?.(tabId)
    // The file editors keep one document per tab - let them forget it
    for (const svc of ['ui.cocl-editor.composables', 'ui.transformation.composables', 'ui.dmn-editor.composables', 'ui.xml-editor.composables', 'ui.pdf-viewer.composables', 'ui.md-viewer.composables']) {
      tsm.getService<any>(svc)?.closeTabDocument?.(tabId)
    }
    holeEditorFront().releaseTab(tabId)
  })
}

/**
 * Opens an instance file as its own tab.
 *
 * The tab is a surface with its own context: `InstanceEditorTab` builds it
 * from the tab's document and hands it to tree, properties and browser inside.
 * The opener only names the tab and which view carries it - nothing of the
 * file is registered with the frame.
 */
function oeffneInstanzTab(tabId: string, titel: string): void {
  const layout = layoutStateService.value?.useLayoutState()
  const InstanceEditorTab = tsm.getService<any>('ui.instance-tree.components')?.InstanceEditorTab
  if (!layout || !InstanceEditorTab) {
    console.warn('[App] Instanz-Tab nicht verfuegbar', { layout: !!layout, InstanceEditorTab: !!InstanceEditorTab })
    return
  }
  verdrahteTabSchliessen(layout)
  holeEditorFront().bindTab(tabId, 'instance', tabId.replace(/^instance:/, ''))

  layout.openEditor({
    id: tabId,
    title: titel,
    icon: 'pi pi-file-edit',
    component: markRaw(InstanceEditorTab),
    props: { tabId }
  })
}

/**
 * Opens a metamodel as its own tab - see `oeffneInstanzTab`.
 *
 * The instance to show is the tab's own (`metamodelerFuerTab(tabId)`); the
 * tab component resolves it from the id, so nothing is passed along.
 */
function oeffneMetamodellTab(tabId: string, titel: string): void {
  const layout = layoutStateService.value?.useLayoutState()
  const MetamodelEditorTab = tsm.getService<any>('ui.metamodeler.components')?.MetamodelEditorTab
  if (!layout || !MetamodelEditorTab) {
    console.warn('[App] Metamodell-Tab nicht verfuegbar', { layout: !!layout, MetamodelEditorTab: !!MetamodelEditorTab })
    return
  }
  verdrahteTabSchliessen(layout)
  holeEditorFront().bindTab(tabId, 'metamodel', tabId.replace(/^metamodel:/, ''))

  layout.openEditor({
    id: tabId,
    title: titel,
    icon: 'pi pi-sitemap',
    component: markRaw(MetamodelEditorTab),
    props: { tabId }
  })
}

async function handleMetamodelEdit(entry: any, content: string) {
  console.log('[App] Opening metamodel in editor:', entry.name)

  // Composables are otherwise only fetched lazily when the Metamodeler perspective
  // is first activated (setupMetamodelerPerspective). Editing a model happens before
  // that switch, so fetch on demand here instead of bailing on first use.
  if (!metamodelerComposables.value) {
    const mmc = tsm.getService<any>('ui.metamodeler.composables')
    if (mmc) metamodelerComposables.value = mmc
  }

  if (!metamodelerComposables.value?.useSharedMetamodeler) {
    console.warn('[App] Metamodeler composables not available')
    return
  }

  const fileHandle = entry.handle as FileSystemFileHandle | undefined

  // Legacy file with absolute self-nsURI hrefs → offer repair BEFORE loading.
  // Loading the dirty content either crashes the XMI loader or silently resolves
  // references to foreign registry instances (→ cross-resource nsURI hrefs on
  // save), so this must be content-driven, not gated on a load error.
  // The repair util lives with the loader (ui-model-browser), not the metamodeler.
  const mb = (modelBrowserComposables.value as any) ?? tsm.getService<any>('ui.model-browser.composables')
  if (mb?.needsLegacyHrefRepair?.(content)) {
    repairPending = { entry, content, fileHandle }
    repairPromptName.value = entry.name || entry.path || 'Metamodell'
    repairPromptVisible.value = true
    return
  }

  /*
   * Jede Datei bekommt ihren eigenen Tab mit eigener Metamodeler-Instanz.
   * Der Tab, der vorn liegt, bestimmt, was Baum, Eigenschaften und Modelle
   * zeigen — er traegt die Ansicht.
   */
  const mmc = metamodelerComposables.value
  const tabId: string = mmc.tabIdFuer?.(entry.path) ?? `metamodel:${entry.path}`
  const metamodeler = mmc.metamodelerFuerTab?.(tabId) ?? mmc.useSharedMetamodeler()

  let packageInfo: { name: string; nsURI: string } | null = null
  let loadError: any = null
  try {
    packageInfo = await metamodeler.loadFromEcoreString(content, entry.path, fileHandle)
  } catch (e: any) {
    loadError = e
    console.error('[App] Metamodel load failed:', e)
  }

  if (packageInfo) {
    console.log('[App] Metamodel loaded:', packageInfo.name, packageInfo.nsURI)
    oeffneMetamodellTab(tabId, entry.name || packageInfo.name)
    return
  }

  // Load failed for a non-legacy reason — surface it (no longer a silent log).
  showMetamodelLoadError(entry, String(loadError?.message ?? loadError ?? 'Unbekannter Fehler'))
}

// Publish a file from the explorer: a model goes up as schema, an instance file as object
function handleAtlasPublish(entry: any, content: string) {
  const kind = /\.xmi$/i.test(entry.name ?? '') ? 'object' : 'schema'
  openAtlasUploadDialog(content, entry.name, kind)
}

// Register metamodel preview function as TSM service (used by Atlas Browser)
tsm.registerService('gene.metamodel.preview', (content: string, name: string) => {
  console.log('[App] Opening metamodel from Atlas:', name)
  handleMetamodelEdit({ name, path: `atlas://${name}.ecore` }, content)
})

/**
 * Reload XMI files that previously failed to load (due to missing models)
 */
async function reloadFailedInstanceFiles(sourceId: string) {
  // Get all XMI parser errors from the problems panel
  const xmiParserIssues = problemsService.issues.value.filter(
    (issue: any) => issue.source === 'xmi-parser'
  )

  if (xmiParserIssues.length === 0) {
    return
  }

  // Get unique file paths
  const failedFilePaths = [...new Set(xmiParserIssues.map((issue: any) => issue.filePath))]
  console.log('[App] Found', failedFilePaths.length, 'failed XMI file(s) to retry:', failedFilePaths)

  // Get file system
  const fileSystem = tsm.getService('gene.filesystem')
  if (!fileSystem) {
    console.warn('[App] File system not available for reloading')
    return
  }

  // Try to reload each failed file
  for (const filePath of failedFilePaths) {
    if (!filePath) continue

    try {
      // Find the file entry
      const fileEntry = fileSystem.getFileByPath(sourceId, filePath)
      if (!fileEntry) {
        // Try with just the filename
        const filename = filePath.split('/').pop()
        const altEntry = fileSystem.getFileByPath(sourceId, filename)
        if (!altEntry) {
          console.warn('[App] Could not find file to reload:', filePath)
          continue
        }
        // Read and reload
        const content = await fileSystem.readTextFile(altEntry)
        await handleInstanceAdd({ name: filename, path: filePath, sourceId }, content)
      } else {
        // Read and reload
        const content = await fileSystem.readTextFile(fileEntry)
        await handleInstanceAdd({ name: fileEntry.name, path: filePath, sourceId }, content)
      }
    } catch (e) {
      console.warn('[App] Failed to reload:', filePath, e)
    }
  }
}

// Handle adding instances (.xmi file) to the workspace
/**
 * Installs the route for missing metamodels before loading - from the
 * contributed metamodel sources (the Atlas plugin, when loaded).
 *
 * Since @emfts/core 0.3 the loader fetches them itself (emf.ts#88): it collects
 * the unknown nsURIs, gets them through the resource set's URI converter and
 * parses again. All that is said here is where it may look.
 *
 * Returns where it looks, for the message afterwards.
 */
async function prepareMetamodelResolution(
  entry: any,
  filePath: string
): Promise<{ searched: string[] }> {
  try {
    const setup = await prepareMetamodelConverter(
      entry,
      metamodelSources.items.value,
      (instanceTreeComposables.value as any)?.setPackageURIConverter
    )
    console.log(
      '[App] Metamodell-Aufloesung fuer', entry?.name || filePath,
      '- Fundstellen:', setup.searched.join(' | ') || '(keine)',
      setup.note ? `- ${setup.note}` : ''
    )
    return { searched: setup.searched }
  } catch (e) {
    console.warn('[App] Metamodell-Aufloesung liess sich nicht einhaengen:', e)
    return { searched: [] }
  }
}

/**
 * Die Metamodelle der geladenen Instanz auch als Modelle fuehren.
 *
 * Der Loader braucht sie nur in der Package-Registry, und genau dorthin legt
 * sie sein URIConverter. Der Model Browser fuehrt aber eine eigene Liste, und
 * der Editor fragt *die*, welche Klassen zu einer Referenz passen — ein so
 * geholtes Metamodell liesse das "Add Child"-Menue bei jedem abstrakten Typ
 * leer (#155).
 */
async function registerMetamodelsAsModels(filePath: string): Promise<void> {
  try {
    const mb =
      (modelBrowserComposables.value as any) ?? tsm.getService<any>('ui.model-browser.composables')
    const resource = findeResourceZurDatei(filePath)
    if (!resource) return
    const registered = registerUsedModels(resource, { modelBrowserComposables: mb })
    if (registered.length > 0) {
      console.log('[App] Metamodelle als Modelle registriert:', registered.join(', '))
      for (const nsURI of registered) {
        const info = mb?.useSharedModelRegistry?.()?.allPackages?.value?.find(
          (p: any) => p.nsURI === nsURI
        )
        if (info?.ePackage) await problemsService.registerPackage(info.ePackage)
      }
    }
  } catch (e) {
    console.warn('[App] Metamodelle liessen sich nicht als Modelle registrieren:', e)
  }
}

/**
 * What the loader could not resolve belongs in the problems panel — with the
 * nsURI and the providers searched, otherwise only the prefix from the parser
 * error is left.
 */
function reportMissingPackages(
  missing: string[] | undefined,
  searched: string[],
  entry: any,
  filePath: string
): void {
  if (!missing?.length) return
  const where = searched.length > 0 ? ` (durchsucht: ${searched.join(' | ')})` : ''
  console.warn('[App] Metamodell nicht gefunden:', missing.join(', '), where)
  for (const nsURI of missing) {
    problemsService.addIssue({
      severity: 'error',
      message: `Metamodell nicht gefunden: ${nsURI}${where}`,
      source: 'xmi-parser',
      objectLabel: entry?.name || filePath.split('/').pop() || filePath,
      eClassName: 'XMI Parser',
      filePath
    })
  }
}

/**
 * Another view on an instance file - the CWM editor - loads through the same
 * path, under its own tab id and with its own tab component.
 */
interface InstanzAnsicht {
  tabId: string
  oeffne: (tabId: string, titel: string) => void
}

async function handleInstanceAdd(entry: any, content: string, mode: 'STANDALONE' | 'MERGE' | 'REPLACE' = 'STANDALONE', ansicht?: InstanzAnsicht) {
  console.log('[App] Adding instances to workspace:', entry.name, 'content length:', content?.length)

  const itc: any = instanceTreeComposables.value
  if (!itc?.loadInstancesFromXMI) {
    console.warn('[App] Instance tree composables not available')
    return
  }

  /*
   * No question how to open: every file gets a tab of its own, so "alone or
   * together with other files in one editor" does not arise. Merging into the
   * document in front is still there for whoever asks for it explicitly.
   */

  /*
   * The CWM views of one file share one model: a view opened while another
   * holds the file - or opened again - works on that model as it is, unsaved
   * changes included, instead of parsing the text anew into a second copy.
   * Its validation goes on as it is, so nothing is cleared or attached here.
   */
  if (mode === 'STANDALONE' && ansicht?.tabId && itc.geteiltesModellUebernehmen?.(ansicht.tabId)) {
    ;(ansicht.oeffne ?? oeffneInstanzTab)(ansicht.tabId, entry.name || entry.path)
    return
  }
  // The workspace file is never loaded as an instance file - only a view over the workspace names it
  if (entry.path && entry.path === currentWorkspaceEntry.value?.path) {
    console.warn('[App] The workspace file is not an instance file:', entry.path)
    return
  }
  // A file of the workspace document is not loaded a second time - its tab shares the resource
  const ownTabId: string | null = itc.instanzTabIdFuer?.(entry.path) ?? null
  if (mode === 'STANDALONE' && !ansicht && ownTabId && itc.geteiltesModellUebernehmen?.(ownTabId)) {
    oeffneInstanzTab(ownTabId, entry.name || entry.path)
    return
  }

  // Clear previous errors for this file
  problemsService.clearIssuesForFile(entry.path)

  // Where the loader may fetch missing metamodels from
  const resolution = await prepareMetamodelResolution(entry, entry.path)
  // What the file declares and nobody registered yet: the workspace's .ecore files come first
  await resolveDeclaredMetamodels(content, entry)

  /*
   * Jede Datei bekommt ihren eigenen Tab mit eigenem Dokument, und die Lader
   * bekommen dieses Dokument ausdruecklich mit — nichts arbeitet mehr auf
   * „dem vorderen". Beim Zusammenfuehren (MERGE) ist es das Dokument des Tabs,
   * der gerade vorn liegt.
   */
  const instanzTabId: string | null = mode === 'MERGE'
    ? null
    : (ansicht?.tabId ?? itc.instanzTabIdFuer?.(entry.path) ?? null)
  const oeffne = ansicht?.oeffne ?? oeffneInstanzTab
  const dokument = instanzTabId
    ? itc.instanzTabDokument?.(instanzTabId)
    : (vorderesInstanzDokument() ?? undefined)

  /*
   * A file with nothing in it yet - just created in the explorer - has
   * nothing to parse. It opens as an empty document at its path; roots come
   * from the model browser, and saving writes the file.
   */
  if (instanzTabId && dokument && content.trim() === '') {
    dokument.instance.createEmptyResourceAt?.(entry.path)
    joinWorkspaceDocument(dokument, entry.path)
    oeffne(instanzTabId, entry.name || entry.path)
    return
  }

  try {
    console.log('[App] Calling instance load, mode:', mode)
    let result: any
    if (mode === 'STANDALONE') {
      result = await itc.loadResourceStandalone(content, entry.path, { replace: true }, dokument)
    } else if (mode === 'REPLACE') {
      itc.setSharedResource?.(null, dokument)
      result = await itc.loadInstancesFromXMI(content, entry.path, dokument)
    } else {
      // MERGE — add as a new resource to the document in front
      result = await itc.loadInstancesFromXMI(content, entry.path, dokument)
    }
    console.log('[App] Instances loaded from:', entry.name, 'count:', result.loadedCount, 'errors:', result.errors.length)
    if (instanzTabId) oeffne(instanzTabId, entry.name || entry.path)
    reportMissingPackages(result.missingPackages, resolution.searched, entry, entry.path)
    // Was der Loader geholt hat, gehoert auch in die Modell-Liste (#155)
    await registerMetamodelsAsModels(entry.path)

    console.log('[App] Instance tree after load - treeNodes:', dokument?.instance?.treeNodes?.value?.length)

    // Report any parsing errors/warnings to Problems panel
    if (result.errors.length > 0) {
      const issues = result.errors.map(err => ({
        severity: result.loadedCount > 0 ? 'warning' as const : 'error' as const,
        message: err.message,
        source: 'xmi-parser' as const,
        objectLabel: entry.name,
        eClassName: 'XMI Parser',
        filePath: entry.path,
        line: err.line,
        column: err.column
      }))

      problemsService.addIssues(issues)
      console.log('[App] Added', issues.length, 'XMI parser issue(s) to Problems panel')

      // Show the panel area to make errors visible
      if (layoutStateService.value) {
        const layout = layoutStateService.value.useLayoutState()
        layout.setPanelAreaVisible(true)
      }
    }

    // Add to EditorConfig for persistence (only if some objects loaded)
    if (result.loadedCount > 0) {
      /*
       * Adding instances means wanting to see them. The metamodel route does
       * the same (handleMetamodelEdit switches to the metamodeler); coming
       * from the Atlas browser you used to stay put and had to switch the
       * perspective by hand.
       */
      if (currentPerspective.value !== 'model-editor') {
        handlePerspectiveChange('model-editor')
      }

      // A file not yet in the open workspace joins it only if the user wants it there
      const editorConfig = getGlobalEditorConfig()
      if (editorConfig && await wantsInWorkspace(editorConfig, entry)) {
        editorConfig.addInstanceSource(entry.path, entry.name, {
          enabled: true
        })
        console.log('Instance source added to EditorConfig:', entry.path)
        joinWorkspaceDocument(dokument, entry.path)
      }

      // Enable live OCL validation on loaded objects and validate immediately
      console.log('[App] handleInstanceAdd - enabling live validation...')
      if (instanceTreeComposables.value?.getSharedResource) {
        const resource = instanceTreeComposables.value.getSharedResource(dokument)
        console.log('[App] handleInstanceAdd - resource:', resource, 'contents:', resource?.getContents?.()?.length)
        if (resource) {
          // Attach and validate immediately
          const attached = await problemsService.attachTo(resource, { validateImmediately: true })
          console.log('[App] handleInstanceAdd - attachTo result:', attached)
          if (attached) {
            console.log('[App] Live OCL validation enabled for loaded instances')

            // Open Problems panel if there are errors
            if (problemsService.hasErrors.value) {
              console.log('[App] Validation errors found, opening Problems panel')
              if (layoutStateService.value) {
                const layout = layoutStateService.value.useLayoutState()
                layout.setPanelAreaVisible(true)
              }
            }
          }
          // Check for unresolved proxy references
          const proxyCount = await problemsService.checkUnresolvedProxies(resource)
          if (proxyCount > 0) {
            console.warn(`[App] Found ${proxyCount} unresolved proxy references`)
          }
        } else {
          console.warn('[App] handleInstanceAdd - No resource for live validation')
        }
      }
    }
  } catch (e: any) {
    console.error('Failed to add instances:', e)

    // Parse error message to extract line/column info
    // Typical format: "[Line X, Col Y] message"
    const errorMsg = e.message || String(e)
    const issues: Array<{
      severity: 'error' | 'warning' | 'info'
      message: string
      source: 'xmi-parser'
      objectLabel: string
      eClassName: string
      filePath: string
      line?: number
      column?: number
    }> = []

    // Try to extract multiple errors from the message
    const lines = errorMsg.split('\n')
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue

      // Parse line/col info: [Line X, Col Y]
      const lineColMatch = trimmed.match(/\[Line\s*(\d+),?\s*Col\s*(\d+)\]\s*(.*)/i)
      if (lineColMatch) {
        issues.push({
          severity: 'error',
          message: lineColMatch[3] || trimmed,
          source: 'xmi-parser',
          objectLabel: entry.name,
          eClassName: 'XMI Parser',
          filePath: entry.path,
          line: parseInt(lineColMatch[1], 10),
          column: parseInt(lineColMatch[2], 10)
        })
      } else {
        // No line/col info, add as general error
        issues.push({
          severity: 'error',
          message: trimmed,
          source: 'xmi-parser',
          objectLabel: entry.name,
          eClassName: 'XMI Parser',
          filePath: entry.path
        })
      }
    }

    // Add issues to Problems panel
    if (issues.length > 0) {
      problemsService.addIssues(issues)
      console.log('[App] Added', issues.length, 'XMI parser error(s) to Problems panel')

      // Show the panel area to make errors visible
      if (layoutStateService.value) {
        const layout = layoutStateService.value.useLayoutState()
        layout.setPanelAreaVisible(true)
      }
    }
  }
}

// Handle adding C-OCL constraints (.c-ocl file) to the workspace
/**
 * Lets the metamodel resolver supply what an instance file declares and the
 * registry lacks - a .ecore lying in the workspace without being listed as a
 * model source, say. The loader itself only knows the registry and the Atlas
 * converter; eventatlas.xmi next to its deployment.ecore failed on that.
 */
async function resolveDeclaredMetamodels(content: string, entry: unknown): Promise<void> {
  const resolver = tsm.getService<any>('gene.metamodel.resolver')
  const nsURIs = nsUrisDeclaredIn(content)
  if (!resolver || nsURIs.length === 0) return
  try {
    const result = await resolver.resolve(nsURIs, entry)
    if (result.missing.length > 0) {
      console.log('[App] Metamodelle nicht auffindbar:', result.missing.join(', '), '- durchsucht:', result.searched.join(' | ') || '(nichts)')
    }
  } catch (e) {
    console.warn('[App] Metamodell-Aufloesung schlug fehl:', e)
  }
}

/** A CWM file in the CWM editor: the same loading as the instance editor, under its own tab. */
async function handleCwmOpen(entry: any, content: string): Promise<void> {
  // A file of a CWM workspace: the overall view over the workspace, its filter on the file
  ;[entry, content] = toWorkspaceView('cwm', entry, content)
  const itc: any = instanceTreeComposables.value
  // Loading, validating and drawing block the page for seconds: the overlay stays until the tab has drawn
  await withEditorLoading(entry?.name, () => handleInstanceAdd(entry, content, 'STANDALONE', {
    tabId: `cwm:${entry.path}`,
    oeffne: (tabId, titel) => oeffneCwmTab(tabId, itc?.isWorkspaceView?.(tabId) ? workspaceDisplayName() : titel)
  }))
}

/**
 * In a CWM workspace a view of one of its files is the view over the whole
 * workspace, its resource filter on the file: the entry becomes the workspace
 * file. Any other file stays as it is.
 */
function toWorkspaceView(editorId: string, entry: any, content: string): [any, string] {
  const workspace = currentWorkspaceEntry.value
  if (!workspace || !/\.cws$/i.test(workspace.path) || entry.path === workspace.path || !workspaceFileHeld(entry.path)) return [entry, content]
  tsm.getService<any>('ui.cwm-editor.resourceFilter')?.set?.(`${editorId}:${workspace.path}`, [entry.path])
  return [workspace, '']
}

function oeffneCwmTab(tabId: string, titel: string): void {
  const layout = layoutStateService.value?.useLayoutState()
  const CwmEditorTab = tsm.getService<any>('ui.cwm-editor.components')?.CwmEditorTab
  if (!layout || !CwmEditorTab) {
    console.warn('[App] CWM-Tab nicht verfuegbar', { layout: !!layout, CwmEditorTab: !!CwmEditorTab })
    return
  }
  verdrahteTabSchliessen(layout)
  holeEditorFront().bindTab(tabId, 'cwm', tabId.replace(/^cwm:/, ''))
  layout.openEditor({
    id: tabId,
    title: `Dokumentation · ${titel}`,
    icon: 'pi pi-book',
    component: markRaw(CwmEditorTab),
    props: { tabId, workspace: !!(instanceTreeComposables.value as any)?.isWorkspaceView?.(tabId) }
  })
}

/** A CWM file in the modeling editor: the same loading, under a tab of its own. */
async function handleCwmModelingOpen(entry: any, content: string): Promise<void> {
  // A file of a CWM workspace: the editor over the workspace, its filter on the file
  ;[entry, content] = toWorkspaceView('cwm-modeling', entry, content)
  await withEditorLoading(entry?.name, () => handleInstanceAdd(entry, content, 'STANDALONE', {
    tabId: `cwm-modeling:${entry.path}`,
    oeffne: (tabId, titel) => oeffneCwmModelingTab(tabId, titel)
  }))
}

function oeffneCwmModelingTab(tabId: string, titel: string): void {
  const layout = layoutStateService.value?.useLayoutState()
  const CwmModelingTab = tsm.getService<any>('ui.cwm-editor.components')?.CwmModelingTab
  if (!layout || !CwmModelingTab) {
    console.warn('[App] CWM-Modellierungs-Tab nicht verfuegbar', { layout: !!layout, CwmModelingTab: !!CwmModelingTab })
    return
  }
  verdrahteTabSchliessen(layout)
  holeEditorFront().bindTab(tabId, 'cwm-modeling', tabId.replace(/^cwm-modeling:/, ''))
  const workspace = !!(instanceTreeComposables.value as any)?.isWorkspaceView?.(tabId)
  layout.openEditor({
    id: tabId,
    title: `Modellierung · ${workspace ? workspaceDisplayName() : titel}`,
    icon: 'pi pi-objects-column',
    component: markRaw(CwmModelingTab),
    props: { tabId, workspace }
  })
}

/** A CWM file in the model editor: the same loading, under a tab of its own. */
async function handleCwmModelOpen(entry: any, content: string): Promise<void> {
  // A file of a CWM workspace: the editor over the workspace, its filter on the file
  ;[entry, content] = toWorkspaceView('cwm-model', entry, content)
  await withEditorLoading(entry?.name, () => handleInstanceAdd(entry, content, 'STANDALONE', {
    tabId: `cwm-model:${entry.path}`,
    oeffne: (tabId, titel) => oeffneCwmModelTab(tabId, titel)
  }))
}

function oeffneCwmModelTab(tabId: string, titel: string): void {
  const layout = layoutStateService.value?.useLayoutState()
  const CwmModelTab = tsm.getService<any>('ui.cwm-editor.components')?.CwmModelTab
  if (!layout || !CwmModelTab) {
    console.warn('[App] CWM-Modell-Tab nicht verfuegbar', { layout: !!layout, CwmModelTab: !!CwmModelTab })
    return
  }
  verdrahteTabSchliessen(layout)
  holeEditorFront().bindTab(tabId, 'cwm-model', tabId.replace(/^cwm-model:/, ''))
  const workspace = !!(instanceTreeComposables.value as any)?.isWorkspaceView?.(tabId)
  layout.openEditor({
    id: tabId,
    title: `Modell · ${workspace ? workspaceDisplayName() : titel}`,
    icon: 'pi pi-sitemap',
    component: markRaw(CwmModelTab),
    props: { tabId, workspace }
  })
}

/**
 * The editor art, tab icon and name of each CWM aspect view (see cwm-editor
 * `aspects.ts`). The name leads the tab title: the views of one file differ
 * by it, not by the file name they share.
 */
const CWM_ASPECT_TABS: Record<string, { editorId: string; icon: string; title: string }> = {
  parties: { editorId: 'cwm-parties', icon: 'pi pi-users', title: 'Verantwortliche' },
  taxonomy: { editorId: 'cwm-taxonomy', icon: 'pi pi-tags', title: 'Taxonomie' },
  classes: { editorId: 'cwm-classes', icon: 'pi pi-objects-column', title: 'Klassen' },
  data: { editorId: 'cwm-data', icon: 'pi pi-database', title: 'Datenbanken' },
  orm: { editorId: 'cwm-orm', icon: 'pi pi-arrows-h', title: 'Relationales Mapping' },
  architecture: { editorId: 'cwm-architecture', icon: 'pi pi-server', title: 'Architektur' },
  changes: { editorId: 'cwm-changes', icon: 'pi pi-pencil', title: 'Change Requests' },
  measures: { editorId: 'cwm-measures', icon: 'pi pi-gauge', title: 'Measures' },
  handbook: { editorId: 'cwm-handbook', icon: 'pi pi-book', title: 'Handbuch' },
  files: { editorId: 'cwm-files', icon: 'pi pi-folder', title: 'Files' },
  rolap: { editorId: 'cwm-rolap', icon: 'pi pi-chart-bar', title: 'ROLAP-Mapping' },
  governance: { editorId: 'cwm-governance', icon: 'pi pi-shield', title: 'Governance' },
  units: { editorId: 'cwm-units', icon: 'pi pi-calculator', title: 'Units' },
  geo: { editorId: 'cwm-geo', icon: 'pi pi-globe', title: 'Geodaten' },
  sensinact: { editorId: 'cwm-sensinact', icon: 'pi pi-wifi', title: 'sensiNact' },
  transformation: { editorId: 'cwm-transformation', icon: 'pi pi-sync', title: 'Transformation' }
}

/**
 * A CWM file in an aspect view: the same loading, under a tab of its own
 * (`<editorId>:<path>`).
 *
 * In a CWM workspace an aspect spans all its files: one tab per aspect,
 * named by the workspace file (`<editorId>:<workspace file>`). A file of the
 * workspace opened in an aspect opens that tab, its resource filter on the
 * file; a file outside the workspace keeps a tab of its own.
 */
async function handleCwmAspectOpen(aspect: string, entry: any, content: string): Promise<void> {
  const tab = CWM_ASPECT_TABS[aspect]
  if (!tab) return
  const itc: any = instanceTreeComposables.value
  ;[entry, content] = toWorkspaceView(tab.editorId, entry, content)
  await withEditorLoading(entry?.name, () => handleInstanceAdd(entry, content, 'STANDALONE', {
    tabId: `${tab.editorId}:${entry.path}`,
    oeffne: (tabId, titel) => oeffneCwmAspectTab(aspect, tabId, itc?.isWorkspaceView?.(tabId) ? workspaceDisplayName() : titel)
  }))
}

/**
 * A file that becomes part of a CWM workspace - opened from the explorer,
 * created from a template - joins its document: the overview counts it, the
 * aspects over the workspace show it, saving writes it. Shared, not copied.
 */
function joinWorkspaceDocument(dokument: any, path: string): void {
  const itc: any = instanceTreeComposables.value
  if (!dokument || !itc?.getWorkspaceFile?.() || workspaceFileHeld(path)) return
  const resource = ((itc.getSharedResources?.(dokument) ?? []) as any[]).find((r) => String(r.getURI?.() ?? '') === path)
  if (!resource) return
  const workspace = itc.workspaceDokument()
  workspace.instance.addResource(toRaw(resource))
  workspace.instance.triggerUpdate?.()
}

/** Whether the workspace document holds the file */
function workspaceFileHeld(path: string): boolean {
  const itc: any = instanceTreeComposables.value
  if (!itc?.offeneInstanzTabIds?.().includes(itc.WORKSPACE_DOCUMENT_ID)) return false
  return ((itc.getSharedResources?.(itc.workspaceDokument()) ?? []) as any[]).some((r) => String(r.getURI?.() ?? '') === path)
}

function oeffneCwmAspectTab(aspect: string, tabId: string, titel: string): void {
  const tab = CWM_ASPECT_TABS[aspect]
  const layout = layoutStateService.value?.useLayoutState()
  const CwmAspectTab = tsm.getService<any>('ui.cwm-editor.components')?.CwmAspectTab
  if (!tab || !layout || !CwmAspectTab) {
    console.warn('[App] CWM-Aspekt-Tab nicht verfuegbar', { aspect, layout: !!layout, CwmAspectTab: !!CwmAspectTab })
    return
  }
  verdrahteTabSchliessen(layout)
  holeEditorFront().bindTab(tabId, tab.editorId, tabId.slice(tab.editorId.length + 1))
  layout.openEditor({
    id: tabId,
    title: `${tab.title} · ${titel}`,
    icon: tab.icon,
    component: markRaw(CwmAspectTab),
    props: { tabId, aspect, workspace: !!(instanceTreeComposables.value as any)?.isWorkspaceView?.(tabId) }
  })
}

/** The file's text as a tab in the XML editor - one tab per file. */
async function handleXmlOpen(entry: any, content: string): Promise<void> {
  const filePath: string = entry.path
  oeffneAnsichtTab({
    editorId: 'xml',
    tabId: `xml:${filePath}`,
    // Next to the file's structured tab the name alone would read as a twin
    titel: `${entry.name || filePath} (XML)`,
    icon: 'pi pi-code',
    componentsService: 'ui.xml-editor.components',
    component: 'XmlEditorTab',
    composablesService: 'ui.xml-editor.composables',
    document: { content, filePath, fileEntry: entry, dirty: false }
  })
}

/** The PDF file in the PDF viewer - one tab per file. */
async function handlePdfOpen(entry: any): Promise<void> {
  const filePath: string = entry.path
  oeffneAnsichtTab({
    editorId: 'pdf',
    tabId: `pdf:${filePath}`,
    titel: entry.name || filePath,
    icon: 'pi pi-file-pdf',
    componentsService: 'ui.pdf-viewer.components',
    component: 'PdfViewerTab',
    composablesService: 'ui.pdf-viewer.composables',
    document: { filePath, fileEntry: entry }
  })
}

/** The Markdown file, rendered, in the Markdown viewer - one tab per file. */
async function handleMdOpen(entry: any, content: string): Promise<void> {
  const filePath: string = entry.path
  oeffneAnsichtTab({
    editorId: 'md',
    tabId: `md:${filePath}`,
    titel: entry.name || filePath,
    icon: 'pi pi-file-edit',
    componentsService: 'ui.md-viewer.components',
    component: 'MdViewerTab',
    composablesService: 'ui.md-viewer.composables',
    document: { content, filePath, fileEntry: entry }
  })
}

async function handleCoclAdd(entry: any, content: string) {
  console.log('[App] Adding C-OCL constraints to workspace:', entry.name, 'content length:', content?.length)

  try {
    // Load C-OCL file using the problems service
    const success = await problemsService.loadCoclFile(content, entry.path)

    if (success) {
      console.log('[App] C-OCL constraints loaded successfully:', entry.name)

      // Add info message about loaded constraints
      problemsService.addIssue({
        severity: 'info',
        message: `Loaded C-OCL constraints from ${entry.name}`,
        source: 'cocl-loader',
        objectLabel: entry.name,
        eClassName: 'C-OCL',
        filePath: entry.path
      })
    } else {
      console.error('[App] Failed to load C-OCL constraints:', entry.name)

      // Add error to problems panel
      problemsService.addIssue({
        severity: 'error',
        message: `Failed to load C-OCL constraints from ${entry.name}`,
        source: 'cocl-loader',
        objectLabel: entry.name,
        eClassName: 'C-OCL',
        filePath: entry.path
      })
    }

    oeffneAnsichtTab({
      editorId: 'cocl',
      tabId: `cocl:${entry.path}`,
      titel: entry.name || 'Constraints',
      icon: 'pi pi-check-square',
      componentsService: 'ui.cocl-editor.components',
      component: 'CoclEditorTab',
      composablesService: 'ui.cocl-editor.composables',
      document: { content, filePath: entry.path, fileEntry: entry }
    })
  } catch (e: any) {
    console.error('[App] Error loading C-OCL file:', e)

    // Add error to problems panel
    problemsService.addIssue({
      severity: 'error',
      message: `Error loading C-OCL: ${e.message || String(e)}`,
      source: 'cocl-loader',
      objectLabel: entry.name,
      eClassName: 'C-OCL',
      filePath: entry.path
    })

    // Show the panel area to make errors visible
    if (layoutStateService.value) {
      const layout = layoutStateService.value.useLayoutState()
      layout.setPanelAreaVisible(true)
    }
  }
}

// Handle loading a QVT-R transformation (.qvtr file) into the Transformation Editor
async function handleTransformationLoad(entry: any, content: string) {
  console.log('[App] Loading transformation:', entry.name, 'content length:', content?.length)

  try {
    const data = JSON.parse(content)
    oeffneAnsichtTab({
      editorId: 'transformation',
      tabId: `transformation:${entry.path}`,
      titel: entry.name || 'Transformation',
      icon: 'pi pi-arrows-h',
      componentsService: 'ui.transformation.components',
      component: 'TransformationEditorTab',
      composablesService: 'ui.transformation.composables',
      document: { data, filePath: entry.path }
    })
  } catch (e: any) {
    console.error('[App] Failed to parse .qvtr file:', e)
  }
}

// Handle loading a .dmn file into the DMN Editor
async function handleDmnLoad(entry: any, content: string) {
  console.log('[App] Loading DMN file:', entry.name, 'content length:', content?.length)

  try {
    oeffneAnsichtTab({
      editorId: 'dmn',
      tabId: `dmn:${entry.path}`,
      titel: entry.name || 'DMN',
      icon: 'pi pi-table',
      componentsService: 'ui.dmn-editor.components',
      component: 'DmnEditorTab',
      composablesService: 'ui.dmn-editor.composables',
      document: { content, filePath: entry.path, fileEntry: entry, sourceId: entry.sourceId }
    })
  } catch (e: any) {
    console.error('[App] Failed to load DMN file:', e)
  }
}

// ---------------------------------------------------------------------------
// Workspace editor: the overview of the loaded workspace and its actions
// ---------------------------------------------------------------------------

/** Constraint files beside the workspace that loaded with it */
const loadedConstraintFiles = ref<Set<string>>(new Set())

function toArray(list: unknown): unknown[] {
  return list ? Array.from(list as Iterable<unknown>) : []
}

function workspaceDisplayName(): string {
  const config: any = getGlobalEditorConfig()?.editorConfig?.value
  const name = config ? readFeature(config, 'name') : undefined
  return (name ? String(name) : '') || String(currentWorkspaceEntry.value?.name ?? 'Workspace').replace(/\.(wsp|cws|workspace)$/i, '')
}

/** All files of the source the workspace lives in, flattened */
function workspaceSourceFiles(): any[] {
  const fs = tsm.getService<any>('gene.filesystem')
  const sourceId = currentWorkspaceEntry.value?.sourceId
  const tree: any[] = (sourceId && fs?.filesBySource?.get(sourceId)) || []
  const files: any[] = []
  const walk = (entries: any[]) => {
    for (const entry of entries) {
      if (entry.isDirectory) walk(entry.children ?? [])
      else files.push(entry)
    }
  }
  walk(tree)
  return files
}

/**
 * The file behind a location of the workspace. Model locations are relative
 * to the source, instance locations were written relative to the workspace's
 * folder - the loaders try both and the bare name, so this does too.
 */
function findWorkspaceFile(location: string, workspace: any = currentWorkspaceEntry.value): any | null {
  const fs = tsm.getService<any>('gene.filesystem')
  if (!fs?.getFileByPath || !workspace?.sourceId || !location) return null
  const cut = workspace.path?.lastIndexOf('/') ?? -1
  const folder = cut > 0 ? workspace.path.slice(0, cut) : ''
  for (const candidate of [location, folder ? `${folder}/${location}` : '', location.split('/').pop() ?? '']) {
    if (!candidate) continue
    const hit = fs.getFileByPath(workspace.sourceId, candidate)
    if (hit) return hit
  }
  return null
}

/**
 * What plugins add to the workspace view: their sections, the resolver kinds
 * they provide, notes on model locations of theirs. Without the plugin there
 * is nothing of it - no Atlas section, no Atlas resolver.
 */
function contributedOverviewParts(config: unknown, live: boolean) {
  const kinds = tsm.getService<ContributionRegistry<ResolverKind>>(RESOLVER_KINDS)
  const sources = metamodelSources.items.value
  return {
    config,
    live,
    sections: workspaceSections.items.value,
    resolverKinds: new Set(['LOCAL', ...(kinds?.items.value ?? []).map((k: ResolverKind) => k.kind)]),
    describeLocation: (location: string) => {
      for (const source of sources) {
        const note = source.describeLocation?.(location)
        if (note) return note
      }
      return undefined
    },
  }
}

const workspaceOverview = computed(() => {
  const workspace = currentWorkspaceEntry.value
  const editorConfig = getGlobalEditorConfig()
  if (!workspace || !editorConfig) return null
  const config: any = editorConfig.editorConfig?.value
  const registry = tsm.getService<any>('ui.model-browser.composables')?.useSharedModelRegistry?.()
  const itc: any = instanceTreeComposables.value
  const tabIds = new Set<string>(
    (layoutStateService.value?.useLayoutState?.()?.state.editorTabs ?? []).map((t: any) => t.id))
  const instanceSources = toArray(editorConfig.instanceSources?.value)
  const fs = tsm.getService<any>('gene.filesystem')
  const tree = (workspace.sourceId && fs?.filesBySource?.get(workspace.sourceId)) || []

  const loadedModels = new Map<string, string>()
  for (const info of (registry?.userPackages?.value ?? []) as any[]) {
    if (info.sourceFile && !loadedModels.has(info.sourceFile)) loadedModels.set(info.sourceFile, info.name)
  }
  const openInstances = new Set<string>()
  for (const source of instanceSources) {
    const location = String(readFeature(source, 'location') ?? readFeature(source, 'path') ?? '')
    if (!location) continue
    // Open in a tab of its own (EMF), or held by the workspace document (CWM, no tab of its own)
    const inTab = tabIds.has(itc?.instanzTabIdFuer?.(location) ?? `instance:${location}`)
    const file = findWorkspaceFile(location)
    if (inTab || (file && workspaceFileHeld(file.path))) openInstances.add(location)
  }

  return buildWorkspaceOverview({
    modelSources: toArray(editorConfig.modelSources?.value),
    instanceSources,
    resolvers: toArray(readFeature(editorConfig.packageResolverChain?.value, 'resolvers')),
    ...contributedOverviewParts(config, true),
    loadedModels,
    openInstances,
    constraintFiles: constraintFilesBeside(workspace.path, tree).map((f: any) => f.path),
    loadedConstraints: loadedConstraintFiles.value,
    fileExists: (location) => !!findWorkspaceFile(location),
  })
})

/** The file tabs open right now, for the workspace to record */
function currentOpenEditors() {
  const layout = layoutStateService.value?.useLayoutState?.()
  return collectOpenEditors(layout?.state.editorTabs ?? [], layout?.state.activeEditorTabId ?? null, holeEditorFront())
}

/** The tab showing a file in an editor, if one is open */
function tabOfFile(filePath: string, editorId: string): string | null {
  const front = holeEditorFront()
  const tabs: any[] = layoutStateService.value?.useLayoutState?.()?.state.editorTabs ?? []
  return tabs.find((t) => front.editorIdOf(t.id) === editorId && front.filePathOf(t.id) === filePath)?.id ?? null
}

/**
 * Reopens the file tabs the workspace recorded, each in its editor. Without
 * a recorded front tab the workspace tab comes forward - it shows what was
 * just opened.
 */
async function reopenWorkspaceEditors(): Promise<void> {
  const editorConfig = getGlobalEditorConfig()
  const layout = layoutStateService.value?.useLayoutState?.()
  if (!editorConfig || !layout) return
  const states = editorConfig.getOpenEditors()
  const fs = tsm.getService<any>('gene.filesystem')
  // The workspace tab belongs to an open workspace, even if it was closed before
  if (!hasWorkspaceTab(layout)) zeigeWorkspaceVorschau(layout)
  const failed = await restoreOpenEditors(states, {
    isOpen: (state) => !!tabOfFile(state.filePath, state.editorId),
    open: async (state) => {
      const file = findWorkspaceFile(state.filePath)
      const view = tsm.getService<any>('gene.editor.context')?.alleEditorArten?.()
        .find((a: any) => a.id === state.editorId)
      if (!file || !view?.open) return false
      const content: string | null = await fs.readTextFile(file)
      if (content == null) return false
      await view.open(file, content)
      return true
    },
    activate: (state) => {
      const tabId = tabOfFile(state.filePath, state.editorId)
      if (tabId) layout.selectEditor(tabId)
    },
  })
  if (failed.length > 0) console.warn('[Workspace] Could not reopen:', failed.join(', '))
  if (!states.some((state) => state.active && !failed.includes(state.filePath))) zeigeWorkspaceTab()
}

/**
 * Another workspace file selected in the explorer: what it declares, shown
 * read-only in the same form as the open one - with a way to open it.
 */
const previewedWorkspace = shallowRef<{ entry: any; name: string; overview: WorkspaceOverview } | null>(null)

function isWorkspacePath(path: string): boolean {
  return /\.(wsp|cws|workspace)$/i.test(path)
}

watch(selectedFile, async (file: any) => {
  previewedWorkspace.value = null
  if (!file || file.isDirectory || !isWorkspacePath(file.path ?? file.name ?? '')) return
  if (file.path === currentWorkspaceEntry.value?.path) return
  try {
    const fs = tsm.getService<any>('gene.filesystem')
    const content: string | null = await fs.readTextFile(file)
    const config: any = content ? await parseEditorConfig(content, file.path) : null
    if (!config || selectedFile.value !== file) return
    const tree = (file.sourceId && fs?.filesBySource?.get(file.sourceId)) || []
    const overview = buildWorkspaceOverview({
      modelSources: toArray(readFeature(config, 'modelSources')),
      instanceSources: toArray(readFeature(config, 'instanceSources')),
      resolvers: toArray(readFeature(readFeature(config, 'packageResolverChain'), 'resolvers')),
      ...contributedOverviewParts(config, false),
      loadedModels: new Map(),
      openInstances: new Set(),
      constraintFiles: constraintFilesBeside(file.path, tree).map((f: any) => f.path),
      loadedConstraints: new Set(),
      fileExists: (location) => !!findWorkspaceFile(location, file),
    })
    const name = readFeature(config, 'name')
    previewedWorkspace.value = { entry: file, name: (name ? String(name) : '') || file.name.replace(/\.(wsp|cws|workspace)$/i, ''), overview }
  } catch (e) {
    console.warn('[Workspace] Preview of', file.path, 'failed:', e)
  }
})

async function openPreviewedWorkspace(): Promise<void> {
  const entry = previewedWorkspace.value?.entry
  if (!entry) return
  const content: string | null = await tsm.getService<any>('gene.filesystem').readTextFile(entry)
  if (content) await handleOpenWorkspace(entry, content)
}

async function saveWorkspace(): Promise<void> {
  const fs = tsm.getService<any>('gene.filesystem')
  try {
    await getGlobalEditorConfig()?.saveToFileSystem((file: any, text: string) => fs.writeTextFile(file, text))
  } catch (e) {
    console.error('[Workspace] Saving failed:', e)
  }
}

/** Opens a part of the workspace with its default view - as the explorer does */
async function openWorkspaceEntry(kind: SectionKind, entry: OverviewEntry): Promise<void> {
  const file = findWorkspaceFile(entry.location)
  if (!file) return
  const fs = tsm.getService<any>('gene.filesystem')
  const content: string | null = await fs.readTextFile(file)
  if (content == null) return
  // A resource of a CWM workspace opens in the overall view over the workspace, filtered to it
  if (kind === 'instance' && workspaceFileHeld(file.path)) {
    await handleCwmOpen(file, content)
    return
  }
  const view = tsm.getService<any>('gene.editor.context')?.editorFuer?.(file.path, content)
  if (view?.open) await view.open(file, content)
}

/** Takes a model or instance file out of the workspace - and unloads it */
function removeWorkspaceEntry(kind: SectionKind, entry: OverviewEntry): void {
  const editorConfig = getGlobalEditorConfig()
  if (!editorConfig || !entry.source) return
  if (kind === 'model') {
    editorConfig.removeModelSource(entry.source as any)
    tsm.getService<any>('ui.model-browser.composables')?.unregisterModelBySourceFile?.(entry.location)
  } else if (kind === 'instance') {
    editorConfig.removeInstanceSource(entry.source as any)
    const itc: any = instanceTreeComposables.value
    layoutStateService.value?.useLayoutState?.()?.closeEditor(itc?.instanzTabIdFuer?.(entry.location) ?? `instance:${entry.location}`)
  }
}

/** What went wrong creating a new instance file - shown in the workspace view */
const createError = ref<string | null>(null)

/** The templates for new instance files that apply to the open workspace's kind */
/** The tags plugins put at a declared file - for the kind of the open workspace, instance files only */
function fileTagsFor(workspacePath: string, kind: SectionKind, entry: any): WorkspaceFileTag[] {
  if (kind !== 'instance' || !entry?.location) return []
  const workspaceKind = /\.cws$/i.test(workspacePath) ? 'cwm' : 'emf'
  const file = { location: String(entry.location), path: findWorkspaceFile(String(entry.location))?.path ?? null }
  return workspaceFileTags.items.value
    .filter((t) => !t.workspaceKinds || t.workspaceKinds.includes(workspaceKind))
    .flatMap((t) => {
      try { return t.tags(file) } catch { return [] }
    })
}

/** The panels plugins contribute to the workspace tab, for the kind of the open workspace */
function panelsForWorkspace(path: string) {
  const kind = /\.cws$/i.test(path) ? 'cwm' : 'emf'
  const props: WorkspacePanelProps = { workspaceName: workspaceDisplayName(), workspacePath: path }
  return [...workspacePanels.items.value]
    .filter((p) => !p.workspaceKinds || p.workspaceKinds.includes(kind))
    .sort((a, b) => (a.order ?? 100) - (b.order ?? 100))
    .map((p) => ({ id: p.id, component: markRaw(p.component as object), props }))
}

function templatesForWorkspace(path: string): InstanceTemplate[] {
  const kind = /\.cws$/i.test(path) ? 'cwm' : 'emf'
  return instanceTemplates.items.value.filter((t) => !t.workspaceKinds || t.workspaceKinds.includes(kind))
}

/** A file name from what the user typed: lower case, no blanks or odd characters */
function instanceFileName(name: string): string {
  const base = name.trim().toLowerCase().replace(/[^a-z0-9äöüß_-]+/gi, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  return `${base || 'modell'}.xmi`
}

/**
 * A new instance file from a template: written beside the workspace file,
 * entered in the workspace and opened in the template's view. The template's
 * plugin builds the content; nothing here knows its metamodel.
 */
/** Writes a new file from a template beside the workspace file (or in the folder given) - nothing opened or entered */
async function writeFromTemplate(templateId: string, name: string, inFolder?: string): Promise<{ template: InstanceTemplate; entry: any; content: string }> {
  const template = instanceTemplates.items.value.find((t) => t.id === templateId)
  const workspace = currentWorkspaceEntry.value
  if (!template || !workspace) throw new Error('Kein Workspace geöffnet.')
  const fs = tsm.getService<any>('gene.filesystem')
  const folder = inFolder ?? (workspace.path.includes('/') ? workspace.path.slice(0, workspace.path.lastIndexOf('/')) : '')
  const fileName = instanceFileName(name)
  const path = folder ? `${folder}/${fileName}` : fileName
  if (workspaceSourceFiles().some((f) => f.path === path)) throw new Error(`Die Datei ${path} gibt es schon.`)
  const content = await template.create(name.trim(), path)
  const entry = await fs.writeNewTextFile(workspace.sourceId, folder, fileName, content)
  if (!entry) throw new Error(`${path} wurde nicht angelegt.`)
  return { template, entry, content }
}

/** A new file of the workspace from a template, entered and loaded into the workspace document - no tab */
async function createWorkspaceResource(templateId: string, name: string): Promise<{ path: string } | { error: string }> {
  try {
    const { entry, content } = await writeFromTemplate(templateId, name)
    getGlobalEditorConfig()?.addInstanceSource(entry.path, entry.name, { enabled: true })
    const itc: any = instanceTreeComposables.value
    if (itc?.getWorkspaceFile?.()) {
      const dokument = itc.workspaceDokument()
      await itc.loadInstancesFromXMI(content, entry.path, dokument)
      dokument.instance.triggerUpdate?.()
    }
    return { path: entry.path }
  } catch (e: any) {
    console.error('[Workspace] Creating a resource failed:', templateId, e)
    return { error: e?.message ?? String(e) }
  }
}

tsm.registerService(WORKSPACE_NEW_RESOURCE, {
  templates: () => {
    const workspace = currentWorkspaceEntry.value
    return workspace ? templatesForWorkspace(workspace.path).map(({ id, label, icon }) => ({ id, label, icon })) : []
  },
  create: createWorkspaceResource,
})

async function createInstanceFromTemplate(templateId: string, name: string, inFolder?: string, sourceId?: string): Promise<string | null> {
  createError.value = null
  const workspace = currentWorkspaceEntry.value
  if (!workspace) return 'Kein Workspace geöffnet.'
  if (sourceId && sourceId !== workspace.sourceId) return 'Neue Dateien nur im Speicherort des geöffneten Workspaces.'
  try {
    const { template, entry, content } = await writeFromTemplate(templateId, name, inFolder)
    // Created for the workspace: entered right away, so opening it asks nothing
    getGlobalEditorConfig()?.addInstanceSource(entry.path, entry.name, { enabled: true })
    const views = tsm.getService<any>('gene.editor.context')
    const view = (template.openWith && views?.alleEditorArten?.().find((a: any) => a.id === template.openWith))
      || views?.editorFuer?.(entry.path, content)
    if (view?.open) await view.open(entry, content)
    else await handleInstanceAdd(entry, content)
    return null
  } catch (e: any) {
    console.error('[Workspace] Creating from template failed:', templateId, e)
    createError.value = e?.message ?? String(e)
    return createError.value
  }
}

/** Adds a file of the source - loads it and enters it in the workspace */
async function addWorkspaceFile(kind: 'model' | 'instance', file: AddableFile): Promise<void> {
  const entry = workspaceSourceFiles().find((f) => f.path === file.path)
  if (!entry) return
  const content: string | null = await tsm.getService<any>('gene.filesystem').readTextFile(entry)
  if (content == null) return
  if (kind === 'model') await handleModelAdd(entry, content)
  else await handleInstanceAdd(entry, content)
}

/**
 * Die Workspace-Vorschau in der Mitte — solange keine Datei offen ist.
 *
 * Kein eigener Aufbau mehr: Die Flaeche steht schon, hier kommt nur der Tab
 * dazu. Er ist nicht schliessbar und weicht, sobald eine Datei geoeffnet wird.
 */
function zeigeWorkspaceVorschau(layout: any): void {
  const WorkspacePreview = fileExplorerComponents.value?.WorkspacePreview
  if (!WorkspacePreview) {
    tsm.whenService<any>('ui.file-explorer.components', (fec: any) => {
      fileExplorerComponents.value = fec
      zeigeWorkspaceVorschau(layout)
    })
    return
  }

  /*
   * With a workspace loaded the tab is its editor. A file selected in the
   * explorer is still previewed here - with a way back to the workspace.
   */
  const Wrapper = defineComponent({
    setup() {
      return () => {
        const file = selectedFile.value
        const workspace = currentWorkspaceEntry.value
        const overview = workspaceOverview.value
        const previewed = previewedWorkspace.value
        if (previewed && file === previewed.entry) {
          return h(WorkspaceEditor, {
            readonly: true,
            name: previewed.name,
            path: previewed.entry.path,
            dirty: false,
            overview: previewed.overview,
            addableModels: [],
            addableInstances: [],
            onOpenWorkspace: openPreviewedWorkspace,
          })
        }
        if (workspace && overview && (!file || file.isDirectory || file.path === workspace.path)) {
          return h(WorkspaceEditor, {
            name: workspaceDisplayName(),
            path: workspace.path,
            dirty: !!getGlobalEditorConfig()?.dirty?.value,
            overview,
            addableModels: addableFiles(workspaceSourceFiles(), ['.ecore'], overview.models),
            addableInstances: addableFiles(workspaceSourceFiles(), ['.xmi'], overview.instances),
            onSave: saveWorkspace,
            onOpen: openWorkspaceEntry,
            onRemove: removeWorkspaceEntry,
            onAdd: addWorkspaceFile,
            onAction: (action: WorkspaceSectionAction) => {
              Promise.resolve(action.run()).catch((e) => console.warn('[Workspace] Action failed:', action.id, e))
            },
            onSettings: (section: string) =>
              tsm.getService<any>('gene.eventbus')?.emit?.('show-workspace-settings', { section }),
            onClose: () => { void closeWorkspace() },
            templates: templatesForWorkspace(workspace.path),
            panels: panelsForWorkspace(workspace.path),
            fileTags: (kind: SectionKind, entry: any) => fileTagsFor(workspace.path, kind, entry),
            notice: createError.value,
            onCreate: (templateId: string, name: string) => { void createInstanceFromTemplate(templateId, name) },
          })
        }
        const preview = h(WorkspacePreview, {
          // Without a workspace the tab is the start view: it previews workspace files only
          selectedFile: workspace || !file || file.isDirectory || isWorkspacePath(file.path ?? file.name ?? '') ? file : null,
          onOpenWorkspace: handleOpenWorkspace,
          onCoclAdd: handleCoclAdd
        })
        if (!workspace) return preview
        return h('div', { class: 'workspace-tab-preview' }, [
          h('button', {
            class: 'workspace-tab-back',
            'data-testid': 'gene.WorkspaceTab.Back',
            onClick: () => { selectedFile.value = null },
          }, [h('i', { class: 'pi pi-arrow-left' }), ` Workspace ${workspaceDisplayName()}`]),
          preview,
        ])
      }
    }
  })

  layout.openEditor({
    id: 'workspace-preview',
    title: 'Workspace',
    icon: 'pi pi-box',
    component: markRaw(Wrapper),
    props: {}
  })
}

/**
 * Der Explorer gehoert in jede Ansicht — oben links.
 *
 * Er zeigt, was es gibt, unabhaengig davon, was offen ist; darunter steht der
 * Baum der offenen Datei. Deshalb wird er hier gebaut und von allen Ansichten
 * eingehaengt, statt nur in seiner eigenen zu leben.
 */
function registriereExplorerOben(layout: any): void {
  const FileExplorer = fileExplorerComponents.value?.FileExplorer
  if (!FileExplorer) {
    // Die Komponenten kommen aus einem Modul, das spaeter aktiviert sein kann
    tsm.whenService<any>('ui.file-explorer.components', (fec: any) => {
      fileExplorerComponents.value = fec
      registriereExplorerOben(layout)
    })
    return
  }

  const Wrapper = defineComponent({
    setup() {
      const isWorkspaceOpen = computed(() => !!currentWorkspaceEntry.value)
      return () => h(FileExplorer, {
        workspaceOpen: isWorkspaceOpen.value,
        workspaceKind: currentWorkspaceEntry.value ? (/\.cws$/i.test(currentWorkspaceEntry.value.path) ? 'cwm' : 'emf') : null,
        onFileSelect: handleFileSelect,
        onModelAdd: handleModelAdd,
        onInstanceAdd: handleInstanceAdd,
        onMetamodelEdit: handleMetamodelEdit,
        onCoclAdd: handleCoclAdd,
        onTransformationLoad: handleTransformationLoad,
        onDmnLoad: handleDmnLoad,
        onAtlasPublish: handleAtlasPublish
      })
    }
  })

  layout.registerPanel({
    id: 'file-explorer',
    title: 'Explorer',
    icon: 'pi pi-folder',
    component: markRaw(Wrapper),
    location: 'primary'
  })
  layout.registerActivity({
    id: 'file-explorer',
    icon: 'pi pi-folder',
    label: 'Explorer',
    tooltip: 'File Explorer',
    panel: 'file-explorer'
  })
}

/*
 * The work surface - built once, not per perspective.
 *
 * What the application owns: the navigator top left, problems and jobs at the
 * bottom, the search in the status bar. What a file owns - its tree, its
 * properties, its model browser - is not here. It lives inside the file's tab
 * (`InstanceEditorTab`, `MetamodelEditorTab`), so no panel of the frame ever
 * has to ask which tab is in front, and nothing of one tab can show up in
 * another.
 *
 * Calling it twice is harmless: `registerPanel` replaces by id, which is how a
 * panel arrives late when its module activates after this.
 */
function baueArbeitsflaeche(layout: any): void {
  registriereExplorerOben(layout)
  registriereProblemePanel(layout)
  registriereSuchKnopf(layout)
  verdrahteTabSchliessen(layout)
  beobachteProbleme(layout)
  // The metamodeler asks before saving when validation complains
  registerMetamodelerSaveConfirm()

  layout.setPrimarySidebarVisible(true)
  folgeDemVorderenTab(layout)
}

let tabWechselBeobachtet = false

/**
 * Tells the front service which tab came forward.
 *
 * Commands and the menu bar ask it; no panel does. A panel belongs to its tab
 * and gets its context from it, so there is nothing to switch here.
 */
function folgeDemVorderenTab(layout: any): void {
  if (tabWechselBeobachtet) return
  tabWechselBeobachtet = true

  watch(
    () => layout.state.activeEditorTabId,
    (tabId: string | null) => {
      const front = holeEditorFront()
      front.setFrontTab(tabId)
      zeigeDateiDesVorderenTabs(front.frontFilePath())
      folgeNavigatorDemTab(layout, tabId)
    },
    { immediate: true }
  )
}

/**
 * The navigator follows the tab in front: the atlas tab brings the atlas tree,
 * a file - or the workspace preview - brings the explorer.
 *
 * Only the navigator changes; the tab stays where it is. The trees keep their
 * state meanwhile (the sidebar keeps them alive), so coming back costs nothing.
 */
function folgeNavigatorDemTab(layout: any, tabId: string | null): void {
  if (!tabId) return
  const perspectiveId = tabId === 'model-atlas' ? 'model-atlas' : 'explorer'
  if (perspectiveManager.value?.state?.currentPerspectiveId === perspectiveId) return
  perspectiveManager.value?.setCurrentPerspectiveId?.(perspectiveId)
  waehleNavigator(layout, perspectiveId)
}

/**
 * The file in front shows in the title bar and is selected in the explorer.
 *
 * Switching tabs used to leave both behind: the title stayed on whatever the
 * last editor had written, the explorer on whatever was clicked last. Now the
 * tab says which file it is, and title and tree follow.
 */
function zeigeDateiDesVorderenTabs(filePath: string | null): void {
  const titel = tsm.getService<any>('gene.layout.openFile')
  if (titel) titel.value = filePath ? (filePath.split('/').pop() ?? filePath) : null

  // No file in front (the workspace preview): the explorer keeps its selection
  if (!filePath) return
  const fs = tsm.getService<any>('gene.filesystem')
  if (!fs?.selectedFile) return
  const eintrag = findeDateiEintrag(fs, filePath)
  if (eintrag && fs.selectedFile.value !== eintrag) fs.selectedFile.value = eintrag
}

/** The explorer entry for a path, in whichever source it lives - by name if need be. */
function findeDateiEintrag(fs: any, filePath: string): any | null {
  const quellen: string[] = [...(fs.filesBySource?.keys?.() ?? [])]
  for (const id of quellen) {
    const eintrag = fs.getFileByPath?.(id, filePath)
    if (eintrag) return eintrag
  }
  const name = filePath.split('/').pop()
  if (name) {
    for (const id of quellen) {
      const eintrag = fs.getFileByPath?.(id, name)
      if (eintrag) return eintrag
    }
  }
  return null
}

/** Die Probleme unten — und was die Plugins sonst dorthin stellen. */
function registriereProblemePanel(layout: any): void {
  const Wrapper = defineComponent({
    setup() {
      return () => h(ProblemsPanel, {
        onSelectObject: (obj: any) => waehleObjektImBaum(obj)
      })
    }
  })

  layout.registerPanelTab({
    id: 'ocl-problems',
    title: 'Problems',
    icon: 'pi pi-exclamation-triangle',
    component: markRaw(Wrapper)
  })

  /*
   * Die unteren Panels der Plugins. Sie sind je Perspektive angemeldet, waehrend
   * es die Perspektiven nicht mehr gibt — also wird genommen, was fuer eine der
   * beiden Bearbeitungsperspektiven gemeldet war.
   */
  const panelRegistry = tsm.getService('ui.registry.panels') as any
  if (!panelRegistry) return
  for (const perspektive of ['model-editor', 'metamodeler']) {
    for (const panel of panelRegistry.getForLocation?.(perspektive, 'bottom') ?? []) {
      if (panel.id === 'ocl-problems') continue
      const vorhanden = layout.state.panelTabs || []
      if (vorhanden.some((t: any) => t.id === panel.id)) continue
      layout.registerPanelTab({
        id: panel.id,
        title: panel.title,
        icon: panel.icon,
        component: markRaw(panel.component)
      })
    }
  }
}

/**
 * Ein Problem anklicken heisst: das Objekt im Baum zeigen.
 *
 * Welcher Baum das ist, haengt am vorderen Tab — beide werden gefragt, der
 * zustaendige antwortet.
 */
function waehleObjektImBaum(obj: any): void {
  try { vorderesMetamodell()?.selectElement?.(obj) } catch { /* kein Metamodell vorn */ }
  try { vorderesInstanzDokument()?.instance?.selectObject?.(obj) } catch { /* keine Instanz vorn */ }
}

let problemeBeobachtet = false

/** Die Problemzahl am Reiter, und der Bereich geht auf, wenn etwas dazukommt. */
function beobachteProbleme(layout: any): void {
  if (problemeBeobachtet) return
  problemeBeobachtet = true

  watchEffect(() => {
    const anzahl = problemsService.stats.value.totalCount
    layout.updateBadge('ocl-problems', anzahl > 0 ? anzahl : undefined)
  })

  /*
   * Die Probleme zeigen sich, wenn es welche gibt, und gehen wieder, wenn
   * keine mehr da sind. Weg sind sie damit nicht, nur zu: Strg+J holt den
   * unteren Bereich jederzeit zurueck.
   *
   * Nur solange der Problem-Reiter selbst vorn liegt — wer die Jobs ansieht,
   * soll sie nicht verlieren, weil anderswo ein Fehler verschwindet.
   */
  watch(
    () => problemsService.hasErrors.value,
    (fehler: boolean) => {
      if (fehler) {
        layout.selectPanelTab('ocl-problems')
        return
      }
      if (layout.state.activePanelTabId === 'ocl-problems') layout.setPanelAreaVisible(false)
    },
    { immediate: true }
  )
}

/** Die Suche oeffnen, sofern ueberhaupt Instanzen geladen sind. */
function openSearchDialogIfPossible(): void {
  if (vordereInstanzResource()) showSearchDialog.value = true
}

let suchKnopfGesetzt = false

/** Die Suche in der Statusleiste. */
function registriereSuchKnopf(layout: any): void {
  if (suchKnopfGesetzt) return
  suchKnopfGesetzt = true

  const SearchButton = defineComponent({
    setup() {
      return () => h('span', { style: { display: 'flex', alignItems: 'center', gap: '4px' } }, [
        h('i', { class: 'pi pi-search' }),
        ' Search'
      ])
    }
  })

  layout.registerStatusBarItem({
    id: 'search',
    content: markRaw(SearchButton),
    alignment: 'right',
    priority: 50,
    tooltip: 'Search instances (Ctrl+Shift+F)',
    onClick: () => openSearchDialogIfPossible()
  })
}

// Watch perspective changes
watch(currentPerspective, (perspectiveId, oldPerspectiveId) => {
  console.log('Perspective changed:', oldPerspectiveId, '->', perspectiveId)

  if (!layoutStateService.value) {
    console.warn('Layout state service not available for perspective switch')
    return
  }
  const layout = layoutStateService.value.useLayoutState()

  waehleNavigator(layout, perspectiveId)
}, { immediate: false })

// Poll for services and update refs
onMounted(() => {
  let initialSetupDone = false
  const metamodelContextRegistered = false

  // Register global keyboard shortcut for search (Ctrl+Shift+F)
  const handleKeydown = (e: KeyboardEvent) => {
    if (e.ctrlKey && e.shiftKey && e.key === 'F') {
      e.preventDefault()
      openSearchDialogIfPossible()
    }
  }
  document.addEventListener('keydown', handleKeydown)

  // Listen for events from EventBus via TSM service
  function getOrCreateEventBus() {
    let bus = tsm.getService<any>('gene.eventbus')
    if (!bus) {
      const listeners = new Map<string, Set<Function>>()
      bus = {
        on(event: string, callback: Function) {
          if (!listeners.has(event)) listeners.set(event, new Set())
          listeners.get(event)!.add(callback)
        },
        off(event: string, callback: Function) {
          listeners.get(event)?.delete(callback)
        },
        emit(event: string, ...args: any[]) {
          for (const cb of listeners.get(event) || []) cb(...args)
        }
      }
      tsm.registerService('gene.eventbus', bus)
    }
    return bus
  }
  const eventBus = getOrCreateEventBus()
  const handleOpenSearchDialog = () => {
    openSearchDialogIfPossible()
  }
  eventBus.on('open-search-dialog', handleOpenSearchDialog)
  eventBus.on('show-problems', handleShowProblems)
  eventBus.on('action:proposedActions', handleProposedActions)
  eventBus.on('instance:showImportDialog', handleShowImportDialog)

  // Approval dialog callbacks via EventBus (Vue emit doesn't work with dynamic <component :is>)
  eventBus.on('show-workspace-editor', () => zeigeWorkspaceTab())

  eventBus.on('approval:execute', async (selected: any[]) => {
    // Process pending artifacts
    for (const artifact of pendingArtifacts.value) {
      if (artifact.type === 'VALIDATION_MESSAGES' && artifact.messages) {
        const problemsService = tsm.getService<any>('gene.problems')
        if (problemsService?.addIssues) problemsService.addIssues(artifact.messages)
      }
    }
    pendingArtifacts.value = []
    // Execute selected commands
    const cr = tsm.getService<any>('gene.command.registry')
    if (cr) {
      for (const action of selected) {
        const args = action.args ? JSON.parse(action.args) : undefined
        await cr.execute(action.commandId, args)
      }
    }
  })

  eventBus.on('xmiImport:execute', async (data: any) => {
    const cr = tsm.getService<any>('gene.command.registry')
    if (cr) await cr.execute('instance.importXmi', { xmiContent: data.xmiContent, mode: data.mode })
  })

  // Helper to open search dialog if resource is available
  const interval = setInterval(() => {
    // Check for layout components
    if (!GeneLayout.value) {
      const layoutComponents = tsm.getService<{ GeneLayout: Component }>('ui.layout.components')
      if (layoutComponents?.GeneLayout) {
        ;(GeneLayout as { value: Component | null }).value = layoutComponents.GeneLayout
      }
    }

    // Check for layout state
    if (!layoutStateService.value) {
      const state = tsm.getService<{ useLayoutState: () => any }>('ui.layout.state')
      if (state) {
        layoutStateService.value = state
        // Expose for cross-plugin access (e.g. Atlas Browser opening tabs)
        tsm.registerService('gene.layout.service', state)
      }
    }

    // Check for perspective service (legacy)
    if (!perspectiveService.value) {
      const perspService = tsm.getService<any>('ui.perspectives')
      if (perspService) {
        perspectiveService.value = perspService
      }
    }

    // Check for perspective manager (new registry-based)
    if (!perspectiveManager.value) {
      const pm = tsm.getService<PerspectiveManager>('ui.registry.perspectives')
      if (pm) {
        perspectiveManager.value = pm
        console.log('[App] PerspectiveManager loaded, perspectives:', pm.registry.getAll().map(p => p.id))
      }
    }

    // Check for file explorer components
    if (!fileExplorerComponents.value) {
      const fec = tsm.getService<any>('ui.file-explorer.components')
      if (fec) {
        fileExplorerComponents.value = fec
      }
    }

    // Check for model browser components
    if (!modelBrowserComponents.value) {
      const mbc = tsm.getService<any>('ui.model-browser.components')
      if (mbc) {
        modelBrowserComponents.value = mbc
      }
    }

    // Check for instance tree components
    if (!instanceTreeComponents.value) {
      const itc = tsm.getService<any>('ui.instance-tree.components')
      if (itc) {
        instanceTreeComponents.value = itc
      }
    }

    // Check for properties panel components
    if (!propertiesPanelComponents.value) {
      const ppc = tsm.getService<any>('ui.properties-panel.components')
      if (ppc) {
        propertiesPanelComponents.value = ppc
      }
    }

    // Check for instance tree composables
    if (!instanceTreeComposables.value) {
      const itcs = tsm.getService<any>('ui.instance-tree.composables')
      if (itcs) {
        instanceTreeComposables.value = itcs
        // Set up watch to mirror instance loading state for reactivity
        if (itcs.getInstanceLoadingState) {
          const loadState = itcs.getInstanceLoadingState()
          watchEffect(() => {
            isLoadingInstance.value = loadState.isLoading.value
            loadingInstanceName.value = loadState.loadingName.value
            if (loadState.isLoading.value) {
              console.log('[App] Instance loading started:', loadState.loadingName.value)
            }
          })
        }
      }
    }

    // Check for model browser composables
    if (!modelBrowserComposables.value) {
      const mbcs = tsm.getService<any>('ui.model-browser.composables')
      if (mbcs) {
        modelBrowserComposables.value = mbcs
      }
    }

    // Check for metamodeler composables (from plugin)
    if (!metamodelerComposables.value) {
      const mmc = tsm.getService<any>('ui.metamodeler.composables')
      if (mmc) {
        metamodelerComposables.value = mmc
        console.log('[App] Metamodeler composables loaded')
      }
    }

    // Check for metamodeler components (from plugin)
    if (!metamodelerComponents.value) {
      const mc = tsm.getService<any>('ui.metamodeler.components')
      if (mc) {
        metamodelerComponents.value = mc
        console.log('[App] Metamodeler components loaded')
      }
    }

    // Check for Atlas Browser components (from plugin)
    if (!atlasBrowserComponents.value) {
      const abc = tsm.getService<any>('ui.atlas-browser.components')
      if (abc) {
        atlasBrowserComponents.value = abc
        console.log('[App] Atlas Browser components loaded')
      }
    }

    // Check for editor context service (from instance-tree)
    if (!editorContextService.value) {
      const contextService = tsm.getService<any>('ui.instance-tree.context')
      if (contextService) {
        editorContextService.value = contextService
        console.log('[App] EditorContext service loaded')
      }
    }

    // Note: the metamodel editor context factory is registered by the metamodeler
    // plugin itself (packages/metamodeler activate). gene-app must not depend on a
    // lazily-loaded plugin's composables here — that coupling made context creation
    // race the service-poll teardown and usually never happened.

    // Check for workspace components (legacy)
    if (!workspaceComponentsService.value) {
      const wc = tsm.getService<{ WorkspaceExplorer: Component }>('ui.workspace.components')
      if (wc) {
        workspaceComponentsService.value = wc
      }
    }

    // Check for workspace composables
    if (!workspaceComposablesService.value) {
      const wcs = tsm.getService<{ useWorkspace: () => any; useSharedWorkspace: () => any }>('ui.workspace.composables')
      if (wcs) {
        workspaceComposablesService.value = wcs
      }
    }

    /*
     * Die Flaeche einmal aufbauen und den Explorer davorstellen.
     *
     * Nicht ueber `switchTo('explorer')`: Der Perspektivwechsel raeumt die
     * Flaeche vorher ab, und genau das soll nicht mehr geschehen.
     */
    if (!initialSetupDone && layoutStateService.value) {
      initialSetupDone = true
      const layout = layoutStateService.value.useLayoutState()

      baueArbeitsflaeche(layout)
      zeigeWorkspaceVorschau(layout)
      waehleNavigator(layout, 'explorer')
    }

    // Stop polling when ALL services are ready (including model editor components)
    const allServicesReady =
      GeneLayout.value &&
      layoutStateService.value &&
      initialSetupDone &&
      modelBrowserComponents.value &&
      instanceTreeComponents.value &&
      propertiesPanelComponents.value &&
      modelBrowserComposables.value

    if (allServicesReady) {
      console.log('All services loaded, stopping polling')
      clearInterval(interval)
    }
  }, 100)

  // Stop polling after 10 seconds
  setTimeout(() => clearInterval(interval), 10000)
})
</script>

<template>
  <component
    v-if="GeneLayout"
    :is="GeneLayout"
    @perspective-change="handlePerspectiveChange"
  >
    <template #welcome-actions>
      <p class="welcome-hint">
        Open a folder to browse for workspace files.
      </p>
    </template>
  </component>

  <!-- Fallback layout when ui-layout not loaded -->
  <div v-else class="fallback-layout">
    <div class="loading-message">
      <i class="pi pi-spin pi-spinner"></i>
      <span>Loading layout...</span>
    </div>
  </div>

  <!-- Search Dialog -->
  <SearchDialog
    v-if="referenceSearchCandidates || searchResource || vordereInstanzResource()"
    :visible="showSearchDialog"
    :resource="searchResource || vordereInstanzResource()"
    :candidates="referenceSearchCandidates || undefined"
    :referenceOptions="referenceSearchFeature ? {
      sourceObject: referenceSearchSourceObject,
      reference: referenceSearchFeature,
      oclConstraint: referenceSearchOclConstraint
    } : undefined"
    :problemsService="problemsService"
    @close="showSearchDialog = false; referenceSearchCallback = null; referenceSearchFeature = null; referenceSearchSourceObject = null; referenceSearchOclConstraint = null; searchResource = null; referenceSearchCandidates = null"
    @select="handleSearchNavigate"
    @navigate="handleSearchNavigate"
  />

  <!-- Add Repository Dialog -->
  <Dialog
    v-model:visible="showAddRepoDialog"
    header="Add Repository"
    :modal="true"
    :style="{ width: '400px' }"
  >
    <div class="dialog-content">
      <div class="field">
        <label for="repoName">Name</label>
        <InputText
          id="repoName"
          v-model="repoName"
          placeholder="Repository name"
          class="w-full"
        />
      </div>
      <div class="field">
        <label for="repoType">Type</label>
        <Dropdown
          id="repoType"
          v-model="repoType"
          :options="repoTypes"
          optionLabel="label"
          optionValue="value"
          class="w-full"
        />
      </div>
    </div>
    <template #footer>
      <Button
        label="Cancel"
        severity="secondary"
        @click="showAddRepoDialog = false"
      />
      <Button
        label="Add"
        @click="handleAddRepository"
      />
    </template>
  </Dialog>

  <!-- Atlas Upload Dialog -->
  <component
    v-if="atlasBrowserComponents?.AtlasUploadDialog"
    :is="atlasBrowserComponents.AtlasUploadDialog"
    v-model:visible="showAtlasUploadDialog"
    :content="atlasUploadContent"
    :filename="atlasUploadFilename"
    :kind="atlasUploadKind"
  />

  <!-- Command Palette -->
  <component
    v-if="commandRegistryRef && commandPaletteComponent"
    :is="commandPaletteComponent"
    ref="commandPaletteRef"
    :commandRegistry="commandRegistryRef"
    :contextProvider="getCommandContext"
  />

  <!-- Action Approval Dialog (ProposedActions from server) -->
  <component
    v-if="tsm.getService('gene.action.components')?.ActionApprovalDialog"
    :is="tsm.getService('gene.action.components').ActionApprovalDialog"
    ref="approvalDialogRef"
    :resultStatus="approvalDialogProps.resultStatus"
    :resultMessage="approvalDialogProps.resultMessage"
    :actions="approvalDialogProps.actions"
  />

  <!-- XMI Import Dialog (UC-ACT-006) -->
  <component
    v-if="xmiImportDialogComponent"
    :is="xmiImportDialogComponent"
    ref="xmiImportDialogRef"
    :xmiContent="xmiImportProps.xmiContent"
    :name="xmiImportProps.name"
  />

  <!-- Another workspace while one is open: it is closed first -->
  <Dialog
    v-model:visible="switchWorkspaceVisible"
    header="Workspace wechseln"
    :modal="true"
    :closable="false"
    :style="{ width: '460px' }"
    data-testid="gene.SwitchWorkspaceDialog"
  >
    <div class="save-confirm-body">
      <i class="pi pi-info-circle save-confirm-icon"></i>
      <div class="save-confirm-text">
        <p class="save-confirm-lead">
          Der Workspace <strong>{{ workspaceDisplayName() }}</strong> ist geöffnet.
        </p>
        <p class="save-confirm-hint">
          Er wird geschlossen, bevor <strong>{{ switchWorkspaceNext }}</strong> geöffnet wird.
        </p>
      </div>
    </div>
    <template #footer>
      <Button label="Abbrechen" severity="secondary" text @click="resolveSwitchWorkspace(false)" />
      <Button label="Schließen und öffnen" icon="pi pi-sign-out" data-testid="gene.SwitchWorkspaceDialog.Confirm" @click="resolveSwitchWorkspace(true)" />
    </template>
  </Dialog>

  <!-- K5: a tab with unsaved changes another open file refers to -->
  <Dialog
    v-model:visible="closeTabVisible"
    header="Ungespeicherte Änderungen"
    :modal="true"
    :closable="false"
    :style="{ width: '480px' }"
    data-testid="gene.CloseTabDialog"
  >
    <div class="save-confirm-body">
      <i class="pi pi-exclamation-triangle save-confirm-icon"></i>
      <div class="save-confirm-text">
        <p class="save-confirm-lead">Andere offene Dateien verweisen auf ungespeicherte Änderungen:</p>
        <ul class="save-confirm-files">
          <li v-for="file in closeTabFiles" :key="file">{{ file }}</li>
        </ul>
        <p class="save-confirm-hint">Ohne Speichern gehen die Änderungen verloren.</p>
      </div>
    </div>
    <template #footer>
      <Button label="Abbrechen" severity="secondary" text data-testid="gene.CloseTabDialog.Cancel" @click="resolveCloseTab('cancel')" />
      <Button label="Verwerfen" severity="danger" text data-testid="gene.CloseTabDialog.Discard" @click="resolveCloseTab('discard')" />
      <Button label="Speichern" icon="pi pi-save" data-testid="gene.CloseTabDialog.Save" @click="resolveCloseTab('save')" />
    </template>
  </Dialog>

  <!-- Unsaved workspace changes before another workspace opens -->
  <Dialog
    v-model:visible="leaveWorkspaceVisible"
    header="Ungespeicherte Änderungen"
    :modal="true"
    :closable="false"
    :style="{ width: '460px' }"
    data-testid="gene.LeaveWorkspaceDialog"
  >
    <div class="save-confirm-body">
      <i class="pi pi-exclamation-triangle save-confirm-icon"></i>
      <div class="save-confirm-text">
        <p class="save-confirm-lead">
          Im Workspace <strong>{{ leaveWorkspaceName }}</strong> gibt es ungespeicherte Änderungen.
        </p>
        <template v-if="leaveWorkspaceFiles.length">
          <p class="save-confirm-hint">Diese Dateien werden beim Wechsel geschlossen, ihre Änderungen gehen verloren:</p>
          <ul class="save-confirm-files" data-testid="gene.LeaveWorkspaceDialog.Files">
            <li v-for="file in leaveWorkspaceFiles" :key="file">{{ file }}</li>
          </ul>
          <p class="save-confirm-hint">„Speichern" sichert nur den Workspace. Dateien vorher speichern oder abbrechen.</p>
        </template>
        <p v-else class="save-confirm-hint">Vor dem Wechsel speichern?</p>
      </div>
    </div>
    <template #footer>
      <Button label="Abbrechen" severity="secondary" text @click="resolveLeaveWorkspace('cancel')" />
      <Button label="Verwerfen" severity="danger" outlined icon="pi pi-trash" @click="resolveLeaveWorkspace('discard')" />
      <Button label="Speichern" icon="pi pi-save" @click="resolveLeaveWorkspace('save')" />
    </template>
  </Dialog>

  <!-- A file opened that the workspace does not list yet -->
  <Dialog
    v-model:visible="addToWorkspaceVisible"
    header="In den Workspace aufnehmen?"
    :modal="true"
    :closable="false"
    :style="{ width: '440px' }"
    data-testid="app.AddToWorkspace"
  >
    <p>
      <strong>{{ addToWorkspaceName }}</strong> gehört noch nicht zum Workspace
      <strong>{{ workspaceDisplayName() }}</strong>. Soll die Datei aufgenommen werden?
    </p>
    <template #footer>
      <Button label="Nein" severity="secondary" text data-testid="app.AddToWorkspace.No" @click="resolveAddToWorkspace(false)" />
      <Button label="Aufnehmen" icon="pi pi-plus" data-testid="app.AddToWorkspace.Yes" @click="resolveAddToWorkspace(true)" />
    </template>
  </Dialog>

  <!-- Save-validation confirm dialog (Metamodeler) -->
  <Dialog
    v-model:visible="saveConfirmVisible"
    header="Validierungsfehler"
    :modal="true"
    :closable="false"
    :style="{ width: '440px' }"
  >
    <div class="save-confirm-body">
      <i class="pi pi-exclamation-triangle save-confirm-icon"></i>
      <div class="save-confirm-text">
        <p class="save-confirm-lead">
          Das Metamodell hat
          <strong>{{ saveConfirmInfo.errorCount }} Validierungsfehler</strong><template
            v-if="saveConfirmInfo.totalCount > saveConfirmInfo.errorCount"
          > und {{ saveConfirmInfo.totalCount - saveConfirmInfo.errorCount }} weitere
            {{ (saveConfirmInfo.totalCount - saveConfirmInfo.errorCount) === 1 ? 'Warnung' : 'Probleme' }}</template>.
        </p>
        <p class="save-confirm-hint">Details findest du im Problems-Panel. Trotzdem speichern?</p>
      </div>
    </div>
    <template #footer>
      <Button label="Abbrechen" severity="secondary" icon="pi pi-times" @click="resolveSaveConfirm(false)" />
      <Button label="Trotzdem speichern" severity="warning" icon="pi pi-save" @click="resolveSaveConfirm(true)" />
    </template>
  </Dialog>

  <!-- Legacy .ecore repair prompt: shown when a metamodel fails to load due to
       absolute self-nsURI hrefs (old serialization). Offers repair & reload. -->
  <Dialog
    v-model:visible="repairPromptVisible"
    header="Metamodell konnte nicht geladen werden"
    :modal="true"
    :closable="false"
    :style="{ width: '460px' }"
  >
    <div class="save-confirm-body">
      <i class="pi pi-wrench save-confirm-icon"></i>
      <div class="save-confirm-text">
        <p class="save-confirm-lead">
          <strong>{{ repairPromptName }}</strong> verwendet ein veraltetes Referenzformat
          (absolute nsURI-Verweise) und lässt sich so nicht laden.
        </p>
        <p class="save-confirm-hint">
          Es kann automatisch repariert werden (interne <code>#//</code>-Verweise) und neu geladen
          werden. Speichere danach, um die reparierte Datei zu sichern.
        </p>
      </div>
    </div>
    <template #footer>
      <Button label="Abbrechen" severity="secondary" icon="pi pi-times" @click="resolveRepairPrompt(false)" />
      <Button label="Reparieren & neu laden" severity="primary" icon="pi pi-wrench" @click="resolveRepairPrompt(true)" />
    </template>
  </Dialog>

  <!-- Generic metamodel load error (no automatic repair applicable) -->
  <Dialog
    v-model:visible="metamodelLoadErrorVisible"
    header="Metamodell konnte nicht geladen werden"
    :modal="true"
    :style="{ width: '460px' }"
  >
    <div class="save-confirm-body">
      <i class="pi pi-times-circle save-confirm-icon"></i>
      <div class="save-confirm-text">
        <p class="save-confirm-lead"><strong>{{ metamodelLoadError.name }}</strong></p>
        <p class="save-confirm-hint">{{ metamodelLoadError.message }}</p>
      </div>
    </div>
    <template #footer>
      <Button label="Schließen" severity="secondary" icon="pi pi-times" @click="metamodelLoadErrorVisible = false" />
    </template>
  </Dialog>

  <!-- Central Loading Overlay with Blur -->
  <div v-if="isLoading" class="loading-overlay" role="status" aria-live="polite" data-testid="gene.LoadingOverlay">
    <div class="loading-content">
      <span class="loading-ring" aria-hidden="true"></span>
      <div class="loading-text">
        <span class="loading-title">{{ loadingText.title }}</span>
        <span v-if="loadingText.name" class="loading-name" :title="loadingText.name">{{ loadingText.name }}</span>
      </div>
    </div>
  </div>
</template>

<style>
/*
 * Global CSS Variables for PrimeVue 4
 * PrimeVue 4 uses CSS-in-JS and doesn't expose global variables by default.
 * We define them here for use in our custom components.
 */
:root {
  /* Surface colors (light theme) */
  --surface-ground: #f8fafc;
  --surface-section: #f1f5f9;
  --surface-card: #ffffff;
  --surface-border: #e2e8f0;
  --surface-hover: rgba(0, 0, 0, 0.04);

  /* Primary colors (Indigo) */
  --primary-color: #6366f1;
  --primary-color-text: #ffffff;

  /* Text colors */
  --text-color: #1e293b;
  --text-color-secondary: #64748b;

  /* Border radius */
  --border-radius: 6px;
}

/* Dark theme overrides */
.dark-theme {
  --surface-border: #3f3f3f7a;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

html, body, #app {
  height: 100%;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

.fallback-layout {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  background: var(--surface-ground, #f8fafc);
}

.loading-message {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1rem;
  color: var(--text-color-secondary, #64748b);
}

.loading-message i {
  font-size: 2rem;
}

.dialog-content {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.save-confirm-body {
  display: flex;
  align-items: flex-start;
  gap: 0.85rem;
  padding: 0.25rem 0;
}

.save-confirm-icon {
  font-size: 1.6rem;
  color: var(--red-500, #ef4444);
  flex-shrink: 0;
  margin-top: 0.1rem;
}

.save-confirm-text {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.save-confirm-lead {
  margin: 0;
  font-size: 0.9rem;
  line-height: 1.4;
}

.save-confirm-hint {
  margin: 0;
  font-size: 0.8rem;
  color: var(--text-color-secondary);
}

.save-confirm-files {
  margin: 0;
  padding-left: 1.1rem;
  font-size: 0.85rem;
  max-height: 8rem;
  overflow-y: auto;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.field label {
  font-weight: 500;
  color: var(--text-color, #1e293b);
}

.w-full {
  width: 100%;
}

.welcome-hint {
  margin: 0;
  font-size: 0.875rem;
  color: var(--text-color-secondary);
}

/* Loading Overlay Styles */
.loading-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--surface-ground, #121212) 55%, transparent);
  backdrop-filter: blur(3px);
  -webkit-backdrop-filter: blur(3px);
  animation: loading-fade-in 0.15s ease-out;
}

/* A card like the panels: surface, thin border, the primary colour as accent */
.loading-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.9rem;
  min-width: 16rem;
  max-width: 22rem;
  padding: 1.4rem 1.6rem 1.1rem;
  text-align: center;
  background: var(--surface-card, var(--surface-section, #1e1e1e));
  border: 1px solid var(--surface-border, #333);
  border-top: 2px solid var(--primary-color);
  border-radius: 8px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.25);
}

/* Spinner in the primary colour; transform only, so it keeps turning while the page works */
.loading-ring {
  width: 2.2rem;
  height: 2.2rem;
  border-radius: 50%;
  border: 3px solid color-mix(in srgb, var(--primary-color) 20%, transparent);
  border-top-color: var(--primary-color);
  animation: loading-spin 0.8s linear infinite;
  will-change: transform;
}

.loading-text {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  min-width: 0;
  max-width: 100%;
}

/* Titled like the panel headings (EXPLORER, MODELLE …) */
.loading-title {
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--primary-color);
}

.loading-name {
  font-size: 0.8rem;
  color: var(--text-color-secondary, #94a3b8);
  font-family: 'JetBrains Mono', 'Fira Code', Consolas, monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@keyframes loading-spin {
  to { transform: rotate(360deg); }
}

@keyframes loading-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

/* Workspace tab: a previewed file, with the way back to the workspace */
.workspace-tab-preview {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.workspace-tab-preview > :last-child {
  flex: 1;
  min-height: 0;
}

.workspace-tab-back {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.45rem 1rem;
  border: none;
  border-bottom: 1px solid var(--surface-border);
  background: var(--surface-ground);
  color: var(--primary-color);
  font-size: 0.8rem;
  text-align: left;
  cursor: pointer;
}

.workspace-tab-back:hover {
  background: var(--surface-hover);
}
</style>
