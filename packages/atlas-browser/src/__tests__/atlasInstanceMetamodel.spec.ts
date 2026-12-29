/**
 * Opening an instance from the Model Atlas: where its metamodel comes from.
 *
 * The explorer route delivers the content of a registry file, and the instance
 * tree loads it. When the matching Ecore lives only in the Model Atlas — and
 * it does, in the same scope, under exactly the nsURI from the instance
 * document — the loader used to stop at "Package not found for prefix".
 *
 * Since @emfts/core 0.3 the loader fetches it itself (emf.ts#88): it collects
 * the unknown nsURIs, gets them through the resource set's URI converter and
 * parses again. The Atlas plugin's metamodel source hands the core the Atlas
 * converter for that — with the providers of the scope the file came from,
 * including its inherited parents. See #152.
 *
 * Moved here from gene-app with the code: the explorer source type and the
 * metamodel source are the plugin's contributions now, and this is what they
 * did before.
 */
import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest'
import { useFileSystem } from 'ui-file-explorer'
import { loadInstancesFromXMI } from 'ui-instance-tree'
import { setPackageURIConverter } from 'ui-instance-tree'
import { ModelAtlasClient } from 'storage-model-atlas'
import { fileSourceProviders } from '../../../ui-file-explorer/src/sourceProviders'
import { prepareMetamodelConverter } from '../../../gene-app/src/services/metamodelConverter'
import { atlasFileSourceProvider } from '../contributions/fileSource'
import { createAtlasMetamodelSource } from '../contributions/metamodelSource'
import { createMetamodelResolver } from '../../../gene-app/src/services/metamodelResolver'
import { BasicEPackage, EPackageRegistry } from '@emfts/core'

const NS = 'https://example.org/person/1.0.0'
/** Its own nsURI for the inheritance case — NS is long registered by then. */
const NS_INHERITED = 'https://example.org/inherited/1.0.0'

const PERSON_ECORE = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmlns:xmi="http://www.omg.org/XMI" xmi:version="2.0"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore"
    name="person" nsURI="${NS}" nsPrefix="person">
  <eClassifiers xsi:type="ecore:EClass" name="Person">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="firstName"
        eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EString"/>
  </eClassifiers>
</ecore:EPackage>`

const PERSONS_XMI = `<?xml version="1.0" encoding="UTF-8"?>
<person:Person xmlns:person="${NS}" xmlns:xmi="http://www.omg.org/XMI"
    xmi:version="2.0" firstName="Ada"/>`

/** A scope with one schema and one object registry. */
const SCOPE_XMI = `<?xml version="1.0" encoding="UTF-8"?>
<workflowapi:Scope xmlns:workflowapi="http://eclipse.org/fennec/model/atlas/workflow/api/1.0.0"
    xmlns:xmi="http://www.omg.org/XMI" xmi:version="2.0" name="jena">
  <registries name="atlas-schema-registry" type="SCHEMA">
    <stages name="draft"/>
  </registries>
  <registries name="configurations" type="OBJECT">
    <stages name="draft"/>
  </registries>
</workflowapi:Scope>`

/**
 * The same scope, but with an inherited platform scope — and without a schema
 * of its own. Exactly the situation in production: shared metamodels live one
 * level up.
 */
const SCOPE_MIT_ELTERN = SCOPE_XMI.replace('name="jena"', 'name="jena" parentScope="platform"')

const PLATFORM_SCOPE_XMI = `<?xml version="1.0" encoding="UTF-8"?>
<workflowapi:Scope xmlns:workflowapi="http://eclipse.org/fennec/model/atlas/workflow/api/1.0.0"
    xmlns:xmi="http://www.omg.org/XMI" xmi:version="2.0" name="platform">
  <registries name="atlas-schema-registry" type="SCHEMA">
    <stages name="release"/>
  </registries>
</workflowapi:Scope>`

function metadataListing(objectId: string, objectName: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<management:ObjectMetadataContainer xmlns:management="http://eclipse.org/fennec/model/atlas/management/1.0.0"
    xmlns:xmi="http://www.omg.org/XMI" xmi:version="2.0">
  <metadata objectId="${objectId}" objectName="${objectName}"/>
</management:ObjectMetadataContainer>`
}

/** Every URL the explorer asked for — the assertions hang on it. */
let requested: string[] = []
/** Does the schema live in the parent scope instead of this one? */
let inherited = false

/** A Model Atlas that answers its documented routes only. */
function fakeAtlas(url: string): Response {
  requested.push(url)
  const u = new URL(url, 'http://atlas.local')
  const p = u.pathname
  const q = (name: string) => u.searchParams.get(name)

  if (p === '/atlas/rest/scopes/jena') {
    return new Response(inherited ? SCOPE_MIT_ELTERN : SCOPE_XMI, { status: 200 })
  }
  if (p === '/atlas/rest/scopes/platform') {
    return new Response(PLATFORM_SCOPE_XMI, { status: 200 })
  }
  if (p === '/atlas/rest/jena/registries/atlas-schema-registry/stages/draft') {
    // In the inherited setup the scope itself does not hold the schema
    return new Response(inherited ? metadataListing('', '') : metadataListing(NS, 'person'), { status: 200 })
  }
  if (p === '/atlas/rest/platform/registries/atlas-schema-registry/stages/release') {
    return new Response(metadataListing(NS_INHERITED, 'inherited'), { status: 200 })
  }
  if (p === '/atlas/rest/platform/registries/atlas-schema-registry/stages/release/content') {
    return q('objectId') === NS_INHERITED
      ? new Response(PERSON_ECORE.replace(NS, NS_INHERITED).replace('name="person"', 'name="inherited"'), {
          status: 200,
        })
      : new Response('not found', { status: 404 })
  }
  if (p === '/atlas/rest/jena/registries/configurations/stages/draft') {
    return new Response(metadataListing('persons', 'persons'), { status: 200 })
  }
  if (p === '/atlas/rest/jena/registries/atlas-schema-registry/stages/draft/content') {
    return q('objectId') === NS
      ? new Response(PERSON_ECORE, { status: 200 })
      : new Response('not found', { status: 404 })
  }
  if (p === '/atlas/rest/jena/registries/configurations/stages/draft/content') {
    return q('objectId') === 'persons'
      ? new Response(PERSONS_XMI, { status: 200 })
      : new Response('not found', { status: 404 })
  }
  return new Response('not found', { status: 404 })
}

/** Installs the converter for this entry, the way the app does - with the Atlas source as the only one. */
async function installConverter(entry: unknown, editorConfig?: unknown, atlasBrowser?: unknown) {
  const source = createAtlasMetamodelSource({
    editorConfig: () => editorConfig,
    atlasBrowser: () => atlasBrowser as never,
  })
  return prepareMetamodelConverter(entry, [source], setPackageURIConverter as never)
}

/** Workspace settings with one Model Atlas resolver, as the settings dialog writes them. */
function resolverSettings(resolver: Record<string, unknown>) {
  return {
    packageResolverChain: {
      value: { resolvers: [{ kind: 'MODEL_ATLAS', enabled: true, baseUrl: '/atlas/rest', ...resolver }] },
    },
  }
}

/** The scope in the explorer, as after "Add Source → Model Atlas". */
async function atlasSource() {
  const fs = useFileSystem()
  const source = fs.addProviderSource('model-atlas', `jena-${Math.random()}`, { baseUrl: '/atlas/rest', scopeName: 'jena' })!
  await fs.refreshSource(source.id)
  return { fs, source }
}

describe('instance from the Model Atlas', () => {
  // The plugin is loaded: its explorer source type is registered
  let unregister: () => void
  beforeAll(() => { unregister = fileSourceProviders.register(atlasFileSourceProvider) })
  afterAll(() => unregister())

  beforeEach(() => {
    requested = []
    inherited = false
    vi.stubGlobal('fetch', vi.fn(async (input: any) => fakeAtlas(String(input))))
  })

  it('the scope carries both schema and instance', async () => {
    const { fs, source } = await atlasSource()

    const ecoreEntry = fs.getFileByPath(source.id, 'atlas-schema-registry/draft/person.ecore')
    const instance = fs.getFileByPath(source.id, 'configurations/draft/persons.xmi')
    expect(ecoreEntry?.extension).toBe('.ecore')
    expect(instance?.extension).toBe('.xmi')

    // Both are retrievable — gene has everything it needs
    expect(await fs.readTextFile(ecoreEntry as never)).toContain(`nsURI="${NS}"`)
    expect(await fs.readTextFile(instance as never)).toContain(`xmlns:person="${NS}"`)
  })

  it('without an installed converter the load stops', async () => {
    const { fs, source } = await atlasSource()
    const instance = fs.getFileByPath(source.id, 'configurations/draft/persons.xmi')
    const content = await fs.readTextFile(instance as never)

    // Only the providers are missing — at least the loader names the nsURI now
    await expect(loadInstancesFromXMI(content, instance!.path)).rejects.toThrow(
      new RegExp(`Package not found for prefix 'person' \\(nsURI '${NS}'\\)`),
    )
  })

  it('with the converter installed the loader fetches the schema itself', async () => {
    const { fs, source } = await atlasSource()
    const instance = fs.getFileByPath(source.id, 'configurations/draft/persons.xmi')
    const content = await fs.readTextFile(instance as never)

    const setup = await installConverter(instance)
    expect(setup.searched).toContain('jena/atlas-schema-registry/draft')

    const result = await loadInstancesFromXMI(content, instance!.path)
    expect(result.loadedCount).toBe(1)
    expect(result.errors).toEqual([])
    expect(result.missingPackages).toEqual([])
    // The schema came through the Atlas, not out of nowhere
    expect(requested.some((u) => u.includes('atlas-schema-registry') && u.includes('/content'))).toBe(
      true,
    )
  })

  it('an nsURI nobody knows is reported with its nsURI', async () => {
    const { fs, source } = await atlasSource()
    const instance = fs.getFileByPath(source.id, 'configurations/draft/persons.xmi')
    const fremd = PERSONS_XMI.replace(NS, 'https://example.org/unbekannt/1.0.0')

    await installConverter(instance)
    // The loader tries, finds nothing and names the nsURI — not just the
    // prefix, from which nothing could be fetched
    await expect(loadInstancesFromXMI(fremd, 'unbekannt.xmi')).rejects.toThrow(
      /nsURI 'https:\/\/example\.org\/unbekannt\/1\.0\.0'/,
    )
  })

  it('without an origin nothing is installed — with a reason', async () => {
    // Exactly the Atlas browser's case, before it passed its origin along
    const setup = await installConverter({ name: 'x.xmi', path: 'atlas://x.xmi' })
    expect(setup.searched).toEqual([])
    expect(setup.note).toMatch(/keine Fundstelle/)
  })

  it('without the plugin the explorer has no Atlas source type', () => {
    unregister()
    try {
      expect(useFileSystem().addProviderSource('model-atlas', 'jena', { baseUrl: '/atlas/rest', scopeName: 'jena' })).toBeNull()
    } finally {
      unregister = fileSourceProviders.register(atlasFileSourceProvider)
    }
  })

  it('the schema may live in the inherited platform scope', async () => {
    // The scope itself does not hold it — its registry listing does not carry
    // inherited schemas. Without the parent chain it would stay unfindable.
    inherited = true
    const { fs, source } = await atlasSource()
    const instance = fs.getFileByPath(source.id, 'configurations/draft/persons.xmi')
    const content = PERSONS_XMI.replace(NS, NS_INHERITED)

    const setup = await installConverter(instance)
    expect(setup.searched).toContain('platform/atlas-schema-registry/release')

    const result = await loadInstancesFromXMI(content, 'inherited.xmi')
    expect(result.loadedCount).toBe(1)
    expect(result.missingPackages).toEqual([])
  })

  it('a resolver from the workspace settings follows the scope chain too', async () => {
    // A local file - no Atlas origin. Only the configured resolver points to
    // the tenant scope, and the schema lives in its parent. Before, the
    // resolver asked exactly the configured scope and stage and never got there.
    inherited = true
    const setup = await installConverter(
      { name: 'local.xmi', path: 'instances/local.xmi' },
      resolverSettings({ scopeName: 'jena', stage: 'release' }),
    )
    expect(setup.searched).toContain('platform/atlas-schema-registry/release')
    // The configured stage only where the scope has it: jena knows no 'release'
    expect(setup.searched.some((s) => s.startsWith('jena/') && s.endsWith('/release'))).toBe(false)

    const result = await loadInstancesFromXMI(
      PERSONS_XMI.replace(NS, NS_INHERITED),
      'local.xmi',
    )
    expect(result.loadedCount).toBe(1)
    expect(result.missingPackages).toEqual([])
  })

  it('a connected Atlas is asked too - a downloaded file has no origin and no settings', async () => {
    // The case after "Download...": a local file, nothing in the settings,
    // but the Atlas browser is connected to the tenant scope.
    inherited = true
    const client = new ModelAtlasClient({ baseUrl: '/atlas/rest' })
    const browser = {
      connections: { value: [{ id: 'c1', baseUrl: '/atlas/rest', scopeName: 'jena', status: 'connected' }] },
      getClient: (id: string) => (id === 'c1' ? client : undefined),
    }
    const setup = await installConverter({ name: 'downloaded.xmi', path: 'instances/downloaded.xmi' }, undefined, browser)
    expect(setup.searched).toContain('platform/atlas-schema-registry/release')

    const result = await loadInstancesFromXMI(PERSONS_XMI.replace(NS, NS_INHERITED), 'downloaded.xmi')
    expect(result.loadedCount).toBe(1)
    expect(result.missingPackages).toEqual([])
  })

  it('a connection that is not connected is left out', async () => {
    const browser = {
      connections: { value: [{ id: 'c1', baseUrl: '/atlas/rest', scopeName: 'jena', status: 'error' }] },
      getClient: () => new ModelAtlasClient({ baseUrl: '/atlas/rest' }),
    }
    const setup = await installConverter({ name: 'x.xmi', path: 'x.xmi' }, undefined, browser)
    expect(setup.searched).toEqual([])
    expect(setup.note).toMatch(/keine Fundstelle/)
  })

  it('the metamodel resolver finds the schema through the Atlas source - as gene.metamodel.resolver did', async () => {
    const { fs, source } = await atlasSource()
    const instance = fs.getFileByPath(source.id, 'configurations/draft/persons.xmi')
    const NS_RESOLVER = 'https://example.org/resolver/1.0.0'
    const loaded: string[] = []
    const atlas = createAtlasMetamodelSource({ editorConfig: () => undefined, atlasBrowser: () => undefined })
    // The scope serves the schema under this nsURI too
    const original = atlas.fetch
    atlas.fetch = async (nsURIs, entry) => {
      const result = await original([NS], entry)
      return { found: new Map([...result.found].map(([, c]) => [NS_RESOLVER, c.replace(NS, NS_RESOLVER)])), searched: result.searched }
    }
    const resolver = createMetamodelResolver({
      fileSystem: () => null,
      workspaceSourceId: () => undefined,
      modelBrowser: () => ({
        // The model browser's part, reduced: what it was handed lands in the registry
        async loadEcoreFile(content: string, sourceFile: string) {
          loaded.push(sourceFile)
          expect(content).toContain(`nsURI="${NS_RESOLVER}"`)
          const pkg = new BasicEPackage()
          pkg.setName('resolver'); pkg.setNsURI(NS_RESOLVER)
          EPackageRegistry.INSTANCE.set(NS_RESOLVER, pkg)
        },
      }),
      sources: () => [atlas],
    })
    const result = await resolver.resolve([NS_RESOLVER], instance)
    expect(result.resolved).toEqual([NS_RESOLVER])
    expect(result.searched).toContain('jena/atlas-schema-registry/draft')
    expect(loaded).toEqual([`atlas:${NS_RESOLVER}`])
  })
})
