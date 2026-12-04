/**
 * Tags at the resources of a CWM workspace (`gene.workspace.fileTags`): the
 * aspects occurring in a resource. A click opens the aspect - an aspect view
 * over the workspace with its resource filter on the file, the overall view,
 * the model and the modeling editor likewise; another editor on the file itself.
 */
import { toRaw } from 'tsm:vue'
import type { WorkspaceFileTag, WorkspaceFileTagger } from 'gene-contracts'
import { stationsIn } from './stations'
import { ASPECTS } from '../aspects/aspects'
import { setResourceFilter, WORKSPACE_VIEWS } from '../composables/resourceFilter'

const pathOf = (r: any): string => String(toRaw(r)?.getURI?.()?.toString?.() ?? '')
const fileName = (path: string): string => path.split('/').pop() || path

/** Opens an editor on a resource of the workspace, at the object; an aspect spans the workspace, filtered to the file */
export async function openInWorkspace(tsm: any, editorId: string, resource: any, object: any | null = null): Promise<void> {
  const trees = tsm?.getService?.('ui.instance-tree.composables')
  const art = tsm?.getService?.('gene.editor.context')?.alleEditorArten?.().find((a: any) => a.id === editorId)
  const res = toRaw(resource)
  if (!art?.open || !res) return
  const path = pathOf(res)
  const workspaceFile: string | null = trees?.getWorkspaceFile?.() ?? null
  // Aspects, the overall view, the model and the modeling editor span the workspace
  const spansWorkspace = WORKSPACE_VIEWS.has(editorId) || Object.values(ASPECTS).some(a => a.editorId === editorId)
  let tabId: string
  if (spansWorkspace && workspaceFile) {
    tabId = `${editorId}:${workspaceFile}`
    setResourceFilter(tabId, [path])
    await art.open({ name: fileName(workspaceFile), path: workspaceFile }, '')
  } else {
    tabId = `${editorId}:${path}`
    // The other view shares the file's resource of the workspace document; only an editor outside the sharing reads the text
    const shared = !!trees?.geteiltesModellUebernehmen?.(tabId)
    await art.open({ name: fileName(path), path }, shared ? '' : res.saveToString())
  }
  const obj = object ? toRaw(object) : null
  const target = trees?.instanzTabDokument?.(tabId)
  if (target && obj) setTimeout(() => { void target.instance.treeNodes?.value; target.instance.selectObject?.(obj) }, 50)
}

export function createAspectTagger(tsm: any): WorkspaceFileTagger {
  return {
    id: 'cwm-aspects',
    workspaceKinds: ['cwm'],
    tags(file): WorkspaceFileTag[] {
      const trees = tsm?.getService?.('ui.instance-tree.composables')
      if (!file.path || !trees?.workspaceDokument) return []
      const doc = trees.workspaceDokument()
      // Follows edits: the tags change as the resource does
      void doc.instance?.version?.value
      const res = (doc.resources.value as any[]).find(r => pathOf(r) === file.path)
      if (!res) return []
      return stationsIn(toRaw(res)).map(s => ({
        label: s.title,
        icon: s.icon,
        title: `${s.count} × ${s.about} - öffnet ${s.title}, gefiltert auf ${fileName(file.path!)}`,
        open: () => { void openInWorkspace(tsm, s.editor, res) }
      }))
    }
  }
}
