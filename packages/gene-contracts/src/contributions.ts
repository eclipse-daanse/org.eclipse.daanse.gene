/**
 * Places where an optional plugin adds to the core.
 *
 * The core used to know the Model Atlas by name: the metamodel resolver asked
 * it, the workspace view had an Atlas section, the settings a fixed resolver
 * kind, the explorer a source type of its own - all of it shown whether the
 * Atlas plugin was loaded or not. Now the core keeps a registry at each of
 * these places and knows nothing of what is in it; a plugin that is loaded
 * contributes, one that is not leaves no trace.
 *
 * The registries are created by the module owning the place; this file only
 * names them and says what goes in.
 */
import { serviceId } from '@eclipse-daanse/tsm'

/** A list plugins add to and take from again. Reactive where the owner shows it. */
export interface ContributionRegistry<T> {
  /** What is registered right now, in order of registration */
  readonly items: { readonly value: readonly T[] }
  /** Adds an item, replacing one with the same key; returns how to take it back */
  register(item: T): () => void
  unregister(key: string): void
}

/* ── 1. Metamodel sources ───────────────────────────────────────── */

/** Where a missing metamodel can come from, besides the registry and the workspace */
export interface MetamodelSource {
  /** Short name; also the prefix of the model browser's source file (`<id>:<nsURI>`) */
  id: string
  /**
   * The Ecore texts of the wanted nsURIs this source can reach for the given
   * explorer entry. `searched` says where it looked - for messages.
   */
  fetch(nsURIs: string[], entry: unknown): Promise<{ found: Map<string, string>; searched: string[] }>
  /**
   * A package URI converter for loading the entry (an `@emfts/core`
   * URIConverter), or null when this source has nothing for it.
   */
  converterFor?(entry: unknown): Promise<{ converter: unknown; searched: string[] } | null>
  /** A note on a model location of this source, e.g. 'aus dem Atlas'; undefined when it is not one */
  describeLocation?(location: string): string | undefined
  /**
   * Everything this source brings along - loaded or not - for showing it,
   * e.g. the bundled CWM models; null when it has no fixed set or does not
   * apply now.
   */
  catalog?(): Promise<MetamodelCatalog | null>
}

/** What a metamodel source brings along */
export interface MetamodelCatalog {
  /** e.g. 'Mitgelieferte CWM-Metamodelle' */
  label: string
  /** The state it was taken from, e.g. a commit */
  version?: string
  models: Array<{ name: string; nsURI: string; subNsURIs?: string[]; file?: string }>
  /** The Ecore text of one of its models - for looking at it without loading it */
  read?(nsURI: string): Promise<string>
}

export const METAMODEL_SOURCES = serviceId<ContributionRegistry<MetamodelSource>>('gene.metamodel.sources')

/* ── 2. Workspace sections ──────────────────────────────────────── */

export type WorkspaceEntryStatus =
  | 'loaded'
  | 'not-loaded'
  | 'missing'
  | 'disabled'
  | 'connected'
  | 'connecting'
  | 'disconnected'
  | 'error'

export interface WorkspaceSectionEntry {
  key: string
  label: string
  location: string
  status: WorkspaceEntryStatus
  detail?: string
  /** The declaring object of the workspace file */
  source?: unknown
}

export interface WorkspaceSectionAction {
  id: string
  title: string
  /** PrimeIcons class */
  icon: string
  disabled?: boolean
  run(): void | Promise<void>
}

/** A section of the workspace view, below the core's own */
export interface WorkspaceSection {
  id: string
  title: string
  /** PrimeIcons class */
  icon: string
  /** Shown when there are no entries */
  emptyText: string
  /** Sort order among contributed sections (ascending, default 100) */
  order?: number
  /**
   * The entries for a workspace configuration (the EditorConfig EObject).
   * Called inside a computed - reactive state read here updates the view.
   * `live` is false for a workspace that is only previewed, not open.
   */
  entries(config: unknown, live: boolean): WorkspaceSectionEntry[]
  /** What can be done with an entry of the open workspace */
  actions?(entry: WorkspaceSectionEntry): WorkspaceSectionAction[]
}

export const WORKSPACE_SECTIONS = serviceId<ContributionRegistry<WorkspaceSection>>('gene.workspace.sections')

/* ── 3. Package resolver kinds ──────────────────────────────────── */

export interface ResolverKindField {
  /** Feature of the PackageResolver */
  name: string
  label: string
  placeholder?: string
  type?: 'text' | 'password'
  required?: boolean
  /** Value a new resolver starts with */
  initial?: string
}

/** A kind of package resolver the settings offer, beside the built-in local registry */
export interface ResolverKind {
  /** Value of `PackageResolver.kind`, e.g. 'MODEL_ATLAS' */
  kind: string
  label: string
  /** PrimeIcons class */
  icon: string
  /** Name of a new resolver when none is given */
  defaultName: string
  fields: ResolverKindField[]
  /** One line about a configured resolver, its features by name */
  describe?(values: Record<string, string>): string
}

export const RESOLVER_KINDS = serviceId<ContributionRegistry<ResolverKind>>('gene.resolver.kinds')

/* ── 4. File source providers ───────────────────────────────────── */

/** What the explorer knows of a file - kept loose, the explorer owns the type */
export interface FileSourceEntry {
  name: string
  path: string
  isDirectory: boolean
  sourceId: string
  extension?: string
  isWorkspace?: boolean
  handle?: any
  children?: FileSourceEntry[]
}

/** A kind of explorer source beside the built-in ones (local, IndexedDB, Git) */
export interface FileSourceProvider {
  /** Source type, e.g. 'model-atlas' */
  type: string
  /** PrimeIcons class of the source */
  icon: string
  scan(data: any, sourceId: string): Promise<FileSourceEntry[]>
  read(entry: FileSourceEntry): Promise<string>
  write?(entry: FileSourceEntry, content: string): Promise<void>
}

export const FILE_SOURCE_PROVIDERS = serviceId<ContributionRegistry<FileSourceProvider>>('gene.filesystem.providers')

/* ── 5. Templates for new instance files ────────────────────────── */

/**
 * A kind of new instance file the workspace view offers at its instances -
 * e.g. an empty CWM model. The plugin knowing the metamodel builds the
 * content; the core writes the file, enters it in the workspace and opens it.
 */
export interface InstanceTemplate {
  id: string
  /** Shown at the "+" of the instances, e.g. "Neues CWM-Modell" */
  label: string
  /** PrimeIcons class */
  icon: string
  /** The workspace kinds it is offered in; omitted: all */
  workspaceKinds?: ReadonlyArray<'cwm' | 'emf'>
  /** The view (EditorArt id) the new file opens in; omitted: its default view */
  openWith?: string
  /** The XMI text of a new file of this name; throws with a message for the user when it cannot */
  create(name: string, path: string): Promise<string> | string
}

export const INSTANCE_TEMPLATES = serviceId<ContributionRegistry<InstanceTemplate>>('gene.workspace.instanceTemplates')

/* ── 6. Workspace panels ────────────────────────────────────────── */

/**
 * A view of its own in the workspace tab, beside the sections - e.g. the CWM
 * overview of all the workspace's resources. The component gets
 * `WorkspacePanelProps`.
 */
export interface WorkspacePanel {
  id: string
  /** Sort order among panels (ascending, default 100) */
  order?: number
  /** The workspace kinds it is shown in; omitted: all */
  workspaceKinds?: ReadonlyArray<'cwm' | 'emf'>
  /** A Vue component */
  component: unknown
}

export interface WorkspacePanelProps {
  /** The name of the open workspace */
  workspaceName: string
  /** The path of its workspace file */
  workspacePath: string
}

export const WORKSPACE_PANELS = serviceId<ContributionRegistry<WorkspacePanel>>('gene.workspace.panels')

/* ── 7. Tags at the workspace's files ───────────────────────────── */

export interface WorkspaceFileTag {
  label: string
  /** PrimeIcons class */
  icon?: string
  /** Tooltip */
  title?: string
  /** What a click does - e.g. open the aspect, filtered to the file; absent: not clickable */
  open?(): void
}

/**
 * Tags a plugin puts at a file of the workspace view - e.g. the CWM aspects
 * occurring in a resource. Called while rendering: reactive state read here
 * updates the tags.
 */
export interface WorkspaceFileTagger {
  id: string
  /** The workspace kinds it applies to; omitted: all */
  workspaceKinds?: ReadonlyArray<'cwm' | 'emf'>
  /** The tags of a file: its location as declared, and its path in the source (null when not found) */
  tags(file: { location: string; path: string | null }): WorkspaceFileTag[]
}

export const WORKSPACE_FILE_TAGS = serviceId<ContributionRegistry<WorkspaceFileTagger>>('gene.workspace.fileTags')

/* ── 8. New resources of the open workspace ─────────────────────── */

/**
 * Creates a new file of the open workspace from one of its instance
 * templates: written beside the workspace file, entered in the workspace and
 * loaded - no view opens. For whoever wants to go on in it at once, e.g. the
 * CWM overview's question "in which resource?".
 */
export interface WorkspaceResourceCreator {
  /** The templates offered in the open workspace */
  templates(): ReadonlyArray<Pick<InstanceTemplate, 'id' | 'label' | 'icon'>>
  /** The new file's path in the source, or a message for the user why it was not created */
  create(templateId: string, name: string): Promise<{ path: string } | { error: string }>
}

export const WORKSPACE_NEW_RESOURCE = serviceId<WorkspaceResourceCreator>('gene.workspace.newResource')
