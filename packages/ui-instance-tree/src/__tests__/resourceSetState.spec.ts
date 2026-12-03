/**
 * Concept 4.1/4.1a: how each file stands to the ResourceSet - open, loaded
 * along, without a tab - for the explorer marks and the status bar.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { XMIResource, URI, type Resource } from '@emfts/core'
import {
  computeFileStates, summaryOf, markerOf, isModelFile, fileMarkerFor, removeFromResourceSet, type DocumentView
} from '../composables/resourceSetState'
import { instanzTabDokument, instanzTabGeschlossen, offeneInstanzTabIds } from '../composables/tabDokumente'
import { getSharedResourceSet } from '../composables/useInstanceTree'

afterEach(() => {
  for (const id of offeneInstanzTabIds()) instanzTabGeschlossen(id)
})

const res = (uri: string) => new XMIResource(URI.createURI(uri)) as unknown as Resource
const doc = (editor: string, resources: Resource[], origins: Record<string, string> = {}): DocumentView =>
  ({ editor, resources, origins: new Map(Object.entries(origins)) })

describe('ResourceSet state', () => {
  it('open, along and without a tab', () => {
    const sales = res('ws/sales.xmi'), shared = res('ws/shared.xmi'), left = res('ws/left.xmi')
    const states = computeFileStates(
      [sales, shared, left],
      [doc('cwm-map', [sales, shared], { 'ws/shared.xmi': 'ws/sales.xmi' }), doc('instance', [sales])],
      () => 0,
    )
    expect(states.get('ws/sales.xmi')).toMatchObject({ state: 'open', openIn: ['cwm-map', 'instance'] })
    expect(states.get('ws/shared.xmi')).toMatchObject({ state: 'along', referrer: 'ws/sales.xmi' })
    expect(states.get('ws/left.xmi')).toMatchObject({ state: 'orphan' })
  })

  it('a file open itself in one tab is open, even when another loaded it along', () => {
    const shared = res('ws/shared.xmi')
    const states = computeFileStates([shared], [
      doc('cwm-map', [shared], { 'ws/shared.xmi': 'ws/sales.xmi' }),
      doc('instance', [shared]),
    ], () => 0)
    expect(states.get('ws/shared.xmi')?.state).toBe('open')
  })

  it('metamodels are not counted', () => {
    expect(isModelFile('ws/a.xmi')).toBe(true)
    expect(isModelFile('ws/m.ecore')).toBe(false)
    expect(isModelFile('http://www.omg.org/spec/CWM/1.1/objectmodel/core')).toBe(false)
    const states = computeFileStates([res('cwm-models/core.ecore'), res('http://x/y')], [], () => 0)
    expect(states.size).toBe(0)
  })

  it('summary and marks', () => {
    const states = computeFileStates(
      [res('a.xmi'), res('b.xmi'), res('c.xmi')],
      [],
      () => 0,
    )
    expect(summaryOf(states).text).toBe('ResourceSet: 0 offen · 3 ohne Tab')
    const open = { state: 'open' as const, openIn: ['x'], unresolved: 2 }
    expect(summaryOf(new Map([['a.xmi', open]]))).toEqual({ text: 'ResourceSet: 1 offen', notFound: 2 })
    expect(markerOf(open)?.tooltip).toBe('Offen in: x\n2 Verweise nicht aufgelöst, siehe Problems')
    expect(markerOf({ state: 'along', openIn: [], referrer: 'ws/sales.xmi', unresolved: 0 })?.tooltip)
      .toBe('Mitgeladen, weil sales.xmi darauf verweist')
    expect(markerOf({ state: 'orphan', openIn: [], unresolved: 0 })?.tooltip).toBe('Liegt noch im ResourceSet, ohne Tab')
  })

  it('live: a tab marks its file open; an instance file not loaded is grey; a file left over can be taken out', () => {
    const tab = instanzTabDokument('instance:ws/live.xmi')
    tab.instance.addResource(res('ws/live.xmi'))
    expect(fileMarkerFor('ws/live.xmi')?.state).toBe('open')
    expect(fileMarkerFor('ws/other.xmi')).toEqual({ state: 'unloaded', tooltip: 'Nicht geladen', unresolved: 0 })
    expect(fileMarkerFor('ws/readme.md')).toBeNull()

    const left = res('ws/left-over.xmi')
    ;(getSharedResourceSet().getResources() as any).add(left)
    removeFromResourceSet('ws/live.xmi') // open - stays
    expect(fileMarkerFor('ws/live.xmi')?.state).toBe('open')
    removeFromResourceSet('ws/left-over.xmi')
    expect([...(getSharedResourceSet().getResources() as any)]).not.toContain(left)
  })
})
