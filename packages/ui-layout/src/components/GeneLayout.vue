<script setup lang="ts">
/**
 * GeneLayout - Main VS Code-like layout container
 *
 * Provides the overall layout structure with:
 * - Activity Bar (left icons)
 * - Primary Sidebar (left, resizable)
 * - Editor Area (center)
 * - Secondary Sidebar (right, resizable)
 * - Panel Area (bottom, resizable)
 * - Status Bar (bottom)
 */

import '../theme.css'
import { computed, ref, shallowRef, onMounted, onUnmounted, inject } from 'tsm:vue'
import { Button } from 'tsm:primevue'
import { useLayoutState } from '../composables/useLayoutState'
import { usePanelKeyboardShortcuts } from '../composables/usePanelDragDrop'
import { useGlobalSettings } from '../composables/useGlobalSettings'
import { useEventBus } from '../composables/useEventBus'
import { workspaceBadge } from '../composables/workspaceBadge'
import ActivityBar from './ActivityBar.vue'
import MenuBar from './MenuBar.vue'
import PrimarySidebar from './PrimarySidebar.vue'
import EditorArea from './EditorArea.vue'
import EditorTabs from './EditorTabs.vue'
import SecondarySidebar from './SecondarySidebar.vue'
import PanelArea from './PanelArea.vue'
import StatusBar from './StatusBar.vue'
import WorkspaceTitle from './WorkspaceTitle.vue'
import SettingsDialog from './SettingsDialog.vue'
import SaveInstancesDialog from './SaveInstancesDialog.vue'

const tsm = inject<any>('tsm')
const layout = useLayoutState()
const panelShortcuts = usePanelKeyboardShortcuts()
const workspaceState = tsm?.getService('ui.workspace.composables')?.useSharedWorkspace()
const fileSystem = tsm?.getService('ui.file-explorer.composables')?.useSharedFileSystem()
/*
 * Perspective and workspace configuration come from plugins that may start
 * after this layout - asked once at setup they stayed missing, and the title
 * showed "Gene Workspace" whatever was loaded. Taken when they arrive.
 */
const perspectiveRef = shallowRef<any>(tsm?.getService('ui.perspectives')?.useSharedPerspective?.() ?? null)
tsm?.whenService?.('ui.perspectives', (svc: any) => { perspectiveRef.value = svc?.useSharedPerspective?.() ?? null })
const editorConfigService = shallowRef<any>(tsm?.getService('gene.editor.config') ?? null)
tsm?.whenService?.('gene.editor.config', (svc: any) => { editorConfigService.value = svc })
const perspective = {
  get state() { return perspectiveRef.value?.state }
}

/** The loaded workspace has changes no file holds yet */
const workspaceDirty = computed(() => !!editorConfigService.value?.dirty?.value)
const savingWorkspace = ref(false)

/** The dot in the title bar: writes the loaded workspace to its .wsp */
async function saveWorkspace(): Promise<void> {
  const config = editorConfigService.value
  const fileSystem = tsm?.getService('gene.filesystem')
  if (!config?.saveToFileSystem || !fileSystem?.writeTextFile || savingWorkspace.value) return
  savingWorkspace.value = true
  try {
    await config.saveToFileSystem((file: any, text: string) => fileSystem.writeTextFile(file, text))
  } catch (e) {
    console.error('[GeneLayout] Saving the workspace failed:', e)
  } finally {
    savingWorkspace.value = false
  }
}

/** The loaded workspace for the title bar: name and a square with its first letter */
const loadedWorkspace = computed(() =>
  workspaceBadge(
    perspectiveRef.value?.state?.workspacePath,
    editorConfigService.value?.editorConfig?.value?.name
  )
)
const openFileTitle = computed(() => tsm?.getService('gene.layout.openFile')?.value ?? null)
const eventBus = useEventBus()

// Initialize global settings (theme, language, colors)
useGlobalSettings()

// Workspace settings dialog
const showWorkspaceSettings = ref(false)

// Save instances dialog
const showSaveInstances = ref(false)

// Check if we have a workspace open
const hasWorkspace = computed(() => !!perspective?.state?.workspacePath)

// Workspace name - prefer: workspace file path > active repo name > workspace name > file system root path
const workspaceName = computed(() => {
  // Try workspace file path first (e.g., "sören.wsp")
  if (perspective?.state?.workspacePath) {
    const fileName = perspective.state.workspacePath.split('/').pop()
    if (fileName) {
      return fileName
    }
  }

  // Try active repository name
  const activeRepo = workspaceState?.activeRepository?.value
  if (activeRepo?.name) {
    return activeRepo.name
  }

  // Then workspace name (if not default)
  const wsName = workspaceState?.workspace?.value?.name
  if (wsName && wsName !== 'Default Workspace') {
    return wsName
  }

  // Fallback to file system root path
  if (fileSystem?.rootPath?.value) {
    return fileSystem.rootPath.value
  }

  return 'Gene Workspace'
})

// Resize handling
const isResizingPrimary = ref(false)
const isResizingSecondary = ref(false)
const isResizingPanel = ref(false)

const mainAreaRef = ref<HTMLElement | null>(null)

// Computed styles - sidebars show minimized bar when collapsed or empty
const primarySidebarStyle = computed(() => {
  const hasPanels = layout.primaryPanels.value.length > 0
  if (!hasPanels) return { width: '0px', display: 'none' }
  if (!layout.state.visibility.primarySidebar) return { width: '48px', display: 'flex' }
  return { width: `${layout.state.dimensions.primarySidebarWidth}px`, display: 'flex' }
})

const secondarySidebarStyle = computed(() => {
  // A docked pane of the tab in front counts like a panel
  const hasPanels = layout.secondaryPanels.value.length > 0 || !!layout.state.docks?.secondary
  if (!hasPanels) return { width: '0px', display: 'none' }
  if (!layout.state.visibility.secondarySidebar) return { width: '48px', display: 'flex' }
  return { width: `${layout.state.dimensions.secondarySidebarWidth}px`, display: 'flex' }
})

// Panel area - show small drop zone even when empty
const panelAreaStyle = computed(() => {
  const hasTabs = layout.state.panelTabs.length > 0
  if (!hasTabs) return { height: '0px', display: 'none' }
  if (!layout.state.visibility.panelArea) return { height: '0px', display: 'none' }
  /*
   * A wish, not a law: the remembered height may stem from a taller window.
   * As a flex basis with a ceiling it yields when the window is small, so the
   * editor never shrinks below its minimum.
   */
  return { flex: `0 1 ${layout.state.dimensions.panelAreaHeight}px`, maxHeight: '70%', display: 'flex' }
})

// Resize handlers
function startResizePrimary(e: MouseEvent) {
  isResizingPrimary.value = true
  document.addEventListener('mousemove', handleResizePrimary)
  document.addEventListener('mouseup', stopResize)
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
}

function startResizeSecondary(e: MouseEvent) {
  isResizingSecondary.value = true
  document.addEventListener('mousemove', handleResizeSecondary)
  document.addEventListener('mouseup', stopResize)
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
}

function startResizePanel(e: MouseEvent) {
  isResizingPanel.value = true
  document.addEventListener('mousemove', handleResizePanel)
  document.addEventListener('mouseup', stopResize)
  document.body.style.cursor = 'row-resize'
  document.body.style.userSelect = 'none'
}

function handleResizePrimary(e: MouseEvent) {
  if (!isResizingPrimary.value) return
  const activityBarWidth = layout.state.dimensions.activityBarWidth
  const newWidth = e.clientX - activityBarWidth
  layout.setPrimarySidebarWidth(newWidth)
}

function handleResizeSecondary(e: MouseEvent) {
  if (!isResizingSecondary.value) return
  const newWidth = window.innerWidth - e.clientX
  layout.setSecondarySidebarWidth(newWidth)
}

function handleResizePanel(e: MouseEvent) {
  if (!isResizingPanel.value || !mainAreaRef.value) return
  const rect = mainAreaRef.value.getBoundingClientRect()
  const newHeight = rect.bottom - e.clientY
  layout.setPanelAreaHeight(newHeight)
}

function stopResize() {
  isResizingPrimary.value = false
  isResizingSecondary.value = false
  isResizingPanel.value = false
  document.removeEventListener('mousemove', handleResizePrimary)
  document.removeEventListener('mousemove', handleResizeSecondary)
  document.removeEventListener('mousemove', handleResizePanel)
  document.removeEventListener('mouseup', stopResize)
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
}

// Keyboard shortcuts
function handleKeydown(e: KeyboardEvent) {
  // First, check panel movement shortcuts (Alt+Shift+Arrow)
  if (panelShortcuts.handleKeyDown(e)) {
    return // Event was handled
  }

  // Ctrl/Cmd + B: Toggle primary sidebar
  if ((e.ctrlKey || e.metaKey) && e.key === 'b') {
    e.preventDefault()
    layout.togglePrimarySidebar()
  }
  // Ctrl/Cmd + J: Toggle panel area
  if ((e.ctrlKey || e.metaKey) && e.key === 'j') {
    e.preventDefault()
    layout.togglePanelArea()
  }
  // Ctrl/Cmd + Shift + B: Toggle secondary sidebar
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'B') {
    e.preventDefault()
    layout.toggleSecondarySidebar()
  }
}

// Emit events from child components
const emit = defineEmits<{
  'perspective-change': [perspectiveId: string]
}>()

function handlePerspectiveChange(perspectiveId: string) {
  emit('perspective-change', perspectiveId)
}

// Handle save instances request from other components
function handleSaveInstancesRequest() {
  // A CWM workspace writes all its files at once (gene-app) - no dialog
  const saveAll = tsm?.getService('gene.instances.saveAll')
  if (saveAll?.handles?.()) {
    void saveAll.save()
    return
  }
  showSaveInstances.value = true
}

onMounted(() => {
  document.addEventListener('keydown', handleKeydown)
  eventBus.on('save-instances-request', handleSaveInstancesRequest)
})

onUnmounted(() => {
  document.removeEventListener('keydown', handleKeydown)
  eventBus.off('save-instances-request', handleSaveInstancesRequest)
  stopResize()
})
</script>

<template>
  <div class="gene-layout">
    <!-- Title Bar -->
    <div class="title-bar">
      <div class="title-bar-left">
        <WorkspaceTitle
          :badge="loadedWorkspace"
          :fallback-name="workspaceName"
          :dirty="workspaceDirty"
          :saving="savingWorkspace"
          @save="saveWorkspace"
          @open="eventBus.emit('show-workspace-editor')"
        />
        <span v-if="openFileTitle" class="open-file-title"> — {{ openFileTitle }}</span>
      </div>
      <!-- Appearance belongs to the application, not to the file in front -->
      <div class="title-bar-right">
        <button
          type="button"
          class="title-bar-btn"
          aria-label="Appearance"
          data-testid="gene.TitleBar.Appearance"
          @click="showWorkspaceSettings = true"
          v-tooltip.bottom="'Appearance'"
        >
          <i class="pi pi-palette"></i>
        </button>
      </div>
    </div>

    <!-- Main area (everything except status bar) -->
    <div class="main-area" ref="mainAreaRef">
      <!-- Horizontal layout: Activity Bar + Sidebars + Editor -->
      <div class="horizontal-layout">
        <!-- Activity Bar -->
        <ActivityBar @perspective-change="handlePerspectiveChange" />

        <!-- Panels. Tab-Leiste und Menue leben in der Mitte, nicht darueber -->
        <div class="content-panels">

        <!-- Primary Sidebar with resize handle -->
        <div class="primary-sidebar-container" :style="primarySidebarStyle">
          <PrimarySidebar />
          <div
            v-if="layout.state.visibility.primarySidebar"
            class="resize-handle vertical"
            @mousedown="startResizePrimary"
          ></div>
        </div>

        <!-- Center area: Tabs + Menue + Editor + Panel -->
        <div class="center-area">
          <!--
            Die Tab-Leiste steht oben in der Mitte, auf gleicher Hoehe wie der
            Kopf des Baumes und rechts von ihm. Darunter das Menue: Es gehoert
            der offenen Datei, nicht der Anwendung, und steht deshalb unter
            ihrem Tab statt ueber allem.
          -->
          <EditorTabs />
          <MenuBar />

          <!-- Editor Area -->
          <div class="editor-container">
            <EditorArea>
              <template #welcome-actions>
                <slot name="welcome-actions"></slot>
              </template>
            </EditorArea>
          </div>

          <!-- Panel Area with resize handle -->
          <div class="panel-area-container" :style="panelAreaStyle">
            <div
              v-if="layout.state.visibility.panelArea && layout.state.panelTabs.length > 0"
              class="resize-handle horizontal"
              @mousedown="startResizePanel"
            ></div>
            <PanelArea />
          </div>
        </div>

        <!-- Secondary Sidebar with resize handle -->
        <div class="secondary-sidebar-container" :style="secondarySidebarStyle">
          <div
            v-if="layout.state.visibility.secondarySidebar"
            class="resize-handle vertical"
            @mousedown="startResizeSecondary"
          ></div>
          <SecondarySidebar />
        </div>

        </div><!-- /content-panels -->
      </div>
    </div>

    <!-- Status Bar -->
    <StatusBar v-if="layout.state.visibility.statusBar" />

    <!-- Workspace Settings Dialog -->
    <SettingsDialog
      :visible="showWorkspaceSettings"
      @close="showWorkspaceSettings = false"
    />

    <!-- Save Instances Dialog -->
    <SaveInstancesDialog
      :visible="showSaveInstances"
      @close="showSaveInstances = false"
      @saved="showSaveInstances = false"
    />
  </div>
</template>

<style>
:root {
  --activity-bar-width: 48px;
  --status-bar-height: 24px;
}
</style>

<style scoped>
.gene-layout {
  display: flex;
  flex-direction: column;
  height: 100vh;
  width: 100vw;
  overflow: hidden;
  background: var(--surface-ground);
}

.title-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 36px;
  padding: 0 12px;
  background: var(--surface-section);
  border-bottom: 1px solid var(--surface-border);
  flex-shrink: 0;
}

.title-bar-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.open-file-title {
  font-size: 0.875rem;
  color: var(--text-color-secondary);
}

.title-bar-right {
  display: flex;
  align-items: center;
  gap: 4px;
}

.title-bar-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 26px;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  color: var(--text-color-secondary);
  font-size: 0.9rem;
  cursor: pointer;
  transition: all 0.15s ease;
}

.title-bar-btn:hover {
  background: var(--surface-hover);
  color: var(--text-color);
}

.main-area {
  display: flex;
  flex-direction: column;
  flex: 1;
  overflow: hidden;
}

.horizontal-layout {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.content-panels {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.primary-sidebar-container {
  position: relative;
  display: flex;
  flex-shrink: 0;
}

.secondary-sidebar-container {
  position: relative;
  display: flex;
  flex-shrink: 0;
}

.center-area {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 200px;
  overflow: hidden;
}

.editor-container {
  display: flex;
  flex: 1;
  /* Room to work in, whatever the panel below asks for */
  min-height: 160px;
  overflow: hidden;
}

.panel-area-container {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

/* Resize handles */
.resize-handle {
  position: absolute;
  z-index: 100;
  background: var(--surface-border);
  transition: background 0.15s ease;
}

.resize-handle:hover,
.resize-handle:active {
  background: var(--primary-color);
}

.resize-handle.vertical {
  width: 4px;
  height: 100%;
  cursor: col-resize;
}

.resize-handle.horizontal {
  width: 100%;
  height: 4px;
  cursor: row-resize;
}

/* Position resize handles */
.primary-sidebar-container .resize-handle.vertical {
  right: 0;
  top: 0;
}

.secondary-sidebar-container .resize-handle.vertical {
  left: 0;
  top: 0;
}

.panel-area-container .resize-handle.horizontal {
  left: 0;
  top: 0;
}
</style>
