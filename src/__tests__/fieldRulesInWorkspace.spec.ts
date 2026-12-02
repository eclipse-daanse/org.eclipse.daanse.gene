/**
 * Die Feldregeln des CWM-Editors liegen in der Workspace-Datei:
 * `EditorConfig.fieldRules` mit `FieldRule`. Eine Regel mit `instanceSource`
 * gilt nur für diese Resource, eine ohne im ganzen Workspace.
 */
import { describe, it, expect } from 'vitest'
import { XMIResource, URI, BasicResourceSet, EPackageRegistry } from '@emfts/core'
import { FennecuiPackage } from '../generated/fennecui'

const WSP = `<?xml version="1.0" encoding="UTF-8"?>
<fennecui:EditorConfig xmlns:xmi="http://www.omg.org/XMI" xmi:version="2.0"
    xmlns:fennecui="https://eclipse.org/fennec/ts/generic/ui" name="rules">
  <instanceSources name="schulwesen" location="instances/schulwesen.xmi"/>
  <fieldRules classNsUri="http://www.omg.org/spec/CWM/1.1/objectmodel/core" className="Class" attributeName="name" head="true" instanceSource="//@instanceSources.0"/>
  <fieldRules classNsUri="http://www.omg.org/spec/CWM/1.1/objectmodel/core" className="Class" attributeName="visibility" hidden="true"/>
</fennecui:EditorConfig>`

function feature(o: any, name: string): any {
  return o.eGet(o.eClass().getEStructuralFeature(name))
}

describe('fieldRules am EditorConfig', () => {
  it('kennt das Feature und die Klasse FieldRule', () => {
    const editorConfig = [...FennecuiPackage.eINSTANCE.getEClassifiers()].find(
      (c: any) => c.getName?.() === 'EditorConfig'
    ) as any
    const rules = editorConfig.getEStructuralFeature('fieldRules')
    expect(rules.isMany()).toBe(true)
    expect(rules.isContainment()).toBe(true)
    const rule = rules.getEType()
    expect(rule.getName()).toBe('FieldRule')
    for (const name of ['classNsUri', 'className', 'attributeName', 'includeSubclasses', 'suggestions', 'uiDefault', 'backendDefault', 'hidden', 'head']) {
      expect(rule.getEStructuralFeature(name), name).toBeTruthy()
    }
    const scope = rule.getEStructuralFeature('instanceSource')
    expect(scope.getEType().getName()).toBe('InstanceSource')
    expect(scope.isContainment()).toBe(false)
  })

  it('liest eine Regel mit Bezug auf eine Instanzquelle aus der .wsp', () => {
    const nsURI = FennecuiPackage.eINSTANCE.getNsURI()
    if (nsURI) EPackageRegistry.INSTANCE.set(nsURI, FennecuiPackage.eINSTANCE as any)

    const rs = new BasicResourceSet()
    const res = new XMIResource(URI.createURI('rules.wsp'))
    res.setResourceSet(rs)
    res.loadFromString(WSP)

    const config = res.getContents().get(0) as any
    const rules = [...feature(config, 'fieldRules')] as any[]
    expect(rules.length).toBe(2)
    const [scoped, global] = rules
    expect(feature(scoped, 'head')).toBe(true)
    expect(feature(feature(scoped, 'instanceSource'), 'location')).toBe('instances/schulwesen.xmi')
    expect(feature(global, 'instanceSource')).toBeFalsy()
  })

  it('schreibt den Bezug als Verweis in die Datei', async () => {
    const nsURI = FennecuiPackage.eINSTANCE.getNsURI()
    if (nsURI) EPackageRegistry.INSTANCE.set(nsURI, FennecuiPackage.eINSTANCE as any)
    const rs = new BasicResourceSet()
    const res = new XMIResource(URI.createURI('rules.wsp'))
    res.setResourceSet(rs)
    res.loadFromString(WSP)

    const xmi = await (res as any).saveToString()
    expect(xmi).toContain('instanceSource="//@instanceSources.0"')
    expect(xmi).toContain('attributeName="visibility"')
  })
})
