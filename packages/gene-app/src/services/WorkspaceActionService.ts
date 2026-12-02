/**
 * WorkspaceActionService
 *
 * Global singleton service for App-level workspace actions.
 * Components use useWorkspaceActions() instead of emitting events up to App.vue.
 * Same singleton pattern as EventBus (gene.eventbus TSM service).
 */

import type { ComputedRef } from 'tsm:vue'

/** Minimal FileEntry shape (avoids hard dependency on ui-file-explorer) */
export interface FileEntryLike {
  name: string
  path: string
  sourceId?: string
  handle?: any
  [key: string]: any
}

export interface ReferenceSearchOptions {
  feature: any
  resource: any
  callback: (obj: any) => void
}

export interface WorkspaceActionService {
  // --- Model / Instance Loading ---
  loadModel(entry: FileEntryLike, content: string): Promise<void>
  /**
   * Adds several models in one go: all are loaded before any is registered, so
   * references between them resolve, and the workspace is saved once.
   * `unreadable` names files the caller could not read - they are reported too.
   */
  loadModels?(items: { entry: FileEntryLike; content: string }[], unreadable?: string[]): Promise<void>
  /** Without a mode the file opens in a tab of its own ('STANDALONE'); 'MERGE' adds it to the tab in front */
  loadInstances(entry: FileEntryLike, content: string, mode?: 'STANDALONE' | 'MERGE' | 'REPLACE'): Promise<void>

  // --- File Type Handlers ---
  openWorkspace(entry: FileEntryLike, content: string): Promise<void>
  openMetamodelInEditor(entry: FileEntryLike, content: string): Promise<void>
  loadCoclFile(entry: FileEntryLike, content: string): Promise<void>
  loadTransformation(entry: FileEntryLike, content: string): Promise<void>
  loadDmnFile(entry: FileEntryLike, content: string): Promise<void>
  /** Opens the file's text in the XML editor */
  openXmlFile(entry: FileEntryLike, content: string): Promise<void>
  /** Opens a PDF file in the PDF viewer */
  openPdfFile(entry: FileEntryLike): Promise<void>
  /** Opens a Markdown file, rendered, in the Markdown viewer */
  openMdFile(entry: FileEntryLike, content: string): Promise<void>
  /** Opens a CWM model in the CWM editor (documentation view) */
  openCwmEditor(entry: FileEntryLike, content: string): Promise<void>
  /** The CWM modeling editor: drawing area and properties */
  openCwmModelingEditor?(entry: FileEntryLike, content: string): Promise<void>
  /** The CWM model editor: model tree with guide, properties, text or diagram below */
  openCwmModelEditor?(entry: FileEntryLike, content: string): Promise<void>
  /** The CWM map: the modeling path's stations and what is missing */
  openCwmMapEditor?(entry: FileEntryLike, content: string): Promise<void>
  /** An aspect view of a CWM model (responsible parties, taxonomy …): its elements above, overview below */
  openCwmAspectEditor?(aspect: string, entry: FileEntryLike, content: string): Promise<void>
  publishToAtlas(entry: FileEntryLike, content: string): void

  /**
   * Merkt, mit welcher Ansicht eine Datei geoeffnet wird.
   *
   * Am Metamodell (nsURI), wenn eines erkennbar ist — die Wahl gilt dann fuer
   * alle Dateien dieses Modells. Sonst am Pfad dieser einen Datei. Landet in
   * der .wsp und ueberlebt damit die Sitzung.
   */
  merkeEditorWahl?(zuordnung: { pattern?: string; nsURI?: string; editorId: string }): void

  // --- Navigation ---
  selectObject(obj: any): void
  selectFile(file: any): void
  showProblemsPanel(): void
  openSearchDialog(options?: ReferenceSearchOptions): void
  createInstance(classInfo: any): void
  /** The templates for new instance files that apply to the open workspace (`gene.workspace.instanceTemplates`) */
  instanceTemplates?(): ReadonlyArray<{ id: string; label: string; icon: string }>
  /**
   * A new instance file from a template, entered in the workspace and opened.
   * `folder` defaults to the folder of the workspace file; `sourceId`, when
   * given, must be the workspace's. Resolves with a message when it could not
   * be created, else with null.
   */
  createInstanceFromTemplate?(templateId: string, name: string, folder?: string, sourceId?: string): Promise<string | null>

  // --- Workspace State (readonly) ---
  readonly isWorkspaceOpen: ComputedRef<boolean>
}

// Module-level singleton
let _instance: WorkspaceActionService | null = null

/**
 * Register the workspace action service singleton.
 * Called once from App.vue during setup.
 * Also registers as TSM service 'gene.workspace.actions'.
 */
export function registerWorkspaceActions(service: WorkspaceActionService, tsm?: any): void {
  _instance = service
  if (tsm) {
    tsm.registerService('gene.workspace.actions', service)
  }
}

/**
 * Get the shared WorkspaceActionService instance.
 * Components call this instead of using props/emits for App-level actions.
 */
export function useWorkspaceActions(): WorkspaceActionService {
  if (_instance) return _instance
  throw new Error('[WorkspaceActionService] Not available — must be registered by App.vue first')
}

/**
 * The service if it is there, null while it is not.
 *
 * For callers that exist before App.vue has run: a file view declares itself at
 * module start and is asked to open something much later, so it has no reason
 * to fail now over something that is only needed then.
 */
export function getWorkspaceActions(): WorkspaceActionService | null {
  return _instance
}
