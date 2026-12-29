/**
 * What a loaded workspace consists of, and the state each part is in.
 *
 * The workspace tab used to show "no workspace opened yet" while one was
 * loaded; what it brought along - models, instances, constraint files,
 * resolvers, and whatever plugins add as sections (`gene.workspace.sections`,
 * the Atlas connections for one) - was visible nowhere. This builds the overview the
 * workspace editor shows: the declarations of the `.wsp` joined with what is
 * actually loaded right now.
 *
 * Pure: the caller hands in the declarations and the runtime state.
 */

import type { WorkspaceEntryStatus, WorkspaceSection, WorkspaceSectionAction } from 'gene-contracts'

export type EntryStatus = WorkspaceEntryStatus

export interface OverviewEntry {
  /** Stable key for lists */
  key: string
  /** What is shown */
  label: string
  /** Where it lives: a path, an atlas:// location or a URL */
  location: string
  status: EntryStatus
  /** A short addition: package name, number of constraints, error message */
  detail?: string
  /** The declaring object of the `.wsp`, for removing it again */
  source?: unknown
}

export interface WorkspaceOverview {
  models: OverviewEntry[]
  instances: OverviewEntry[]
  constraints: OverviewEntry[]
  resolvers: OverviewEntry[]
  /** The sections plugins contribute, in their order */
  sections: OverviewSection[]
}

/** A contributed section with its entries for this workspace */
export interface OverviewSection {
  id: string
  title: string
  icon: string
  emptyText: string
  entries: OverviewEntry[]
  /** What can be done with an entry; empty for a previewed workspace */
  actions(entry: OverviewEntry): WorkspaceSectionAction[]
}

export interface OverviewInput {
  /** Declarations of the `.wsp` (EObjects or plain objects) */
  modelSources: unknown[]
  instanceSources: unknown[]
  resolvers: unknown[]
  /** The workspace configuration, handed to the contributed sections */
  config?: unknown
  /** Sections plugins contribute (`gene.workspace.sections`) */
  sections?: readonly WorkspaceSection[]
  /** Whether this is the open workspace - otherwise it is only previewed */
  live?: boolean
  /**
   * Resolver kinds that can be shown. A resolver of any other kind belongs to
   * a plugin that is not loaded and is left out. Without this, all are shown.
   */
  resolverKinds?: ReadonlySet<string>
  /** A note on a model location no file stands behind, e.g. 'aus dem Atlas' */
  describeLocation?(location: string): string | undefined
  /** Source file of every loaded metamodel -> its package name */
  loadedModels: Map<string, string>
  /** Instance files open in a tab */
  openInstances: Set<string>
  /** Constraint files beside the workspace, and which of them loaded */
  constraintFiles: string[]
  loadedConstraints: Set<string>
  /** Whether a declared file can be found in the source */
  fileExists(location: string, kind: 'model' | 'instance'): boolean
}

/** A feature of a declaration - property or reflective, whichever it has. */
export function readFeature(obj: unknown, name: string): unknown {
  const o = obj as any
  if (!o) return undefined
  if (o[name] !== undefined) return o[name]
  const feature = o.eClass?.()?.getEStructuralFeature?.(name)
  return feature && typeof o.eGet === 'function' ? o.eGet(feature) : undefined
}

/** The XMI carries booleans as strings; anything not saying no is yes. */
function isEnabled(obj: unknown): boolean {
  const value = readFeature(obj, 'enabled')
  return !(value === false || value === 'false')
}

function text(obj: unknown, name: string): string {
  const value = readFeature(obj, name)
  return value === undefined || value === null ? '' : String(value)
}

function fileName(location: string): string {
  return location.split('/').pop() || location
}

function modelEntry(source: unknown, index: number, input: OverviewInput): OverviewEntry {
  const location = text(source, 'location')
  const entry: OverviewEntry = {
    key: `model:${index}:${location}`,
    label: text(source, 'name') || fileName(location),
    location,
    status: 'not-loaded',
    source,
  }
  const packageName = input.loadedModels.get(location)
  if (!isEnabled(source)) entry.status = 'disabled'
  else if (packageName !== undefined) {
    entry.status = 'loaded'
    entry.detail = packageName
  } else {
    const note = input.describeLocation?.(location)
    if (note) entry.detail = note
    else if (!input.fileExists(location, 'model')) entry.status = 'missing'
  }
  return entry
}

function instanceEntry(source: unknown, index: number, input: OverviewInput): OverviewEntry {
  const location = text(source, 'location') || text(source, 'path')
  const entry: OverviewEntry = {
    key: `instance:${index}:${location}`,
    label: fileName(location),
    location,
    status: 'not-loaded',
    source,
  }
  if (!isEnabled(source)) entry.status = 'disabled'
  else if (input.openInstances.has(location)) entry.status = 'loaded'
  else if (!input.fileExists(location, 'instance')) entry.status = 'missing'
  return entry
}

function resolverEntry(source: unknown, index: number): OverviewEntry {
  const kind = text(source, 'kind')
  const scopeName = text(source, 'scopeName')
  return {
    key: `resolver:${index}`,
    label: text(source, 'name') || kind || `Resolver ${index + 1}`,
    location: text(source, 'baseUrl'),
    status: isEnabled(source) ? 'loaded' : 'disabled',
    detail: [kind, scopeName].filter(Boolean).join(' · ') || undefined,
    source,
  }
}

function sectionOf(section: WorkspaceSection, input: OverviewInput): OverviewSection {
  let entries: OverviewEntry[] = []
  try {
    entries = section.entries(input.config, input.live ?? false)
  } catch (e) {
    console.warn(`[Workspace] Section ${section.id} failed:`, e)
  }
  return {
    id: section.id,
    title: section.title,
    icon: section.icon,
    emptyText: section.emptyText,
    entries,
    actions: (entry) => (input.live && section.actions ? section.actions(entry) : []),
  }
}

export function buildWorkspaceOverview(input: OverviewInput): WorkspaceOverview {
  return {
    models: input.modelSources.map((s, i) => modelEntry(s, i, input)),
    instances: input.instanceSources.map((s, i) => instanceEntry(s, i, input)),
    constraints: input.constraintFiles.map((path) => ({
      key: `constraints:${path}`,
      label: fileName(path),
      location: path,
      status: input.loadedConstraints.has(path) ? 'loaded' : 'not-loaded',
    })),
    resolvers: input.resolvers
      .map((s, i) => resolverEntry(s, i))
      .filter((e) => !input.resolverKinds || input.resolverKinds.has(text(e.source, 'kind') || 'LOCAL')),
    sections: [...(input.sections ?? [])]
      .sort((a, b) => (a.order ?? 100) - (b.order ?? 100))
      .map((section) => sectionOf(section, input)),
  }
}

/** The files of a source that could still be added - not declared yet. */
export function addableFiles<T extends { path: string; name: string }>(
  files: T[],
  extensions: string[],
  declared: OverviewEntry[],
): T[] {
  const taken = new Set(declared.map((e) => e.location))
  return files
    .filter((f) => extensions.some((ext) => f.name.toLowerCase().endsWith(ext)))
    .filter((f) => !taken.has(f.path))
    .sort((a, b) => a.path.localeCompare(b.path))
}
