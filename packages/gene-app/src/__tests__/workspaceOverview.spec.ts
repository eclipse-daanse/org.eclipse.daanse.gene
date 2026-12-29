/**
 * The overview of a loaded workspace: what its `.wsp` declares, joined with
 * what is actually loaded.
 */
import { describe, it, expect } from 'vitest'
import { addableFiles, buildWorkspaceOverview, type OverviewInput } from '../services/workspaceOverview'

function input(over: Partial<OverviewInput> = {}): OverviewInput {
  return {
    modelSources: [],
    instanceSources: [],
    resolvers: [],
    loadedModels: new Map(),
    openInstances: new Set(),
    constraintFiles: [],
    loadedConstraints: new Set(),
    fileExists: () => true,
    ...over,
  }
}

describe('workspace overview', () => {
  it('models: loaded with their package, missing, disabled, from a contributed source', () => {
    const overview = buildWorkspaceOverview(input({
      describeLocation: (location) => (location.startsWith('atlas://') ? 'aus dem Atlas' : undefined),
      modelSources: [
        { name: 'university', location: 'uni/university.ecore', enabled: true },
        { name: 'gone', location: 'uni/gone.ecore', enabled: true },
        { name: 'off', location: 'uni/off.ecore', enabled: 'false' },
        { name: 'university', location: 'atlas://university.ecore', enabled: true },
      ],
      loadedModels: new Map([['uni/university.ecore', 'university']]),
      fileExists: (location) => location !== 'uni/gone.ecore',
    }))
    expect(overview.models.map((e) => [e.status, e.detail])).toEqual([
      ['loaded', 'university'],
      ['missing', undefined],
      ['disabled', undefined],
      ['not-loaded', 'aus dem Atlas'],
    ])
  })

  it('instances: open in a tab counts as loaded', () => {
    const overview = buildWorkspaceOverview(input({
      instanceSources: [
        { location: 'uni/university-instance.xmi' },
        { location: 'uni/other.xmi' },
      ],
      openInstances: new Set(['uni/university-instance.xmi']),
    }))
    expect(overview.instances.map((e) => [e.label, e.status])).toEqual([
      ['university-instance.xmi', 'loaded'],
      ['other.xmi', 'not-loaded'],
    ])
  })

  it('reads EObjects reflectively', () => {
    const feature = (name: string) => ({ name })
    const eObject = {
      eClass: () => ({ getEStructuralFeature: (name: string) => feature(name) }),
      eGet: (f: { name: string }) => ({ location: 'uni/university.ecore', enabled: 'true' } as any)[f.name],
    }
    const overview = buildWorkspaceOverview(input({ modelSources: [eObject] }))
    expect(overview.models[0]).toMatchObject({ label: 'university.ecore', location: 'uni/university.ecore' })
  })

  it('constraint files beside the workspace, and which loaded', () => {
    const overview = buildWorkspaceOverview(input({
      constraintFiles: ['uni/university.c-ocl', 'uni/broken.c-ocl'],
      loadedConstraints: new Set(['uni/university.c-ocl']),
    }))
    expect(overview.constraints.map((e) => e.status)).toEqual(['loaded', 'not-loaded'])
  })

  it('without a source for it, an atlas:// model is simply not found - no Atlas wording', () => {
    const overview = buildWorkspaceOverview(input({
      modelSources: [{ name: 'university', location: 'atlas://university.ecore', enabled: true }],
      fileExists: () => false,
    }))
    expect(overview.models[0]!.status).toBe('missing')
    expect(overview.models[0]!.detail).toBeUndefined()
  })

  it('without contributed sections there are none', () => {
    const overview = buildWorkspaceOverview(input({ config: { atlasConnections: [{ baseUrl: 'x', scopeName: 'y' }] } }))
    expect(overview.sections).toEqual([])
  })

  it('contributed sections get the config, in their order; actions only for the open workspace', () => {
    const seen: unknown[] = []
    const section = (id: string, order: number) => ({
      id, title: id, icon: 'pi pi-box', emptyText: '-', order,
      entries: (config: unknown, live: boolean) => {
        seen.push([id, config, live])
        return [{ key: `${id}:1`, label: id, location: '', status: 'loaded' as const }]
      },
      actions: () => [{ id: 'go', title: 'Go', icon: 'pi pi-play', run: () => {} }],
    })
    const config = { name: 'ws' }
    const open = buildWorkspaceOverview(input({ config, live: true, sections: [section('b', 2), section('a', 1)] }))
    expect(open.sections.map((s) => s.id)).toEqual(['a', 'b'])
    expect(seen).toEqual([['a', config, true], ['b', config, true]])
    expect(open.sections[0]!.actions(open.sections[0]!.entries[0]!).map((a) => a.id)).toEqual(['go'])

    const previewed = buildWorkspaceOverview(input({ config, sections: [section('a', 1)] }))
    expect(previewed.sections[0]!.actions(previewed.sections[0]!.entries[0]!)).toEqual([])
  })

  it('resolvers of a kind nobody provides are left out', () => {
    const overview = buildWorkspaceOverview(input({
      resolvers: [{ name: 'Local', kind: 'LOCAL' }, { name: 'Atlas', kind: 'MODEL_ATLAS', scopeName: 'jena' }],
      resolverKinds: new Set(['LOCAL']),
    }))
    expect(overview.resolvers.map((r) => r.label)).toEqual(['Local'])
  })

  it('resolvers: kind and scope as detail', () => {
    const overview = buildWorkspaceOverview(input({
      resolvers: [{ name: 'Atlas', kind: 'MODEL_ATLAS', scopeName: 'jena', enabled: false }],
    }))
    expect(overview.resolvers[0]).toMatchObject({ label: 'Atlas', status: 'disabled', detail: 'MODEL_ATLAS · jena' })
  })
})

describe('files that can be added', () => {
  it('only matching extensions, nothing declared twice', () => {
    const files = [
      { name: 'university.ecore', path: 'uni/university.ecore' },
      { name: 'library.ecore', path: 'lib/library.ecore' },
      { name: 'notes.txt', path: 'notes.txt' },
    ]
    const declared = [{ key: 'm', label: 'university', location: 'uni/university.ecore', status: 'loaded' as const }]
    expect(addableFiles(files, ['.ecore'], declared).map((f) => f.path)).toEqual(['lib/library.ecore'])
  })
})
