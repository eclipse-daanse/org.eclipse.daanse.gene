/**
 * The aspect "Taxonomie" of a CWM model as a view on an `.xmi` or `.xml`
 * file: the business nomenclature - domains, glossaries, taxonomies,
 * concepts and terms - as a tree table above, an overview of any
 * classifiers below, linked by drag and drop.
 *
 * Its toolbar is the CWM editor's (menu "cwm-editor").
 */
import { component } from '@eclipse-daanse/tsm'
import { EDITOR_ART, type EditorArt, type OpenableFile } from 'gene-contracts'
import { getWorkspaceActions } from '../services/WorkspaceActionService'

@component({ service: [EDITOR_ART] })
export class CwmTaxonomyView implements EditorArt {
  readonly id = 'cwm-taxonomy'
  readonly name = 'CWM-Taxonomie'
  readonly icon = 'pi pi-tags'
  readonly extensions = ['.xmi', '.xml']
  readonly priority = -9
  readonly workspaceKind = 'cwm' as const
  readonly replacesPerspective = 'cwm-editor'

  open(file: OpenableFile, content: string): Promise<void> | void {
    return getWorkspaceActions()?.openCwmAspectEditor?.('taxonomy', file, content)
  }
}
