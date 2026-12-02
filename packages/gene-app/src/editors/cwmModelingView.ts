/**
 * The CWM modeling editor as a view on an `.xmi` or `.xml` file: a drawing
 * area with a palette for CWM Core, the properties of the selected element
 * beside it.
 *
 * Reached through "Open with"; the tab holds an instance document like any
 * other, its toolbar is the menu "cwm-modeling".
 */
import { component } from '@eclipse-daanse/tsm'
import { EDITOR_ART, type EditorArt, type OpenableFile } from 'gene-contracts'
import { getWorkspaceActions } from '../services/WorkspaceActionService'

@component({ service: [EDITOR_ART] })
export class CwmModelingView implements EditorArt {
  readonly id = 'cwm-modeling'
  readonly name = 'CWM-Modellierung'
  readonly icon = 'pi pi-objects-column'
  readonly extensions = ['.xmi', '.xml']
  readonly priority = -6
  readonly workspaceKind = 'cwm' as const
  readonly replacesPerspective = 'cwm-modeling'

  open(file: OpenableFile, content: string): Promise<void> | void {
    return getWorkspaceActions()?.openCwmModelingEditor?.(file, content)
  }
}
