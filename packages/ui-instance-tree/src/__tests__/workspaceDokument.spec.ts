/**
 * The document of a CWM workspace holds all its files; a view of one of them
 * works on the file's resource there instead of loading a copy.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { XMIResource, URI } from '@emfts/core'
import {
  workspaceDokument,
  heldResource,
  geteiltesModellUebernehmen,
  instanzTabDokument,
  instanzTabGeschlossen,
  instanzTabIdFuer,
  offeneInstanzTabIds,
  setWorkspaceFile,
  isWorkspaceView,
  WORKSPACE_DOCUMENT_ID
} from '../composables/tabDokumente'

afterEach(() => {
  for (const id of offeneInstanzTabIds()) instanzTabGeschlossen(id)
  setWorkspaceFile(null)
})

function workspaceWith(...paths: string[]): XMIResource[] {
  const resources = paths.map(p => new XMIResource(URI.createURI(p)))
  workspaceDokument().resources.value = resources
  return resources
}

describe('workspace document', () => {
  it('is a document of its own, not a tab', () => {
    workspaceWith('instances/a.xmi')
    expect(offeneInstanzTabIds()).toContain(WORKSPACE_DOCUMENT_ID)
  })

  it('finds the resource of a file some document holds', () => {
    const [a] = workspaceWith('instances/a.xmi', 'instances/b.xmi')
    expect(heldResource('instances/a.xmi')).toBe(a)
    expect(heldResource('instances/c.xmi')).toBeNull()
  })

  it('a CWM view of a workspace file takes over just that file', () => {
    const [, b] = workspaceWith('instances/a.xmi', 'instances/b.xmi')
    expect(geteiltesModellUebernehmen('cwm-taxonomy:instances/b.xmi')).toBe(true)
    const view = instanzTabDokument('cwm-taxonomy:instances/b.xmi')
    expect(view.resources.value).toHaveLength(1)
    expect(view.resources.value[0]).toBe(b)
  })

  it('the instance tab of a workspace file shares it too', () => {
    const [a] = workspaceWith('instances/a.xmi')
    const tabId = instanzTabIdFuer('instances/a.xmi')
    expect(geteiltesModellUebernehmen(tabId)).toBe(true)
    expect(instanzTabDokument(tabId).resources.value[0]).toBe(a)
  })

  it('a file outside the workspace is loaded as before', () => {
    workspaceWith('instances/a.xmi')
    expect(geteiltesModellUebernehmen('cwm-taxonomy:other.xmi')).toBe(false)
    expect(geteiltesModellUebernehmen(instanzTabIdFuer('other.xmi'))).toBe(false)
  })

  it('closing a view leaves the file in the workspace document', () => {
    const [a] = workspaceWith('instances/a.xmi')
    geteiltesModellUebernehmen('cwm-map:instances/a.xmi')
    instanzTabGeschlossen('cwm-map:instances/a.xmi')
    expect(workspaceDokument().resources.value[0]).toBe(a)
  })

  it('an aspect named by the workspace file spans all files, as they come and go', () => {
    setWorkspaceFile('CWM.cws')
    const [a, b] = workspaceWith('instances/a.xmi', 'instances/b.xmi')
    expect(isWorkspaceView('cwm-taxonomy:CWM.cws')).toBe(true)
    expect(geteiltesModellUebernehmen('cwm-taxonomy:CWM.cws')).toBe(true)
    const view = instanzTabDokument('cwm-taxonomy:CWM.cws')
    expect(view.resources.value).toEqual([a, b])

    const c = new XMIResource(URI.createURI('instances/c.xmi'))
    workspaceDokument().resources.value = [a, b, c]
    expect(view.resources.value).toHaveLength(3)
  })

  it('without a CWM workspace no tab is a view over it', () => {
    expect(isWorkspaceView('cwm-taxonomy:CWM.cws')).toBe(false)
  })
})
