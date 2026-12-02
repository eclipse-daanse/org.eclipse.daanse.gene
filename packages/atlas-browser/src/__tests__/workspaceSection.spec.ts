/**
 * The Atlas connections in the workspace view come from this plugin now.
 * Loaded, the section shows what it showed before - declared connections with
 * the browser's live state, connect and disconnect; the core's own view knows
 * no Atlas any more (gene-app workspaceOverview/workspaceEditor specs).
 */
import { describe, it, expect, vi } from 'vitest'
import { buildWorkspaceOverview, type OverviewInput } from '../../../gene-app/src/services/workspaceOverview'
import { createAtlasWorkspaceSection, type AtlasBrowserLike, type LiveAtlasConnection } from '../contributions/workspaceSection'
import { ATLAS_RESOLVER_KIND } from '../contributions/resolverKind'

function browser(connections: LiveAtlasConnection[] = []) {
  return {
    connections: { value: connections },
    connect: vi.fn(async () => undefined),
    reconnect: vi.fn(async () => undefined),
    disconnect: vi.fn(),
  } satisfies AtlasBrowserLike
}

function overview(b: AtlasBrowserLike, config: unknown, over: Partial<OverviewInput> = {}) {
  return buildWorkspaceOverview({
    modelSources: [],
    instanceSources: [],
    resolvers: [],
    loadedModels: new Map(),
    openInstances: new Set(),
    constraintFiles: [],
    loadedConstraints: new Set(),
    fileExists: () => true,
    config,
    live: true,
    sections: [createAtlasWorkspaceSection(b)],
    ...over,
  })
}

const declared = { name: 'jena', baseUrl: 'https://atlas', scopeName: 'jena', enabled: true }

describe('Atlas section of the workspace view', () => {
  it('declared connections take their state from the browser', () => {
    const none = overview(browser(), { atlasConnections: [declared] })
    expect(none.sections.map((s) => [s.id, s.title])).toEqual([['atlas', 'Atlas']])
    expect(none.sections[0]!.entries[0]).toMatchObject({ label: 'jena', location: 'https://atlas', status: 'disconnected', detail: 'jena' })

    const failed = overview(
      browser([{ id: 'c1', baseUrl: 'https://atlas', scopeName: 'jena', status: 'error', error: '401' }]),
      { atlasConnections: [declared] },
    )
    expect(failed.sections[0]!.entries[0]).toMatchObject({ status: 'error', detail: '401' })
  })

  it('a disabled connection cannot be connected', () => {
    const o = overview(browser(), { atlasConnections: [{ ...declared, enabled: 'false' }] })
    const entry = o.sections[0]!.entries[0]!
    expect(entry.status).toBe('disabled')
    expect(o.sections[0]!.actions(entry)).toMatchObject([{ id: 'connect', disabled: true }])
  })

  it('connect: a new connection with the declared settings, or a reconnect of the live one', async () => {
    const b = browser()
    const o = overview(b, { atlasConnections: [{ ...declared, token: 't' }] })
    await o.sections[0]!.actions(o.sections[0]!.entries[0]!)[0]!.run()
    expect(b.connect).toHaveBeenCalledWith({ baseUrl: 'https://atlas', scopeName: 'jena', token: 't', authKind: 'bearer', user: undefined })

    const live = browser([{ id: 'c1', baseUrl: 'https://atlas', scopeName: 'jena', status: 'error' }])
    const o2 = overview(live, { atlasConnections: [declared] })
    await o2.sections[0]!.actions(o2.sections[0]!.entries[0]!)[0]!.run()
    expect(live.reconnect).toHaveBeenCalledWith('c1')
  })

  it('a connected entry offers disconnect', async () => {
    const b = browser([{ id: 'c1', baseUrl: 'https://atlas', scopeName: 'jena', status: 'connected' }])
    const o = overview(b, { atlasConnections: [declared] })
    const actions = o.sections[0]!.actions(o.sections[0]!.entries[0]!)
    expect(actions.map((a) => a.id)).toEqual(['disconnect'])
    await actions[0]!.run()
    expect(b.disconnect).toHaveBeenCalledWith('c1')
  })

  it('a previewed workspace: declared, not live, no actions', () => {
    const b = browser([{ id: 'c1', baseUrl: 'https://atlas', scopeName: 'jena', status: 'connected' }])
    const o = overview(b, { atlasConnections: [declared] }, { live: false })
    expect(o.sections[0]!.entries[0]!.status).toBe('disconnected')
    expect(o.sections[0]!.actions(o.sections[0]!.entries[0]!)).toEqual([])
  })

  it('with the plugin, Atlas resolvers of the workspace are shown again', () => {
    const resolvers = [{ name: 'Atlas', kind: 'MODEL_ATLAS', scopeName: 'jena' }]
    const without = overview(browser(), {}, { resolvers, resolverKinds: new Set(['LOCAL']) })
    expect(without.resolvers).toEqual([])
    const withKind = overview(browser(), {}, { resolvers, resolverKinds: new Set(['LOCAL', ATLAS_RESOLVER_KIND.kind]) })
    expect(withKind.resolvers[0]).toMatchObject({ label: 'Atlas', detail: 'MODEL_ATLAS · jena' })
  })
})
