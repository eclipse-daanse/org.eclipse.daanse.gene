/**
 * The aspect "Relationales Mapping" of a CWM model as a view on an `.xmi` or `.xml`
 * file: the ORM mapping sets, each as its mapping board of class to table as a tree table above, an overview of any classifiers
 * below, linked by drag and drop (see cwm-editor `aspects/aspects.ts`).
 *
 * Its toolbar is the CWM editor's (menu "cwm-editor").
 */
import { component } from '@eclipse-daanse/tsm'
import { EDITOR_ART, type EditorArt, type OpenableFile } from 'gene-contracts'
import { getWorkspaceActions } from '../services/WorkspaceActionService'

@component({ service: [EDITOR_ART] })
export class CwmOrmView implements EditorArt {
  readonly id = 'cwm-orm'
  readonly name = 'CWM-Relationales-Mapping'
  readonly icon = 'pi pi-arrows-h'
  readonly extensions = ['.xmi', '.xml']
  readonly priority = -9
  readonly workspaceKind = 'cwm' as const
  readonly replacesPerspective = 'cwm-editor'

  open(file: OpenableFile, content: string): Promise<void> | void {
    return getWorkspaceActions()?.openCwmAspectEditor?.('orm', file, content)
  }
}
