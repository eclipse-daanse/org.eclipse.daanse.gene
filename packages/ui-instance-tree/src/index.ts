/**
 * Instance Tree Module
 *
 * Provides EMF instance tree editor for the Model Perspective.
 */

import type { ModuleContext } from '@eclipse-daanse/tsm'
import { markRaw } from 'tsm:vue'
import { METAMODEL_SOURCES, type ContributionRegistry, type MetamodelCatalog, type MetamodelSource } from 'gene-contracts'
import { setMetamodelCatalogReader, setMetamodelOriginLookup, setProblemsOpener } from './composables/resourceSetState'
import ResourceSetStatus from './components/ResourceSetStatus.vue'
import type { PanelRegistry, ActivityRegistry, PerspectiveManager } from 'ui-perspectives'
import { setPerspectiveManager, setEditorConfigForViews } from './composables/useViews'
import instanceCommandsEcore from '../model/instance-commands.ecore?raw'

// Re-export types
export * from './types'
import { getObjectIconInfo } from './types'

// Re-export editor context (for perspective switching)
export {
  type EditorContext,
  type EditorMode,
  type EditorContextService,
  type TreeNode,
  type PackageInfo,
  type ClassInfo,
  EDITOR_CONTEXT_KEY,
  provideEditorContext,
  useEditorContext,
  getEditorContextService
} from './context/editorContext'

/*
 * Die Sammelstelle der Dateiansichten. Als Komponente exportiert, damit der
 * Loader sie findet und laufen laesst — sie sammelt, was sich unter
 * `gene.editor.art` anmeldet.
 */
export { EditorArtCollector } from './context/editorArtCollector'

export { createInstanceContext } from './context/instanceContext'
// Eine Instanzdatei je Editor-Tab
export {
  instanzTabIdFuer,
  instanzTabDokument,
  instanzTabIstGeladen,
  instanzTabGeschlossen,
  instanzTabUngesichertReferenziert,
  offeneInstanzTabIds,
  geteiltesModellUebernehmen,
  workspaceDokument,
  heldResource,
  setWorkspaceFile,
  getWorkspaceFile,
  isWorkspaceView,
  WORKSPACE_DOCUMENT_ID
} from './composables/tabDokumente'
export { createMetamodelContext } from './context/metamodelContext'

// Re-export composables
export {
  useInstanceTree,
  useSharedInstanceTree,
  setSharedResource,
  getSharedResource,
  getInstanceLoadingState,
  loadInstancesFromXMI,
  setPackageURIConverter,
  getSharedResourceSet,
  getObjectSourcePath,
  setObjectSourcePath,
  setCanonicalPackageRegistry,
  // XMI ID functions
  getXmiId,
  setXmiId,
  generateXmiId,
  hasXmiId,
  getObjectByXmiId,
  generateMissingXmiIds,
  assignXmiId,
  updateXmiIdFromAttribute,
  assignXmiIdsRecursive,
  type XMILoadResult
} from './composables/useInstanceTree'

// Multi-resource: standalone load + referenced-resource auto-load
export {
  getSharedResources,
  loadResourceStandalone,
  setInstanceFileReader
} from './composables/useInstanceTree'

// Re-export views composable
export {
  useViews,
  useSharedViews,
  getSharedViews,
  getTypeUri,
  getElementUri,
  setPerspectiveManager,
  getPerspectiveManager,
  type FilterType,
  type MappingScope as ViewMappingScope,
  type TreeFilterState,
  type TreeViewState
} from './composables/useViews'

// Re-export icon registry
export {
  MappingScope,
  IconLibrary,
  type IconSpec,
  type IconMapping,
  resolveIconClass,
  getIconForClass,
  registerIconMapping,
  registerIconMappings,
  clearCustomMappings,
  getAllMappings,
  createIconMapping,
  loadFromEditorConfig,
  clearEditorConfigMappings,
  onIconsChanged
} from './services/iconRegistry'

// Re-export icon provider system
export {
  iconProviderRegistry,
  getIconProviderRegistry,
  resolveCustomIconDataUrl
} from './services/iconProviderRegistry'
export type {
  IconProvider,
  IconDefinition,
  SelectedIcon,
  ProviderSearchResult
} from './services/iconProviders'
export { PrimeIconsProvider } from './services/providers/PrimeIconsProvider'
export { CustomIconProvider, CUSTOM_ICONS_PROVIDER_ID, type CustomIconEntry } from './services/providers/CustomIconProvider'

// Re-export components
export { InstanceTree, ViewsPanel, IconPicker } from './components'

// Import for service registration
import * as components from './components'
import {
  useInstanceTree,
  useSharedInstanceTree,
  setSharedResource,
  getSharedResource,
  getSharedResources,
  getInstanceLoadingState,
  loadInstancesFromXMI,
  loadResourceStandalone,
  setInstanceFileReader,
  setPackageURIConverter,
  getSharedResourceSet,
  getObjectSourcePath,
  setObjectSourcePath,
  getXmiId,
  setXmiId,
  generateXmiId,
  hasXmiId,
  getObjectByXmiId,
  generateMissingXmiIds,
  assignXmiId,
  updateXmiIdFromAttribute,
  assignXmiIdsRecursive,
  setCanonicalPackageRegistry
} from './composables/useInstanceTree'
import {
  useViews,
  useSharedViews,
  getSharedViews,
  getTypeUri,
  getElementUri
} from './composables/useViews'
import * as iconRegistry from './services/iconRegistry'
import { getIconRegistryService } from './services/iconRegistry'

// Import context functions for service registration
import { createInstanceContext, setTsmContext } from './context/instanceContext'
import {
  instanzTabIdFuer,
  instanzTabDokument,
  instanzTabIstGeladen,
  instanzTabGeschlossen,
  instanzTabUngesichertReferenziert,
  offeneInstanzTabIds,
  geteiltesModellUebernehmen,
  workspaceDokument,
  heldResource,
  setWorkspaceFile,
  getWorkspaceFile,
  isWorkspaceView,
  WORKSPACE_DOCUMENT_ID,
  setDocumentResourceWatcher
} from './composables/tabDokumente'
import { createMetamodelContext } from './context/metamodelContext'
import { validateDocument } from './composables/validateDocument'

// Import icon provider system
import { iconProviderRegistry, getIconProviderRegistry } from './services/iconProviderRegistry'
import { PrimeIconsProvider } from './services/providers/PrimeIconsProvider'
import {
  EDITOR_CONTEXT_KEY,
  provideEditorContext,
  useEditorContext,
  getEditorContextService
} from './context/editorContext'

/**
 * Check for dangling (unresolved proxy) references in the shared resource
 */
function checkDanglingReferences(): Array<{ className: string; featureName: string; objectUri: string }> {
  const resource = getSharedResource()
  if (!resource) return []

  const results: Array<{ className: string; featureName: string; objectUri: string }> = []
  const contents = resource.getContents()

  function checkObject(obj: any) {
    if (!obj?.eClass) return
    const eClass = obj.eClass()
    const features = eClass.getEAllStructuralFeatures?.() || eClass.getEStructuralFeatures?.() || []

    for (const feature of features) {
      // Only check references (not attributes or containments)
      if (!feature.getEType || feature.isContainment?.()) continue
      const isRef = feature.constructor?.name?.includes('Reference') ||
                    (feature.getEType?.()?.constructor?.name?.includes('Class') && !feature.isContainment?.())
      if (!isRef) continue

      const value = obj.eGet?.(feature)
      if (!value) continue

      const checkProxy = (v: any) => {
        if (v && typeof v.eIsProxy === 'function' && v.eIsProxy()) {
          results.push({
            className: eClass.getName?.() || 'Unknown',
            featureName: feature.getName?.() || 'unknown',
            objectUri: v.eProxyURI?.()?.toString?.() || 'unknown'
          })
        }
      }

      if (Array.isArray(value)) {
        value.forEach(checkProxy)
      } else if (value && typeof value[Symbol.iterator] === 'function') {
        for (const v of value) checkProxy(v)
      } else {
        checkProxy(value)
      }
    }

    // Recurse into contained objects
    const containments = eClass.getEAllContainments?.() || []
    for (const cont of containments) {
      const children = obj.eGet?.(cont)
      if (!children) continue
      const arr = Array.isArray(children) ? children :
                  typeof children[Symbol.iterator] === 'function' ? Array.from(children) : [children]
      arr.forEach(checkObject)
    }
  }

  for (const root of contents) {
    checkObject(root)
  }

  return results
}

/**
 * TSM lifecycle: activate
 * Registers instance tree services
 */
/** Answers "Validate OCL" from the menu; kept to unsubscribe on deactivate */
let validateRequestHandler: (() => Promise<void>) | null = null

export async function activate(context: ModuleContext): Promise<void> {
  context.log.info('Activating Instance Tree module...')

  // Inject canonical package registry from main bundle
  const canonicalRegistry = context.services.get('gene.package.registry')
  if (canonicalRegistry) {
    setCanonicalPackageRegistry(canonicalRegistry)
    context.log.info('Canonical package registry set')
  }

  // Register built-in icon providers
  const primeIconsProvider = new PrimeIconsProvider()
  iconProviderRegistry.register(primeIconsProvider)
  context.log.info('PrimeIcons provider registered')

  // Register icon provider registry as TSM service
  context.services.register('gene.icons.registry', iconProviderRegistry)

  // Set EditorConfig reference for views
  const editorConfig = context.services.get<any>('gene.editor.config')
  if (editorConfig) {
    setEditorConfigForViews(editorConfig)
  }

  // Set PerspectiveManager reference for useViews
  const pm = context.services.get<PerspectiveManager>('ui.registry.perspectives')
  if (pm) {
    setPerspectiveManager(pm)
    context.log.info('PerspectiveManager set for views')
  } else {
    context.log.warn('PerspectiveManager not available yet, will retry...')
    // Retry after a short delay (other modules may not be loaded yet)
    setTimeout(() => {
      const pmRetry = context.services.get<PerspectiveManager>('ui.registry.perspectives')
      if (pmRetry) {
        setPerspectiveManager(pmRetry)
        context.log.info('PerspectiveManager set for views (retry)')
      }
    }, 500)
  }

  // Register shared instance tree state as DI service
  const sharedTree = useSharedInstanceTree()
  /*
   * "The" instance tree is the one of the tab in front. Every file has its own
   * document now; what asks here (the save dialog) means the front one. The
   * shared tree only remains as a fallback while no instance tab is in front.
   */
  const frontDocument = () => {
    const tabId: string | undefined = context.services.get<any>('gene.editor.front')?.frontTabId?.()
    // Any tab that holds an instance document - the instance editor's or the CWM editor's
    return tabId && offeneInstanzTabIds().includes(tabId) ? instanzTabDokument(tabId) : null
  }
  context.services.register('gene.instance.tree.state', {
    get instance() { return frontDocument()?.instance ?? sharedTree }
  })

  /*
   * Validation of the open documents. Every resource of every instance tab is
   * handed to the problems service, which validates it at once and again on
   * every change; a closed tab lets its resources go. The problems panel is a
   * plugin of its own and may arrive later - so it is waited for.
   */
  void context.services.whenAvailable<any>('gene.problems').then((problems) => {
    setDocumentResourceWatcher({
      attach: (resource) => {
        problems.attachTo(resource, { validateImmediately: true }).catch((e: unknown) =>
          context.log.warn('Live validation could not be attached', e))
      },
      detach: (resource) => {
        problems.detachFrom(resource).catch(() => {})
      }
    })
  })

  /*
   * "Validate OCL" in the menu: the document of the tab in front, all its
   * resources. The menu only sends the request; for a while nobody answered it.
   */
  validateRequestHandler = async () => {
    const problems = context.services.get<any>('gene.problems')
    const dokument = frontDocument()
    if (!problems?.validateResource || !dokument) return
    await validateDocument(dokument.resources.value, problems, context.services.get<any>('gene.eventbus'))
  }
  // The bus comes with the app shell, which may start after this plugin
  void context.services.whenAvailable<any>('gene.eventbus').then((bus) => {
    if (validateRequestHandler) bus.on?.('validate-ocl-request', validateRequestHandler)
  })

  // Register components as service (legacy)
  context.services.register('ui.instance-tree.components', components)

  // Register composables as service
  context.services.register('ui.instance-tree.composables', {
    // Icon of an object as the tree shows it (class icon, custom mappings)
    getObjectIconInfo,
    useInstanceTree,
    useSharedInstanceTree,
    setSharedResource,
    getSharedResource,
    getSharedResources,
    getInstanceLoadingState,
    loadInstancesFromXMI,
    loadResourceStandalone,
    setInstanceFileReader,
    setPackageURIConverter,
    // Eine Instanzdatei je Editor-Tab
    instanzTabIdFuer,
    instanzTabDokument,
    instanzTabIstGeladen,
    instanzTabGeschlossen,
    instanzTabUngesichertReferenziert,
    offeneInstanzTabIds,
    geteiltesModellUebernehmen,
    // The document of a CWM workspace: all its instance files
    workspaceDokument,
    heldResource,
    setWorkspaceFile,
    getWorkspaceFile,
    isWorkspaceView,
    WORKSPACE_DOCUMENT_ID,
    createInstanceContext,
    getSharedResourceSet,
    getObjectSourcePath,
    setObjectSourcePath,
    // XMI ID functions
    getXmiId,
    setXmiId,
    generateXmiId,
    hasXmiId,
    getObjectByXmiId,
    generateMissingXmiIds,
    assignXmiId,
    updateXmiIdFromAttribute,
    assignXmiIdsRecursive
  })

  /*
   * The one resource set of the application. Whoever loads models - the model
   * browser, the metamodeler - takes this one, so a reference from an instance
   * into a metamodel is resolved against the same resources.
   */
  context.services.register('gene.resourceset', getSharedResourceSet())

  // What the ResourceSet holds: summary in the status bar, a click shows it
  /*
   * Where a metamodel came from: the model browser knows its source file, the
   * metamodel source that delivered it names that (e.g. „mitgeliefert“).
   */
  setMetamodelOriginLookup((nsURI) => {
    const registry = context.services.get<any>('ui.model-browser.composables')?.useSharedModelRegistry?.()
    const info = ((registry?.userPackages?.value ?? []) as any[]).find((p) => p.nsURI === nsURI)
    const location: string = info?.sourceFile ?? ''
    if (!location) return info?.isBuiltIn ? 'eingebaut' : ''
    const sources = context.services.get<ContributionRegistry<MetamodelSource>>(METAMODEL_SOURCES)?.items.value ?? []
    for (const source of sources) {
      const described = source.describeLocation?.(location)
      if (described) return described
    }
    return location
  })
  // What the metamodel sources bring along, loaded or not - e.g. the bundled CWM models
  setMetamodelCatalogReader(async () => {
    const sources = context.services.get<ContributionRegistry<MetamodelSource>>(METAMODEL_SOURCES)?.items.value ?? []
    const catalogs = await Promise.all(sources.map((s) => s.catalog?.().catch(() => null) ?? Promise.resolve(null)))
    return catalogs.filter((c): c is MetamodelCatalog => !!c)
  })
  void context.services.whenAvailable<any>('gene.layout.state').then((layoutState) => {
    setProblemsOpener(() => {
      if (!layoutState.state?.visibility?.panelArea) layoutState.togglePanelArea?.()
      layoutState.selectPanelTab?.('ocl-problems')
    })
    layoutState?.registerStatusBarItem?.({
      id: 'resourceset-summary',
      content: markRaw(ResourceSetStatus),
      alignment: 'left',
      priority: 50,
      tooltip: 'Was im ResourceSet liegt – Klick zeigt die Ressourcen',
    })
  })

  // Register icon registries as TSM services
  context.services.register('gene.icons.classRegistry', getIconRegistryService())
  context.services.register('ui.instance-tree.iconRegistry', iconRegistry)

  // Pass TSM context for lazy service resolution (model-browser loads after instance-tree)
  setTsmContext(context)

  // Register shared views as DI service
  const sharedViews = useSharedViews()
  context.services.register('gene.views', sharedViews)

  // Register views composable as service (legacy compat)
  context.services.register('ui.instance-tree.views', {
    useViews,
    useSharedViews,
    getSharedViews,
    getTypeUri,
    getElementUri
  })

  // Register editor context as DI service
  const editorContextService = getEditorContextService()
  context.services.register('gene.editor.context', editorContextService)

  // Register editor context functions as service (legacy compat)
  context.services.register('ui.instance-tree.context', {
    createInstanceContext,
    createMetamodelContext,
    provideEditorContext,
    useEditorContext,
    EDITOR_CONTEXT_KEY
  })

  // Register model-editor perspective
  const perspectiveManager = context.services.get<PerspectiveManager>('ui.registry.perspectives')
  if (perspectiveManager) {
    perspectiveManager.registry.register({
      id: 'model-editor',
      name: 'Model Editor',
      icon: 'pi pi-pencil',
      requiresWorkspace: true,
      order: 10,
      defaultLayout: {
        left: ['instance-tree'],
        center: ['properties'],
        right: ['model-browser'],
        bottom: ['ocl-problems', 'action-jobs']
      },
      defaultVisibility: { left: true, right: true, bottom: true }
    })
    context.log.info('Model Editor perspective registered')
  }

  // Register with panel registry
  const panelRegistry = context.services.get<PanelRegistry>('ui.registry.panels')
  if (panelRegistry) {
    const eventBus = context.services.get<any>('gene.eventbus')
    panelRegistry.register({
      id: 'instance-tree',
      title: 'Instances',
      icon: 'pi pi-sitemap',
      component: markRaw(components.InstanceTree),
      perspectives: ['model-editor'],
      defaultLocation: 'left',
      defaultOrder: 0,
      headerActions: [
        { icon: 'pi pi-search', tooltip: 'Search (Ctrl+Shift+F)', onClick: () => eventBus?.emit('open-search-dialog') },
        { icon: 'pi pi-plus', tooltip: 'New…', onClick: (e: any) => eventBus?.emit('show-add-menu', e) }
      ]
    } as any)
    context.log.info('Instance Tree panel registered')

context.log.info('ViewsPanel available as component (integrated in InstanceTree)')
  }

  // Register with activity registry
  const activityRegistry = context.services.get<ActivityRegistry>('ui.registry.activities')
  if (activityRegistry) {
    activityRegistry.register({
      id: 'instance-tree',
      icon: 'pi pi-sitemap',
      label: 'Instances',
      tooltip: 'Instance Tree',
      panelId: 'instance-tree',
      order: 0,
      perspectives: ['model-editor']
    })
    context.log.info('Instance Tree activity registered')

  }

  // Register commands from ecore
  const commandRegistry = context.services.get<any>('gene.command.registry')
  const keybindingSvc = context.services.get<any>('gene.keybindings')
  if (commandRegistry) {
    const cmds = commandRegistry.registerCommandsFromEcore(instanceCommandsEcore, 'ui-instance-tree')
    if (keybindingSvc) keybindingSvc.registerFromCommands(cmds)

    // UC-ACT-006: XMI-Import als Aktionsergebnis
    commandRegistry.registerHandler('instance.importXmi', async (args: any) => {
      const xmiContent = args?.xmiContent as string
      if (!xmiContent) return

      const mode = args?.mode as string | undefined
      const targetUri = (args?.targetResourceUri as string) || 'action-result://import.xmi'
      const artifactName = args?.name as string | undefined

      // No mode specified → show import dialog to let user choose
      if (!mode) {
        const eventBus = context.services.get<any>('gene.eventbus')
        eventBus?.emit('instance:showImportDialog', { xmiContent, name: artifactName })
        return
      }

      const state = useSharedInstanceTree()
      const eventBus = context.services.get<any>('gene.eventbus')
      const problemsService = context.services.get<any>('gene.problems')

      try {
        if (mode === 'REPLACE') {
          // Clear existing resource before loading new content
          setSharedResource(null)
          const result = await loadInstancesFromXMI(xmiContent, targetUri)
          context.log.info(`XMI Import (REPLACE): ${result.loadedCount} objects loaded`)

          if (result.loadedCount === 0) {
            if (problemsService?.addIssues) {
              problemsService.addIssues([{
                severity: 'ERROR',
                message: 'XMI Import failed: No objects could be loaded. The metamodel may not be registered.',
                className: 'XMI Import'
              }])
            }
          }

          if (result.errors.length > 0) {
            if (problemsService?.addIssues) {
              problemsService.addIssues(result.errors.map((e: any) => ({
                severity: 'ERROR',
                message: `Import error: ${e.message}`,
                className: 'XMI Import'
              })))
            }
          }

          // Check for dangling references
          const danglingRefs = checkDanglingReferences()
          if (danglingRefs.length > 0 && problemsService?.addIssues) {
            problemsService.addIssues(danglingRefs.map(d => ({
              severity: 'WARN',
              message: `Dangling reference: ${d.featureName} on ${d.className} → unresolved proxy`,
              className: d.className,
              featureName: d.featureName
            })))
          }

          eventBus?.emit('instance:imported', { mode, count: result.loadedCount, danglingRefs: danglingRefs.length })

        } else if (mode === 'MERGE') {
          // MERGE: add to existing resource (loadInstancesFromXMI appends by default)
          const result = await loadInstancesFromXMI(xmiContent, targetUri)
          context.log.info(`XMI Import (MERGE): ${result.loadedCount} objects merged`)

          if (result.loadedCount === 0) {
            if (problemsService?.addIssues) {
              problemsService.addIssues([{
                severity: 'ERROR',
                message: 'XMI Import (MERGE) failed: No objects could be parsed. The metamodel may not be registered.',
                className: 'XMI Import'
              }])
            }
          }

          if (result.errors.length > 0) {
            if (problemsService?.addIssues) {
              problemsService.addIssues(result.errors.map((e: any) => ({
                severity: 'ERROR',
                message: `Import error: ${e.message}`,
                className: 'XMI Import'
              })))
            }
          }

          const danglingRefs = checkDanglingReferences()
          if (danglingRefs.length > 0 && problemsService?.addIssues) {
            problemsService.addIssues(danglingRefs.map(d => ({
              severity: 'WARN',
              message: `Dangling reference: ${d.featureName} on ${d.className} → unresolved proxy`,
              className: d.className,
              featureName: d.featureName
            })))
          }

          eventBus?.emit('instance:imported', { mode, count: result.loadedCount, danglingRefs: danglingRefs.length })

        } else if (mode === 'STANDALONE') {
          // STANDALONE: fresh view — load this file plus its referenced resources
          const result = await loadResourceStandalone(xmiContent, targetUri, { replace: true })
          context.log.info(`XMI Import (STANDALONE): ${result.loadedCount} objects, ${result.referencedLoaded} referenced resource(s)`)

          if (result.loadedCount === 0 && problemsService?.addIssues) {
            problemsService.addIssues([{
              severity: 'ERROR',
              message: 'XMI Import failed: No objects could be loaded. The metamodel may not be registered.',
              className: 'XMI Import'
            }])
          }

          if (result.errors.length > 0 && problemsService?.addIssues) {
            problemsService.addIssues(result.errors.map((e: any) => ({
              severity: 'ERROR',
              message: `Import error: ${e.message}`,
              className: 'XMI Import'
            })))
          }

          const danglingRefs = checkDanglingReferences()
          if (danglingRefs.length > 0 && problemsService?.addIssues) {
            problemsService.addIssues(danglingRefs.map(d => ({
              severity: 'WARN',
              message: `Dangling reference: ${d.featureName} on ${d.className} → unresolved proxy`,
              className: d.className,
              featureName: d.featureName
            })))
          }

          eventBus?.emit('instance:imported', { mode, count: result.loadedCount, danglingRefs: danglingRefs.length })
        }
      } catch (err: any) {
        context.log.error(`XMI Import failed: ${err.message}`)
        if (problemsService?.addIssues) {
          problemsService.addIssues([{
            severity: 'ERROR',
            message: `XMI Import failed: ${err.message}. The required metamodel may not be loaded.`,
            className: 'XMI Import'
          }])
        }
        // Show problems panel
        const ls = context.services.get<any>('gene.layout.state')
        if (ls) {
          if (!ls.state?.visibility?.panelArea) ls.togglePanelArea?.()
          ls.selectPanelTab?.('ocl-problems')
        }
      }
    })

    // Set Icon: open the (workspace) icon settings prefilled with the class of
    // the selected object. Bridges to the ui-layout dialog via the event bus
    // (same pattern as instance.importXmi -> instance:showImportDialog).
    /*
     * Create Instance acts on the instance tab in front. With a class name
     * (from an action) the root is created at once; from the palette the
     * tree's dialog asks for the class. Without an instance tab there is
     * nothing to create into.
     */
    commandRegistry.registerHandler('instance.createInstance', async (args: any) => {
      if (!frontDocument()) {
        context.log.warn('Create Instance: no instance editor in front')
        return
      }
      const eb = context.services.get<any>('gene.eventbus')
      eb?.emit('show-new-instance-dialog', { className: args?.className as string | undefined })
    })

    commandRegistry.registerHandler('instance.setIcon', async (args: any) => {
      const targetType = args?.targetType as string | undefined
      const eb = context.services.get<any>('gene.eventbus')
      eb?.emit('show-workspace-settings', { section: 'icons', targetType })
    })

    context.log.info('Instance commands registered')
  }

  // Register menu for model-editor perspective
  const menuRegistry = context.services.get<any>('gene.menu.registry')
  if (menuRegistry) {
    const eventBus = context.services.get<any>('gene.eventbus')
    const sharedViews = useSharedViews()
    // The menu speaks for the tab in front: a document with a resource can be saved and checked
    const frontInstance = () => frontDocument()?.instance ?? null
    const hasContent = () => (frontDocument()?.resources.value.length ?? 0) > 0

    menuRegistry.registerMenu('model-editor', [
      {
        id: 'instance.add',
        icon: 'pi pi-plus',
        label: 'Neu…',
        disabled: () => !frontInstance(),
        // The tree in front shows its "New Instance / New Resource" menu at the button
        action: (event?: MouseEvent) => eventBus?.emit('show-add-menu', event)
      },
      {
        id: 'instance.save',
        icon: 'pi pi-save',
        label: 'Save Instances',
        disabled: () => !hasContent(),
        action: () => eventBus?.emit('save-instances-request')
      },
      {
        id: 'instance.validateOcl',
        icon: 'pi pi-check-circle',
        label: 'Validate OCL (local)',
        disabled: () => !hasContent(),
        action: () => eventBus?.emit('validate-ocl-request')
      },
      { id: 'sep1', separator: true, icon: '', label: '', action: () => {} },
      {
        id: 'instance.showSupertypes',
        icon: 'pi pi-sitemap',
        label: 'Show Supertypes',
        active: () => !!frontInstance()?.showSuperTypes.value,
        action: () => { const t = frontInstance(); if (t) t.showSuperTypes.value = !t.showSuperTypes.value }
      },
      { id: 'sep2', separator: true, icon: '', label: '', action: () => {} },
      {
        id: 'instance.views',
        icon: 'pi pi-filter',
        label: 'Views & Filter',
        active: () => !!sharedViews.activeViewId.value,
        popover: markRaw(components.ViewFilterPopover),
        action: () => {}
      },
      { id: 'sep3', separator: true, icon: '', label: '', action: () => {} },
      {
        id: 'instance.iconSettings',
        icon: 'pi pi-cog',
        label: 'Icon Settings',
        // Opens the general (workspace) icon settings on the Icon Mappings tab
        action: () => eventBus?.emit('show-workspace-settings', { section: 'icons' })
      }
    ])
    context.log.info('Model-editor menu registered')
  }

  context.log.info('Instance Tree module activated')
}

/**
 * TSM lifecycle: deactivate
 * Unregisters services
 */
export async function deactivate(context: ModuleContext): Promise<void> {
  context.log.info('Deactivating Instance Tree module...')

  setDocumentResourceWatcher(null)
  if (validateRequestHandler) {
    context.services.get<any>('gene.eventbus')?.off?.('validate-ocl-request', validateRequestHandler)
    validateRequestHandler = null
  }

  // Clear PerspectiveManager reference
  setPerspectiveManager(null)

  setMetamodelOriginLookup(null)
  setMetamodelCatalogReader(null)
  setProblemsOpener(null)
  context.services.get<any>('gene.layout.state')?.unregisterStatusBarItem?.('resourceset-summary')
  context.services.unregister('gene.editor.context')
  context.services.unregister('gene.views')
  context.services.unregister('ui.instance-tree.components')
  context.services.unregister('ui.instance-tree.composables')
  context.services.unregister('ui.instance-tree.iconRegistry')
  context.services.unregister('ui.instance-tree.views')
  context.services.unregister('ui.instance-tree.context')

  context.log.info('Instance Tree module deactivated')
}
