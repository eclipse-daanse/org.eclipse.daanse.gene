/**
 * The aspect "Geodaten" of a CWM model as a view on an `.xmi` or `.xml`
 * file: geometry columns, reference and grid systems, the rules deriving keys
 * from geometry and the feature collections of OGC API Features (models
 * spatial and resource.spatial.feature) as a tree table above, an overview of
 * any classifiers below, linked by drag and drop (see cwm-editor
 * `aspects/aspects.ts`).
 *
 * Its toolbar is the CWM editor's (menu "cwm-editor").
 */
import { component } from '@eclipse-daanse/tsm'
import { EDITOR_ART, type EditorArt, type OpenableFile } from 'gene-contracts'
import { getWorkspaceActions } from '../services/WorkspaceActionService'

@component({ service: [EDITOR_ART] })
export class CwmGeoView implements EditorArt {
  readonly id = 'cwm-geo'
  readonly name = 'CWM-Geodaten'
  readonly icon = 'pi pi-globe'
  readonly extensions = ['.xmi', '.xml']
  readonly priority = -9
  readonly workspaceKind = 'cwm' as const
  readonly replacesPerspective = 'cwm-editor'

  open(file: OpenableFile, content: string): Promise<void> | void {
    return getWorkspaceActions()?.openCwmAspectEditor?.('geo', file, content)
  }
}
