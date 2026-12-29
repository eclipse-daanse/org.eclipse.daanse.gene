/**
 * The CWM metamodels the UI brings along (public/cwm-models, a copy of
 * org.eclipse.daanse.cwm kept up to date by `npm run cwm-models:sync`), as a
 * metamodel source (`gene.metamodel.sources`): in a CWM workspace the user
 * does not load them - whatever a file needs is taken from here, together
 * with the metamodels that one needs in turn.
 */
import type { MetamodelCatalog, MetamodelSource } from 'gene-contracts'

export interface BundledMetamodel {
  name: string
  nsURI: string
  /** The nsURIs of its subpackages - loading it brings them too */
  subNsURIs?: string[]
  /** Relative to the folder of index.json */
  file: string
  /** The metamodels it refers to */
  dependsOn: string[]
}

export interface BundledIndex {
  sources?: Array<{ repository: string; commit?: string | null }>
  /** Each one after those it needs */
  models: BundledMetamodel[]
}

/**
 * The bundled metamodels needed for these nsURIs: the wanted ones and all
 * they need, in the order of the index - every one after those it needs.
 * nsURIs the bundle does not have are left out.
 */
export function closure(index: BundledIndex, nsURIs: readonly string[]): BundledMetamodel[] {
  // A subpackage's nsURI leads to the metamodel that holds it
  const byNs = new Map<string, BundledMetamodel>()
  for (const m of index.models) for (const ns of [m.nsURI, ...(m.subNsURIs ?? [])]) byNs.set(ns, m)
  const needed = new Set<string>()
  const add = (ns: string) => {
    const model = byNs.get(ns)
    if (!model || needed.has(model.nsURI)) return
    needed.add(model.nsURI)
    for (const dep of model.dependsOn) add(dep)
  }
  for (const ns of nsURIs) add(ns)
  return index.models.filter((m) => needed.has(m.nsURI))
}

export interface BundledSourceDeps {
  /** Reads a file of the bundle, relative to its folder */
  fetchText(file: string): Promise<string>
  /** Whether the bundle applies now - in a CWM workspace */
  active(): boolean
}

export const BUNDLED_SOURCE_LABEL = 'Mitgelieferte CWM-Metamodelle'

export function createBundledMetamodelSource(deps: BundledSourceDeps): MetamodelSource & {
  /** The Ecore texts for these nsURIs and what they need, regardless of the workspace */
  texts(nsURIs: readonly string[]): Promise<Map<string, string>>
} {
  let index: Promise<BundledIndex> | null = null
  /** The commit of the CWM repository the bundle was taken from - known once the index is read */
  let commit: string | null = null
  const loadIndex = () => {
    index ??= deps.fetchText('index.json').then((text) => {
      const parsed = JSON.parse(text) as BundledIndex
      commit = parsed.sources?.[0]?.commit ?? null
      return parsed
    }).catch((e) => {
      index = null
      throw e
    })
    return index
  }

  async function texts(nsURIs: readonly string[]): Promise<Map<string, string>> {
    const found = new Map<string, string>()
    for (const model of closure(await loadIndex(), nsURIs)) found.set(model.nsURI, await deps.fetchText(model.file))
    return found
  }

  return {
    id: 'cwm',
    async fetch(nsURIs) {
      if (!deps.active()) return { found: new Map(), searched: [] }
      return { found: await texts(nsURIs), searched: [BUNDLED_SOURCE_LABEL] }
    },
    async catalog(): Promise<MetamodelCatalog | null> {
      if (!deps.active()) return null
      const { models } = await loadIndex()
      return {
        label: BUNDLED_SOURCE_LABEL,
        ...(commit ? { version: `cwm ${commit.slice(0, 7)}` } : {}),
        models: models.map(({ name, nsURI, subNsURIs, file }) => ({ name, nsURI, ...(subNsURIs ? { subNsURIs } : {}), file })),
        read: async (nsURI) => {
          const model = models.find((m) => m.nsURI === nsURI)
          if (!model) throw new Error(`Nicht im Bundle: ${nsURI}`)
          return deps.fetchText(model.file)
        },
      }
    },
    describeLocation(location) {
      if (!location.startsWith('cwm:')) return undefined
      return commit ? `mitgeliefert · cwm ${commit.slice(0, 7)}` : 'mitgeliefert'
    },
    texts,
  }
}
