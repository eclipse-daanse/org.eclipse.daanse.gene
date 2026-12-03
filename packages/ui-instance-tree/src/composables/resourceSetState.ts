/**
 * How each file stands to the shared ResourceSet (concept 4.1, 4.1a): open in
 * a tab, only loaded along, left without a tab - and how many of its
 * references were not found. Read by the explorer marks and the status bar.
 *
 * Metamodels (.ecore, and resources kept under a nsURI or another scheme) are
 * not counted - among them the bundled CWM models.
 */
import { computed, ref, toRaw } from 'tsm:vue'
import type { Resource } from '@emfts/core'
import type { FileMarker } from 'gene-contracts'
import { alleInstanzDokumente } from './tabDokumente'
import { getSharedResourceSet } from './useInstanceTree'
import { alleEditorArten } from '../context/editorRegistry'
import { originTooltip } from './resourceOrigin'

export type FileState = 'open' | 'along' | 'orphan'

export interface FileStatus {
  state: FileState
  /** The editors whose tabs show the file */
  openIn: string[]
  /** For one loaded along: the file referring to it */
  referrer?: string
  /** References of the file that were not found */
  unresolved: number
}

/** One open document as the computation needs it */
export interface DocumentView {
  /** The editor of the tab, e.g. 'cwm-map' */
  editor: string
  resources: readonly Resource[]
  /** URI loaded along -> the file referring to it */
  origins: ReadonlyMap<string, string>
}

/** Whether a resource URI is a file of the workspace (not a metamodel) */
export function isModelFile(uri: string): boolean {
  return !!uri && !/^[a-z][a-z0-9+.-]*:/i.test(uri) && !/\.ecore$/i.test(uri)
}

const uriOf = (r: Resource) => String((toRaw(r) as any).getURI?.() ?? '')

/** References of a resource that stay proxies - not found */
export function unresolvedCount(resource: Resource): number {
  let count = 0
  try {
    for (const root of (toRaw(resource) as any).getContents()) {
      for (const obj of [root, ...(root.eAllContents?.() ?? [])]) {
        for (const ref of obj.eCrossReferences?.() ?? []) if ((toRaw(ref) as any).eIsProxy?.()) count++
      }
    }
  } catch { /* not a model resource */ }
  return count
}

/**
 * The state of every file in the set: open when a tab shows it as its own,
 * along when tabs hold it only as loaded along, orphan when no tab holds it.
 */
export function computeFileStates(
  inSet: readonly Resource[],
  documents: readonly DocumentView[],
  unresolved: (r: Resource) => number = unresolvedCount,
): Map<string, FileStatus> {
  const out = new Map<string, FileStatus>()
  for (const resource of inSet) {
    const uri = uriOf(resource)
    if (!isModelFile(uri) || out.has(uri)) continue
    const raw = toRaw(resource)
    const holders = documents.filter((d) => d.resources.some((r) => toRaw(r) === raw))
    const own = holders.filter((d) => !d.origins.has(uri))
    const openIn = [...new Set(own.map((d) => d.editor))]
    const state: FileState = own.length > 0 ? 'open' : holders.length > 0 ? 'along' : 'orphan'
    out.set(uri, {
      state,
      openIn,
      ...(state === 'along' ? { referrer: holders[0]!.origins.get(uri) } : {}),
      unresolved: unresolved(resource),
    })
  }
  return out
}

/** The editor of a tab id (`<editor>:<path>`) */
function editorOf(tabId: string): string {
  const colon = tabId.indexOf(':')
  return colon > 0 ? tabId.slice(0, colon) : 'instance'
}

/** Raised when the set changed outside the tabs - e.g. a file was taken out */
const setVersion = ref(0)

/** The state of all files now - the set itself is not reactive */
function currentStates(): Map<string, FileStatus> {
  const documents: DocumentView[] = []
  for (const [tabId, d] of alleInstanzDokumente()) {
    void d.instance.version.value
    documents.push({ editor: editorOf(tabId), resources: d.resources.value, origins: d.instance.origins.value })
  }
  const inSet = [...((getSharedResourceSet().getResources() as any) ?? [])] as Resource[]
  return computeFileStates(inSet, documents)
}

/** The state of all files, reactive to tabs, their resources and edits */
export const fileStates = computed(() => {
  void setVersion.value
  return currentStates()
})

function editorName(id: string): string {
  return alleEditorArten().find((a) => a.id === id)?.name ?? id
}

/** The explorer mark of a status - null for a file the set does not hold */
export function markerOf(status: FileStatus | undefined): FileMarker | null {
  if (!status) return null
  const tooltip =
    status.state === 'open' ? `Offen in: ${status.openIn.map(editorName).join(', ')}`
      : status.state === 'along' ? originTooltip(status.referrer ?? '')
        : 'Liegt noch im ResourceSet, ohne Tab'
  const extra = status.unresolved > 0
    ? `\n${status.unresolved === 1 ? '1 Verweis' : `${status.unresolved} Verweise`} nicht aufgelöst, siehe Problems`
    : ''
  return { state: status.state, tooltip: tooltip + extra, unresolved: status.unresolved }
}

/** Instance files the explorer marks even when not loaded - grey */
const INSTANCE_FILE = /\.xmi$/i

export function fileMarkerFor(path: string): FileMarker | null {
  const marker = markerOf(fileStates.value.get(path))
  if (marker) return marker
  return INSTANCE_FILE.test(path) ? { state: 'unloaded', tooltip: 'Nicht geladen', unresolved: 0 } : null
}

/** Takes a file no tab holds out of the ResourceSet */
export function removeFromResourceSet(path: string): void {
  if (currentStates().get(path)?.state !== 'orphan') return
  const resources: any = getSharedResourceSet().getResources()
  const found = [...resources].find((r: any) => uriOf(r) === path)
  if (!found) return
  try {
    if (typeof resources.remove === 'function') resources.remove(found)
  } catch { /* already gone */ }
  setVersion.value++
}

/** The summary of the status bar, e.g. „ResourceSet: 2 offen · 3 mitgeladen · 1 ohne Tab“ */
export function summaryOf(states: ReadonlyMap<string, FileStatus>): { text: string; notFound: number } {
  let open = 0, along = 0, orphan = 0, notFound = 0
  for (const s of states.values()) {
    if (s.state === 'open') open++
    else if (s.state === 'along') along++
    else orphan++
    notFound += s.unresolved
  }
  const parts = [`${open} offen`]
  if (along) parts.push(`${along} mitgeladen`)
  if (orphan) parts.push(`${orphan} ohne Tab`)
  return { text: `ResourceSet: ${parts.join(' · ')}`, notFound }
}
