/**
 * Eine Instanzdatei je Editor-Tab.
 *
 * Der Editor-Bereich zeigt immer nur den vorderen Tab und baut ihn beim
 * Wechsel neu auf. Lebte der Baum in der Tab-Komponente, wäre beim
 * Zurückwechseln alles weg — geladene Resource, Auswahl, aufgeklappte Knoten.
 *
 * Deshalb liegen die Bäume hier, an der Tab-Id. Jeder hat seine eigene
 * Resource-Liste; die Resourcen selbst liegen weiter im gemeinsamen
 * ResourceSet, Querverweise zwischen zwei offenen Dateien bleiben also
 * auflösbar.
 *
 * The CWM views of one file (map, documentation, model, the aspect views -
 * tab ids `cwm…:<path>`) share one model: a view opened while another holds
 * the file takes over its resources instead of parsing the text again. Each
 * view keeps its own tree, selection and filter; edits, unsaved state and
 * validation are the model's and so the same in all of them.
 */
import { ref, toRaw, watch, type Ref, type WatchStopHandle } from 'tsm:vue'
import type { Resource } from '@emfts/core'
import { setResourceHeldElsewhere, useInstanceTree, type SharedState } from './useInstanceTree'
import { DEFAULT_VIEW_SCOPE } from './useViews'

/*
 * A tab holds the same bundle as the shared state: resources, active resource,
 * tree and loading indicator. The module functions - load, set resources - take
 * this bundle as a parameter; nothing is switched to "the front" any more.
 */
const dokumente = new Map<string, SharedState>()
/** Counts opening and closing of documents - for whoever reads them all reactively */
const dokumenteVersion = ref(0)

/** All open documents by tab id; reading it inside a computed follows tabs coming and going */
export function alleInstanzDokumente(): ReadonlyMap<string, SharedState> {
  void dokumenteVersion.value
  return dokumente
}

/**
 * Who is told about the resources of the open documents - the problems
 * service, which validates them live. Set by the plugin; kept out of here so
 * the tree does not depend on the problems panel.
 */
export interface DocumentResourceWatcher {
  attach(resource: Resource): void
  detach(resource: Resource): void
}

let watcher: DocumentResourceWatcher | null = null
/** The resources each document has handed to the watcher, and how to stop following it */
const followed = new Map<string, { resources: Set<Resource>; stop: WatchStopHandle }>()
/**
 * How many documents follow a resource. A resource shared by several views
 * is handed to the watcher once and let go when the last of them does.
 */
const holders = new Map<Resource, number>()

function hold(resource: Resource): void {
  const n = holders.get(resource) ?? 0
  holders.set(resource, n + 1)
  if (n === 0) watcher?.attach(resource)
}

function release(resource: Resource): void {
  const n = holders.get(resource) ?? 0
  if (n <= 1) {
    holders.delete(resource)
    watcher?.detach(resource)
  } else holders.set(resource, n - 1)
}

/** Hands every resource of a document to the watcher as it comes and goes */
function follow(tabId: string, dokument: SharedState): void {
  if (followed.has(tabId)) return
  const resources = new Set<Resource>()
  const stop = watch(
    () => [...dokument.resources.value],
    (now: Resource[]) => {
      const raw = now.map(r => toRaw(r))
      for (const resource of raw) {
        if (!resources.has(resource)) {
          resources.add(resource)
          hold(resource)
        }
      }
      for (const resource of [...resources]) {
        if (!raw.includes(resource)) {
          resources.delete(resource)
          release(resource)
        }
      }
    },
    { immediate: true, flush: 'sync' }
  )
  followed.set(tabId, { resources, stop })
}

/** Stops following a document and lets its resources go */
function unfollow(tabId: string): void {
  const entry = followed.get(tabId)
  if (!entry) return
  entry.stop()
  followed.delete(tabId)
  for (const resource of entry.resources) release(resource)
}

/**
 * Sets who is told about the documents' resources. Documents already open
 * are handed over at once - the problems service may arrive after them.
 */
export function setDocumentResourceWatcher(next: DocumentResourceWatcher | null): void {
  for (const tabId of [...followed.keys()]) unfollow(tabId)
  watcher = next
  for (const [tabId, dokument] of dokumente) follow(tabId, dokument)
}

/** Die Tab-Id zu einer Datei — eine Datei, ein Tab. */
export function instanzTabIdFuer(filePath: string): string {
  return `instance:${filePath}`
}

/**
 * The editor a tab belongs to, from its id (`<editor>:<path>`, e.g.
 * `cwm:a.xmi`) - each editor filters its trees with its own view.
 */
function viewScopeOf(tabId: string): string {
  const colon = tabId.indexOf(':')
  return colon > 0 ? tabId.slice(0, colon) : DEFAULT_VIEW_SCOPE
}

/** Das Dokument des Tabs; beim ersten Aufruf wird es angelegt. */
export function instanzTabDokument(tabId: string): SharedState {
  let dokument = dokumente.get(tabId)
  if (!dokument) {
    const resources = ref<Resource[]>([])
    const activeResource = ref<Resource | null>(null)
    dokument = {
      resources,
      activeResource,
      instance: useInstanceTree(resources, activeResource, viewScopeOf(tabId)),
      isLoading: ref(false),
      loadingName: ref('')
    }
    dokumente.set(tabId, dokument)
    dokumenteVersion.value++
    follow(tabId, dokument)
  }
  return dokument
}

/* ── the workspace document ─────────────────────────────────────── */

/**
 * The document of a CWM workspace: all its instance files, loaded when it
 * opens and let go when it is left. No tab shows it; the workspace overview
 * reads it, and a view of one of its files works on the file's resource here
 * instead of loading a copy (see `geteiltesModellUebernehmen`).
 */
export const WORKSPACE_DOCUMENT_ID = 'workspace'

export function workspaceDokument(): SharedState {
  return instanzTabDokument(WORKSPACE_DOCUMENT_ID)
}

/** The workspace file - the "file" of the views over the whole workspace (`<editor>:<workspace file>`) */
let workspaceFile: string | null = null

export function setWorkspaceFile(path: string | null): void {
  workspaceFile = path
}

/** The workspace file of the open CWM workspace, or null */
export function getWorkspaceFile(): string | null {
  return workspaceFile
}

/** Views mirroring the workspace document, and how to stop */
const mirrors = new Map<string, WatchStopHandle>()

/**
 * A view over the whole workspace - a CWM aspect over all its files: it holds
 * the resources of the workspace document, as they come and go.
 */
function mirrorWorkspace(tabId: string): boolean {
  // A workspace without files yet still has its document - files created later appear
  const ws = workspaceDokument()
  const dokument = instanzTabDokument(tabId)
  if (!mirrors.has(tabId)) {
    mirrors.set(tabId, watch(
      () => [...ws.resources.value],
      list => {
        dokument.instance.setResources(list.map(r => toRaw(r)))
        dokument.instance.triggerUpdate()
      },
      { immediate: true, flush: 'sync' }
    ))
  }
  return true
}

/** Whether a tab is a view over the whole workspace */
export function isWorkspaceView(tabId: string): boolean {
  return !!workspaceFile && tabId !== WORKSPACE_DOCUMENT_ID && pathOf(tabId) === workspaceFile
}

const uriOf = (r: Resource): string => String((toRaw(r) as any).getURI?.()?.toString?.() ?? '')

/** The resource of a file some document already holds - to be shared, not loaded again */
export function heldResource(filePath: string): Resource | null {
  for (const d of dokumente.values()) {
    const found = d.resources.value.find(r => uriOf(r) === filePath)
    if (found) return toRaw(found)
  }
  return null
}

/* ── one model per file for the CWM views ───────────────────────── */

/** The editors whose tabs of one file share one model: the CWM views */
function sharesModel(tabId: string): boolean {
  const editor = viewScopeOf(tabId)
  return editor === 'cwm' || editor.startsWith('cwm-')
}

function pathOf(tabId: string): string {
  return tabId.slice(tabId.indexOf(':') + 1)
}

/**
 * Lets a CWM view work on the model another view of the same file already
 * holds - unsaved changes included. True when the tab has the model now
 * (taken over, or it had it already); false when nobody holds the file and
 * it has to be loaded.
 */
export function geteiltesModellUebernehmen(tabId: string): boolean {
  if (isWorkspaceView(tabId)) return mirrorWorkspace(tabId)
  const path = pathOf(tabId)
  if (!sharesModel(tabId)) return takeFromWorkspace(tabId, path)
  const own = dokumente.get(tabId)
  if (own?.resources.value.length) return true
  for (const [id, other] of dokumente) {
    if (id === tabId || !sharesModel(id) || pathOf(id) !== path || !other.resources.value.length) continue
    const dokument = instanzTabDokument(tabId)
    dokument.instance.setResources(other.resources.value.map(r => toRaw(r)))
    dokument.instance.setOrigins(other.instance.origins.value)
    const active = other.activeResource.value
    if (active) dokument.instance.setActiveResource(toRaw(active))
    dokument.instance.triggerUpdate()
    return true
  }
  return takeFromWorkspace(tabId, path)
}

/**
 * A view of a file of the workspace - any view, not only the CWM ones - works
 * on the file's resource of the workspace document.
 */
function takeFromWorkspace(tabId: string, path: string): boolean {
  if (tabId === WORKSPACE_DOCUMENT_ID) return false
  const own = dokumente.get(tabId)
  if (own?.resources.value.length) return false
  const found = dokumente.get(WORKSPACE_DOCUMENT_ID)?.resources.value.find(r => uriOf(r) === path)
  if (!found) return false
  const dokument = instanzTabDokument(tabId)
  dokument.instance.setResources([toRaw(found)])
  dokument.instance.setActiveResource(toRaw(found))
  dokument.instance.triggerUpdate()
  return true
}

/* A view letting a resource go leaves it in the ResourceSet while another view still shows it */
setResourceHeldElsewhere((resource, owner) => {
  for (const d of dokumente.values()) {
    if (d.resources !== owner && d.resources.value.some(r => toRaw(r) === resource)) return true
  }
  return false
})

/** Ob der Tab schon etwas geladen hat — sonst würde erneut geparst. */
export function instanzTabIstGeladen(tabId: string): boolean {
  return (dokumente.get(tabId)?.resources.value.length ?? 0) > 0
}

/**
 * Gibt das Dokument frei, wenn der Tab schließt: its resources leave the
 * ResourceSet - except those another view still shows.
 */
export function instanzTabGeschlossen(tabId: string): void {
  mirrors.get(tabId)?.()
  mirrors.delete(tabId)
  unfollow(tabId)
  dokumente.get(tabId)?.instance.clearResources()
  if (dokumente.delete(tabId)) dokumenteVersion.value++
}

/**
 * Whether some object of `from` refers to an object of `to` - a cross
 * reference, resolved or still a proxy pointing at the file of `to`.
 */
export function refersTo(from: Resource, to: Resource): boolean {
  const target: any = toRaw(to)
  const targetUri = String(target.getURI?.() ?? '')
  const targetFile = targetUri.split('/').pop() ?? ''
  for (const root of toRaw(from).getContents() as any) {
    for (const obj of [root, ...(root.eAllContents?.() ?? [])]) {
      for (const ref of obj.eCrossReferences?.() ?? []) {
        const raw: any = toRaw(ref)
        if (raw.eIsProxy?.()) {
          const file = String(raw.eProxyURI?.() ?? '').split('#')[0]!
          if (file && (file === targetUri || file.split('/').pop() === targetFile)) return true
        } else if (raw.eResource?.() === target) return true
      }
    }
  }
  return false
}

/**
 * What closing the tab would lose (K5): its resources with unsaved changes
 * that another open file still refers to. Resources another view of the same
 * file still holds stay, and so are not lost.
 */
export function instanzTabUngesichertReferenziert(tabId: string): Resource[] {
  const dokument = dokumente.get(tabId)
  if (!dokument) return []
  const others: Resource[] = []
  for (const [id, d] of dokumente) {
    if (id === tabId) continue
    for (const r of d.resources.value) others.push(toRaw(r))
  }
  return dokument.resources.value
    .map(r => toRaw(r))
    .filter(r => !!(r as any).isModified?.())
    .filter(r => !others.includes(r))
    .filter(r => others.some(o => refersTo(o, r)))
}

/** Welche Tabs offen sind — für das Wiederherstellen nach einem Ansichtswechsel. */
export function offeneInstanzTabIds(): string[] {
  return [...dokumente.keys()]
}
