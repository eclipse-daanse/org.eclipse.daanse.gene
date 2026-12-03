/**
 * Marks at files in the explorer: how a model file stands to the shared
 * ResourceSet (open in a tab, loaded along, left without a tab, not loaded)
 * and whether it refers to something not found.
 *
 * The instance tree knows the ResourceSet and provides the marks; the
 * explorer only shows them - neither depends on the other.
 */
import { serviceId } from '@eclipse-daanse/tsm'

export type FileMarkerState =
  /** In the ResourceSet, open in a tab */
  | 'open'
  /** In the ResourceSet, only loaded along because another file refers to it */
  | 'along'
  /** In the ResourceSet, but no tab holds it any more */
  | 'orphan'
  /** Not in the ResourceSet */
  | 'unloaded'

export interface FileMarker {
  state: FileMarkerState
  /** Explains the state, e.g. „Offen in: CWM-Editor, Instanz“ */
  tooltip: string
  /** How many references of the file were not found */
  unresolved: number
}

export interface FileMarkerProvider {
  /** The mark of a file by its path in its source; null when it gets none. Reactive. */
  markerFor(path: string): FileMarker | null
  /** Takes a file left without a tab out of the ResourceSet */
  removeFromResourceSet(path: string): void
}

export const FILE_MARKERS = serviceId<FileMarkerProvider>('gene.explorer.fileMarkers')
