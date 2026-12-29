/**
 * Ein CWM-Workspace (.cws) hat eine eigene Konfigurationsklasse:
 * `CwmWorkspaceConfig` erbt von `EditorConfig` und hält die Aspekte des
 * Projekts. Eine ältere .cws mit einfachem `EditorConfig` wird beim Laden
 * umgewandelt, ihr Inhalt bleibt erhalten.
 */
import { describe, it, expect } from 'vitest'
import { XMIResource, URI } from '@emfts/core'
import { FennecuiPackage } from '../generated/fennecui'
import { useEditorConfig } from '../services/useEditorConfig'

const OLD_CWS = `<?xml version="1.0" encoding="UTF-8"?>
<fennecui:EditorConfig xmlns:xmi="http://www.omg.org/XMI" xmi:version="2.0"
    xmlns:fennecui="https://eclipse.org/fennec/ts/generic/ui" name="Projekt" enabled="true">
  <instanceSources name="a1" location="a1.xmi"/>
  <instanceSources name="b" location="b.xmi"/>
</fennecui:EditorConfig>`

const NEW_CWS = `<?xml version="1.0" encoding="UTF-8"?>
<fennecui:CwmWorkspaceConfig xmlns:xmi="http://www.omg.org/XMI" xmi:version="2.0"
    xmlns:fennecui="https://eclipse.org/fennec/ts/generic/ui" name="Projekt" enabled="true">
  <instanceSources name="a1" location="a1.xmi"/>
  <aspects>responsible</aspects>
  <aspects>glossary</aspects>
</fennecui:CwmWorkspaceConfig>`

const locations = (config: any) => [...config.instanceSources].map((s: any) => s.location)

describe('CwmWorkspaceConfig', () => {
  it('erbt von EditorConfig und hat die Aspekte als Liste', () => {
    const cwm = FennecuiPackage.Literals.CWM_WORKSPACE_CONFIG as any
    expect(cwm.getESuperTypes()).toContain(FennecuiPackage.Literals.EDITOR_CONFIG)
    const aspects = cwm.getEStructuralFeature('aspects')
    expect(aspects.isMany()).toBe(true)
    expect(cwm.getEStructuralFeature('instanceSources')).toBeTruthy()
  })

  it('liest die Aspekte aus einer .cws', async () => {
    const editorConfig = useEditorConfig()
    await editorConfig.loadFromString(NEW_CWS, 'ws/projekt.cws')
    expect(editorConfig.projectAspects()).toEqual(['responsible', 'glossary'])
    expect(locations(editorConfig.editorConfig.value)).toEqual(['a1.xmi'])
  })

  it('wandelt eine ältere .cws beim Laden um, ohne Inhalt zu verlieren', async () => {
    const editorConfig = useEditorConfig()
    await editorConfig.loadFromString(OLD_CWS, 'ws/alt.cws')
    const config = editorConfig.editorConfig.value as any
    expect(config.eClass()).toBe(FennecuiPackage.Literals.CWM_WORKSPACE_CONFIG)
    expect(config.name).toBe('Projekt')
    expect(locations(config)).toEqual(['a1.xmi', 'b.xmi'])
    for (const source of config.instanceSources) expect(source.eContainer()).toBe(config)
    expect(editorConfig.projectAspects()).toEqual([])
  })

  it('schreibt gesetzte Aspekte und die neue Klasse in die Datei', async () => {
    const editorConfig = useEditorConfig()
    await editorConfig.loadFromString(OLD_CWS, 'ws/alt.cws')
    expect(editorConfig.setProjectAspects(['responsible'])).toBe(true)
    expect(editorConfig.dirty.value).toBe(true)
    const text = await editorConfig.saveToString()
    expect(text).toContain('CwmWorkspaceConfig')
    const res = new XMIResource(URI.createURI('ws/wieder.cws'))
    await res.loadFromString(text)
    const reloaded = res.getContents().get(0) as any
    expect([...reloaded.aspects]).toEqual(['responsible'])
    expect(locations(reloaded)).toEqual(['a1.xmi', 'b.xmi'])
  })

  it('lässt eine .wsp als EditorConfig, ohne Projektaspekte', async () => {
    const editorConfig = useEditorConfig()
    await editorConfig.loadFromString(OLD_CWS, 'ws/emf.wsp')
    expect((editorConfig.editorConfig.value as any).eClass()).toBe(FennecuiPackage.Literals.EDITOR_CONFIG)
    expect(editorConfig.projectAspects()).toBeNull()
    expect(editorConfig.setProjectAspects(['responsible'])).toBe(false)
  })

  it('legt eine neue .cws gleich als CwmWorkspaceConfig an', () => {
    const editorConfig = useEditorConfig()
    editorConfig.createNewConfig('ws/neu.cws')
    expect((editorConfig.editorConfig.value as any).eClass()).toBe(FennecuiPackage.Literals.CWM_WORKSPACE_CONFIG)
  })
})
