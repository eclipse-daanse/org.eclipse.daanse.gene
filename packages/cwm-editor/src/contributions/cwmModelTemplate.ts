/**
 * "Neue CWM-Datei" at the instances of a CWM workspace
 * (`gene.workspace.instanceTemplates`): an empty XMI resource. What comes
 * first - a `Model`, a `Description`, several elements side by side - is up
 * to the user and made with the usual means of the editor; nothing is
 * assumed here.
 */
import type { InstanceTemplate } from 'gene-contracts'
import { URI, XMIResource } from '@emfts/core'
import { CORE_NS } from '../modeling/coreTools'

export interface CwmModelTemplateDeps {
  /** Loads these metamodels when they are not yet - from the bundled CWM metamodels */
  ensureMetamodels?: (nsURIs: string[]) => Promise<void>
}

/** The XMI of a new CWM file: a resource without content */
export async function emptyCwmResource(path: string, deps: CwmModelTemplateDeps): Promise<string> {
  // The core is loaded up front so its classes are offered for the first element
  try {
    await deps.ensureMetamodels?.([CORE_NS])
  } catch (e) {
    console.warn('[CWM] Loading the bundled core metamodel failed:', e)
  }
  return new XMIResource(URI.createURI(path)).saveToString()
}

export function createCwmModelTemplate(deps: CwmModelTemplateDeps): InstanceTemplate {
  return {
    id: 'cwm-file',
    label: 'Neue CWM-Datei',
    icon: 'pi pi-file',
    workspaceKinds: ['cwm'],
    openWith: 'cwm-map',
    create: (_name, path) => emptyCwmResource(path, deps),
  }
}
