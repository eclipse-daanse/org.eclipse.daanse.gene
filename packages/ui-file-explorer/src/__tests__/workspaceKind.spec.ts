/**
 * The kind of a workspace - CWM or EMF - is fixed when it is created and told
 * by its file extension.
 */
import { describe, it, expect } from 'vitest'
import { isWorkspaceFile, workspaceBaseName, workspaceFileName, workspaceKindOf } from '../types'

describe('workspace kind', () => {
  it('.cws is CWM, .wsp and the old .workspace are EMF', () => {
    expect(workspaceKindOf('uni/uni.cws')).toBe('cwm')
    expect(workspaceKindOf('uni/UNI.CWS')).toBe('cwm')
    expect(workspaceKindOf('uni/uni.wsp')).toBe('emf')
    expect(workspaceKindOf('uni/uni.workspace')).toBe('emf')
  })

  it('a new workspace gets the extension of its kind', () => {
    expect(workspaceFileName('Schulwesen', 'cwm')).toBe('Schulwesen.cws')
    expect(workspaceFileName('Schulwesen', 'emf')).toBe('Schulwesen.wsp')
    // A typed extension does not decide the kind
    expect(workspaceFileName('Schulwesen.wsp', 'cwm')).toBe('Schulwesen.cws')
    expect(workspaceFileName(' Schulwesen.xmi ', 'emf')).toBe('Schulwesen.wsp')
  })

  it('a .cws file is a workspace file; the name drops the extension', () => {
    const entry = (name: string) => ({ name, path: name, isDirectory: false, extension: name.slice(name.lastIndexOf('.')) }) as any
    expect(isWorkspaceFile(entry('uni.cws'))).toBe(true)
    expect(isWorkspaceFile(entry('uni.wsp'))).toBe(true)
    expect(isWorkspaceFile(entry('uni.xmi'))).toBe(false)
    expect(workspaceBaseName('uni.cws')).toBe('uni')
  })
})
