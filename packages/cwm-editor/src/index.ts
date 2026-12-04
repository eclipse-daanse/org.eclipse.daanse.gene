/**
 * CWM Editor Plugin
 *
 * A view on CWM models: the context view - one row per object below the
 * context object, with diagram area, fields, text, columns table,
 * references, validation badge and actions menu. The tab shares the instance editor's document and save
 * path; the middle and the toolbar (menu "cwm-editor") are its own.
 */

import type { ModuleContext } from '@eclipse-daanse/tsm'
import { defineComponent, h, markRaw } from 'tsm:vue'
import { CwmEditorTab, CwmContextView, CwmViewFilter } from './components'
import { diagramRegistry } from './composables/diagrams'
import { actionRegistry } from './composables/actions'
import { constraintActions } from './composables/oclConstraints'
import {
  addFieldDefaultsFromXmi,
  registerFieldDefaultsPackage,
  reloadWorkspaceFieldDefaults,
  setEditorConfigForFieldRules,
  setFieldDefaultsFileSystem
} from './composables/fieldDefaults'
import { setDocumentFileSystem } from './composables/documentFiles'
import { cwmMenu, CWM_VIEW_SCOPE } from './composables/toolbar'
import CwmModelingTab from './modeling/CwmModelingTab.vue'
import { modelingMenu } from './modeling/modelingToolbar'
import CwmModelTab from './model/CwmModelTab.vue'
import { modelMenu } from './model/modelToolbar'
import CwmMapTab from './map/CwmMapTab.vue'
import { setResourceFilter } from './composables/resourceFilter'
import { createAspectTagger } from './map/aspectTags'
import CwmAspectTab from './aspects/CwmAspectTab.vue'
import { INSTANCE_TEMPLATES, METAMODEL_SOURCES, WORKSPACE_FILE_TAGS, WORKSPACE_PANELS, type ContributionRegistry, type InstanceTemplate, type MetamodelSource, type WorkspaceFileTagger, type WorkspacePanel } from 'gene-contracts'
import { EPackageRegistry } from '@emfts/core'
import { createCwmModelTemplate } from './contributions/cwmModelTemplate'
import { createBundledMetamodelSource } from './contributions/bundledMetamodels'
import CwmHelpMenu from './status/CwmHelpMenu.vue'

/** Where the bundled CWM metamodels are served (public/cwm-models) */
const BUNDLE_URL = `${(import.meta as any).env?.BASE_URL ?? '/'}cwm-models/`

export { CwmEditorTab, CwmContextView, ContextObjectRow, ColumnsTable, ReferencesTable, DiagramArea, FieldRulesDialog } from './components'
export { sectionFor, tableView, isDescription, isTable, slug, objectSlug, type DocSection as DocSectionModel, type TableView } from './composables/documentation'
export { diagramRegistry } from './composables/diagrams'
export { actionRegistry, type CwmAction, type ActionApi } from './composables/actions'
export { addFieldDefaultsFromXmi, reloadWorkspaceFieldDefaults, fieldRule, FIELD_DEFAULTS_NS_URI } from './composables/fieldDefaults'

/** The app dispatches this event on window once the workspace's models and instances are loaded */
const WORKSPACE_LOADED = 'gene:workspace-loaded'
const onWorkspaceLoaded = () => { void reloadWorkspaceFieldDefaults() }
let dropConstraintActions: Array<() => void> = []
/** What this plugin added to the core's registries, to take back on deactivate */
const contributed: Array<() => void> = []
let deactivated = false

/** Adds to one of the core's registries once it is there */
function contribute<T>(context: ModuleContext, id: string, item: T): void {
  void context.services.whenAvailable<ContributionRegistry<T>>(id).then((registry) => {
    if (!deactivated) contributed.push(registry.register(item))
  })
}

/** A package the registry can use - it may hold descriptors too */
function registered(nsURI: string): boolean {
  return typeof (EPackageRegistry.INSTANCE.get(nsURI) as any)?.getEClassifiers === 'function'
}

export async function activate(context: ModuleContext): Promise<void> {
  context.log.info('Activating CWM Editor plugin...')
  // The resource filter of the views over the whole workspace - set by whoever opens one
  context.services.register('ui.cwm-editor.resourceFilter', { set: setResourceFilter })
  context.services.register('ui.cwm-editor.components', { CwmEditorTab, CwmContextView, CwmModelingTab, CwmModelTab, CwmMapTab, CwmAspectTab })
  // Which EClasses get a diagram area (PH-10); plugins add or remove classes
  context.services.register('ui.cwm-editor.diagrams', diagramRegistry)
  // Actions menu per EClass (PH-4); plugins add their own
  context.services.register('ui.cwm-editor.actions', actionRegistry)
  // The C-OCL constraints of a row's class: open them, or add one, in the constraint editor
  const services = (id: string) => context.services.get<any>(id)
  dropConstraintActions = constraintActions(services).map(a => actionRegistry.register(a))

  // Field rules (CR-2): kept in the workspace file; legacy *.fielddefaults.xmi are still read
  await registerFieldDefaultsPackage()
  setFieldDefaultsFileSystem(context.services.get('gene.filesystem') ?? null)
  setDocumentFileSystem(context.services.get('gene.filesystem') ?? null)
  window.addEventListener(WORKSPACE_LOADED, onWorkspaceLoaded)
  void reloadWorkspaceFieldDefaults()
  // The app registers its EditorConfig after mounting - possibly after this plugin
  void context.services.whenAvailable<any>('gene.editor.config').then(config => setEditorConfigForFieldRules(config))
  context.services.register('ui.cwm-editor.fielddefaults', { addFieldDefaultsFromXmi, reloadWorkspaceFieldDefaults })

  // Own toolbar: the CWM view replaces the menu "cwm-editor", not the instance editor's
  const eventBus = context.services.get<any>('gene.eventbus')
  context.services.get<any>('gene.menu.registry')?.registerMenu('cwm-editor', cwmMenu(
    () => context.services.get<any>('gene.editor.front')?.frontTabId?.(),
    (event, payload) => eventBus?.emit(event, payload),
    {
      popover: markRaw(CwmViewFilter),
      // The CWM scope of the views, looked up late: the instance tree may activate after this plugin
      active: () => !!context.services.get<any>('ui.instance-tree.views')?.useSharedViews?.(CWM_VIEW_SCOPE)?.activeViewId?.value
    }
  ))
  // The modeling editor's own toolbar (menu "cwm-modeling")
  context.services.get<any>('gene.menu.registry')?.registerMenu('cwm-modeling', modelingMenu(
    () => context.services.get<any>('gene.editor.front')?.frontTabId?.(),
    (event, payload) => eventBus?.emit(event, payload)
  ))
  // The model editor's toolbar (menu "cwm-model")
  context.services.get<any>('gene.menu.registry')?.registerMenu('cwm-model', modelMenu(
    () => context.services.get<any>('gene.editor.front')?.frontTabId?.(),
    (event, payload) => eventBus?.emit(event, payload)
  ))
  deactivated = false
  /*
   * The bundled CWM metamodels: in a CWM workspace (.cws) the resolver takes
   * what a file needs from here, the user loads nothing.
   */
  const inCwmWorkspace = () =>
    /\.cws$/i.test(String(context.services.get<any>('gene.editor.config')?.workspaceFilePath?.value ?? ''))

  // Help in the status bar, beside "Search" - the CWM 1.1 specification; only in a CWM workspace
  void context.services.whenAvailable<any>('gene.layout.state').then((layoutState) => {
    if (deactivated) return
    layoutState?.registerStatusBarItem?.({
      id: 'cwm-help',
      content: markRaw(defineComponent({ setup: () => () => h(CwmHelpMenu, { visible: inCwmWorkspace }) })),
      alignment: 'right',
      priority: 60,
      tooltip: 'Hilfe zu CWM',
    })
  })

  const bundled = createBundledMetamodelSource({
    fetchText: async (file) => {
      const response = await fetch(`${BUNDLE_URL}${file}`)
      if (!response.ok) throw new Error(`${BUNDLE_URL}${file}: ${response.status}`)
      return response.text()
    },
    active: inCwmWorkspace,
  })
  contribute<MetamodelSource>(context, METAMODEL_SOURCES, bundled)
  // "Neue CWM-Datei" at the instances of a CWM workspace
  contribute<InstanceTemplate>(context, INSTANCE_TEMPLATES, createCwmModelTemplate({
    ensureMetamodels: async (nsURIs) => {
      const missing = nsURIs.filter(ns => !registered(ns))
      if (missing.length === 0) return
      const browser = context.services.get<any>('ui.model-browser.composables')
      for (const [ns, text] of await bundled.texts(missing)) {
        if (!registered(ns)) await browser?.loadEcoreFile?.(text, `cwm:${ns}`)
      }
    },
  }))
  // The overview of all the workspace's resources, in the workspace tab
  contribute<WorkspacePanel>(context, WORKSPACE_PANELS, { id: 'cwm-overview', order: 10, workspaceKinds: ['cwm'], component: CwmMapTab })
  // The aspects occurring in each resource, as tags at its row - a click opens the aspect filtered to it
  contribute<WorkspaceFileTagger>(context, WORKSPACE_FILE_TAGS, createAspectTagger({ getService: (id: string) => context.services.get<any>(id) }))
  context.log.info('CWM Editor plugin activated')
}

export async function deactivate(context: ModuleContext): Promise<void> {
  deactivated = true
  context.services.get<any>('gene.layout.state')?.unregisterStatusBarItem?.('cwm-help')
  for (const undo of contributed.splice(0)) undo()
  setEditorConfigForFieldRules(null)
  context.services.unregister('ui.cwm-editor.components')
  context.services.unregister('ui.cwm-editor.diagrams')
  dropConstraintActions.forEach(drop => drop())
  dropConstraintActions = []
  context.services.unregister('ui.cwm-editor.actions')
  window.removeEventListener(WORKSPACE_LOADED, onWorkspaceLoaded)
  context.services.unregister('ui.cwm-editor.fielddefaults')
  context.services.get<any>('gene.menu.registry')?.unregisterMenu?.('cwm-editor')
  context.services.get<any>('gene.menu.registry')?.unregisterMenu?.('cwm-modeling')
  context.services.get<any>('gene.menu.registry')?.unregisterMenu?.('cwm-model')
  context.log.info('CWM Editor plugin deactivated')
}
