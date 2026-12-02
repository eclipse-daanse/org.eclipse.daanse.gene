/**
 * "Neues CWM-Modell" at the instances of a CWM workspace: an XMI file with
 * one empty `Model` of the CWM core - or a message when the CWM metamodel is
 * not loaded.
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { BasicResourceSet, XMIResourceFactory, URI, registerEcorePackage } from '@emfts/core'
import { createCwmModelTemplate, emptyCwmModel } from '../contributions/cwmModelTemplate'
import { CORE_NS } from '../modeling/coreTools'

const CORE = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmlns:xmi="http://www.omg.org/XMI" xmi:version="2.0"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore"
    name="core" nsURI="${CORE_NS}" nsPrefix="core">
  <eClassifiers xsi:type="ecore:EClass" name="Model">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="name"
        eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EString"/>
  </eClassifiers>
</ecore:EPackage>`

function resourceSet(withCore: boolean): any {
  const rs = new BasicResourceSet()
  const f = new XMIResourceFactory()
  const map = rs.getResourceFactoryRegistry().getExtensionToFactoryMap()
  map.set('xmi', f); map.set('ecore', f)
  if (withCore) {
    const res = rs.createResource(URI.createURI('core.ecore')) as any
    res.loadFromString(CORE)
    rs.getPackageRegistry().set(CORE_NS, res.getContents().get(0))
  }
  return rs
}

describe('new CWM model', () => {
  beforeAll(() => registerEcorePackage())

  it('writes one empty Model with the given name, with an xmi:id', async () => {
    const rs = resourceSet(true)
    const ids: unknown[] = []
    const xmi = await emptyCwmModel('Schulwesen', 'uni/schulwesen.xmi', { resourceSet: () => rs, assignXmiId: (o) => ids.push(o) })
    expect(ids).toHaveLength(1)
    expect(xmi).toContain(CORE_NS)
    expect(xmi).toContain('name="Schulwesen"')

    // and it loads back as such
    const back = rs.createResource(URI.createURI('uni/schulwesen.xmi')) as any
    back.loadFromString(xmi)
    const root = back.getContents().get(0)
    expect(root.eClass().getName()).toBe('Model')
    expect(root.eContents().size?.() ?? root.eContents().length).toBe(0)
  })

  it('without the CWM metamodel it says so', async () => {
    const rs = resourceSet(false)
    await expect(emptyCwmModel('x', 'x.xmi', { resourceSet: () => rs, assignXmiId: () => {} }))
      .rejects.toThrow('CWM-Metamodell ließ sich nicht laden')
  })

  it('loads the core metamodel first when it is not there', async () => {
    const rs = resourceSet(false)
    const asked: string[][] = []
    const xmi = await emptyCwmModel('x', 'x.xmi', {
      resourceSet: () => rs,
      assignXmiId: () => {},
      ensureMetamodels: async (ns) => {
        asked.push(ns)
        const loaded = resourceSet(true)
        rs.getPackageRegistry().set(CORE_NS, loaded.getPackageRegistry().getEPackage(CORE_NS))
      },
    })
    expect(asked).toEqual([[CORE_NS]])
    expect(xmi).toContain('name="x"')
  })

  it('is offered in CWM workspaces only and opens in the CWM editor', () => {
    const template = createCwmModelTemplate({ resourceSet: () => null, assignXmiId: () => {} })
    expect(template.workspaceKinds).toEqual(['cwm'])
    expect(template.openWith).toBe('cwm-map')
  })
})
