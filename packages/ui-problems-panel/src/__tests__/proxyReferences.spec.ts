/**
 * K4: a reference into an XMI that is not loaded is reported as a missing
 * file; into the own resource or a loaded one it is not.
 */
import { describe, it, expect } from 'vitest'
import { classifyProxy, fileOf, resolveAgainst } from '../composables/proxyReferences'

describe('unresolved references', () => {
  it('a fragment only is internal', () => {
    expect(classifyProxy('#/0', 'ws/a.xmi', [])).toBe('internal')
  })

  it('into the own resource is internal', () => {
    expect(classifyProxy('a.xmi#/0', 'ws/a.xmi', [])).toBe('internal')
    expect(classifyProxy('./a.xmi#/0', 'ws/a.xmi', [])).toBe('internal')
  })

  it('into a loaded resource is internal, relative to the owner', () => {
    expect(classifyProxy('b.xmi#/1', 'ws/models/a.xmi', ['ws/models/b.xmi'])).toBe('internal')
    expect(classifyProxy('../shared/b.xmi#/1', 'ws/models/a.xmi', ['ws/shared/b.xmi'])).toBe('internal')
  })

  it('into a model file that is not loaded is a missing file', () => {
    expect(classifyProxy('b.xmi#/1', 'ws/a.xmi', ['ws/c.xmi'])).toBe('missing-file')
    expect(classifyProxy('temp-instance.xmi#/0', null, [])).toBe('missing-file')
  })

  it('a metamodel element is something else', () => {
    expect(classifyProxy('http://example.org/m#//Class', 'ws/a.xmi', [])).toBe('other')
  })

  it('paths', () => {
    expect(fileOf('x/b.xmi#/0')).toBe('x/b.xmi')
    expect(fileOf('#/0')).toBe('')
    expect(resolveAgainst('../b.xmi', 'ws/m/a.xmi')).toBe('ws/b.xmi')
    expect(resolveAgainst('http://h/b.xmi', 'ws/a.xmi')).toBe('http://h/b.xmi')
  })
})
