/**
 * "Neue CWM-Datei" at the instances of a CWM workspace: an empty XMI
 * resource - no `Model` or anything else is assumed to come first.
 */
import { describe, it, expect } from 'vitest'
import { BasicResourceSet, XMIResourceFactory, URI } from '@emfts/core'
import { createCwmModelTemplate, emptyCwmResource } from '../contributions/cwmModelTemplate'
import { CORE_NS } from '../modeling/coreTools'

describe('new CWM file', () => {
  it('is an XMI resource without content', async () => {
    const xmi = await emptyCwmResource('uni/schulwesen.xmi', {})
    const rs = new BasicResourceSet()
    rs.getResourceFactoryRegistry().getExtensionToFactoryMap().set('xmi', new XMIResourceFactory())
    const back = rs.createResource(URI.createURI('uni/schulwesen.xmi')) as any
    back.loadFromString(xmi)
    expect(back.getContents().size?.() ?? back.getContents().length).toBe(0)
  })

  it('loads the core metamodel first, so its classes are there for the first element', async () => {
    const asked: string[][] = []
    await emptyCwmResource('x.xmi', { ensureMetamodels: async (ns) => { asked.push(ns) } })
    expect(asked).toEqual([[CORE_NS]])
  })

  it('a failing metamodel load does not stop the file', async () => {
    await expect(emptyCwmResource('x.xmi', { ensureMetamodels: async () => { throw new Error('offline') } })).resolves.toContain('<?xml')
  })

  it('is offered in CWM workspaces only and opens in the map', () => {
    const template = createCwmModelTemplate({})
    expect(template.label).toBe('Neue CWM-Datei')
    expect(template.workspaceKinds).toEqual(['cwm'])
    expect(template.openWith).toBe('cwm-map')
  })
})
