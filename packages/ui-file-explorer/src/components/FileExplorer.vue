<script setup lang="ts">
/**
 * FileExplorer Component
 *
 * Unified file explorer supporting multiple sources:
 * - Local filesystem (File System Access API)
 * - Git repositories
 * - IndexedDB storage
 *
 * Workspace files (.wsp, .xmi) are highlighted and can be opened.
 */

import { ref, computed, inject, nextTick, onMounted, onUnmounted, watch } from 'tsm:vue'
import { Tree } from 'tsm:primevue'
import { Button } from 'tsm:primevue'
import { Menu } from 'tsm:primevue'
import { TieredMenu } from 'tsm:primevue'
import { Dialog } from 'tsm:primevue'
import { InputText } from 'tsm:primevue'
import { Message } from 'tsm:primevue'
import { useSharedFileSystem } from '../composables/useFileSystem'
import { fileActionRegistry } from '../fileActions'
import type { FileAction } from '../fileActions'
import { addRecentWorkspace } from '../composables/useRecentWorkspaces'
import { ecoreFilesBelow, rangeKeys, selectedEcoreFiles, visibleKeys } from '../selection'
import type { FileEntry, FileTreeNode, FileSource } from '../types'
import { isWorkspaceFile, WORKSPACE_KINDS, workspaceBaseName, workspaceFileName, workspaceKindOf } from '../types'
import type { WorkspaceKind } from '../types'
import { withInstanceIcon, workspaceOpen as startViewWorkspaceOpen, workspacesOnly } from '../startView'
import { FILE_MARKERS, type FileMarker, type FileMarkerProvider } from 'gene-contracts'

const fileSystem = useSharedFileSystem()

const props = defineProps<{
  /** Is a workspace open? Without one the explorer is the start view. Not given: everything is shown. */
  workspaceOpen?: boolean
  /** The kind of the open workspace - in a CWM workspace the instance files show as CWM models */
  workspaceKind?: 'cwm' | 'emf' | null
}>()

// The header's "add storage location" belongs to the start view only
watch(() => props.workspaceOpen, (open: boolean | undefined) => { startViewWorkspaceOpen.value = !!open }, { immediate: true })

/*
 * Without a workspace only the workspace files are offered, in their storage
 * locations - that is what can be opened from here.
 */
const shownNodes = computed(() => {
  if (props.workspaceOpen === false) return workspacesOnly(fileSystem.treeNodes.value)
  if (props.workspaceKind === 'cwm') return withInstanceIcon(fileSystem.treeNodes.value, cwmInstanceIcon())
  return fileSystem.treeNodes.value
})

/** The CWM icon of a model, when the CWM icons are loaded; else the CWM editor's */
function cwmInstanceIcon(): string {
  return tsm?.getService?.('gene.icons.registry')?.resolveIconClass?.('cwm-icons', 'objectmodel/core/Model') || 'pi pi-map'
}

// TSM for service access
const tsm = inject<any>('tsm')

/*
 * How a model file stands to the ResourceSet - provided by the instance tree
 * (FILE_MARKERS), so the explorer does not depend on it. Without the service
 * no file is marked.
 */
function fileMarker(node: FileTreeNode): FileMarker | null {
  if (node.type !== 'file') return null
  const provider = tsm?.getService?.(FILE_MARKERS) as FileMarkerProvider | undefined
  return provider?.markerFor((node.data as FileEntry).path) ?? null
}

// WorkspaceActionService for direct App-level actions (replaces props/emits)
function getActions() {
  return tsm?.getService('gene.workspace.actions')
}

// Tree state
const selectedKey = ref<Record<string, boolean>>({})
const expandedKeys = ref<Record<string, boolean>>({})

/*
 * Several rows can be selected: Ctrl/Cmd-click adds one, Shift-click the rows
 * up to the last one clicked. The tree does not hand the click to its
 * node-select event, so the modifiers are taken from the click on its way down.
 */
const clickModifiers = { add: false, range: false }
let selectionAnchor: string | null = null

function rememberModifiers(event: MouseEvent | KeyboardEvent) {
  clickModifiers.add = event.ctrlKey || event.metaKey
  clickModifiers.range = event.shiftKey
}

/*
 * Follow the file in front. Whoever sets the shared `selectedFile` from
 * outside - a tab that came forward - gets that file selected and revealed
 * here too: its node selected, its folders and its source expanded.
 */
watch(() => fileSystem.selectedFile.value, (entry: any) => {
  if (!entry?.path || !entry.sourceId) return
  const key = `${entry.sourceId}:${entry.path}`
  if (selectedKey.value[key]) return
  selectedKey.value = { [key]: true }
  expandedKeys.value[`source:${entry.sourceId}`] = true
  const parts = String(entry.path).split('/')
  for (let i = 1; i < parts.length; i++) {
    expandedKeys.value[`${entry.sourceId}:${parts.slice(0, i).join('/')}`] = true
  }
})

// Add source menu
const addMenu = ref<InstanceType<typeof Menu> | null>(null)
const addMenuItems = [
  {
    label: 'Local Folder',
    icon: 'pi pi-folder',
    command: () => handleAddLocalSource()
  },
  {
    label: 'IndexedDB Storage',
    icon: 'pi pi-database',
    command: () => showAddIndexedDBDialog.value = true
  },
  {
    label: 'Git Repository',
    icon: 'pi pi-github',
    command: () => showAddGitDialog.value = true
  }
]

/*
 * Publishing to the Atlas needs the Atlas browser plugin: it brings the upload
 * service and the dialog. Without it the entry is not offered at all - a
 * disabled "Publish" for a plugin that is not installed explains nothing.
 */
function atlasUploadAvailable(): boolean {
  return !!tsm?.getService?.('gene.atlas.upload') && !!tsm?.getService?.('gene.atlas.openUpload')
}

/** Server actions on constraints go through the Atlas browser's connection */
function atlasBrowserAvailable(): boolean {
  return !!tsm?.getService?.('gene.atlas.browser')
}

// Dialog state
const showAddIndexedDBDialog = ref(false)
const showAddGitDialog = ref(false)
const newSourceName = ref('')
const newDbName = ref('')
const newGitUrl = ref('')
const newGitToken = ref('')

// Context menu for sources
// Tiered: "Öffnen mit" and the further views fold out to the side instead of filling the menu
const contextMenu = ref<any>(null)
const contextMenuSource = ref<FileSource | null>(null)
const contextMenuNode = ref<FileTreeNode | null>(null)

// Check if file is an .ecore file
function isEcoreFile(entry: FileEntry): boolean {
  return entry.extension?.toLowerCase() === '.ecore'
}

// Check if file is an .xmi file (instance data, not .wsp workspace)
function isXmiFile(entry: FileEntry): boolean {
  const ext = entry.extension?.toLowerCase()
  // .xmi files are instance data, .wsp files are workspaces
  return ext === '.xmi'
}

// Check if file is a .wsp workspace file
function isWspFile(entry: FileEntry): boolean {
  const ext = entry.extension?.toLowerCase()
  return ext === '.wsp' || ext === '.cws' || ext === '.workspace'
}

// Check if file is a .c-ocl file (Custom OCL constraints)
function isCoclFile(entry: FileEntry): boolean {
  return entry.extension?.toLowerCase() === '.c-ocl'
}

// Check if file is a .datagen file (Data Generator config)
function isDatagenFile(entry: FileEntry): boolean {
  return entry.extension?.toLowerCase() === '.datagen'
}

// Context menu items - dynamic based on clicked node type
/** Die Ansichten, die diese Datei oeffnen koennen — aus der Registry. */
function kandidatenFuer(datei: FileEntry): any[] {
  const ctxSvc = tsm?.getService?.('gene.editor.context')
  if (!ctxSvc?.kandidatenFuer) return []
  // Ohne Inhalt entscheidet die Endung; mit Inhalt zaehlt das Metamodell
  return ctxSvc.kandidatenFuer(datei.path, inhaltDerAuswahl.value ?? undefined) ?? []
}

/**
 * Oeffnet die Datei mit der gewaehlten Ansicht und merkt sich die Wahl.
 *
 * Gemerkt wird am Metamodell, nicht am Pfad: Wer ein eorm-Mapping lieber als
 * Instanzbaum sieht, meint damit alle Mappings dieses Modells, nicht nur diese
 * eine Datei. Ohne erkennbares Metamodell bleibt es bei dieser Datei.
 */
async function oeffneMit(art: any, datei: FileEntry): Promise<void> {
  const inhalt = inhaltDerAuswahl.value ?? (await fileSystem.readTextFile(datei))
  if (inhalt == null) return

  const ctxSvc = tsm?.getService?.('gene.editor.context')
  const nsURI = ctxSvc?.wurzelNsUri?.(inhalt) ?? null
  getActions()?.merkeEditorWahl?.({
    nsURI: nsURI ?? undefined,
    pattern: nsURI ? undefined : datei.path,
    editorId: art.id
  })

  await art.open?.(datei, inhalt)
}

const contextMenuItems = computed(() => {
  const items: any[] = []

  /*
   * A file's menu: the editors that can open it come from the registry, so an
   * editor whose plugin is not installed is simply not listed. What follows
   * are workspace actions - loading a file into the open workspace - and
   * server actions, each only when the service behind it is there.
   */
  if (contextMenuNode.value?.type === 'file' || contextMenuNode.value?.type === 'workspace') {
    const entry = contextMenuNode.value.data as FileEntry
    const workspaceOpen = !!getActions()?.isWorkspaceOpen?.value

    // With a workspace open, another one opens only after closing it
    if (isWorkspaceFile(entry) && !workspaceOpen) {
      items.push({
        label: 'Workspace öffnen',
        icon: 'pi pi-box',
        command: () => openWorkspaceFile(entry)
      })
    }

    /*
     * The views of the open workspace's kind (in a CWM workspace the CWM views)
     * lead: the first one as its own entry, the others in a submenu. The
     * general views stay under "Öffnen mit".
     */
    const ansichten = kandidatenFuer(entry)
    const eigene = ansichten.filter((art: any) => !!art.workspaceKind)
    const allgemeine = ansichten.filter((art: any) => !art.workspaceKind)
    const asItem = (art: any) => ({ label: art.name, icon: art.icon || 'pi pi-file', command: () => oeffneMit(art, entry) })
    if (eigene.length > 0) {
      items.push(asItem(eigene[0]))
      if (eigene.length > 1) {
        items.push({
          label: `Weitere ${String(eigene[0].workspaceKind).toUpperCase()}-Ansichten`,
          icon: 'pi pi-clone',
          items: eigene.slice(1).map(asItem)
        })
      }
    }
    if (allgemeine.length > 0) {
      items.push({
        label: 'Öffnen mit',
        icon: 'pi pi-external-link',
        items: allgemeine.map(asItem)
      })
    }
    if (ansichten.length > 0) items.push({ separator: true })

    if (isEcoreFile(entry)) {
      const models = modelsForMenu()
      items.push({
        label: models.length > 1 ? `Add ${models.length} Models to Workspace` : 'Add Model to Workspace',
        icon: 'pi pi-plus-circle',
        disabled: !workspaceOpen,
        command: () => addModelsToWorkspace(models)
      })
    }
    if (isXmiFile(entry) && !isWspFile(entry)) {
      items.push({
        label: 'Add Instances to Workspace',
        icon: 'pi pi-database',
        disabled: !workspaceOpen,
        command: () => handleAddInstancesToWorkspace()
      })
    }
    if (isCoclFile(entry)) {
      items.push({
        label: 'Add C-OCL Constraints to Workspace',
        icon: 'pi pi-check-square',
        disabled: !workspaceOpen,
        command: () => handleAddCoclToWorkspace()
      })
    }
    // A file left in the ResourceSet without a tab can be taken out
    if (fileMarker(contextMenuNode.value)?.state === 'orphan') {
      items.push({
        label: 'Aus ResourceSet entfernen',
        icon: 'pi pi-eject',
        command: () => (tsm?.getService?.(FILE_MARKERS) as FileMarkerProvider | undefined)?.removeFromResourceSet(entry.path)
      })
    }
    if (items.length > 0 && !items[items.length - 1].separator) items.push({ separator: true })

    // Models and instances go to the Atlas - as schema or as object
    if ((isEcoreFile(entry) || (isXmiFile(entry) && !isWspFile(entry))) && atlasUploadAvailable()) {
      items.push({
        label: 'Publish to Atlas...',
        icon: 'pi pi-cloud-upload',
        command: () => handlePublishToAtlas()
      })
      items.push({ separator: true })
    }
    if (isCoclFile(entry) && atlasBrowserAvailable()) {
      items.push({
        label: 'Send to Server',
        icon: 'pi pi-cloud-upload',
        command: () => handleCoclSendToServer()
      })
      items.push({ separator: true })
    }
    if (isDatagenFile(entry)) {
      items.push({
        label: 'Send to Server',
        icon: 'pi pi-cloud-upload',
        command: () => handleDatagenSendToServer()
      })
      items.push({
        label: 'Generate on Server',
        icon: 'pi pi-cloud',
        command: () => handleDatagenGenerateOnServer()
      })
      items.push({ separator: true })
    }

    // Actions plugins contribute (see fileActions.ts)
    const actions = fileActionRegistry.matching(entry)
    for (const action of actions) {
      items.push({
        label: action.label,
        icon: action.icon || 'pi pi-external-link',
        command: () => runFileAction(action, entry)
      })
    }
    if (actions.length > 0) items.push({ separator: true })
    if (items.length > 0 && items[items.length - 1].separator) items.pop()
  }

  // For directories and sources, show create options
  if (contextMenuNode.value?.type === 'source' || contextMenuNode.value?.type === 'directory') {
    const models = ecoreFilesBelow(contextMenuNode.value)
    if (models.length > 0) {
      items.push(
        {
          label: `Add all Models in Folder (${models.length})`,
          icon: 'pi pi-plus-circle',
          disabled: !getActions()?.isWorkspaceOpen?.value,
          command: () => addModelsToWorkspace(models)
        },
        { separator: true }
      )
    }
    // New instance files the open workspace offers - e.g. "Neues CWM-Modell" in a CWM workspace
    const templates = getActions()?.instanceTemplates?.() ?? []
    for (const template of templates) {
      items.push({
        label: `${template.label} …`,
        icon: template.icon,
        command: () => startTemplate(template)
      })
    }
    if (templates.length > 0) items.push({ separator: true })
    items.push(
      {
        label: 'New Workspace',
        icon: 'pi pi-box',
        command: () => showNewWorkspaceDialog.value = true
      },
      {
        label: 'New Folder',
        icon: 'pi pi-folder-plus',
        command: () => showNewFolderDialog.value = true
      },
      {
        label: 'New File',
        icon: 'pi pi-file-plus',
        command: () => showNewFileDialog.value = true
      },
      {
        label: 'New Constraint File (.c-ocl)',
        icon: 'pi pi-check-square',
        command: () => showNewCoclDialog.value = true
      }
    )
  }

  // Only add Refresh and Remove for source nodes
  if (contextMenuNode.value?.type === 'source') {
    items.push(
      { separator: true },
      {
        label: 'Refresh',
        icon: 'pi pi-refresh',
        command: () => {
          if (contextMenuSource.value) {
            fileSystem.refreshSource(contextMenuSource.value.id)
          }
        }
      },
      {
        label: 'Remove',
        icon: 'pi pi-trash',
        command: () => {
          if (contextMenuSource.value) {
            fileSystem.removeSource(contextMenuSource.value.id)
          }
        }
      }
    )
  }

  return items
})

// New folder/file/workspace dialog state
const showNewFolderDialog = ref(false)
const showNewFileDialog = ref(false)

/* A new instance file from a template of the open workspace, in the folder of the menu */
const templateDialog = ref<{ id: string; label: string; icon: string; folder: string; sourceId: string } | null>(null)
const templateName = ref('')
const templateError = ref<string | null>(null)
const templateBusy = ref(false)

function startTemplate(template: { id: string; label: string; icon: string }) {
  const node = contextMenuNode.value
  const folder = node?.type === 'directory' ? (node.data as FileEntry).path : ''
  templateDialog.value = { ...template, folder, sourceId: contextMenuSource.value?.id ?? '' }
  templateName.value = ''
  templateError.value = null
}

async function createFromTemplate() {
  const dialog = templateDialog.value
  const name = templateName.value.trim()
  if (!dialog || !name || templateBusy.value) return
  templateBusy.value = true
  try {
    const problem = await getActions()?.createInstanceFromTemplate?.(dialog.id, name, dialog.folder, dialog.sourceId)
    if (problem) templateError.value = problem
    else templateDialog.value = null
  } finally {
    templateBusy.value = false
  }
}
const showNewWorkspaceDialog = ref(false)
const showNewCoclDialog = ref(false)
const newItemName = ref('')
/** The kind of the workspace being created - it cannot be changed later */
const newWorkspaceKind = ref<WorkspaceKind>('cwm')
const newCoclName = ref('')

// Has any sources?
const hasSources = computed(() => fileSystem.sources.value.length > 0)

// Handle node selection (PrimeVue passes node directly in v4)
function handleNodeSelect(node: FileTreeNode) {
  console.log('handleNodeSelect called with:', node)

  // Handle both direct node and event object formats
  const treeNode = (node as any).node ?? node

  if (treeNode.type === 'source') {
    // Source selected, expand it
    expandedKeys.value[treeNode.key] = true
    return
  }

  // Shift-click: the rows from the last click to this one. The tree has set
  // its own selection by then - it is replaced once the tree is done.
  const anchor = selectionAnchor
  if (clickModifiers.range && anchor) {
    const order = visibleKeys(shownNodes.value, expandedKeys.value)
    void nextTick(() => { selectedKey.value = rangeKeys(order, anchor, treeNode.key) })
    return
  }
  selectionAnchor = treeNode.key
  // Ctrl/Cmd-click only adds to the selection - it does not open the file
  if (clickModifiers.add) return

  const entry = treeNode.data as FileEntry
  console.log('File selected:', entry)
  // Update shared state so WorkspacePreview can react
  fileSystem.selectedFile.value = entry
  getActions()?.selectFile(entry)

  // Auto-expand directories on select
  if (entry.isDirectory) {
    expandedKeys.value[treeNode.key] = true
    return
  }
  // A workspace file opens on double click; any other file opens on the click
  if (!isWorkspaceFile(entry)) void openWithDefault(entry)
}

/**
 * Opens a file with its default editor: the one remembered for its model,
 * otherwise the first that fits path and content. "Öffnen mit" in the row's
 * menu is for choosing another one.
 */
async function openWithDefault(entry: FileEntry): Promise<void> {
  const ctxSvc = tsm?.getService?.('gene.editor.context')
  if (!ctxSvc?.editorFuer) return
  let content: string | null = null
  try {
    content = await fileSystem.readTextFile(entry)
  } catch (e) {
    console.warn('[FileExplorer] Datei nicht lesbar:', entry.path, e)
    return
  }
  // An empty file opens too - the view decides what to do with it
  if (content == null) return
  const art = ctxSvc.editorFuer(entry.path, content)
  if (art?.open) await art.open(entry, content)
}

// Handle double-click to open files
async function handleNodeDoubleClick(node: FileTreeNode) {
  // Handle both direct node and event object formats
  const treeNode = (node as any).node ?? node

  if (treeNode.type === 'source') return

  const entry = treeNode.data as FileEntry
  if (entry.isDirectory) return

  if (isWorkspaceFile(entry) && !props.workspaceOpen) await openWorkspaceFile(entry)
}

/** Opens a workspace file as the workspace - double click and context menu */
async function openWorkspaceFile(entry: FileEntry): Promise<void> {
  try {
    const content = await fileSystem.readTextFile(entry)
    if (content) {
      getActions()?.openWorkspace(entry, content)
      // Track as recent workspace
      const source = fileSystem.getSource(entry.sourceId)
      addRecentWorkspace({
        name: entry.name,
        filePath: entry.path,
        sourceId: entry.sourceId,
        sourceName: source?.name || ''
      })
    }
  } catch (e) {
    console.error('[FileExplorer] Failed to read workspace file:', e)
  }
}

/*
 * Der Anfang der angeklickten Datei, fuer „Oeffnen mit".
 *
 * Welche Ansichten infrage kommen, haengt am Metamodell der Wurzel — das steht
 * im Inhalt. Das Menue wird synchron gebaut, also wird vorher gelesen; es
 * aktualisiert sich, sobald der Inhalt da ist.
 */
const inhaltDerAuswahl = ref<string | null>(null)

/*
 * The row's menu: only on the "more" button (⋮) a row shows on hover - no
 * right click. Opening needs no button of its own - a click does it.
 */
function hasMenu(node: FileTreeNode): boolean {
  if (node.type === 'source' || node.type === 'directory') return true
  if (node.type === 'file' || node.type === 'workspace') {
    const entry = node.data as FileEntry
    return isWorkspaceFile(entry) || isEcoreFile(entry) || (isXmiFile(entry) && !isWspFile(entry)) || isCoclFile(entry) || isDatagenFile(entry)
      || kandidatenFuer(entry).length > 0 || fileActionRegistry.matching(entry).length > 0
  }
  return false
}

// The menu of a row, anchored at the "more" button
function showMenu(event: MouseEvent, node: FileTreeNode) {
  contextMenuNode.value = node
  inhaltDerAuswahl.value = null
  if (node.type === 'file' || node.type === 'workspace') {
    const datei = node.data as FileEntry
    fileSystem
      .readTextFile(datei)
      .then((inhalt) => {
        if (contextMenuNode.value === node) inhaltDerAuswahl.value = inhalt ?? null
      })
      .catch(() => { /* ohne Inhalt entscheidet die Endung */ })
  }

  if (node.type === 'source') {
    contextMenuSource.value = node.data as FileSource
  } else {
    // Find the source for this node (from the key: "sourceId:path")
    const sourceId = node.key.split(':')[0]
    contextMenuSource.value = fileSystem.getSource(sourceId) ?? null
  }

  if (hasMenu(node)) contextMenu.value?.show(event)
}

// Add source handlers
async function handleAddLocalSource() {
  await fileSystem.addLocalSource()
}

function handleAddIndexedDB() {
  if (!newSourceName.value || !newDbName.value) return
  fileSystem.addIndexedDBSource(newSourceName.value, newDbName.value)
  showAddIndexedDBDialog.value = false
  newSourceName.value = ''
  newDbName.value = ''
}

function handleAddGit() {
  if (!newSourceName.value || !newGitUrl.value) return
  fileSystem.addGitSource(newSourceName.value, newGitUrl.value, newGitToken.value || undefined)
  showAddGitDialog.value = false
  newSourceName.value = ''
  newGitUrl.value = ''
  newGitToken.value = ''
}

// Handle refresh all
async function handleRefreshAll() {
  await fileSystem.refreshAll()
}

// Handle create folder
async function handleCreateFolder() {
  if (!newItemName.value || !contextMenuSource.value) return

  // Determine the parent path
  let parentPath = ''
  if (contextMenuNode.value?.type === 'directory') {
    const entry = contextMenuNode.value.data as FileEntry
    parentPath = entry.path
  }

  try {
    await fileSystem.createFolder(contextMenuSource.value.id, parentPath, newItemName.value)
    showNewFolderDialog.value = false
    newItemName.value = ''
    // Expand the parent node
    if (contextMenuNode.value) {
      expandedKeys.value[contextMenuNode.value.key] = true
    }
  } catch (e: any) {
    console.error('Failed to create folder:', e)
  }
}

// Handle create file
async function handleCreateFile() {
  if (!newItemName.value || !contextMenuSource.value) return

  // Determine the parent path
  let parentPath = ''
  if (contextMenuNode.value?.type === 'directory') {
    const entry = contextMenuNode.value.data as FileEntry
    parentPath = entry.path
  }

  try {
    await fileSystem.createFile(contextMenuSource.value.id, parentPath, newItemName.value)
    showNewFileDialog.value = false
    newItemName.value = ''
    // Expand the parent node
    if (contextMenuNode.value) {
      expandedKeys.value[contextMenuNode.value.key] = true
    }
  } catch (e: any) {
    console.error('Failed to create file:', e)
  }
}

// Handle create C-OCL constraint file
async function handleCreateCoclFile() {
  if (!newCoclName.value || !contextMenuSource.value) return

  let parentPath = ''
  if (contextMenuNode.value?.type === 'directory') {
    const entry = contextMenuNode.value.data as FileEntry
    parentPath = entry.path
  }

  // Ensure .c-ocl extension
  let fileName = newCoclName.value
  if (!fileName.endsWith('.c-ocl')) {
    fileName += '.c-ocl'
  }

  const setName = newCoclName.value.replace(/\.c-ocl$/, '')
  const template = `<?xml version="1.0" encoding="UTF-8"?>
<cocl:OclConstraintSet xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI"
    xmlns:cocl="http://www.gme.org/cocl/1.0"
    name="${setName}"
    version="1.0"
    description="">

</cocl:OclConstraintSet>
`

  try {
    await fileSystem.createFile(contextMenuSource.value.id, parentPath, fileName)
    await fileSystem.refreshSource(contextMenuSource.value.id)
    // Write the template content
    const filePath = parentPath ? `${parentPath}/${fileName}` : fileName
    const fileEntry = fileSystem.getFileByPath(contextMenuSource.value.id, filePath)
    if (fileEntry) {
      await fileSystem.writeTextFile(fileEntry, template)
    }
    showNewCoclDialog.value = false
    newCoclName.value = ''
    if (contextMenuNode.value) {
      expandedKeys.value[contextMenuNode.value.key] = true
    }
  } catch (e: any) {
    console.error('Failed to create C-OCL file:', e)
  }
}

// Handle create workspace
async function handleCreateWorkspace() {
  if (!newItemName.value || !contextMenuSource.value) return

  // Determine the parent path
  let parentPath = ''
  if (contextMenuNode.value?.type === 'directory') {
    const entry = contextMenuNode.value.data as FileEntry
    parentPath = entry.path
  }

  // The kind is fixed now, by the extension: .cws for CWM, .wsp for EMF
  const fileName = workspaceFileName(newItemName.value, newWorkspaceKind.value)

  try {
    await fileSystem.createWorkspace(contextMenuSource.value.id, parentPath, fileName, workspaceBaseName(fileName))
    showNewWorkspaceDialog.value = false
    newItemName.value = ''
    // Expand the parent node
    if (contextMenuNode.value) {
      expandedKeys.value[contextMenuNode.value.key] = true
    }
  } catch (e: any) {
    console.error('Failed to create workspace:', e)
  }
}

/*
 * The models a file's menu acts on: the selected ones when the row is part of
 * a selection, otherwise just the row.
 */
function modelsForMenu(): FileEntry[] {
  const node = contextMenuNode.value
  if (!node) return []
  const entry = node.data as FileEntry
  if (!selectedKey.value[node.key]) return isEcoreFile(entry) ? [entry] : []
  const selected = selectedEcoreFiles(fileSystem.treeNodes.value, selectedKey.value)
  return selected.length > 0 ? selected : [entry]
}

/** Adds models (.ecore) to the workspace - all in one go, saved once. */
async function addModelsToWorkspace(entries: FileEntry[]) {
  const actions = getActions()
  if (!actions || entries.length === 0) return
  const items: { entry: FileEntry; content: string }[] = []
  const unreadable: string[] = []
  for (const entry of entries) {
    try {
      const content = await fileSystem.readTextFile(entry)
      if (content) items.push({ entry, content })
      else unreadable.push(entry.path)
    } catch (e: any) {
      console.error('[FileExplorer] Failed to read .ecore file:', entry.path, e)
      unreadable.push(entry.path)
    }
  }
  if (actions.loadModels) await actions.loadModels(items, unreadable)
  else for (const { entry, content } of items) await actions.loadModel(entry, content)
}

/** Plugin-Aktion ausführen — der Explorer liefert den Dateiinhalt. */
async function runFileAction(action: FileAction, entry: FileEntry) {
  try {
    const content = await fileSystem.readTextFile(entry)
    await action.run({ entry, content: content ?? '' })
  } catch (e: any) {
    console.error('[FileExplorer] File action failed:', action.id, e)
  }
}

/** Publish a model or an instance file to the Atlas - the app's dialog decides schema or object */
async function handlePublishToAtlas() {
  if (!contextMenuNode.value || contextMenuNode.value.type !== 'file') return

  const entry = contextMenuNode.value.data as FileEntry
  if (!isEcoreFile(entry) && !isXmiFile(entry)) return

  try {
    const content = await fileSystem.readTextFile(entry)
    if (content) {
      getActions()?.publishToAtlas(entry, content)
    }
  } catch (e: any) {
    console.error('[FileExplorer] Failed to read file for Atlas publish:', e)
  }
}

// Handle adding instances (.xmi) to workspace
async function handleAddInstancesToWorkspace() {
  // Note: .xmi files have type 'workspace' not 'file'
  if (!contextMenuNode.value || (contextMenuNode.value.type !== 'file' && contextMenuNode.value.type !== 'workspace')) return

  const entry = contextMenuNode.value.data as FileEntry
  if (!isXmiFile(entry) || isWspFile(entry)) return

  try {
    // Read the .xmi file content
    const content = await fileSystem.readTextFile(entry)

    if (content) {
      console.log('[FileExplorer] Adding instances to workspace:', entry.name, 'content length:', content.length)
      getActions()?.loadInstances(entry, content)
      console.log('[FileExplorer] instance-add event emitted')
    } else {
      console.warn('[FileExplorer] No content read from file:', entry.name)
    }
  } catch (e: any) {
    console.error('[FileExplorer] Failed to read .xmi file:', e)
  }
}

// Handle adding C-OCL constraints (.c-ocl) to workspace
async function handleAddCoclToWorkspace() {
  if (!contextMenuNode.value || contextMenuNode.value.type !== 'file') return

  const entry = contextMenuNode.value.data as FileEntry
  if (!isCoclFile(entry)) return

  try {
    // Read the .c-ocl file content
    const content = await fileSystem.readTextFile(entry)

    if (content) {
      console.log('[FileExplorer] Adding C-OCL constraints to workspace:', entry.name, 'content length:', content.length)
      getActions()?.loadCoclFile(entry, content)
      console.log('[FileExplorer] cocl-add event emitted')
    } else {
      console.warn('[FileExplorer] No content read from file:', entry.name)
    }
  } catch (e: any) {
    console.error('[FileExplorer] Failed to read .c-ocl file:', e)
  }
}

// Send .c-ocl file to Atlas server
async function handleCoclSendToServer() {
  if (!contextMenuNode.value || contextMenuNode.value.type !== 'file') return
  const entry = contextMenuNode.value.data as FileEntry
  if (!isCoclFile(entry)) return

  try {
    const content = await fileSystem.readTextFile(entry)
    if (!content) return

    const nameMatch = content.match(/name="([^"]+)"/)
    const versionMatch = content.match(/version="([^"]+)"/)
    const name = nameMatch?.[1] || entry.name.replace('.c-ocl', '')
    const version = versionMatch?.[1] || '1.0'

    const browser = tsm?.getService('gene.atlas.browser')
    if (!browser) { console.warn('[FileExplorer] No Atlas browser'); return }

    const conn = browser.connections?.value?.find((c: any) => c.status === 'connected')
    if (!conn) { console.warn('[FileExplorer] No Atlas connection'); return }

    const client = browser.getClient(conn.id)
    if (!client) return

    const id = name.toLowerCase().replace(/\s+/g, '-')
    await client.uploadObject(conn.scopeName, 'cocl', 'draft', id, content, { name, version, override: true })
    console.log(`[FileExplorer] C-OCL uploaded: ${name} v${version}`)
  } catch (e: any) {
    console.error('[FileExplorer] Failed to send C-OCL to server:', e)
  }
}

// Send .datagen file to Atlas server
async function handleDatagenSendToServer() {
  if (!contextMenuNode.value || contextMenuNode.value.type !== 'file') return

  const entry = contextMenuNode.value.data as FileEntry
  if (!isDatagenFile(entry)) return

  try {
    const content = await fileSystem.readTextFile(entry)
    if (!content) return

    // Extract name from file
    const nameMatch = content.match(/name="([^"]+)"/)
    const versionMatch = content.match(/version="([^"]+)"/)
    const name = nameMatch?.[1] || entry.name.replace('.datagen', '')
    const version = versionMatch?.[1] || '1.0'

    // Use DataGen Atlas API
    const baseUrl = `${window.location.origin}/rest`
    const id = name.toLowerCase().replace(/\s+/g, '-')
    const params = new URLSearchParams({ name, version, override: 'true' })
    const res = await fetch(`${baseUrl}/jena/registries/DataGen/stages/draft/${encodeURIComponent(id)}?${params}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/xmi', 'Accept': 'application/json' },
      body: content
    })

    if (res.ok) {
      console.log(`[FileExplorer] DataGen config uploaded: ${name} v${version}`)
    } else {
      console.error(`[FileExplorer] Upload failed: ${res.status}`)
    }
  } catch (e: any) {
    console.error('[FileExplorer] Failed to send datagen to server:', e)
  }
}

// Generate on server from .datagen file
async function handleDatagenGenerateOnServer() {
  if (!contextMenuNode.value || contextMenuNode.value.type !== 'file') return

  const entry = contextMenuNode.value.data as FileEntry
  if (!isDatagenFile(entry)) return

  try {
    const content = await fileSystem.readTextFile(entry)
    if (!content) return

    const baseUrl = `${window.location.origin}/rest`
    const res = await fetch(`${baseUrl}/datagen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/xmi', 'Accept': 'application/xmi' },
      body: content
    })

    if (res.ok) {
      const resultXmi = await res.text()
      console.log(`[FileExplorer] Server generation result: ${resultXmi.length} chars`)

      // Offer save via File System Access API
      if ('showSaveFilePicker' in window) {
        const handle = await (window as any).showSaveFilePicker({
          suggestedName: entry.name.replace('.datagen', '.xmi'),
        })
        const writable = await handle.createWritable()
        await writable.write(resultXmi)
        await writable.close()
      }
    } else {
      console.error(`[FileExplorer] Server generation failed: ${res.status}`)
    }
  } catch (e: any) {
    if (e.name !== 'AbortError') {
      console.error('[FileExplorer] Failed to generate on server:', e)
    }
  }
}

// Toggle add menu
function toggleAddMenu(event?: Event) {
  // PrimeVue Menu.toggle needs an event with currentTarget for positioning.
  // When triggered via EventBus the event may be missing → synthesize one
  // anchored to the explorer header action so the overlay can still position itself.
  if (event?.currentTarget) {
    addMenu.value?.toggle(event)
    return
  }
  const anchor = document.querySelector('.sidebar-header-actions .sidebar-action-btn')
    || document.querySelector('.activity-bar')
    || document.body
  addMenu.value?.toggle({ currentTarget: anchor } as unknown as Event)
}

onMounted(() => {
  const eb = tsm?.getService('gene.eventbus')
  eb?.on?.('explorer:add-source', toggleAddMenu)
  eb?.on?.('explorer:refresh-all', handleRefreshAll)
})

onUnmounted(() => {
  const eb = tsm?.getService('gene.eventbus')
  eb?.off?.('explorer:add-source', toggleAddMenu)
  eb?.off?.('explorer:refresh-all', handleRefreshAll)
})
</script>

<template>
  <div class="file-explorer">
    <!-- API not supported message -->
    <Message v-if="!fileSystem.isSupported()" severity="warn" :closable="false" class="api-warning">
      File System Access API is not supported in this browser.
      Please use Chrome, Edge, or Opera.
    </Message>

    <!-- Loading indicator -->
    <div v-else-if="fileSystem.loading.value" class="loading-state">
      <i class="pi pi-spin pi-spinner"></i>
      <span>Loading files...</span>
    </div>

    <!-- Error message -->
    <Message v-else-if="fileSystem.error.value" severity="error" :closable="false" class="error-message">
      {{ fileSystem.error.value }}
    </Message>

    <!-- Empty state - no sources -->
    <div v-else-if="!hasSources" class="empty-state">
      <i class="pi pi-inbox"></i>
      <p>No sources added</p>
      <p class="hint">Add a folder, IndexedDB storage, or Git repository</p>
      <Button
        label="Add Source"
        icon="pi pi-plus"
        size="small"
        @click="toggleAddMenu"
      />

    </div>

    <!-- File tree with sources -->
    <div v-else class="tree-container">
      <Tree
        :value="shownNodes"
        v-model:selectionKeys="selectedKey"
        v-model:expandedKeys="expandedKeys"
        selectionMode="multiple"
        :metaKeySelection="true"
        @click.capture="rememberModifiers"
        @keydown.capture="rememberModifiers"
        @node-select="handleNodeSelect"
        @node-dblclick="handleNodeDoubleClick"
        class="file-tree"
      >
        <template #default="{ node }">
          <div
            class="tree-node"
            :class="{
              'is-source': node.type === 'source',
              'is-workspace': node.type === 'workspace',
              'is-directory': node.type === 'directory',
              'is-loading': node.loading,
              'is-unloaded': fileMarker(node)?.state === 'unloaded'
            }"
            :title="fileMarker(node)?.tooltip"
          >
            <span class="node-label">{{ node.label }}</span>
            <span
              v-if="fileMarker(node) && fileMarker(node)!.state !== 'unloaded'"
              class="rs-marker"
              :class="`rs-marker--${fileMarker(node)!.state}`"
              :data-testid="`gene.Explorer.Marker.${fileMarker(node)!.state}`"
            ><i v-if="fileMarker(node)!.state === 'along'" class="pi pi-link"></i></span>
            <i
              v-if="(fileMarker(node)?.unresolved ?? 0) > 0"
              class="pi pi-exclamation-triangle rs-marker-warn"
              data-testid="gene.Explorer.Marker.Unresolved"
            ></i>
            <i v-if="node.loading" class="pi pi-spin pi-spinner loading-spinner"></i>
            <span
              v-if="node.type === 'workspace'"
              class="workspace-badge"
              :class="`workspace-badge--${workspaceKindOf(node.data.path)}`"
              :title="workspaceKindOf(node.data.path) === 'cwm' ? 'CWM-Workspace' : 'EMF-Workspace'"
            >{{ workspaceKindOf(node.data.path) === 'cwm' ? 'CWM' : 'EMF' }}</span>
            <!-- Shown on hover; the click stays here and does not select the row -->
            <span class="node-actions" @click.stop @dblclick.stop @mousedown.stop>
              <button v-if="hasMenu(node)" class="node-action" title="Mehr" @click="showMenu($event, node)">
                <i class="pi pi-ellipsis-h"></i>
              </button>
            </span>
          </div>
        </template>
      </Tree>
    </div>

    <!-- Add Source Menu -->
    <Menu ref="addMenu" :model="addMenuItems" :popup="true" />

    <!-- Context Menu (for sources and folders) -->
    <TieredMenu ref="contextMenu" :model="contextMenuItems" :popup="true" data-testid="gene.Explorer.Menu" />

    <!-- New Folder Dialog -->
    <Dialog
      v-model:visible="showNewFolderDialog"
      header="New Folder"
      :modal="true"
      :style="{ width: '350px' }"
      @hide="newItemName = ''"
    >
      <div class="dialog-content">
        <div class="field">
          <label for="folder-name">Folder Name</label>
          <InputText
            id="folder-name"
            v-model="newItemName"
            placeholder="New Folder"
            class="w-full"
            @keyup.enter="handleCreateFolder"
          />
        </div>
      </div>
      <template #footer>
        <Button label="Cancel" severity="secondary" @click="showNewFolderDialog = false" />
        <Button label="Create" @click="handleCreateFolder" :disabled="!newItemName" />
      </template>
    </Dialog>

    <!-- New File Dialog -->
    <Dialog
      v-model:visible="showNewFileDialog"
      header="New File"
      :modal="true"
      :style="{ width: '350px' }"
      @hide="newItemName = ''"
    >
      <div class="dialog-content">
        <div class="field">
          <label for="file-name">File Name</label>
          <InputText
            id="file-name"
            v-model="newItemName"
            placeholder="newfile.txt"
            class="w-full"
            @keyup.enter="handleCreateFile"
          />
        </div>
      </div>
      <template #footer>
        <Button label="Cancel" severity="secondary" @click="showNewFileDialog = false" />
        <Button label="Create" @click="handleCreateFile" :disabled="!newItemName" />
      </template>
    </Dialog>

    <!-- New C-OCL Constraint File Dialog -->
    <Dialog
      v-model:visible="showNewCoclDialog"
      header="New Constraint File"
      :modal="true"
      :style="{ width: '350px' }"
      @hide="newCoclName = ''"
    >
      <div class="dialog-content">
        <div class="field">
          <label for="cocl-name">Constraint Set Name</label>
          <InputText
            id="cocl-name"
            v-model="newCoclName"
            placeholder="MyConstraints"
            class="w-full"
            @keyup.enter="handleCreateCoclFile"
          />
        </div>
      </div>
      <template #footer>
        <Button label="Cancel" severity="secondary" @click="showNewCoclDialog = false" />
        <Button label="Create" @click="handleCreateCoclFile" :disabled="!newCoclName" />
      </template>
    </Dialog>

    <!-- New instance file from a template of the open workspace -->
    <Dialog
      :visible="!!templateDialog"
      :header="templateDialog?.label"
      :modal="true"
      :style="{ width: '380px' }"
      data-testid="gene.Explorer.NewFromTemplate"
      @update:visible="(v: boolean) => { if (!v) templateDialog = null }"
    >
      <div class="dialog-content">
        <div class="field">
          <label for="template-name">Name</label>
          <InputText
            id="template-name"
            v-model="templateName"
            placeholder="Schulwesen"
            class="w-full"
            autofocus
            @keyup.enter="createFromTemplate"
          />
        </div>
        <p class="hint">Wird in <code>{{ templateDialog?.folder || '/' }}</code> angelegt, in den Workspace eingetragen und geöffnet.</p>
        <Message v-if="templateError" severity="warn" :closable="false">{{ templateError }}</Message>
      </div>
      <template #footer>
        <Button label="Abbrechen" severity="secondary" @click="templateDialog = null" />
        <Button label="Anlegen" :loading="templateBusy" :disabled="!templateName.trim()" @click="createFromTemplate" />
      </template>
    </Dialog>

    <!-- New Workspace Dialog -->
    <Dialog
      v-model:visible="showNewWorkspaceDialog"
      header="New Workspace"
      :modal="true"
      :style="{ width: '350px' }"
      @hide="newItemName = ''"
    >
      <div class="dialog-content">
        <div class="field">
          <label for="workspace-name">Workspace Name</label>
          <InputText
            id="workspace-name"
            v-model="newItemName"
            placeholder="My Workspace"
            class="w-full"
            @keyup.enter="handleCreateWorkspace"
          />
        </div>
        <div class="field">
          <label>Art</label>
          <div class="workspace-kinds" role="radiogroup" data-testid="gene.NewWorkspace.Kind">
            <button
              v-for="k in WORKSPACE_KINDS"
              :key="k.kind"
              type="button"
              role="radio"
              class="workspace-kind"
              :class="{ 'is-selected': newWorkspaceKind === k.kind }"
              :aria-checked="newWorkspaceKind === k.kind"
              :data-testid="`gene.NewWorkspace.Kind.${k.kind}`"
              @click="newWorkspaceKind = k.kind"
            >
              <span class="workspace-kind-label">{{ k.label }}</span>
              <span class="workspace-kind-hint">{{ k.description }}</span>
            </button>
          </div>
        </div>
        <p class="hint">
          Legt <code>{{ newItemName ? workspaceFileName(newItemName, newWorkspaceKind) : `…${newWorkspaceKind === 'cwm' ? '.cws' : '.wsp'}` }}</code>
          mit einer leeren Workspace-Definition an. Die Art lässt sich später nicht mehr ändern.
        </p>
      </div>
      <template #footer>
        <Button label="Cancel" severity="secondary" @click="showNewWorkspaceDialog = false" />
        <Button label="Create" @click="handleCreateWorkspace" :disabled="!newItemName" />
      </template>
    </Dialog>

    <!-- Add IndexedDB Dialog -->
    <Dialog
      v-model:visible="showAddIndexedDBDialog"
      header="Add IndexedDB Storage"
      :modal="true"
      :style="{ width: '400px' }"
    >
      <div class="dialog-content">
        <div class="field">
          <label for="idb-name">Display Name</label>
          <InputText
            id="idb-name"
            v-model="newSourceName"
            placeholder="My Storage"
            class="w-full"
          />
        </div>
        <div class="field">
          <label for="idb-db">Database Name</label>
          <InputText
            id="idb-db"
            v-model="newDbName"
            placeholder="gene-storage"
            class="w-full"
          />
        </div>
      </div>
      <template #footer>
        <Button label="Cancel" severity="secondary" @click="showAddIndexedDBDialog = false" />
        <Button label="Add" @click="handleAddIndexedDB" :disabled="!newSourceName || !newDbName" />
      </template>
    </Dialog>

    <!-- Add Git Dialog -->
    <Dialog
      v-model:visible="showAddGitDialog"
      header="Add Git Repository"
      :modal="true"
      :style="{ width: '400px' }"
    >
      <div class="dialog-content">
        <div class="field">
          <label for="git-name">Display Name</label>
          <InputText
            id="git-name"
            v-model="newSourceName"
            placeholder="My Repo"
            class="w-full"
          />
        </div>
        <div class="field">
          <label for="git-url">Repository URL</label>
          <InputText
            id="git-url"
            v-model="newGitUrl"
            placeholder="https://github.com/user/repo"
            class="w-full"
          />
        </div>
        <div class="field">
          <label for="git-token">Access Token (optional)</label>
          <InputText
            id="git-token"
            v-model="newGitToken"
            type="password"
            placeholder="ghp_..."
            class="w-full"
          />
        </div>
      </div>
      <template #footer>
        <Button label="Cancel" severity="secondary" @click="showAddGitDialog = false" />
        <Button label="Add" @click="handleAddGit" :disabled="!newSourceName || !newGitUrl" />
      </template>
    </Dialog>

  </div>
</template>

<style scoped>
.file-explorer {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--surface-ground);
}


.header-actions :deep(.p-button) {
  width: 28px;
  height: 28px;
  padding: 0;
}

.header-actions :deep(.p-button-icon) {
  font-size: 0.875rem;
}

.api-warning,
.error-message {
  margin: 1rem;
}

.loading-state {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 1rem;
  color: var(--text-color-secondary);
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 2rem;
  text-align: center;
  color: var(--text-color-secondary);
  flex: 1;
}

.empty-state i {
  font-size: 3rem;
  margin-bottom: 1rem;
  opacity: 0.5;
}

.empty-state .hint {
  font-size: 0.875rem;
  margin-bottom: 1rem;
  opacity: 0.7;
}

.tree-container {
  flex: 1;
  overflow: auto;
}

.file-tree {
  padding: 0.5rem;
  background: transparent;
}

/* Full row width, so the actions sit at the right edge */
.tree-node {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  min-width: 0;
}

.node-actions {
  display: inline-flex;
  gap: 2px;
  margin-left: auto;
  opacity: 0;
}

:deep(.p-tree-node-content:hover) .node-actions,
.node-actions:focus-within {
  opacity: 1;
}

.node-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.4rem;
  height: 1.4rem;
  border: none;
  border-radius: var(--border-radius);
  background: transparent;
  color: var(--text-color-secondary);
  font-size: 0.7rem;
  cursor: pointer;
}

.node-action:hover {
  background: var(--surface-border);
  color: var(--text-color);
}

.tree-node.is-source {
  font-weight: 600;
}

.tree-node.is-workspace .node-label {
  color: var(--primary-color);
  font-weight: 500;
}

.node-label {
  font-size: 0.875rem;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.loading-spinner {
  font-size: 0.75rem;
  margin-left: auto;
}

.workspace-kinds {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
}

.workspace-kind {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.25rem;
  padding: 0.5rem 0.625rem;
  border: 1px solid var(--p-content-border-color, #d4d4d8);
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.workspace-kind.is-selected {
  border-color: var(--p-primary-color, #3b82f6);
  box-shadow: inset 0 0 0 1px var(--p-primary-color, #3b82f6);
}

.workspace-kind-label {
  font-weight: 600;
}

.workspace-kind-hint {
  font-size: 0.75rem;
  opacity: 0.7;
}

/* How a model file stands to the ResourceSet (see fileMarker) */
.tree-node.is-unloaded .node-label {
  opacity: 0.55;
}

.rs-marker {
  display: inline-flex;
  align-items: center;
  margin-left: 6px;
  font-size: 0.7rem;
}

.rs-marker--open,
.rs-marker--orphan {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

.rs-marker--open {
  background: var(--p-green-500, #22c55e);
}

.rs-marker--orphan {
  background: var(--p-orange-500, #f97316);
}

.rs-marker--along {
  color: var(--p-text-muted-color, #888);
}

.rs-marker-warn {
  margin-left: 4px;
  font-size: 0.7rem;
  color: var(--p-yellow-500, #eab308);
}

.workspace-badge.workspace-badge--cwm {
  background: var(--teal-100, #ccfbf1);
  color: var(--teal-700, #0f766e);
}

.workspace-badge {
  font-size: 0.625rem;
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
  background: var(--primary-100);
  color: var(--primary-700);
  font-weight: 600;
  margin-left: auto;
}

.dialog-content {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.field label {
  font-weight: 500;
  font-size: 0.875rem;
}

.dialog-content .hint {
  font-size: 0.75rem;
  color: var(--text-color-secondary);
  margin: 0;
}

.w-full {
  width: 100%;
}

/* PrimeVue 4 Tree Styles */
:deep(.p-tree) {
  background: transparent;
  border: none;
  padding: 0;
}

:deep(.p-tree-root-children) {
  display: flex;
  flex-direction: column;
  gap: 0;
}

:deep(.p-tree-node) {
  padding: 0;
}

:deep(.p-tree-node-children) {
  padding-left: 1rem;
}

:deep(.p-tree-node-content) {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.25rem 0.5rem;
  border-radius: var(--border-radius);
  cursor: pointer;
}

:deep(.p-tree-node-content:hover) {
  background: var(--surface-hover);
}

:deep(.p-tree-node-content.p-tree-node-selected) {
  background: var(--primary-100);
}

:deep(.p-tree-node-toggle-button) {
  width: 1.5rem;
  height: 1.5rem;
  margin-right: 0;
  border: none;
  background: transparent;
  color: var(--text-color-secondary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

:deep(.p-tree-node-toggle-button:hover) {
  background: var(--surface-hover);
  border-radius: var(--border-radius);
}

:deep(.p-tree-node-icon) {
  color: var(--text-color-secondary);
  margin-right: 0.5rem;
}

/* The label takes the rest of the row; without this the row's content stops at the text */
:deep(.p-tree-node-label) {
  font-size: 0.875rem;
  flex: 1 1 auto;
  min-width: 0;
}
</style>
