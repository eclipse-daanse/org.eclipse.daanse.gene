/**
 * The aspect "Transformation" of a CWM model as a view on an `.xmi` or `.xml`
 * file: activities, steps, tasks, transformations, classifier and feature
 * maps and data object sets of the CWM Transformation package, a tab per
 * class with the picked object in full below - an activity as its stages, a
 * transformation as its data flow (see cwm-editor `aspects/aspects.ts`).
 *
 * Its toolbar is the CWM editor's (menu "cwm-editor").
 */
import { component } from '@eclipse-daanse/tsm'
import { EDITOR_ART, type EditorArt, type OpenableFile } from 'gene-contracts'
import { getWorkspaceActions } from '../services/WorkspaceActionService'

@component({ service: [EDITOR_ART] })
export class CwmTransformationView implements EditorArt {
  readonly id = 'cwm-transformation'
  readonly name = 'CWM-Transformation'
  readonly icon = 'pi pi-sync'
  readonly extensions = ['.xmi', '.xml']
  readonly priority = -9
  readonly workspaceKind = 'cwm' as const
  readonly replacesPerspective = 'cwm-editor'

  open(file: OpenableFile, content: string): Promise<void> | void {
    return getWorkspaceActions()?.openCwmAspectEditor?.('transformation', file, content)
  }
}
