/**
 * Closing an instance tab (K1, K5).
 *
 * K1: a closed tab leaves nothing in the ResourceSet - except what another
 * view of the same file still shows. K5: what closing would lose - unsaved
 * changes another open file refers to - is found, so Gene can ask first.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { XMIResource, URI, type Resource } from '@emfts/core'
import {
  instanzTabDokument,
  instanzTabGeschlossen,
  instanzTabUngesichertReferenziert,
  offeneInstanzTabIds,
  refersTo
} from '../composables/tabDokumente'
import { getSharedResourceSet } from '../composables/useInstanceTree'

afterEach(() => {
  for (const id of offeneInstanzTabIds()) instanzTabGeschlossen(id)
})

const inSet = (r: Resource) => [...(getSharedResourceSet().getResources() as any)].includes(r)

/** A resource stand-in: its objects refer to `refs` */
function fake(uri: string, opts: { modified?: boolean; refs?: any[] } = {}): any {
  const res: any = { getURI: () => URI.createURI(uri), isModified: () => !!opts.modified }
  const root = { eAllContents: () => [], eCrossReferences: () => opts.refs ?? [] }
  res.getContents = () => [root]
  return res
}

/** An object of `res` */
const objectOf = (res: any) => ({ eIsProxy: () => false, eResource: () => res })
/** A proxy pointing into a file */
const proxyTo = (uri: string) => ({ eIsProxy: () => true, eProxyURI: () => URI.createURI(uri) })

describe('K1: closing a tab clears its resources', () => {
  it('a closed tab leaves nothing in the ResourceSet', () => {
    const doc = instanzTabDokument('instance:ws/a.xmi')
    const res = doc.instance.addResource(new XMIResource(URI.createURI('ws/a.xmi')))
    expect(inSet(res)).toBe(true)

    instanzTabGeschlossen('instance:ws/a.xmi')
    expect(inSet(res)).toBe(false)
  })

  it('a resource another view still shows stays', () => {
    const map = instanzTabDokument('cwm-map:ws/a.xmi')
    const res = map.instance.addResource(new XMIResource(URI.createURI('ws/a.xmi')))
    const doc = instanzTabDokument('cwm-doc:ws/a.xmi')
    doc.resources.value = [res]

    instanzTabGeschlossen('cwm-map:ws/a.xmi')
    expect(inSet(res)).toBe(true)
    instanzTabGeschlossen('cwm-doc:ws/a.xmi')
    expect(inSet(res)).toBe(false)
  })
})

describe('K5: what closing would lose', () => {
  it('refers to: resolved references and proxies into the file', () => {
    const a = fake('ws/a.xmi')
    expect(refersTo(fake('ws/b.xmi', { refs: [objectOf(a)] }), a)).toBe(true)
    expect(refersTo(fake('ws/b.xmi', { refs: [proxyTo('ws/a.xmi#/0')] }), a)).toBe(true)
    expect(refersTo(fake('ws/b.xmi', { refs: [proxyTo('ws/c.xmi#/0')] }), a)).toBe(false)
    expect(refersTo(fake('ws/b.xmi'), a)).toBe(false)
  })

  it('unsaved and referred to by another open file: reported', () => {
    const a = fake('ws/a.xmi', { modified: true })
    instanzTabDokument('instance:ws/a.xmi').resources.value = [a]
    instanzTabDokument('instance:ws/b.xmi').resources.value = [fake('ws/b.xmi', { refs: [objectOf(a)] })]
    expect(instanzTabUngesichertReferenziert('instance:ws/a.xmi')).toEqual([a])
  })

  it('saved, unreferenced or held by another view: nothing to lose', () => {
    const saved = fake('ws/a.xmi')
    instanzTabDokument('instance:ws/a.xmi').resources.value = [saved]
    instanzTabDokument('instance:ws/b.xmi').resources.value = [fake('ws/b.xmi', { refs: [objectOf(saved)] })]
    expect(instanzTabUngesichertReferenziert('instance:ws/a.xmi')).toEqual([])

    const alone = fake('ws/c.xmi', { modified: true })
    instanzTabDokument('instance:ws/c.xmi').resources.value = [alone]
    expect(instanzTabUngesichertReferenziert('instance:ws/c.xmi')).toEqual([])

    const shared = fake('ws/d.xmi', { modified: true })
    instanzTabDokument('cwm-map:ws/d.xmi').resources.value = [shared]
    instanzTabDokument('cwm-doc:ws/d.xmi').resources.value = [shared]
    expect(instanzTabUngesichertReferenziert('cwm-map:ws/d.xmi')).toEqual([])
  })
})
