/**
 * The map of a CWM model as a view on an `.xmi` or `.xml` file: the stations
 * of the modeling path with their state, what is missing, and the properties
 * of what one clicks. A prototype of the model's start page.
 */
import { component } from '@eclipse-daanse/tsm'
import { EDITOR_ART, type EditorArt, type OpenableFile } from 'gene-contracts'
import { getWorkspaceActions } from '../services/WorkspaceActionService'

@component({ service: [EDITOR_ART] })
export class CwmMapView implements EditorArt {
  readonly id = 'cwm-map'
  readonly name = 'CWM-Editor'
  readonly icon = 'pi pi-map'
  readonly extensions = ['.xmi', '.xml']
  readonly priority = -3
  readonly workspaceKind = 'cwm' as const
  readonly replacesPerspective = 'cwm-map'

  open(file: OpenableFile, content: string): Promise<void> | void {
    return getWorkspaceActions()?.openCwmMapEditor?.(file, content)
  }
}
