/**
 * Which metamodels belong to the open project (`gene.workspace.metamodels`).
 *
 * - A CWM project: the CWM metamodels - everything the contributed sources
 *   list in their catalogs (the bundled CWM models, subpackages included).
 *   A workspace file with one of their nsURIs, e.g. its own `core.ecore`,
 *   stands in for the bundled one, as everywhere.
 * - An EMF project: the metamodels its workspace names (`modelSources`) - the
 *   packages loaded from those files.
 *
 * Nothing else the registry holds (Ecore, gene's own models, what a file
 * happened to need) is the project's.
 */
import { shallowRef } from 'tsm:vue'
import type { MetamodelCatalog, MetamodelSource, ProjectMetamodels } from 'gene-contracts'

export type WorkspaceKind = 'cwm' | 'emf'

export interface ProjectMetamodelsDeps {
  /** The kind of the open workspace; null when none is open */
  workspaceKind: () => WorkspaceKind | null
  /** The contributed metamodel sources, whose catalogs make up a CWM project */
  sources: () => readonly MetamodelSource[]
  /** The locations the workspace names as its metamodels, as stored (relative to the workspace file or absolute) */
  modelLocations: () => readonly string[]
  /** The path of the workspace file, for resolving relative locations */
  workspacePath: () => string | null
  /** The registry's packages with the file each was loaded from */
  registryPackages: () => ReadonlyArray<{ nsURI: string; sourceFile?: string | null; ePackage?: any }>
  /** Loads metamodels by nsURI the usual way (workspace first, then the sources) */
  resolve: (nsURIs: string[]) => Promise<unknown>
}

/** A package and the subpackages with an nsURI of their own */
function nsURIsOf(ePackage: any, out: Set<string>): void {
  const ns = ePackage?.getNsURI?.()
  if (ns) out.add(ns)
  for (const sub of ePackage?.getESubpackages?.() ?? []) nsURIsOf(sub, out)
}

/** The ways a stored location may appear as a registry source file */
export function locationVariants(location: string, workspacePath: string | null): string[] {
  const folder = workspacePath && workspacePath.includes('/') ? workspacePath.slice(0, workspacePath.lastIndexOf('/')) : ''
  const beside = !location.startsWith('/') && folder ? `${folder}/${location}` : location
  return [...new Set([beside, location, location.replace(/^\//, '')])]
}

export function catalogNsURIs(catalogs: readonly MetamodelCatalog[]): Set<string> {
  return new Set(catalogs.flatMap((c) => c.models.flatMap((m) => [m.nsURI, ...(m.subNsURIs ?? [])])))
}

export function createProjectMetamodels(deps: ProjectMetamodelsDeps): ProjectMetamodels {
  /** The catalogs' nsURIs - read asynchronously, kept for the reactive answer */
  const catalog = shallowRef<ReadonlySet<string>>(new Set())
  let reading: Promise<ReadonlySet<string>> | null = null

  async function readCatalogs(): Promise<ReadonlySet<string>> {
    if (!reading) {
      reading = (async () => {
        const catalogs = await Promise.all(deps.sources().map((s) => s.catalog?.().catch(() => null) ?? Promise.resolve(null)))
        const found = catalogNsURIs(catalogs.filter((c): c is MetamodelCatalog => !!c))
        const before = catalog.value
        if (found.size !== before.size || [...found].some((ns) => !before.has(ns))) catalog.value = found
        return found
      })().finally(() => { reading = null })
    }
    return reading
  }

  function emfNsURIs(): Set<string> {
    const files = new Set(deps.modelLocations().flatMap((l) => locationVariants(l, deps.workspacePath())))
    const out = new Set<string>()
    for (const p of deps.registryPackages()) {
      if (p.sourceFile && files.has(p.sourceFile)) {
        out.add(p.nsURI)
        nsURIsOf(p.ePackage, out)
      }
    }
    return out
  }

  return {
    nsURIs() {
      const kind = deps.workspaceKind()
      if (kind === 'cwm') {
        if (catalog.value.size === 0) void readCatalogs()
        return catalog.value.size > 0 ? catalog.value : null
      }
      if (kind === 'emf') {
        const set = emfNsURIs()
        return set.size > 0 ? set : null
      }
      return null
    },
    async ensureLoaded() {
      if (deps.workspaceKind() !== 'cwm') return
      const nsURIs = await readCatalogs()
      if (nsURIs.size > 0) await deps.resolve([...nsURIs])
    },
  }
}
