/**
 * The explorer's start view: without a workspace it offers what can be opened
 * - the storage locations and the workspace files in them, nothing else. With
 * a workspace open it shows everything, and adding a storage location belongs
 * to the start view only.
 */
import { ref } from 'tsm:vue'
import type { FileEntry, FileTreeNode } from './types'
import { isWorkspaceFile } from './types'

/** Is a workspace open? Set by the explorer from what the app tells it. */
export const workspaceOpen = ref(false)

function isWorkspaceNode(node: FileTreeNode): boolean {
  if (node.type === 'workspace') return true
  return node.type === 'file' && isWorkspaceFile(node.data as FileEntry)
}

/**
 * The tree reduced to the workspace files: every storage location stays, a
 * folder only when a workspace file lies somewhere below it.
 */
/**
 * The tree with another icon for the instance files (.xmi) - in a CWM
 * workspace they are CWM models and look like one.
 */
export function withInstanceIcon(nodes: FileTreeNode[], icon: string): FileTreeNode[] {
  return nodes.map((node) => {
    if (node.children) return { ...node, children: withInstanceIcon(node.children, icon) }
    const name = (node.data as FileEntry).name ?? ''
    return node.type === 'file' && name.toLowerCase().endsWith('.xmi') ? { ...node, icon } : node
  })
}

export function workspacesOnly(nodes: FileTreeNode[]): FileTreeNode[] {
  const keep = (node: FileTreeNode): FileTreeNode | null => {
    if (isWorkspaceNode(node)) return node
    if (node.type !== 'directory' && node.type !== 'source') return null
    const children = (node.children ?? []).map(keep).filter((c): c is FileTreeNode => c !== null)
    if (node.type === 'directory' && children.length === 0) return null
    return { ...node, children }
  }
  return nodes.map(keep).filter((n): n is FileTreeNode => n !== null)
}
