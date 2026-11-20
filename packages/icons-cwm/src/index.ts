/**
 * CWM Icons Plugin
 *
 * Provides 630 class icons for GenE: the Common Warehouse Metamodel
 * (OMG CWM 1.1) plus the cwmx and daanse extension models.
 * The icons are hand-drawn SVGs bundled with the plugin; the border colour of
 * each icon encodes its source package and each file handles dark mode itself.
 */

import type { ModuleContext } from '@eclipse-daanse/tsm'
import { CwmIconsProvider } from './CwmIconsProvider'

let provider: CwmIconsProvider | null = null

/** Id and priority of the default icons per CWM class: above the generic default (0), below workspace mappings (20) */
const RESOLVER_ID = 'cwm-icons.classes'
const RESOLVER_PRIORITY = 10

/**
 * TSM lifecycle: activate
 * Registers the CWM icon provider.
 */
export async function activate(context: ModuleContext): Promise<void> {
  context.log.info('Activating CWM icon plugin...')

  const registry = context.services.get<any>('gene.icons.registry')
  if (!registry) {
    context.log.warn('Icon provider registry not available')
    return
  }

  provider = new CwmIconsProvider()

  // Inject background-image rules before registering so the picker can render.
  await provider.loadStyles()

  registry.register(provider)
  context.log.info('CWM icon provider registered')

  // Every CWM class gets its icon by default; the instance tree may come up after this plugin
  const own = provider
  void context.services.whenAvailable<any>('gene.icons.classRegistry').then(classRegistry => {
    if (provider !== own) return
    classRegistry?.registerClassIconResolver?.({
      id: RESOLVER_ID,
      priority: RESOLVER_PRIORITY,
      resolve: (eClass: any) => own.resolveClass(eClass)
    })
  })
}

/**
 * TSM lifecycle: deactivate
 * Unregisters the provider.
 */
export async function deactivate(context: ModuleContext): Promise<void> {
  context.log.info('Deactivating CWM icon plugin...')

  context.services.get<any>('gene.icons.classRegistry')?.unregisterClassIconResolver?.(RESOLVER_ID)
  const registry = context.services.get<any>('gene.icons.registry')
  if (registry && provider) {
    registry.unregister(provider.id)
    context.log.info('CWM icon provider unregistered')
  }

  provider = null
}

// Re-export for direct usage
export { CwmIconsProvider } from './CwmIconsProvider'
