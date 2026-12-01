/**
 * CWM Editor Plugin
 *
 * A view on CWM models: the context view - one row per object below the
 * context object, with diagram area, fields, text, columns table,
 * references, validation badge and actions menu. The tab shares the instance editor's document and save
 * path; the middle and the toolbar (menu "cwm-editor") are its own.
 */

import type { ModuleContext } from '@eclipse-daanse/tsm'
import { markRaw } from 'tsm:vue'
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
import CwmAspectTab from './aspects/CwmAspectTab.vue'
import { mapMenu } from './map/mapToolbar'

export { CwmEditorTab, CwmContextView, ContextObjectRow, ColumnsTable, ReferencesTable, DiagramArea, FieldRulesDialog } from './components'
export { sectionFor, tableView, isDescription, isTable, slug, objectSlug, type DocSection as DocSectionModel, type TableView } from './composables/documentation'
export { diagramRegistry } from './composables/diagrams'
export { actionRegistry, type CwmAction, type ActionApi } from './composables/actions'
export { addFieldDefaultsFromXmi, reloadWorkspaceFieldDefaults, fieldRule, FIELD_DEFAULTS_NS_URI } from './composables/fieldDefaults'

/** The app dispatches this event on window once the workspace's models and instances are loaded */
const WORKSPACE_LOADED = 'gene:workspace-loaded'
const onWorkspaceLoaded = () => { void reloadWorkspaceFieldDefaults() }
let dropConstraintActions: Array<() => void> = []

export async function activate(context: ModuleContext): Promise<void> {
  context.log.info('Activating CWM Editor plugin...')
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
  // The map's toolbar (menu "cwm-map")
  context.services.get<any>('gene.menu.registry')?.registerMenu('cwm-map', mapMenu(
    () => context.services.get<any>('gene.editor.front')?.frontTabId?.(),
    (event, payload) => eventBus?.emit(event, payload)
  ))
  context.log.info('CWM Editor plugin activated')
}

export async function deactivate(context: ModuleContext): Promise<void> {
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
  context.services.get<any>('gene.menu.registry')?.unregisterMenu?.('cwm-map')
  context.log.info('CWM Editor plugin deactivated')
}
