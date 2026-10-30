/**
 * Unified File System Composable
 *
 * Provides access to multiple file sources:
 * - Local filesystem (File System Access API)
 * - Git repositories
 * - IndexedDB storage
 */

import { ref, computed, reactive } from 'tsm:vue'
import type { FileEntry, FileFilter, FileTreeNode, FileSource, SourceType } from '../types'
import { getFileIcon, getSourceIcon, isWorkspaceFile } from '../types'

/**
 * Check if File System Access API is supported
 */
export function isFileSystemAccessSupported(): boolean {
  return 'showDirectoryPicker' in window
}

// ─── IndexedDB Handle Persistence ─────────────────────────────────
// FileSystemDirectoryHandle can be stored in IndexedDB and restored
// across browser sessions. On restore, requestPermission() is needed.

const IDB_NAME = 'gene-fs-handles'
const IDB_STORE = 'handles'
const IDB_VERSION = 1

function openHandleDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION)
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function persistHandle(key: string, handle: FileSystemDirectoryHandle, name: string): Promise<void> {
  const db = await openHandleDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite')
    tx.objectStore(IDB_STORE).put({ handle, name }, key)
    tx.oncomplete = () => { db.close(); resolve() }
    tx.onerror = () => { db.close(); reject(tx.error) }
  })
}

async function loadPersistedHandles(): Promise<Array<{ key: string; handle: FileSystemDirectoryHandle; name: string }>> {
  try {
    const db = await openHandleDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly')
      const store = tx.objectStore(IDB_STORE)
      const req = store.getAllKeys()
      req.onsuccess = () => {
        const keys = req.result as string[]
        const results: Array<{ key: string; handle: FileSystemDirectoryHandle; name: string }> = []
        let pending = keys.length
        if (pending === 0) { db.close(); resolve([]); return }
        for (const key of keys) {
          const getReq = store.get(key)
          getReq.onsuccess = () => {
            if (getReq.result?.handle) {
              results.push({ key: key as string, handle: getReq.result.handle, name: getReq.result.name || '' })
            }
            if (--pending === 0) { db.close(); resolve(results) }
          }
          getReq.onerror = () => { if (--pending === 0) { db.close(); resolve(results) } }
        }
      }
      req.onerror = () => { db.close(); reject(req.error) }
    })
  } catch { return [] }
}

export async function loadPersistedHandleNames(): Promise<Array<{ key: string; name: string }>> {
  const handles = await loadPersistedHandles()
  return handles.map(h => ({ key: h.key, name: h.name || h.handle.name || 'Unknown' }))
}

async function removePersistedHandle(key: string): Promise<void> {
  try {
    const db = await openHandleDB()
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).delete(key)
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = () => { db.close(); resolve() }
    })
  } catch { /* ignore */ }
}

/**
 * Composable for unified file system access
 */
export function useFileSystem() {
  // All registered sources
  const sources = ref<FileSource[]>([])

  // Files by source ID
  const filesBySource = reactive<Map<string, FileEntry[]>>(new Map())

  // Loading state per source
  const loadingBySource = reactive<Map<string, boolean>>(new Map())

  // Global state
  const loading = ref(false)
  const error = ref<string | null>(null)

  // Default filter (no extension restriction for unified explorer)
  const filter = ref<FileFilter>({
    extensions: undefined, // Show all files
    showHidden: false,
    showDirectories: true
  })

  // ----- Source Management -----

  /**
   * Add a local folder source
   */
  async function addLocalSource(name?: string): Promise<FileSource | null> {
    if (!isFileSystemAccessSupported()) {
      error.value = 'File System Access API is not supported in this browser'
      return null
    }

    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' })
      const dirName = name || handle.name

      // Check if same directory is already mounted
      const existing = sources.value.find(s => s.type === 'local' && s.name === dirName)
      if (existing) {
        // Update handle and refresh
        existing.data = { handle }
        existing.connected = true
        await refreshSource(existing.id)
        persistHandle(existing.id, handle, dirName).catch(() => {})
        return existing
      }

      const sourceId = `local-${Date.now()}`
      const source: FileSource = {
        id: sourceId,
        name: dirName,
        type: 'local',
        icon: getSourceIcon('local'),
        connected: true,
        data: { handle }
      }

      sources.value.push(source)
      await refreshSource(source.id)

      // Persist handle for restore on next session
      persistHandle(sourceId, handle, source.name).catch(() => {})

      return source
    } catch (e: any) {
      if (e.name === 'AbortError') {
        return null // User cancelled
      }
      error.value = `Failed to open directory: ${e.message}`
      return null
    }
  }

  /**
   * Add an IndexedDB source
   */
  function addIndexedDBSource(name: string, databaseName: string): FileSource {
    const source: FileSource = {
      id: `indexeddb-${Date.now()}`,
      name,
      type: 'indexeddb',
      icon: getSourceIcon('indexeddb'),
      connected: true,
      data: { databaseName }
    }

    sources.value.push(source)
    // IndexedDB sources start empty or need to be loaded from storage
    filesBySource.set(source.id, [])
    return source
  }

  /**
   * Add a Git repository source
   */
  function addGitSource(name: string, repoUrl: string, token?: string): FileSource {
    const source: FileSource = {
      id: `git-${Date.now()}`,
      name,
      type: 'git',
      icon: getSourceIcon('git'),
      connected: false, // Need to connect first
      data: { repoUrl, token }
    }

    sources.value.push(source)
    filesBySource.set(source.id, [])
    return source
  }

  /**
   * Add a Model Atlas source
   */
  /**
   * `auth` only describes **how** to authenticate (kind and user) — the secret
   * lives in the session store of `storage-model-atlas` and is carried
   * nowhere. The old `token` parameter stays for callers that still pass one;
   * it then counts as Bearer.
   */
  function addAtlasSource(
    name: string,
    baseUrl: string,
    scopeName: string,
    token?: string,
    auth?: { kind: 'none' | 'bearer' | 'basic'; user?: string }
  ): FileSource {
    const source: FileSource = {
      id: `atlas-${Date.now()}`,
      name,
      type: 'model-atlas',
      icon: getSourceIcon('model-atlas'),
      connected: false, // Need to connect first
      data: { baseUrl, scopeName, token, auth }
    }

    sources.value.push(source)
    filesBySource.set(source.id, [])
    // Auto-connect
    refreshSource(source.id)
    return source
  }

  /**
   * Remove a source
   */
  function removeSource(sourceId: string): boolean {
    const idx = sources.value.findIndex(s => s.id === sourceId)
    if (idx >= 0) {
      sources.value.splice(idx, 1)
      filesBySource.delete(sourceId)
      loadingBySource.delete(sourceId)
      removePersistedHandle(sourceId).catch(() => {})
      return true
    }
    return false
  }

  /**
   * Get a source by ID
   */
  function getSource(sourceId: string): FileSource | undefined {
    return sources.value.find(s => s.id === sourceId)
  }

  // ----- File Operations -----

  /**
   * Refresh files for a specific source
   */
  async function refreshSource(sourceId: string): Promise<void> {
    const source = getSource(sourceId)
    if (!source) return

    loadingBySource.set(sourceId, true)
    error.value = null

    try {
      let files: FileEntry[] = []

      switch (source.type) {
        case 'local':
          files = await scanLocalDirectory(source.data.handle, '', sourceId)
          break
        case 'indexeddb':
          files = await scanIndexedDB(source.data.databaseName, sourceId)
          break
        case 'git':
          files = await scanGitRepo(source.data, sourceId)
          break
        case 'model-atlas':
          files = await scanAtlasScope(source.data, sourceId)
          break
      }

      filesBySource.set(sourceId, files)
      source.connected = true
      source.error = undefined
    } catch (e: any) {
      source.connected = false
      source.error = e.message
      error.value = `Failed to load ${source.name}: ${e.message}`
    } finally {
      loadingBySource.set(sourceId, false)
    }
  }

  /**
   * Refresh all sources
   */
  async function refreshAll(): Promise<void> {
    loading.value = true
    await Promise.all(sources.value.map(s => refreshSource(s.id)))
    loading.value = false
  }

  /**
   * Scan local directory recursively
   */
  async function scanLocalDirectory(
    dirHandle: FileSystemDirectoryHandle,
    parentPath: string,
    sourceId: string
  ): Promise<FileEntry[]> {
    const entries: FileEntry[] = []

    for await (const [name, handle] of dirHandle.entries()) {
      // Skip hidden files unless enabled
      if (!filter.value.showHidden && name.startsWith('.')) {
        continue
      }

      const entryPath = parentPath ? `${parentPath}/${name}` : name
      const ext = name.includes('.') ? `.${name.split('.').pop()}` : ''

      if (handle.kind === 'directory') {
        if (filter.value.showDirectories) {
          const children = await scanLocalDirectory(
            handle as FileSystemDirectoryHandle,
            entryPath,
            sourceId
          )
          entries.push({
            name,
            path: entryPath,
            isDirectory: true,
            sourceId,
            handle,
            children
          })
        }
      } else {
        const entry: FileEntry = {
          name,
          path: entryPath,
          isDirectory: false,
          sourceId,
          handle,
          extension: ext
        }
        entry.isWorkspace = isWorkspaceFile(entry)
        entries.push(entry)
      }
    }

    // Sort: directories first, then alphabetically
    return entries.sort((a, b) => {
      if (a.isDirectory && !b.isDirectory) return -1
      if (!a.isDirectory && b.isDirectory) return 1
      return a.name.localeCompare(b.name)
    })
  }

  /**
   * Scan IndexedDB storage (placeholder - to be integrated with storage-indexeddb)
   */
  async function scanIndexedDB(databaseName: string, sourceId: string): Promise<FileEntry[]> {
    // TODO: Integrate with storage-indexeddb
    // For now, return empty array
    return []
  }

  /**
   * Scan Git repository (placeholder - to be integrated with storage-git)
   */
  async function scanGitRepo(data: any, sourceId: string): Promise<FileEntry[]> {
    // TODO: Integrate with storage-git
    // For now, return empty array
    return []
  }

  /**
   * Scan a Model Atlas scope and build file tree using EMFTs for XMI parsing
   */
  async function scanAtlasScope(data: any, sourceId: string): Promise<FileEntry[]> {
    const { baseUrl, scopeName, token, auth } = data

    // Import EMFTs-based client and parsers from storage-model-atlas
    const { ModelAtlasClient, parseScopeXmi, parseMetadataListXmi } = await import('storage-model-atlas')

    const client = new ModelAtlasClient({ baseUrl, token, auth })

    // Get scope using XMI and parse with EMFTs
    const scopeXmi = await client.getScope(scopeName)
    if (!scopeXmi) throw new Error(`Scope '${scopeName}' not found`)

    const scope = parseScopeXmi(scopeXmi)
    if (!scope) throw new Error(`Failed to parse scope '${scopeName}'`)

    // Get registries and stages from the parsed Scope EObject
    const registries = scope.registries || []

    // Ob eine Registry Schemas oder Objekte fuehrt, sagt der Server ueber
    // Registry.type ('SCHEMA'). Frueher wurde das am Namen geraten
    // (registryName === 'schema'), was nur bei Servern zutraf, die ihre
    // Schema-Registry genau so nennen — bei 'atlas-schema-registry' landeten
    // Ecore-Schemas als .xmi im Baum und die Modell-Aktionen fehlten.
    const istSchemaRegistry = (r: any): boolean => r?.type === 'SCHEMA'

    const registryNames: string[] = registries.map((r: any) => r.name)
    // Nur wenn der Scope keine Schema-Registry ausweist, den Kurzweg
    // '/schema' als eigenen Ordner anbieten — sonst waere er leer.
    if (!registries.some(istSchemaRegistry) && !registryNames.includes('schema')) {
      registryNames.unshift('schema')
    }

    const entries: FileEntry[] = []

    for (const registryName of registryNames) {
      const registryEntry: FileEntry = {
        name: registryName,
        path: registryName,
        isDirectory: true,
        sourceId,
        children: []
      }

      // Get stages from registry definition or use defaults
      const registry = registries.find((r: any) => r.name === registryName)
      const stages: string[] = registry?.stages?.map((s: any) => s.name) || ['draft', 'review', 'approved', 'release']
      // Zwei verschiedene Fragen, die frueher ein Flag beantworten musste:
      //   isSchema        -> ist der Inhalt ein Metamodell? (Endung, Aktionen)
      //   nutztKurzweg    -> ueber '/schema/...' abrufen oder ueber
      //                      '/registries/<name>/...'?
      // Der Kurzweg gilt nur fuer die synthetische 'schema'-Registry; eine
      // echte Registry wird immer ueber ihren Namen angesprochen, auch wenn
      // sie Schemas fuehrt.
      const isSchema = registry ? istSchemaRegistry(registry) : registryName === 'schema'
      const nutztKurzweg = !registry && registryName === 'schema'

      for (const stageName of stages) {
        const stageEntry: FileEntry = {
          name: stageName,
          path: `${registryName}/${stageName}`,
          isDirectory: true,
          sourceId,
          children: []
        }

        try {
          let metadataXmi: string
          if (nutztKurzweg) {
            metadataXmi = await client.listSchemas(scopeName, stageName)
          } else {
            metadataXmi = await client.listObjects(scopeName, registryName, stageName)
          }

          // Parse metadata list XMI with EMFTs
          const metadataList = parseMetadataListXmi(metadataXmi)

          for (const meta of metadataList) {
            const fileName = meta.objectName
              ? `${meta.objectName}${isSchema ? '.ecore' : '.xmi'}`
              : `${meta.objectId}${isSchema ? '.ecore' : '.xmi'}`
            const ext = isSchema ? '.ecore' : '.xmi'

            stageEntry.children!.push({
              name: fileName,
              path: `${registryName}/${stageName}/${fileName}`,
              isDirectory: false,
              sourceId,
              extension: ext,
              isWorkspace: ext === '.wsp' || ext === '.workspace',
              handle: {
                atlasBaseUrl: baseUrl, scopeName, token, auth,
                registryName, stage: stageName,
                objectId: meta.objectId, isSchema, nutztKurzweg,
                metadata: meta
              }
            })
          }
        } catch {
          // Stage not available - skip
        }

        registryEntry.children!.push(stageEntry)
      }

      entries.push(registryEntry)
    }

    return entries
  }

  /**
   * Read a text file
   */
  async function readTextFile(entry: FileEntry): Promise<string> {
    if (entry.isDirectory) {
      throw new Error('Cannot read directory as text')
    }

    const source = getSource(entry.sourceId)
    if (!source) throw new Error('Source not found')

    switch (source.type) {
      case 'local': {
        const fileHandle = entry.handle as FileSystemFileHandle
        const file = await fileHandle.getFile()
        return await file.text()
      }
      case 'indexeddb':
        // TODO: Implement
        throw new Error('IndexedDB read not implemented')
      case 'git':
        // TODO: Implement
        throw new Error('Git read not implemented')
      case 'model-atlas': {
        /*
         * Through the client, not through a fetch of our own: the client knows
         * the paths, the authentication and the second attempt after a 401.
         * The copy that used to live here built its URLs itself — and encoded
         * the nsUri differently from every other caller.
         */
        const h = entry.handle
        if (!h?.atlasBaseUrl) throw new Error('No Atlas handle for file')
        const { ModelAtlasClient } = await import('storage-model-atlas')
        const client = new ModelAtlasClient({
          baseUrl: h.atlasBaseUrl,
          token: h.token,
          auth: h.auth
        })

        // The '/schema' shortcut is for the synthetic registry only; a real
        // schema registry is addressed by its name (otherwise 400).
        const content = h.nutztKurzweg
          ? await client.getSchemaContent(h.scopeName, h.stage, h.objectId)
          : await client.getObjectContent(h.scopeName, h.registryName, h.stage, h.objectId)
        if (content === null) throw new Error(`Atlas read failed: ${entry.path}`)
        return content
      }
      default:
        throw new Error('Unknown source type')
    }
  }

  /**
   * Write to a text file
   */
  async function writeTextFile(entry: FileEntry, content: string): Promise<void> {
    if (entry.isDirectory) {
      throw new Error('Cannot write to directory')
    }

    const source = getSource(entry.sourceId)
    if (!source) throw new Error('Source not found')

    switch (source.type) {
      case 'local': {
        const fileHandle = entry.handle as FileSystemFileHandle
        const writable = await fileHandle.createWritable()
        await writable.write(content)
        await writable.close()
        break
      }
      case 'indexeddb':
        // TODO: Implement
        throw new Error('IndexedDB write not implemented')
      case 'git':
        // TODO: Implement
        throw new Error('Git write not implemented')
      case 'model-atlas': {
        // Through the client here as well — same paths, same authentication
        const h = entry.handle
        if (!h?.atlasBaseUrl) throw new Error('No Atlas handle for file')
        const { ModelAtlasClient } = await import('storage-model-atlas')
        const client = new ModelAtlasClient({
          baseUrl: h.atlasBaseUrl,
          token: h.token,
          auth: h.auth
        })

        // The '/schema' shortcut is for the synthetic registry only; a real
        // schema registry is addressed by its name (otherwise 400).
        if (h.nutztKurzweg) {
          await client.updateSchemaContent(h.scopeName, h.stage, h.objectId, content)
        } else {
          await client.updateObjectContent(h.scopeName, h.registryName, h.stage, h.objectId, content, {
            version: '1.0.0'
          })
        }
        break
      }
      default:
        throw new Error('Unknown source type')
    }
  }

  /**
   * Create a new folder
   */
  async function createFolder(sourceId: string, parentPath: string, folderName: string): Promise<void> {
    const source = getSource(sourceId)
    if (!source) throw new Error('Source not found')

    switch (source.type) {
      case 'local': {
        const rootHandle = source.data.handle as FileSystemDirectoryHandle
        // Navigate to parent directory
        const dirHandle = await getDirectoryHandle(rootHandle, parentPath)
        // Create the new folder
        await dirHandle.getDirectoryHandle(folderName, { create: true })
        // Refresh source to update tree
        await refreshSource(sourceId)
        break
      }
      case 'indexeddb':
        // TODO: Implement
        throw new Error('IndexedDB folder creation not implemented')
      case 'git':
        throw new Error('Cannot create folders in Git repositories (read-only)')
      default:
        throw new Error('Unknown source type')
    }
  }

  /**
   * Create a new file
   */
  async function createFile(sourceId: string, parentPath: string, fileName: string): Promise<void> {
    const source = getSource(sourceId)
    if (!source) throw new Error('Source not found')

    switch (source.type) {
      case 'local': {
        const rootHandle = source.data.handle as FileSystemDirectoryHandle
        // Navigate to parent directory
        const dirHandle = await getDirectoryHandle(rootHandle, parentPath)
        // Create the new file
        const fileHandle = await dirHandle.getFileHandle(fileName, { create: true })
        // Write empty content to ensure file exists
        const writable = await fileHandle.createWritable()
        await writable.write('')
        await writable.close()
        // Refresh source to update tree
        await refreshSource(sourceId)
        break
      }
      case 'indexeddb':
        // TODO: Implement
        throw new Error('IndexedDB file creation not implemented')
      case 'git':
        throw new Error('Cannot create files in Git repositories (read-only)')
      default:
        throw new Error('Unknown source type')
    }
  }

  /**
   * Delete a file - in local folders only; the other sources cannot write
   * either. The parent folder is found by the entry's path, with or without
   * the source's name in front.
   */
  async function deleteFile(entry: FileEntry): Promise<void> {
    if (entry.isDirectory) throw new Error('Cannot delete a directory here')

    const source = getSource(entry.sourceId)
    if (!source) throw new Error('Source not found')

    switch (source.type) {
      case 'local': {
        const rootHandle = source.data.handle as FileSystemDirectoryHandle
        const slash = entry.path.lastIndexOf('/')
        const parentPath = slash >= 0 ? entry.path.slice(0, slash) : ''
        let dirHandle: FileSystemDirectoryHandle
        try {
          dirHandle = await getDirectoryHandle(rootHandle, parentPath)
        } catch (e) {
          const prefix = `${source.name}/`
          if (!parentPath.startsWith(prefix) && parentPath !== source.name) throw e
          dirHandle = await getDirectoryHandle(rootHandle, parentPath === source.name ? '' : parentPath.slice(prefix.length))
        }
        await dirHandle.removeEntry(entry.name)
        await refreshSource(entry.sourceId)
        break
      }
      default:
        throw new Error(`Deleting files is not supported for ${source.type} sources`)
    }
  }

  /**
   * Write a file with its content in one step - creating it or replacing it.
   *
   * For content that comes from elsewhere (a download from the Atlas): the
   * caller picks folder and name, this writes, refreshes the tree and hands
   * back the entry, so the file can be opened like any other.
   */
  async function writeNewTextFile(
    sourceId: string,
    parentPath: string,
    fileName: string,
    content: string
  ): Promise<FileEntry | undefined> {
    const source = getSource(sourceId)
    if (!source) throw new Error('Source not found')
    if (source.type !== 'local') throw new Error(`Cannot write files to a ${source.type} source`)

    const rootHandle = source.data.handle as FileSystemDirectoryHandle
    const dirHandle = await getDirectoryHandle(rootHandle, parentPath)
    const fileHandle = await dirHandle.getFileHandle(fileName, { create: true })
    const writable = await fileHandle.createWritable()
    await writable.write(content)
    await writable.close()
    await refreshSource(sourceId)
    return getFileByPath(sourceId, parentPath ? `${parentPath}/${fileName}` : fileName)
  }

  /**
   * Navigate to a directory handle by path
   */
  async function getDirectoryHandle(
    rootHandle: FileSystemDirectoryHandle,
    path: string
  ): Promise<FileSystemDirectoryHandle> {
    if (!path) return rootHandle

    const parts = path.split('/').filter(p => p.length > 0)
    let currentHandle = rootHandle

    for (const part of parts) {
      currentHandle = await currentHandle.getDirectoryHandle(part)
    }

    return currentHandle
  }

  /**
   * Create a new workspace file with XMI content
   */
  async function createWorkspace(
    sourceId: string,
    parentPath: string,
    fileName: string,
    workspaceName: string
  ): Promise<void> {
    const source = getSource(sourceId)
    if (!source) throw new Error('Source not found')

    // Generate XMI content for empty workspace
    const xmiContent = generateWorkspaceXMI(workspaceName)

    switch (source.type) {
      case 'local': {
        const rootHandle = source.data.handle as FileSystemDirectoryHandle
        const dirHandle = await getDirectoryHandle(rootHandle, parentPath)
        const fileHandle = await dirHandle.getFileHandle(fileName, { create: true })
        const writable = await fileHandle.createWritable()
        await writable.write(xmiContent)
        await writable.close()
        await refreshSource(sourceId)
        break
      }
      case 'indexeddb':
        throw new Error('IndexedDB workspace creation not implemented')
      case 'git':
        throw new Error('Cannot create workspaces in Git repositories (read-only)')
      default:
        throw new Error('Unknown source type')
    }
  }

  /**
   * Generate XMI content for a new workspace (EditorConfig format)
   */
  function generateWorkspaceXMI(name: string): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<fennecui:EditorConfig
    xmlns:xmi="http://www.omg.org/XMI"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xmlns:fennecui="https://eclipse.org/fennec/ts/generic/ui"
    xmi:version="2.0"
    name="${escapeXml(name)}"
    enabled="true">
</fennecui:EditorConfig>
`
  }

  /**
   * Escape XML special characters
   */
  function escapeXml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
  }

  // ----- Tree Nodes -----

  /**
   * Convert all sources and files to PrimeVue tree nodes
   */
  const treeNodes = computed<FileTreeNode[]>(() => {
    return sources.value.map(source => {
      const files = filesBySource.get(source.id) ?? []
      const isLoading = loadingBySource.get(source.id) ?? false

      return {
        key: `source:${source.id}`,
        label: source.name,
        icon: source.icon,
        data: source,
        type: 'source' as const,
        leaf: false,
        loading: isLoading,
        children: files.map(entry => convertToTreeNode(entry))
      }
    })
  })

  function convertToTreeNode(entry: FileEntry): FileTreeNode {
    const nodeType = entry.isDirectory
      ? 'directory'
      : entry.isWorkspace
        ? 'workspace'
        : 'file'

    return {
      key: `${entry.sourceId}:${entry.path}`,
      label: entry.name,
      icon: getFileIcon(entry),
      data: entry,
      type: nodeType,
      children: entry.children?.map(convertToTreeNode),
      leaf: !entry.isDirectory
    }
  }

  /**
   * Get file by path within a source
   */
  function getFileByPath(sourceId: string, path: string): FileEntry | undefined {
    const files = filesBySource.get(sourceId)
    if (!files) return undefined

    function findInEntries(entries: FileEntry[], targetPath: string): FileEntry | undefined {
      for (const entry of entries) {
        if (entry.path === targetPath) return entry
        if (entry.children) {
          const found = findInEntries(entry.children, targetPath)
          if (found) return found
        }
      }
      return undefined
    }

    return findInEntries(files, path)
  }

  // Selected file (shared across FileExplorer and WorkspacePreview)
  const selectedFile = ref<FileEntry | null>(null)

  // ----- Legacy compatibility -----
  // These maintain compatibility with existing code

  const rootHandle = computed(() => {
    const localSource = sources.value.find(s => s.type === 'local')
    return localSource?.data?.handle ?? null
  })

  const rootPath = computed(() => {
    const localSource = sources.value.find(s => s.type === 'local')
    return localSource?.name ?? ''
  })

  const files = computed(() => {
    const allFiles: FileEntry[] = []
    for (const [, entries] of filesBySource) {
      allFiles.push(...entries)
    }
    return allFiles
  })

  /**
   * Restore previously opened local directories from IndexedDB.
   * Requests permission for each stored handle — if denied, the source is skipped.
   *
   * With `only`, restoration is limited to the matching handle (by source id or
   * folder name). Opening one recent workspace must not mount every folder that
   * was ever opened.
   */
  async function restoreLocalSources(only?: { id?: string; name?: string }): Promise<number> {
    if (!isFileSystemAccessSupported()) return 0

    const persisted = await loadPersistedHandles()
    let restored = 0

    // Deduplicate: keep only the latest entry per handle name
    const seen = new Map<string, typeof persisted[0]>()
    for (const entry of persisted) {
      const existing = seen.get(entry.name)
      if (existing) {
        // Remove older duplicate from IndexedDB
        removePersistedHandle(existing.key).catch(() => {})
      }
      seen.set(entry.name, entry)
    }
    const deduped = Array.from(seen.values())

    for (const { key, handle, name } of deduped) {
      try {
        if (only && key !== only.id && name !== only.name) continue

        // Skip if already loaded
        if (sources.value.some(s => s.id === key || s.name === name)) continue

        // Request permission (may show a browser prompt)
        const perm = await (handle as any).requestPermission({ mode: 'readwrite' })
        if (perm !== 'granted') {
          console.warn(`[FileSystem] Permission denied for "${name}", removing persisted handle`)
          removePersistedHandle(key).catch(() => {})
          continue
        }

        const source: FileSource = {
          id: key,
          name: name || handle.name,
          type: 'local',
          icon: getSourceIcon('local'),
          connected: true,
          data: { handle }
        }

        sources.value.push(source)
        await refreshSource(source.id)
        restored++
        console.log(`[FileSystem] Restored local source: ${source.name}`)
      } catch (e) {
        console.warn(`[FileSystem] Failed to restore "${name}":`, e)
        removePersistedHandle(key).catch(() => {})
      }
    }

    return restored
  }

  async function openDirectory(): Promise<boolean> {
    const source = await addLocalSource()
    return source !== null
  }

  async function refresh(): Promise<void> {
    await refreshAll()
  }

  return {
    // Source management
    sources,
    addLocalSource,
    addIndexedDBSource,
    addGitSource,
    addAtlasSource,
    removeSource,
    getSource,

    // File operations
    refreshSource,
    refreshAll,
    readTextFile,
    writeTextFile,
    createFolder,
    createFile,
    deleteFile,
    writeNewTextFile,
    createWorkspace,
    getFileByPath,

    // State
    filesBySource,
    loadingBySource,
    loading,
    error,
    filter,
    treeNodes,

    // Selected file
    selectedFile,

    // Restore persisted local directories
    restoreLocalSources,

    // Legacy compatibility
    rootHandle,
    rootPath,
    files,
    openDirectory,
    refresh,

    // Utils
    isSupported: isFileSystemAccessSupported
  }
}

/**
 * Shared singleton instance
 */
let sharedInstance: ReturnType<typeof useFileSystem> | null = null

export function useSharedFileSystem() {
  if (!sharedInstance) {
    sharedInstance = useFileSystem()
  }
  return sharedInstance
}

/**
 * Get the shared file system instance
 * Returns null if not initialized
 */
export function getGlobalFileSystem(): ReturnType<typeof useFileSystem> | null {
  return sharedInstance
}
