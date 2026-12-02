/**
 * The aspect "Klassen" of a CWM model as a view on an `.xmi` or `.xml`
 * file: packages, classes with their attributes, interfaces, enumerations,
 * data types and associations as a tree table above - packages and classes
 * with their class diagram in the row - and an overview of any classifiers
 * below, linked by drag and drop (see cwm-editor `aspects/aspects.ts`).
 *
 * Its toolbar is the CWM editor's (menu "cwm-editor").
 */
import { component } from '@eclipse-daanse/tsm'
import { EDITOR_ART, type EditorArt, type OpenableFile } from 'gene-contracts'
import { getWorkspaceActions } from '../services/WorkspaceActionService'

@component({ service: [EDITOR_ART] })
export class CwmClassesView implements EditorArt {
  readonly id = 'cwm-classes'
  readonly name = 'CWM-Klassen'
  readonly icon = 'pi pi-objects-column'
  readonly extensions = ['.xmi', '.xml']
  readonly priority = -9
  readonly workspaceKind = 'cwm' as const
  readonly replacesPerspective = 'cwm-editor'

  open(file: OpenableFile, content: string): Promise<void> | void {
    return getWorkspaceActions()?.openCwmAspectEditor?.('classes', file, content)
  }
}
