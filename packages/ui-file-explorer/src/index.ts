/**
 * File Explorer Module
 *
 * Provides local file system browsing using the File System Access API.
 */

import type { ModuleContext } from '@eclipse-daanse/tsm'
import { markRaw } from 'tsm:vue'
import type { PanelRegistry, ActivityRegistry, PerspectiveManager } from 'ui-perspectives'
import fileCommandsEcore from '../model/file-commands.ecore?raw'

// Re-export types
export * from './types'

// Re-export composables
export { useFileSystem, useSharedFileSystem } from './composables/useFileSystem'

// Re-export components
export { FileExplorer, WorkspacePreview } from './components'

// Import for service registration
import * as components from './components'
import { useFileSystem, useSharedFileSystem } from './composables/useFileSystem'
import { workspaceOpen as startViewWorkspaceOpen } from './startView'

/**
 * TSM lifecycle: activate
 * Registers file explorer services and panels
 */
export async function activate(context: ModuleContext): Promise<void> {
  context.log.info('Activating File Explorer module...')

  // Register components as service (legacy)
  context.services.register('ui.file-explorer.components', components)

  // Register shared file system as TSM service
  const sharedFS = useSharedFileSystem()
  context.services.register('gene.filesystem', sharedFS)

  // Contribution point: plugins can offer actions on workspace files
  // (e.g. "open this mapping XMI in the mapping wizard").
  const { fileActionRegistry } = await import('./fileActions')
  context.services.register('gene.file.actions', fileActionRegistry)

  // Contribution point: source types beyond local, IndexedDB and Git
  const { fileSourceProviders } = await import('./sourceProviders')
  const { FILE_SOURCE_PROVIDERS } = await import('gene-contracts')
  context.services.register(FILE_SOURCE_PROVIDERS, fileSourceProviders)

  // Note: restoreLocalSources() requires a user gesture for requestPermission().
  // It is called from the Recent Workspaces list on click, not automatically.

  // Register composables as service (legacy)
  context.services.register('ui.file-explorer.composables', {
    useFileSystem,
    useSharedFileSystem
  })

  // Register explorer perspective
  const perspectiveManager = context.services.get<PerspectiveManager>('ui.registry.perspectives')
  if (perspectiveManager) {
    perspectiveManager.registry.register({
      id: 'explorer',
      name: 'Explorer',
      icon: 'pi pi-folder',
      requiresWorkspace: false,
      order: 0,
      defaultLayout: {
        left: ['file-explorer'],
        center: ['workspace-preview'],
        right: [],
        bottom: []
      },
      defaultVisibility: { left: true, right: false, bottom: false }
    })
    context.log.info('Explorer perspective registered')
  }

  // Register with panel registry
  const panelRegistry = context.services.get<PanelRegistry>('ui.registry.panels')
  if (panelRegistry) {
    // File explorer sidebar panel
    const eventBus = context.services.get<any>('gene.eventbus')
    panelRegistry.register({
      id: 'file-explorer',
      title: 'Explorer',
      icon: 'pi pi-folder',
      component: markRaw(components.FileExplorer),
      perspectives: ['explorer'],
      defaultLocation: 'left',
      defaultOrder: 0,
      headerActions: [
        {
          icon: 'pi pi-plus',
          tooltip: 'Add Source',
          // Adding a storage location belongs to the start view, without a workspace
          visible: () => !startViewWorkspaceOpen.value,
          onClick: (e: Event) => eventBus?.emit('explorer:add-source', e),
        },
        { icon: 'pi pi-refresh', tooltip: 'Refresh All', onClick: () => eventBus?.emit('explorer:refresh-all') }
      ]
    } as any)
    context.log.info('File Explorer panel registered')

    // Workspace preview panel for center
    panelRegistry.register({
      id: 'workspace-preview',
      title: 'Workspace',
      icon: 'pi pi-box',
      component: markRaw(components.WorkspacePreview),
      perspectives: ['explorer'],
      defaultLocation: 'center',
      defaultOrder: 0,
      closable: false
    })
    context.log.info('Workspace preview panel registered')
  }

  // Register with activity registry
  const activityRegistry = context.services.get<ActivityRegistry>('ui.registry.activities')
  if (activityRegistry) {
    activityRegistry.register({
      id: 'file-explorer',
      icon: 'pi pi-folder',
      label: 'Explorer',
      tooltip: 'File Explorer',
      panelId: 'file-explorer',
      perspectiveId: 'explorer',
      order: 0,
      perspectives: ['explorer']
    })
    context.log.info('File Explorer activity registered')
  }

  // Register commands from ecore
  const commandRegistry = context.services.get<any>('gene.command.registry')
  const keybindingService = context.services.get<any>('gene.keybindings')
  if (commandRegistry) {
    const cmds = commandRegistry.registerCommandsFromEcore(fileCommandsEcore, 'ui-file-explorer')
    if (keybindingService) keybindingService.registerFromCommands(cmds)
    context.log.info('File commands registered')
  }

  context.log.info('File Explorer module activated')
}

/**
 * TSM lifecycle: deactivate
 * Unregisters services
 */
export async function deactivate(context: ModuleContext): Promise<void> {
  context.log.info('Deactivating File Explorer module...')

  // Unregister from registries
  const panelRegistry = context.services.get<PanelRegistry>('ui.registry.panels')
  if (panelRegistry) {
    panelRegistry.unregister('file-explorer')
  }

  const activityRegistry = context.services.get<ActivityRegistry>('ui.registry.activities')
  if (activityRegistry) {
    activityRegistry.unregister('file-explorer')
  }

  context.services.unregister('gene.filesystem')
  context.services.unregister('gene.file.actions')
  context.services.unregister('gene.filesystem.providers')
  context.services.unregister('ui.file-explorer.components')
  context.services.unregister('ui.file-explorer.composables')

  context.log.info('File Explorer module deactivated')
}
