/**
 * The aspect "sensiNact" of a CWM model as a view on an `.xmi` or `.xml`
 * file: sensiNact providers with their services and resources, and the mappings onto them as a tree table above, an overview of any classifiers
 * below, linked by drag and drop (see cwm-editor `aspects/aspects.ts`).
 *
 * Its toolbar is the CWM editor's (menu "cwm-editor").
 */
import { component } from '@eclipse-daanse/tsm'
import { EDITOR_ART, type EditorArt, type OpenableFile } from 'gene-contracts'
import { getWorkspaceActions } from '../services/WorkspaceActionService'

@component({ service: [EDITOR_ART] })
export class CwmSensinactView implements EditorArt {
  readonly id = 'cwm-sensinact'
  readonly name = 'CWM-sensiNact'
  readonly icon = 'pi pi-wifi'
  readonly extensions = ['.xmi', '.xml']
  readonly priority = -9
  readonly workspaceKind = 'cwm' as const
  readonly replacesPerspective = 'cwm-editor'

  open(file: OpenableFile, content: string): Promise<void> | void {
    return getWorkspaceActions()?.openCwmAspectEditor?.('sensinact', file, content)
  }
}
