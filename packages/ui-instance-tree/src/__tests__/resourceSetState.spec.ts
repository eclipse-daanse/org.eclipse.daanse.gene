/**
 * Concept 4.1/4.1a: how each file stands to the ResourceSet - open, loaded
 * along, without a tab - for the explorer marks and the status bar.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { XMIResource, URI, type Resource } from '@emfts/core'
import {
  computeFileStates, summaryOf, isModelFile, fileStates, removeFromResourceSet, metamodelRows, packageChoices, firstDrawable, packageToLookAt, type DocumentView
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

  it('summary', () => {
    const states = computeFileStates(
      [res('a.xmi'), res('b.xmi'), res('c.xmi')],
      [],
      () => 0,
    )
    expect(summaryOf(states).text).toBe('ResourceSet: 0 offen · 3 ohne Tab')
    const open = { state: 'open' as const, openIn: ['x'], unresolved: 2 }
    expect(summaryOf(new Map([['a.xmi', open]]))).toEqual({ text: 'ResourceSet: 1 offen', notFound: 2 })
  })

  it('live: a tab makes its file open; a file left over can be taken out', () => {
    const tab = instanzTabDokument('instance:ws/live.xmi')
    tab.instance.addResource(res('ws/live.xmi'))
    expect(fileStates.value.get('ws/live.xmi')?.state).toBe('open')

    const left = res('ws/left-over.xmi')
    ;(getSharedResourceSet().getResources() as any).add(left)
    removeFromResourceSet('ws/live.xmi') // open - stays
    expect(fileStates.value.get('ws/live.xmi')?.state).toBe('open')
    removeFromResourceSet('ws/left-over.xmi')
    expect([...(getSharedResourceSet().getResources() as any)]).not.toContain(left)
  })

  it('metamodels: name, nsURI and where they came from; workspace files are not among them', () => {
    const pkg = (name: string, nsURI: string) => ({
      getURI: () => URI.createURI(nsURI),
      getContents: () => [{ getName: () => name, getNsURI: () => nsURI }],
    }) as unknown as Resource
    const rows = metamodelRows(
      [pkg('relational', 'http://cwm/relational'), pkg('core', 'http://cwm/core'), res('ws/a.xmi'), pkg('core', 'http://cwm/core')],
      (ns) => (ns.includes('cwm') ? 'mitgeliefert · cwm f569364' : ''),
    )
    expect(rows.map(({ name, nsURI, origin }) => ({ name, nsURI, origin }))).toEqual([
      { name: 'core', nsURI: 'http://cwm/core', origin: 'mitgeliefert · cwm f569364' },
      { name: 'relational', nsURI: 'http://cwm/relational', origin: 'mitgeliefert · cwm f569364' },
    ])
    expect((rows[0]!.pkg as any).getName()).toBe('core')
  })

  it('class diagrams: a model not loaded is read on its own; its subpackages can be chosen', async () => {
    const ECORE = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmlns:xmi="http://www.omg.org/XMI" xmi:version="2.0"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore"
    name="outer" nsURI="look-at-spec" nsPrefix="o">
  <eSubpackages name="inner" nsURI="look-at-spec/inner" nsPrefix="i">
    <eClassifiers xsi:type="ecore:EClass" name="Table"/>
    <eClassifiers xsi:type="ecore:EClass" name="Column"/>
  </eSubpackages>
</ecore:EPackage>`
    const pkg = await packageToLookAt(ECORE, 'look-at-spec')
    expect(pkg?.getName()).toBe('outer')
    // Only looked at: not in the shared set
    expect([...(getSharedResourceSet().getResources() as any)].some((r: any) => String(r.getURI()) === 'look-at-spec')).toBe(false)

    const choices = packageChoices(pkg!)
    expect(choices.map((c) => [c.label, c.classifiers])).toEqual([['outer', 0], ['outer / inner', 2]])
    expect(firstDrawable(choices)?.label).toBe('outer / inner')
  })
})


describe('the project\'s packages for "New Instance"', () => {
  it('a package belongs by its own nsURI or that of the package it sits in', async () => {
    const { inProject } = await import('../composables/projectMetamodels')
    const outer = { getNsURI: () => 'core', getESuperPackage: () => null }
    const inner = { getNsURI: () => 'core/sub', getESuperPackage: () => outer }
    const ui = { getNsURI: () => 'https://eclipse.org/fennec/ts/generic/ui', getESuperPackage: () => null }
    expect(inProject(inner, new Set(['core']))).toBe(true)
    expect(inProject(ui, new Set(['core']))).toBe(false)
  })
})
