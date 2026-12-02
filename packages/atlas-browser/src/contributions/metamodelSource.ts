/**
 * The Model Atlas as a metamodel source (`gene.metamodel.sources`).
 *
 * In EMF a package's nsURI is an ordinary resource URI, and the resource set's
 * URI converter says where the Ecore really is. Since `@emfts/core` 0.3
 * (emf.ts#88) the loader fetches unknown nsURIs through it. This says which
 * Atlas providers apply to a document - the scope it came from with its
 * inherited parents, the resolver chain of the workspace settings, every
 * connected Atlas - and builds the converter and the schema fetch for them.
 *
 * Lives in the Atlas plugin: without it loaded, the core asks no Atlas.
 */
import type { MetamodelSource } from 'gene-contracts'
import {
  ModelAtlasClient,
  createAtlasURIConverter,
  describeProvider,
  fetchSchemas,
  providersForScopeChain,
} from 'storage-model-atlas'

/** What an explorer entry carries about its Atlas origin. */
interface AtlasHandle {
  atlasBaseUrl: string
  scopeName: string
  token?: string
  stage?: string
}

/** What the Atlas browser offers about its connections (service `gene.atlas.browser`) */
export interface AtlasConnectionsLike {
  connections?: { value?: Array<{ id: string; baseUrl: string; scopeName: string; status?: string }> }
  getClient?(connectionId: string): unknown
}

/** Reads a feature of an EObject, typed or reflective. */
export function featureValue(obj: any, name: string): any {
  if (!obj) return undefined
  if (obj[name] !== undefined) return obj[name]
  if (typeof obj.eGet === 'function') {
    const feature = obj.eClass?.()?.getEStructuralFeature?.(name)
    if (feature) return obj.eGet(feature)
  }
  return undefined
}

/** Does this explorer entry carry an Atlas origin? */
function atlasHandle(entry: any): AtlasHandle | null {
  const handle = entry?.handle
  return handle?.atlasBaseUrl && handle?.scopeName ? (handle as AtlasHandle) : null
}

/**
 * The Atlas providers that apply to a document: the scope it came from with its
 * inherited parents, plus the resolver chain of the workspace settings, plus
 * every connected Atlas.
 */
export async function collectAtlasProviders(
  entry: any,
  editorConfig: any,
  atlasBrowser?: AtlasConnectionsLike | null,
): Promise<{ providers: unknown[]; searched: string[] }> {
  const providers: any[] = []
  // The same scope may come twice - from the file and from the settings
  const seen = new Set<string>()
  const add = (baseUrl: string, found: any[]) => {
    for (const p of found) {
      const key = `${baseUrl}|${describeProvider(p)}`
      if (seen.has(key)) continue
      seen.add(key)
      providers.push(p)
    }
  }

  // 1. Implicit: the instance's own scope and its inherited parents
  const handle = atlasHandle(entry)
  if (handle) {
    const client = new ModelAtlasClient({ baseUrl: handle.atlasBaseUrl, token: handle.token })
    add(handle.atlasBaseUrl, await providersForScopeChain(client, handle.scopeName, handle.stage))
  }

  /*
   * 2. In addition: the resolver chain from the workspace settings - with the
   * inherited parents too. Shared metamodels live up the chain (a tenant's
   * `compiled` sits in `atlas`, two levels above it), and a scope's own
   * listing does not carry them. The configured stage is asked first where a
   * scope has it; otherwise each scope's own stages count.
   */
  const chain = editorConfig?.packageResolverChain?.value
  const resolvers = chain ? featureValue(chain.__v_raw || chain, 'resolvers') || [] : []
  for (const resolver of resolvers) {
    if ((featureValue(resolver, 'enabled') ?? true) === false) continue
    if (String(featureValue(resolver, 'kind')) !== 'MODEL_ATLAS') continue
    const baseUrl = featureValue(resolver, 'baseUrl')
    const scopeName = featureValue(resolver, 'scopeName')
    if (!baseUrl || !scopeName) continue
    const client = new ModelAtlasClient({ baseUrl, token: featureValue(resolver, 'token') })
    add(baseUrl, await providersForScopeChain(client, scopeName, featureValue(resolver, 'stage') || undefined))
  }

  /*
   * 3. Last: every Atlas the browser is connected to, with its scope chain.
   * A file downloaded from the Atlas is a local file afterwards - it carries
   * no origin, and without a resolver in the settings its metamodels were
   * nowhere to be found. The browser's own client is taken, so its sign-in
   * counts here too.
   */
  for (const connection of atlasBrowser?.connections?.value ?? []) {
    if (connection.status && connection.status !== 'connected') continue
    const client = atlasBrowser?.getClient?.(connection.id)
    if (!client || !connection.scopeName) continue
    add(connection.baseUrl, await providersForScopeChain(client as never, connection.scopeName))
  }
  return { providers, searched: providers.map((p) => describeProvider(p)) }
}

export function createAtlasMetamodelSource(deps: {
  /** The workspace settings (`gene.editor.config`), asked each time */
  editorConfig: () => any
  /** The shared Atlas browser - its connections are asked last */
  atlasBrowser: () => AtlasConnectionsLike | null | undefined
}): MetamodelSource {
  return {
    id: 'atlas',
    async fetch(nsURIs, entry) {
      const { providers, searched } = await collectAtlasProviders(entry, deps.editorConfig(), deps.atlasBrowser())
      if (providers.length === 0) return { found: new Map(), searched: [] }
      const found: Map<string, string> = await fetchSchemas(nsURIs, providers as never)
      return { found, searched }
    },
    async converterFor(entry) {
      const { providers, searched } = await collectAtlasProviders(entry, deps.editorConfig(), deps.atlasBrowser())
      if (providers.length === 0) return null
      return { converter: createAtlasURIConverter(providers as never), searched }
    },
    describeLocation(location) {
      return location.startsWith('atlas://') ? 'aus dem Atlas' : undefined
    },
  }
}
