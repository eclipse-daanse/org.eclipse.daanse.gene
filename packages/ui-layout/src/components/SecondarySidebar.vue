<script setup lang="ts">
/**
 * SecondarySidebar - Right resizable sidebar
 *
 * Contains panels like Properties, Outline, etc.
 * Supports drag & drop for panel repositioning.
 * When minimized, shows a collapsed bar with panel icons.
 */

import { computed, inject, ref, watch, onBeforeUnmount } from 'tsm:vue'
import { useLayoutState } from '../composables/useLayoutState'
import { usePanelDragDrop } from '../composables/usePanelDragDrop'

const layout = useLayoutState()
const tsm = inject<any>('tsm')

const panelHeaderActions = computed(() => {
  const panelId = activePanel.value?.id
  if (!panelId) return null
  const panelRegistry = tsm?.getService('ui.registry.panels')
  const regPanel = panelRegistry?.get?.(panelId)
  // An action may say when it applies; `visible` is read reactively
  const actions = (regPanel?.headerActions || []).filter(
    (action: any) => typeof action.visible !== 'function' || action.visible())
  return actions.length > 0 ? actions : null
})
const dragDrop = usePanelDragDrop()

const visible = computed(() => layout.state.visibility.secondarySidebar)
const width = computed(() => layout.state.dimensions.secondarySidebarWidth)
const activePanel = computed(() => layout.activeSecondaryPanel.value)
const panels = computed(() => layout.secondaryPanels.value)

// Show minimized bar when sidebar is hidden but has panels
/*
 * Der eingeklappte Balken zeigt sich erst, wenn ein Panel gewaehlt ist — nicht
 * schon, weil eines angemeldet wurde. Die rechte Seite gehoert dem offenen Tab.
 */
const showMinimized = computed(() => !visible.value && (!!activePanel.value || !!dock.value))

/*
 * The right side is a dock zone as well: the tab in front docks its model
 * browser here and renders it into the host by Teleport. While something is
 * docked, it takes the content area; the panel tabs step back.
 */
const dock = computed(() => layout.state.docks?.secondary ?? null)
const dockHostEl = ref<HTMLElement | null>(null)
watch(dockHostEl, (el) => layout.setDockHost?.('secondary', el))
onBeforeUnmount(() => layout.setDockHost?.('secondary', null))

// Show empty drop zone when no panels at all
const showEmptyDropZone = computed(() => panels.value.length === 0)

// Drop zone state
const isDropTarget = computed(() => dragDrop.isDropTarget('secondary'))
const canDrop = computed(() => dragDrop.canDropOn('secondary'))

function handleTabClick(panelId: string) {
  layout.selectPanel(panelId, 'secondary')
}

function handleMinimize() {
  layout.setSecondarySidebarVisible(false)
}

function handleExpand(panelId?: string) {
  if (panelId) {
    layout.selectPanel(panelId, 'secondary')
  }
  layout.setSecondarySidebarVisible(true)
}

// Drag handlers
function onDragStart(event: DragEvent, panelId: string) {
  dragDrop.startDrag(event, panelId, 'secondary')
}

function onDragEnd() {
  dragDrop.endDrag()
}

// Drop zone handlers
function onDragOver(event: DragEvent) {
  dragDrop.handleDragOver(event, 'secondary')
}

function onDragEnter(event: DragEvent) {
  dragDrop.handleDragEnter(event, 'secondary')
}

function onDragLeave(event: DragEvent) {
  dragDrop.handleDragLeave(event, 'secondary')
}

function onDrop(event: DragEvent) {
  dragDrop.handleDrop(event, 'secondary')
}
</script>

<template>
  <!-- Minimized sidebar (collapsed tab bar) -->
  <div
    v-if="showMinimized"
    class="secondary-sidebar-minimized"
    :class="{ 'drop-target': isDropTarget, 'can-drop': canDrop }"
    @dragover="onDragOver"
    @dragenter="onDragEnter"
    @dragleave="onDragLeave"
    @drop="onDrop"
  >
    <button
      v-if="dock"
      class="minimized-tab active"
      :title="dock.title"
      @click="handleExpand()"
    >
      <i v-if="dock.icon" :class="dock.icon"></i>
      <span v-else class="tab-letter">{{ dock.title.charAt(0) }}</span>
    </button>
    <button
      v-for="panel in panels"
      :key="panel.id"
      class="minimized-tab"
      :class="{ active: activePanel?.id === panel.id }"
      :title="panel.title"
      @click="handleExpand(panel.id)"
    >
      <i v-if="panel.icon" :class="panel.icon"></i>
      <span v-else class="tab-letter">{{ panel.title.charAt(0) }}</span>
      <span v-if="panel.badge" class="badge">{{ panel.badge }}</span>
    </button>
  </div>

  <!-- Expanded sidebar -->
  <div
    v-else-if="visible"
    class="secondary-sidebar"
    :class="{ 'drop-target': isDropTarget, 'can-drop': canDrop }"
    :style="{ width: `${width}px` }"
    @dragover="onDragOver"
    @dragenter="onDragEnter"
    @dragleave="onDragLeave"
    @drop="onDrop"
  >
    <!-- Docked pane of the tab in front -->
    <template v-if="dock">
      <div class="sidebar-header">
        <div class="sidebar-title-container">
          <i v-if="dock.icon" :class="dock.icon"></i>
          <span class="sidebar-title">{{ dock.title }}</span>
        </div>
        <button class="minimize-btn" title="Zurück in den Tab" @click.stop="dock.undock()">
          <i class="pi pi-external-link"></i>
        </button>
        <button class="minimize-btn" title="Minimize" @click="handleMinimize">
          <i class="pi pi-chevron-right"></i>
        </button>
      </div>
      <div ref="dockHostEl" class="sidebar-content dock-host"></div>
    </template>

    <!-- Header with tabs -->
    <div v-if="!dock" class="sidebar-header">
      <div v-if="panels.length > 1" class="sidebar-tabs">
        <button
          v-for="panel in panels"
          :key="panel.id"
          class="sidebar-tab"
          :class="{ active: activePanel?.id === panel.id }"
          draggable="true"
          @click="handleTabClick(panel.id)"
          @dragstart="onDragStart($event, panel.id)"
          @dragend="onDragEnd"
        >
          <i v-if="panel.icon" :class="panel.icon"></i>
          <span>{{ panel.title }}</span>
          <span v-if="panel.badge" class="badge">{{ panel.badge }}</span>
        </button>
      </div>
      <div
        v-else-if="activePanel"
        class="sidebar-title-container"
        draggable="true"
        @dragstart="onDragStart($event, activePanel.id)"
        @dragend="onDragEnd"
      >
        <i class="pi pi-arrows-alt drag-handle" title="Drag to move panel"></i>
        <span class="sidebar-title">{{ activePanel.title }}</span>
      </div>

      <div v-if="panelHeaderActions" class="sidebar-header-actions">
        <button
          v-for="action in panelHeaderActions"
          :key="action.icon"
          class="sidebar-action-btn"
          :disabled="action.disabled"
          @click.stop="action.onClick"
          v-tooltip.bottom="action.tooltip"
        >
          <i :class="action.icon"></i>
        </button>
      </div>

      <button class="minimize-btn" title="Minimize" @click="handleMinimize">
        <i class="pi pi-chevron-right"></i>
      </button>
    </div>

    <!-- Panel content -->
    <div v-if="!dock" class="sidebar-content">
      <component
        v-if="activePanel"
        :is="activePanel.component"
        :key="activePanel.id"
      />
      <div v-else class="empty-sidebar">
        <span>No panels</span>
      </div>
    </div>

    <!-- Drop indicator -->
    <div v-if="isDropTarget" class="drop-indicator">
      <i class="pi pi-arrow-down"></i>
      <span>Drop here</span>
    </div>
  </div>

  <!-- Empty drop zone (when no panels) -->
  <div
    v-else-if="showEmptyDropZone"
    class="secondary-sidebar-empty"
    :class="{ 'drop-target': isDropTarget, 'can-drop': canDrop }"
    @dragover="onDragOver"
    @dragenter="onDragEnter"
    @dragleave="onDragLeave"
    @drop="onDrop"
  >
    <div v-if="isDropTarget" class="drop-indicator-small">
      <i class="pi pi-plus"></i>
    </div>
  </div>
</template>

<style scoped>
/* Minimized sidebar */
.secondary-sidebar-minimized {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 6px 8px 5px;
  height: 100%;
  background: var(--surface-section);
  border-left: 1px solid var(--surface-border);
  transition: border-color 0.2s ease;
}

.secondary-sidebar-minimized.can-drop {
  border-color: var(--primary-color);
  border-style: dashed;
}

.secondary-sidebar-minimized.drop-target {
  border-color: var(--primary-color);
  border-width: 2px;
  background: color-mix(in srgb, var(--primary-color) 10%, var(--surface-section));
}

.minimized-tab {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  background: transparent;
  color: var(--text-color-secondary);
  cursor: pointer;
  border-radius: 6px;
  transition: all 0.15s ease;
}

.minimized-tab:hover {
  color: var(--text-color);
  background: var(--surface-hover);
}

.minimized-tab.active {
  color: var(--primary-color);
  background: var(--surface-card);
  border: 1px solid var(--surface-border);
}

.minimized-tab i {
  font-size: 1.125rem;
}

.tab-letter {
  font-size: 0.875rem;
  font-weight: 700;
  text-transform: uppercase;
}

/* Expanded sidebar */
.secondary-sidebar {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 170px;
  max-width: 500px;
  background: var(--surface-ground);
  border-left: 1px solid var(--surface-border);
  position: relative;
  transition: border-color 0.2s ease;
}

.secondary-sidebar.can-drop {
  border-color: var(--primary-color);
  border-style: dashed;
}

.secondary-sidebar.drop-target {
  border-color: var(--primary-color);
  border-width: 2px;
  background: color-mix(in srgb, var(--primary-color) 5%, var(--surface-ground));
}

.sidebar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 8px 5px;
  border-bottom: 1px solid var(--surface-border);
  background: var(--surface-section);
}

.sidebar-tabs {
  display: flex;
  gap: 4px;
  overflow-x: auto;
  flex: 1;
}

.sidebar-tab {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border: none;
  background: transparent;
  color: var(--text-color-secondary);
  font-size: 0.8125rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.3px;
  cursor: grab;
  white-space: nowrap;
  border-radius: 6px;
  transition: all 0.15s ease;
}

.sidebar-tab:active {
  cursor: grabbing;
}

.sidebar-tab:hover {
  color: var(--text-color);
  background: var(--surface-hover);
}

.sidebar-tab.active {
  color: var(--primary-color);
  background: var(--surface-card);
  border: 1px solid var(--surface-border);
}

.sidebar-tab i {
  font-size: 1rem;
}

.sidebar-title-container {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  cursor: grab;
}

.sidebar-title-container:active {
  cursor: grabbing;
}

.drag-handle {
  font-size: 0.75rem;
  color: var(--text-color-secondary);
  opacity: 0.5;
  transition: opacity 0.15s ease;
}

.sidebar-title-container:hover .drag-handle {
  opacity: 1;
}

.sidebar-title {
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.8px;
  color: var(--primary-color);
}

.sidebar-header-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
}

.sidebar-action-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  background: none;
  border: none;
  border-radius: 4px;
  color: var(--text-color-secondary);
  font-size: 0.8rem;
  cursor: pointer;
  transition: all 0.12s;
}

.sidebar-action-btn:hover {
  color: var(--text-color);
  background: var(--surface-hover);
}

.sidebar-action-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.minimize-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-color-secondary);
  cursor: pointer;
  border-radius: 6px;
  transition: all 0.15s ease;
  flex-shrink: 0;
}

.minimize-btn:hover {
  color: var(--text-color);
  background: var(--surface-hover);
  border-color: var(--surface-border);
}

.sidebar-content {
  flex: 1;
  overflow: auto;
  background: var(--surface-card);
}

.empty-sidebar {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: var(--text-color-secondary);
  font-size: 0.875rem;
}

.drop-indicator {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 16px 24px;
  background: var(--primary-color);
  color: var(--primary-color-text);
  border-radius: 8px;
  font-size: 0.875rem;
  font-weight: 600;
  pointer-events: none;
  z-index: 100;
  animation: pulse 1s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { opacity: 0.9; transform: translate(-50%, -50%) scale(1); }
  50% { opacity: 1; transform: translate(-50%, -50%) scale(1.05); }
}

/* Empty drop zone */
.secondary-sidebar-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  background: var(--surface-section);
  border-left: 1px dashed var(--surface-border);
  transition: all 0.2s ease;
}

.secondary-sidebar-empty.can-drop {
  border-color: var(--primary-color);
  background: color-mix(in srgb, var(--primary-color) 5%, var(--surface-section));
}

.secondary-sidebar-empty.drop-target {
  border-color: var(--primary-color);
  border-width: 2px;
  background: color-mix(in srgb, var(--primary-color) 15%, var(--surface-section));
}

.drop-indicator-small {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  background: var(--primary-color);
  color: var(--primary-color-text);
  border-radius: 50%;
  font-size: 0.75rem;
  animation: pulse-small 1s ease-in-out infinite;
}

@keyframes pulse-small {
  0%, 100% { opacity: 0.9; transform: scale(1); }
  50% { opacity: 1; transform: scale(1.1); }
}

/* Badge styles */
.badge {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  font-size: 0.6875rem;
  font-weight: 700;
  line-height: 18px;
  text-align: center;
  color: white;
  background: var(--red-500);
  border-radius: 9px;
}

.minimized-tab {
  position: relative;
}

.minimized-tab .badge {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  font-size: 0.625rem;
  line-height: 16px;
}
</style>
