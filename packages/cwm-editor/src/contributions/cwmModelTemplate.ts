/**
 * "Neues CWM-Modell" at the instances of a CWM workspace
 * (`gene.workspace.instanceTemplates`): an XMI file holding one empty
 * `Model` of the CWM core. Opened in the CWM editor, its map then offers the
 * start assistant ("Grüne Wiese"), as for any model that holds nothing yet.
 */
import type { InstanceTemplate } from 'gene-contracts'
import { EPackageRegistry, URI, XMIResource } from '@emfts/core'
import { CORE_NS } from '../modeling/coreTools'
import { newObject, setByName } from '../composables/creation'

export interface CwmModelTemplateDeps {
  /** The shared resource set, whose registry holds the loaded metamodels */
  resourceSet: () => any
  /** Gives a new object its xmi:id, as the instance tree does */
  assignXmiId: (object: any) => void
  /** Loads these metamodels when they are not yet - from the bundled CWM metamodels */
  ensureMetamodels?: (nsURIs: string[]) => Promise<void>
}

/** The CWM core package: from the shared set's registry, else the global one */
function corePackage(resourceSet: any): any | null {
  return resourceSet?.getPackageRegistry?.()?.getEPackage?.(CORE_NS)
    ?? EPackageRegistry.INSTANCE.getEPackage(CORE_NS)
    ?? null
}

/** The XMI of a new CWM file: one empty model named `name` */
export async function emptyCwmModel(name: string, path: string, deps: CwmModelTemplateDeps): Promise<string> {
  try {
    await deps.ensureMetamodels?.([CORE_NS])
  } catch (e) {
    console.warn('[CWM] Loading the bundled core metamodel failed:', e)
  }
  const model = corePackage(deps.resourceSet())?.getEClassifier?.('Model')
  const root = model ? newObject(model) : null
  if (!root) {
    throw new Error('Das CWM-Metamodell ließ sich nicht laden. Die mitgelieferten CWM-Metamodelle fehlen oder sind nicht erreichbar.')
  }
  setByName(root, 'name', name)
  const resource = new XMIResource(URI.createURI(path))
  resource.getContents().add(root)
  deps.assignXmiId(root)
  return resource.saveToString()
}

export function createCwmModelTemplate(deps: CwmModelTemplateDeps): InstanceTemplate {
  return {
    id: 'cwm-model',
    label: 'Neues CWM-Modell',
    icon: 'pi pi-map',
    workspaceKinds: ['cwm'],
    openWith: 'cwm-map',
    create: (name, path) => emptyCwmModel(name, path, deps),
  }
}
