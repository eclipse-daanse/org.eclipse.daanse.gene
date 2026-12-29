/**
 * The CWM model editor as a view on an `.xmi` or `.xml` file: the model tree
 * with a guide through the modeling, the properties of the selected element,
 * a description's text or a package's class diagram on demand.
 *
 * Reached through "Open with"; the tab holds an instance document like any
 * other, its toolbar is the menu "cwm-model".
 */
import { component } from '@eclipse-daanse/tsm'
import { EDITOR_ART, type EditorArt, type OpenableFile } from 'gene-contracts'
import { getWorkspaceActions } from '../services/WorkspaceActionService'

@component({ service: [EDITOR_ART] })
export class CwmModelView implements EditorArt {
  readonly id = 'cwm-model'
  readonly name = 'CWM-Modell'
  readonly icon = 'pi pi-sitemap'
  readonly extensions = ['.xmi', '.xml']
  readonly priority = -4
  readonly workspaceKind = 'cwm' as const
  readonly replacesPerspective = 'cwm-model'

  open(file: OpenableFile, content: string): Promise<void> | void {
    return getWorkspaceActions()?.openCwmModelEditor?.(file, content)
  }
}
