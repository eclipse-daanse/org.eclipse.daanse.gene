/**
 * The aspect "Handbuch" of a CWM model as a view on an `.xmi` or `.xml`
 * file: the descriptions as a handbook - chapters, sections and the descriptions of elements as a tree table above, an overview of any classifiers
 * below, linked by drag and drop (see cwm-editor `aspects/aspects.ts`).
 *
 * Its toolbar is the CWM editor's (menu "cwm-editor").
 */
import { component } from '@eclipse-daanse/tsm'
import { EDITOR_ART, type EditorArt, type OpenableFile } from 'gene-contracts'
import { getWorkspaceActions } from '../services/WorkspaceActionService'

@component({ service: [EDITOR_ART] })
export class CwmHandbookView implements EditorArt {
  readonly id = 'cwm-handbook'
  readonly name = 'CWM-Handbuch'
  readonly icon = 'pi pi-book'
  readonly extensions = ['.xmi', '.xml']
  readonly priority = -9
  readonly workspaceKind = 'cwm' as const
  readonly replacesPerspective = 'cwm-editor'

  open(file: OpenableFile, content: string): Promise<void> | void {
    return getWorkspaceActions()?.openCwmAspectEditor?.('handbook', file, content)
  }
}
