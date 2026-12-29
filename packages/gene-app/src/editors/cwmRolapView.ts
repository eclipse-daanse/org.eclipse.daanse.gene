/**
 * The aspect "Daanse ROLAP-Mapping" of a CWM model as a view on an `.xmi` or `.xml`
 * file: catalogs, cubes, dimensions, hierarchies, levels and measures of the Daanse ROLAP mapping as a tree table above, an overview of any classifiers
 * below, linked by drag and drop (see cwm-editor `aspects/aspects.ts`).
 *
 * Its toolbar is the CWM editor's (menu "cwm-editor").
 */
import { component } from '@eclipse-daanse/tsm'
import { EDITOR_ART, type EditorArt, type OpenableFile } from 'gene-contracts'
import { getWorkspaceActions } from '../services/WorkspaceActionService'

@component({ service: [EDITOR_ART] })
export class CwmRolapView implements EditorArt {
  readonly id = 'cwm-rolap'
  readonly name = 'CWM-ROLAP-Mapping'
  readonly icon = 'pi pi-chart-bar'
  readonly extensions = ['.xmi', '.xml']
  readonly priority = -9
  readonly workspaceKind = 'cwm' as const
  readonly replacesPerspective = 'cwm-editor'

  open(file: OpenableFile, content: string): Promise<void> | void {
    return getWorkspaceActions()?.openCwmAspectEditor?.('rolap', file, content)
  }
}
