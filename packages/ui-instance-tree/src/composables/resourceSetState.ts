/**
 * How each file stands to the shared ResourceSet (concept 4.1, 4.1a): open in
 * a tab, only loaded along, left without a tab - and how many of its
 * references were not found. Read by the status bar and its dialog.
 *
 * Metamodels (.ecore, and resources kept under a nsURI or another scheme) are
 * not counted - among them the bundled CWM models.
 */
import { computed, ref, toRaw } from 'tsm:vue'
import { EResourceSetImpl, URI, XMIResource, type EPackage, type Resource } from '@emfts/core'
import type { MetamodelCatalog } from 'gene-contracts'
import { alleInstanzDokumente } from './tabDokumente'
import { getSharedResourceSet } from './useInstanceTree'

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

/* ── metamodels in the set (concept 4.4) ─────────────────────────── */

export interface MetamodelRow {
  name: string
  nsURI: string
  /** Where it came from, e.g. „mitgeliefert · cwm f569364“ or its file */
  origin: string
  /** The package itself - for its class diagram */
  pkg: EPackage
}

/** Opens the problems panel - set by the plugin, which knows the layout */
let problemsOpener: () => void = () => {}

export function setProblemsOpener(open: (() => void) | null): void {
  problemsOpener = open ?? (() => {})
}

export function showProblems(): void {
  problemsOpener()
}

/** Tells where the metamodel of a nsURI came from; '' when unknown */
let metamodelOrigin: (nsURI: string) => string = () => ''

export function setMetamodelOriginLookup(lookup: ((nsURI: string) => string) | null): void {
  metamodelOrigin = lookup ?? (() => '')
}

/** The metamodels in the set: every resource not a workspace file whose root is a package */
export function metamodelRows(inSet: readonly Resource[], originOf: (nsURI: string) => string = metamodelOrigin): MetamodelRow[] {
  const rows: MetamodelRow[] = []
  const seen = new Set<string>()
  for (const resource of inSet) {
    if (isModelFile(uriOf(resource))) continue
    let root: any
    try { root = (toRaw(resource) as any).getContents()?.get?.(0) ?? [...(toRaw(resource) as any).getContents()][0] } catch { continue }
    const nsURI = root?.getNsURI?.()
    if (!nsURI || seen.has(nsURI)) continue
    seen.add(nsURI)
    rows.push({ name: root.getName?.() ?? '', nsURI, origin: originOf(nsURI), pkg: root as EPackage })
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name))
}

/** The metamodels in the shared set now */
export function currentMetamodelRows(): MetamodelRow[] {
  return metamodelRows([...((getSharedResourceSet().getResources() as any) ?? [])] as Resource[])
}

/* ── what the metamodel sources bring along (concept 4.4) ────────── */

/** Reads the catalogs of the metamodel sources - set by the plugin */
let catalogReader: () => Promise<MetamodelCatalog[]> = async () => []

export function setMetamodelCatalogReader(read: (() => Promise<MetamodelCatalog[]>) | null): void {
  catalogReader = read ?? (async () => [])
}

export function readMetamodelCatalogs(): Promise<MetamodelCatalog[]> {
  return catalogReader()
}

/* ── class diagrams of the metamodels ───────────────────────────── */

export interface PackageChoice {
  pkg: EPackage
  /** e.g. 'core' or 'core / relational' for a subpackage */
  label: string
  /** How many classes, enums and data types it holds itself */
  classifiers: number
}

/**
 * A package and its subpackages, at any depth - a class diagram shows one
 * package's own classes, and many CWM models keep theirs in subpackages.
 */
export function packageChoices(root: EPackage): PackageChoice[] {
  const out: PackageChoice[] = []
  const visit = (pkg: any, path: string) => {
    const label = path ? `${path} / ${pkg.getName?.() ?? ''}` : (pkg.getName?.() ?? '')
    out.push({ pkg, label, classifiers: [...(pkg.getEClassifiers?.() ?? [])].length })
    for (const sub of pkg.getESubpackages?.() ?? []) visit(sub, label)
  }
  visit(toRaw(root), '')
  return out
}

/** The first package worth drawing: the first one with classes of its own */
export function firstDrawable(choices: readonly PackageChoice[]): PackageChoice | null {
  return choices.find((c) => c.classifiers > 0) ?? choices[0] ?? null
}

/**
 * Reads a metamodel only to look at it: parsed into a set of its own, so it
 * does not land in the shared ResourceSet and is not registered.
 */
export async function packageToLookAt(text: string, nsURI: string): Promise<EPackage | null> {
  const rs = new EResourceSetImpl()
  const resource = new XMIResource(URI.createURI(nsURI))
  resource.setResourceSet(rs)
  rs.getResources().push(resource)
  await resource.loadFromString(text)
  const root: any = resource.getContents()?.[0] ?? (resource.getContents() as any)?.get?.(0)
  return root?.getNsURI ? (root as EPackage) : null
}
