/**
 * K3: a file loaded along because another one refers to it shows where it
 * came from - link icon, pale name, a tooltip naming the referring file.
 */
import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import { BasicResourceSet, XMIResourceFactory, URI, registerEcorePackage, EPackageRegistry, type EPackage } from '@emfts/core'
import { loadResourceStandalone, setInstanceFileReader } from '../composables/useInstanceTree'
import { instanzTabDokument, instanzTabGeschlossen, offeneInstanzTabIds, geteiltesModellUebernehmen } from '../composables/tabDokumente'
import { originTooltip } from '../composables/resourceOrigin'

const NS = 'resource-origin-spec'
const ECORE = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmlns:xmi="http://www.omg.org/XMI" xmi:version="2.0"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore"
    name="origin" nsURI="${NS}" nsPrefix="o">
  <eClassifiers xsi:type="ecore:EClass" name="Item">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="name"
        eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EString"/>
    <eStructuralFeatures xsi:type="ecore:EReference" name="uses" upperBound="-1" eType="#//Item"/>
  </eClassifiers>
</ecore:EPackage>`

const SALES = `<?xml version="1.0" encoding="UTF-8"?>
<o:Item xmlns:o="${NS}" xmlns:xmi="http://www.omg.org/XMI" xmi:version="2.0" xmi:id="s" name="sales" uses="shared.xmi#p"/>`
const SHARED = `<?xml version="1.0" encoding="UTF-8"?>
<o:Item xmlns:o="${NS}" xmlns:xmi="http://www.omg.org/XMI" xmi:version="2.0" xmi:id="p" name="product"/>`

beforeAll(async () => {
  registerEcorePackage()
  const rs = new BasicResourceSet()
  rs.getResourceFactoryRegistry().getExtensionToFactoryMap().set('ecore', new XMIResourceFactory())
  const res = rs.createResource(URI.createURI('origin.ecore')) as any
  await res.loadFromString(ECORE)
  const pkg = res.getContents().get(0) as EPackage
  EPackageRegistry.INSTANCE.set(NS, pkg)
})

afterEach(() => {
  setInstanceFileReader(null)
  for (const id of offeneInstanzTabIds()) instanzTabGeschlossen(id)
})

const resourceNodes = (tabId: string) => (instanzTabDokument(tabId).instance.treeNodes.value as any[])
  .filter((n) => n.kind === 'resource')

describe('K3: origin of a resource loaded along', () => {
  it('the file referred to is marked with the referring file; the opened one is not', async () => {
    setInstanceFileReader(async (uri) => (uri === 'ws/shared.xmi' ? SHARED : null))
    const tab = 'cwm-map:ws/sales.xmi'
    const result = await loadResourceStandalone(SALES, 'ws/sales.xmi', { replace: true }, instanzTabDokument(tab))
    expect(result.referencedLoaded).toBe(1)

    const nodes = resourceNodes(tab)
    expect(nodes.find((n) => n.uri === 'ws/sales.xmi')?.loadedBecauseOf).toBeUndefined()
    expect(nodes.find((n) => n.uri === 'ws/shared.xmi')?.loadedBecauseOf).toBe('ws/sales.xmi')
  })

  it('another view taking the model over keeps the origins', async () => {
    setInstanceFileReader(async (uri) => (uri === 'ws/shared.xmi' ? SHARED : null))
    await loadResourceStandalone(SALES, 'ws/sales.xmi', { replace: true }, instanzTabDokument('cwm-map:ws/sales.xmi'))
    expect(geteiltesModellUebernehmen('cwm-doc:ws/sales.xmi')).toBe(true)
    expect(resourceNodes('cwm-doc:ws/sales.xmi').find((n) => n.uri === 'ws/shared.xmi')?.loadedBecauseOf).toBe('ws/sales.xmi')
  })

  it('the tooltip names the referring file', () => {
    expect(originTooltip('ws/models/sales.xmi')).toBe('Mitgeladen, weil sales.xmi darauf verweist')
  })
})
