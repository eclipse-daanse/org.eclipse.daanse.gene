/**
 * The explorer's start view: without a workspace only the storage locations
 * and the workspace files in them are offered.
 */
import { describe, it, expect } from 'vitest'
import { workspacesOnly } from '../startView'
import type { FileTreeNode } from '../types'

function file(path: string, type: FileTreeNode['type'] = 'file'): FileTreeNode {
  const name = path.split('/').pop()!
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.')) : ''
  return { key: `s:${path}`, label: name, icon: '', type, leaf: true, data: { name, path, extension, isDirectory: false } as any }
}

function dir(path: string, children: FileTreeNode[]): FileTreeNode {
  return { key: `s:${path}`, label: path, icon: '', type: 'directory', leaf: false, children, data: { name: path, path, isDirectory: true } as any }
}

function source(id: string, children: FileTreeNode[]): FileTreeNode {
  return { key: `source:${id}`, label: id, icon: '', type: 'source', leaf: false, children, data: { id } as any }
}

describe('explorer start view', () => {
  it('keeps the workspace files and the folders leading to them', () => {
    const tree = [
      source('repo', [
        file('readme.md'),
        dir('uni', [file('uni/uni.wsp', 'workspace'), file('uni/university.ecore'), file('uni/a.xmi')]),
        dir('models', [file('models/m.ecore')]),
        dir('deep', [dir('deep/er', [file('deep/er/x.workspace')])]),
      ]),
    ]
    const shown = workspacesOnly(tree)
    expect(shown).toHaveLength(1)
    const labels = (nodes: FileTreeNode[]): unknown[] =>
      nodes.map((n) => (n.children ? [n.label, labels(n.children)] : n.label))
    expect(labels(shown)).toEqual([
      ['repo', [['uni', ['uni.wsp']], ['deep', [['deep/er', ['x.workspace']]]]]],
    ])
  })

  it('a storage location without workspaces stays, empty', () => {
    const shown = workspacesOnly([source('empty', [file('notes.txt')])])
    expect(shown.map((n) => [n.label, n.children])).toEqual([['empty', []]])
  })

  it('leaves the tree it was given alone', () => {
    const tree = [source('repo', [file('readme.md')])]
    workspacesOnly(tree)
    expect(tree[0]!.children).toHaveLength(1)
  })
})

describe('instance files in a CWM workspace', () => {
  it('get the given icon; other files and folders keep theirs', async () => {
    const { withInstanceIcon } = await import('../startView')
    const tree = [source('repo', [file('a.xmi'), file('m.ecore'), dir('d', [file('d/b.XMI'), file('d/c.wsp', 'workspace')])])]
    const icons = (nodes: FileTreeNode[]): unknown[] => nodes.map((n) => (n.children ? [n.icon, icons(n.children)] : [n.label, n.icon]))
    expect(icons(withInstanceIcon(tree, 'cwm'))).toEqual([
      ['', [['a.xmi', 'cwm'], ['m.ecore', ''], ['', [['b.XMI', 'cwm'], ['c.wsp', '']]]]],
    ])
    expect(tree[0]!.children![0]!.icon).toBe('')
  })
})
