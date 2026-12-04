<script setup lang="ts">
/**
 * The workspace tab while a workspace is loaded: what it consists of, in
 * which state each part is, and the means to change that.
 *
 * Models and instances can be opened, added and removed. Below them come the
 * sections plugins contribute (`gene.workspace.sections`), and below all
 * sections the panels they contribute (`gene.workspace.panels`) - the CWM
 * overview of all the workspace's resources - the Atlas
 * connections, when the Atlas plugin is loaded - with their own actions. The constraint files are those beside the
 * workspace file - they are opened here, not declared. Presentation (icons,
 * views, widgets, actions) stays in the settings dialog; this links there.
 *
 * Shows; does nothing itself - every change goes out as an event.
 *
 * Read-only for a workspace file that is not the open one: what it declares,
 * which files are missing, and a button to open it. Nothing else applies -
 * what is loaded or connected belongs to the open workspace.
 */
import { computed, ref, type Component } from 'tsm:vue'
import type { WorkspaceFileTag, WorkspaceSectionAction } from 'gene-contracts'
import type { EntryStatus, OverviewEntry, WorkspaceOverview } from '../services/workspaceOverview'

export type SectionKind = 'model' | 'instance' | 'constraints' | 'resolver'

export interface AddableFile {
  name: string
  path: string
}

const props = defineProps<{
  name: string
  path: string
  dirty: boolean
  overview: WorkspaceOverview
  addableModels: AddableFile[]
  addableInstances: AddableFile[]
  /** Another workspace than the open one - shown, not edited */
  readonly?: boolean
  /** New instance files to create, contributed by plugins (e.g. "Neues CWM-Modell") */
  templates?: ReadonlyArray<{ id: string; label: string; icon: string }>
  /** A message for the user, e.g. why a new file could not be created */
  notice?: string | null
  /** Views of their own contributed by plugins (`gene.workspace.panels`), e.g. the CWM overview */
  panels?: ReadonlyArray<{ id: string; component: Component; props: Record<string, unknown> }>
  /** Tags plugins put at a file (`gene.workspace.fileTags`), e.g. the CWM aspects in a resource */
  fileTags?: (kind: SectionKind, entry: OverviewEntry) => WorkspaceFileTag[]
}>()

const emit = defineEmits<{
  save: []
  open: [kind: SectionKind, entry: OverviewEntry]
  remove: [kind: SectionKind, entry: OverviewEntry]
  add: [kind: 'model' | 'instance', file: AddableFile]
  /** An action of a contributed section */
  action: [action: WorkspaceSectionAction]
  settings: [section: string]
  openWorkspace: []
  /** Back to the start view without a workspace */
  close: []
  /** A new instance file from a template, with the name typed */
  create: [templateId: string, name: string]
}>()

const STATUS_LABEL: Record<EntryStatus, string> = {
  loaded: 'geladen',
  'not-loaded': 'nicht geladen',
  missing: 'nicht gefunden',
  disabled: 'deaktiviert',
  connected: 'verbunden',
  connecting: 'verbindet …',
  disconnected: 'getrennt',
  error: 'Fehler',
}

/*
 * Models and instances, declared in the workspace file. A CWM workspace (.cws)
 * brings its metamodels with the UI, so declaring models makes no sense there:
 * only an EMF workspace lists them.
 */
const isCwm = computed(() => /\.cws$/i.test(props.path))
/** With a contributed panel (the CWM overview): the files on the left, the panel beside them */
const splitView = computed(() => !!props.panels?.length)
const fileSections = computed(() => [
  ...(isCwm.value
    ? []
    : [{ kind: 'model' as const, title: 'Modelle', icon: 'pi pi-sitemap', entries: props.overview.models, empty: 'Keine Modelle eingetragen.' }]),
  // In a CWM workspace its files are the resources
  isCwm.value
    ? { kind: 'instance' as const, title: 'Ressourcen', icon: 'pi pi-file', entries: props.overview.instances, empty: 'Keine Ressourcen eingetragen.' }
    : { kind: 'instance' as const, title: 'Instanzen', icon: 'pi pi-file', entries: props.overview.instances, empty: 'Keine Instanzdateien eingetragen.' },
])

/** Which section's "add" list is unfolded */
const adding = ref<'model' | 'instance' | null>(null)

function toggleAdding(kind: 'model' | 'instance') {
  adding.value = adding.value === kind ? null : kind
  creating.value = null
}

/* A new instance file from a template: chosen, named, created */
const creating = ref<string | null>(null)
const newName = ref('')

function startCreating(templateId: string) {
  creating.value = templateId
  newName.value = ''
}

function create() {
  const name = newName.value.trim()
  if (!creating.value || !name) return
  emit('create', creating.value, name)
  creating.value = null
  adding.value = null
}

function add(kind: 'model' | 'instance', file: AddableFile) {
  adding.value = null
  emit('add', kind, file)
}

/** Read-only, only what concerns the file itself is a state worth naming */
function showsStatus(status: EntryStatus): boolean {
  return !props.readonly || status === 'missing' || status === 'disabled'
}

function addable(kind: 'model' | 'instance'): AddableFile[] {
  return kind === 'model' ? props.addableModels : props.addableInstances
}

/** A location behind a URI scheme (atlas://, https://) is no file to open */
function isRemote(location: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(location)
}

function tone(status: EntryStatus): string {
  if (props.readonly) return status === 'missing' ? 'bad' : status === 'disabled' ? 'off' : 'plain'
  if (status === 'loaded' || status === 'connected') return 'ok'
  if (status === 'missing' || status === 'error') return 'bad'
  if (status === 'disabled') return 'off'
  return 'idle'
}
</script>

<template>
  <div class="ws-editor" data-testid="gene.WorkspaceEditor">
    <header class="ws-head">
      <i class="pi pi-box ws-head-icon"></i>
      <div class="ws-head-text">
        <span class="ws-head-name">{{ name }}</span>
        <span class="ws-head-path">{{ path }}</span>
      </div>
      <span v-if="readonly" class="ws-preview-tag">Vorschau</span>
      <button
        v-if="readonly"
        class="ws-btn ws-btn--primary"
        data-testid="gene.WorkspaceEditor.OpenWorkspace"
        @click="emit('openWorkspace')"
      >
        <i class="pi pi-folder-open"></i>
        <span>Workspace öffnen</span>
      </button>
      <button
        v-if="!readonly"
        class="ws-btn"
        :class="{ 'ws-btn--primary': dirty }"
        :disabled="!dirty"
        :title="dirty ? 'Workspace speichern' : 'Keine ungespeicherten Änderungen'"
        data-testid="gene.WorkspaceEditor.Save"
        @click="emit('save')"
      >
        <i class="pi pi-save"></i>
        <span>{{ dirty ? 'Speichern' : 'Gespeichert' }}</span>
      </button>
      <button v-if="!readonly" class="ws-btn" title="Darstellung, Aktionen, Storage …" @click="emit('settings', 'icons')">
        <i class="pi pi-cog"></i>
        <span>Einstellungen</span>
      </button>
      <button
        v-if="!readonly"
        class="ws-btn"
        title="Workspace schließen und zur Startansicht zurückkehren"
        data-testid="gene.WorkspaceEditor.Close"
        @click="emit('close')"
      >
        <i class="pi pi-sign-out"></i>
        <span>Workspace schließen</span>
      </button>
    </header>

    <p v-if="notice" class="ws-notice" role="alert" data-testid="gene.WorkspaceEditor.Notice">
      <i class="pi pi-exclamation-triangle"></i>
      <span>{{ notice }}</span>
    </p>

    <div class="ws-body" :class="{ 'ws-body--split': splitView }">
    <div class="ws-sections">
      <!-- Models (EMF only) and instances: declared in the workspace file, can be added and removed -->
      <section
        v-for="section in fileSections"
        :key="section.kind"
        class="ws-section"
        :data-testid="`gene.WorkspaceEditor.${section.kind}`"
      >
        <div class="ws-section-head">
          <i :class="section.icon"></i>
          <span class="ws-section-title">{{ section.title }}</span>
          <span class="ws-count">{{ section.entries.length }}</span>
          <button
            v-if="!readonly"
            class="ws-icon-btn ws-section-add"
            :title="`${section.title} hinzufügen`"
            :data-testid="`gene.WorkspaceEditor.${section.kind}.Add`"
            @click="toggleAdding(section.kind)"
          >
            <i class="pi pi-plus"></i>
          </button>
        </div>

        <div v-if="adding === section.kind" class="ws-adding">
          <template v-if="section.kind === 'instance'">
            <template v-for="template in templates ?? []" :key="template.id">
              <button
                v-if="creating !== template.id"
                class="ws-adding-item ws-adding-new"
                :data-testid="`gene.WorkspaceEditor.instance.New.${template.id}`"
                @click="startCreating(template.id)"
              >
                <i :class="template.icon"></i>
                <span>{{ template.label }} …</span>
              </button>
              <form v-else class="ws-new-form" @submit.prevent="create">
                <i :class="template.icon"></i>
                <input
                  v-model="newName"
                  class="ws-new-input"
                  :placeholder="`Name für ${template.label}`"
                  :data-testid="`gene.WorkspaceEditor.instance.New.${template.id}.Name`"
                  autofocus
                  @keydown.esc="creating = null"
                />
                <button type="submit" class="ws-btn ws-btn--primary" :disabled="!newName.trim()">Anlegen</button>
              </form>
            </template>
            <hr v-if="templates?.length" class="ws-adding-sep" />
          </template>
          <button
            v-for="file in addable(section.kind)"
            :key="file.path"
            class="ws-adding-item"
            @click="add(section.kind, file)"
          >
            <i class="pi pi-plus-circle"></i>
            <span>{{ file.path }}</span>
          </button>
          <p v-if="addable(section.kind).length === 0" class="ws-empty">
            Keine weiteren passenden Dateien in dieser Quelle.
          </p>
        </div>

        <ul v-if="section.entries.length" class="ws-list">
          <li v-for="entry in section.entries" :key="entry.key" class="ws-row">
            <span class="ws-dot" :class="`ws-dot--${tone(entry.status)}`" :title="STATUS_LABEL[entry.status]"></span>
            <div class="ws-row-text">
              <span class="ws-row-label">{{ entry.label }}</span>
              <span class="ws-row-sub">
                {{ entry.location }}<template v-if="entry.detail"> · {{ entry.detail }}</template>
              </span>
              <span v-if="fileTags?.(section.kind, entry).length" class="ws-tags" :data-testid="`gene.WorkspaceEditor.${section.kind}.Tags@${entry.label}`">
                <component
                  :is="tag.open ? 'button' : 'span'"
                  v-for="tag in fileTags(section.kind, entry)"
                  :key="tag.label"
                  :type="tag.open ? 'button' : undefined"
                  class="ws-tag"
                  :class="{ 'ws-tag--action': !!tag.open }"
                  :title="tag.title"
                  :data-testid="`gene.WorkspaceEditor.Tag@${tag.label}`"
                  @click="tag.open?.()"
                >
                  <i v-if="tag.icon" :class="tag.icon"></i>{{ tag.label }}
                </component>
              </span>
            </div>
            <span v-if="showsStatus(entry.status)" class="ws-status" :class="`ws-status--${tone(entry.status)}`">{{ STATUS_LABEL[entry.status] }}</span>
            <button
              v-if="!readonly"
              class="ws-icon-btn"
              title="Öffnen"
              :disabled="entry.status === 'missing' || isRemote(entry.location)"
              @click="emit('open', section.kind, entry)"
            >
              <i class="pi pi-external-link"></i>
            </button>
            <button v-if="!readonly" class="ws-icon-btn ws-icon-btn--danger" title="Aus dem Workspace entfernen" @click="emit('remove', section.kind, entry)">
              <i class="pi pi-trash"></i>
            </button>
          </li>
        </ul>
        <p v-else class="ws-empty">{{ section.empty }}</p>
      </section>

      <!-- Constraint files: those beside the .wsp - a CWM workspace has none -->
      <section v-if="!isCwm" class="ws-section" data-testid="gene.WorkspaceEditor.constraints">
        <div class="ws-section-head">
          <i class="pi pi-check-square"></i>
          <span class="ws-section-title">Constraints</span>
          <span class="ws-count">{{ overview.constraints.length }}</span>
        </div>
        <ul v-if="overview.constraints.length" class="ws-list">
          <li v-for="entry in overview.constraints" :key="entry.key" class="ws-row">
            <span class="ws-dot" :class="`ws-dot--${tone(entry.status)}`"></span>
            <div class="ws-row-text">
              <span class="ws-row-label">{{ entry.label }}</span>
              <span class="ws-row-sub">{{ entry.location }}</span>
            </div>
            <span v-if="showsStatus(entry.status)" class="ws-status" :class="`ws-status--${tone(entry.status)}`">{{ STATUS_LABEL[entry.status] }}</span>
            <button v-if="!readonly" class="ws-icon-btn" title="Öffnen" @click="emit('open', 'constraints', entry)">
              <i class="pi pi-external-link"></i>
            </button>
          </li>
        </ul>
        <p v-else class="ws-empty">Keine .c-ocl-Dateien neben der Workspace-Datei.</p>
      </section>

      <!-- Contributed sections (gene.workspace.sections) -->
      <section
        v-for="section in overview.sections"
        :key="section.id"
        class="ws-section"
        :data-testid="`gene.WorkspaceEditor.${section.id}`"
      >
        <div class="ws-section-head">
          <i :class="section.icon"></i>
          <span class="ws-section-title">{{ section.title }}</span>
          <span class="ws-count">{{ section.entries.length }}</span>
        </div>
        <ul v-if="section.entries.length" class="ws-list">
          <li v-for="entry in section.entries" :key="entry.key" class="ws-row">
            <span class="ws-dot" :class="`ws-dot--${tone(entry.status)}`"></span>
            <div class="ws-row-text">
              <span class="ws-row-label">{{ entry.label }}</span>
              <span class="ws-row-sub">
                {{ entry.location }}<template v-if="entry.detail"> · {{ entry.detail }}</template>
              </span>
            </div>
            <span v-if="showsStatus(entry.status)" class="ws-status" :class="`ws-status--${tone(entry.status)}`">{{ STATUS_LABEL[entry.status] }}</span>
            <template v-if="!readonly">
              <button
                v-for="action in section.actions(entry)"
                :key="action.id"
                class="ws-icon-btn"
                :title="action.title"
                :disabled="action.disabled"
                :data-testid="`gene.WorkspaceEditor.${section.id}.${action.id}`"
                @click="emit('action', action)"
              >
                <i :class="action.icon"></i>
              </button>
            </template>
          </li>
        </ul>
        <p v-else class="ws-empty">{{ section.emptyText }}</p>
      </section>

      <!-- Resolvers: edited in the settings dialog -->
      <!-- Package resolvers find metamodels: a CWM workspace has its metamodels from the UI -->
      <section v-if="!isCwm" class="ws-section" data-testid="gene.WorkspaceEditor.resolvers">
        <div class="ws-section-head">
          <i class="pi pi-link"></i>
          <span class="ws-section-title">Package-Resolver</span>
          <span class="ws-count">{{ overview.resolvers.length }}</span>
          <button v-if="!readonly" class="ws-icon-btn ws-section-add" title="Resolver bearbeiten" @click="emit('settings', 'resolvers')">
            <i class="pi pi-pencil"></i>
          </button>
        </div>
        <ul v-if="overview.resolvers.length" class="ws-list">
          <li v-for="entry in overview.resolvers" :key="entry.key" class="ws-row">
            <span class="ws-dot" :class="`ws-dot--${tone(entry.status)}`"></span>
            <div class="ws-row-text">
              <span class="ws-row-label">{{ entry.label }}</span>
              <span class="ws-row-sub">
                {{ entry.detail }}<template v-if="entry.location"> · {{ entry.location }}</template>
              </span>
            </div>
          </li>
        </ul>
        <p v-else class="ws-empty">Keine Resolver - Modelle werden nur aus den eingetragenen Dateien geladen.</p>
      </section>
    </div>

    <!-- Contributed panels (gene.workspace.panels): the overview of all resources, beside the files -->
    <div v-if="panels?.length" class="ws-panels">
      <div v-for="panel in panels" :key="panel.id" class="ws-panel" :data-testid="`gene.WorkspaceEditor.Panel.${panel.id}`">
        <component :is="panel.component" v-bind="panel.props" />
      </div>
    </div>
    </div>
  </div>
</template>

<style scoped>
.ws-editor {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: auto;
  background: var(--surface-ground);
  color: var(--text-color);
}

.ws-head {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.85rem 1.25rem;
  border-bottom: 1px solid var(--surface-border);
  position: sticky;
  top: 0;
  background: var(--surface-ground);
  z-index: 1;
}

.ws-head-icon {
  font-size: 1.25rem;
  color: var(--primary-color);
}

.ws-head-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.ws-head-name {
  font-size: 1.05rem;
  font-weight: 600;
}

.ws-head-path,
.ws-row-sub {
  font-size: 0.75rem;
  color: var(--text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ws-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.35rem 0.75rem;
  font-size: 0.8rem;
  border-radius: 6px;
  border: 1px solid var(--surface-border);
  background: transparent;
  color: var(--text-color);
  cursor: pointer;
}

.ws-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

.ws-btn--primary {
  background: var(--primary-color);
  border-color: var(--primary-color);
  color: var(--primary-color-text, #fff);
}

.ws-body {
  container-type: inline-size;
}

/* The files in a narrow column, the overview beside them */
.ws-body--split {
  display: grid;
  grid-template-columns: minmax(16rem, 22rem) minmax(0, 1fr);
  align-items: start;
}

.ws-body--split .ws-sections {
  grid-template-columns: minmax(0, 1fr);
  padding-right: 0;
}

@container (max-width: 56rem) {
  .ws-body--split {
    grid-template-columns: minmax(0, 1fr);
  }

  .ws-body--split .ws-sections {
    padding-right: 1.25rem;
  }
}

.ws-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  margin-top: 0.25rem;
}

.ws-tag {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.7rem;
  padding: 0 0.4rem;
  border-radius: 999px;
  border: 1px solid var(--surface-border);
  color: var(--text-color-secondary);
  white-space: nowrap;
}

.ws-tag--action {
  background: transparent;
  cursor: pointer;
  font: inherit;
  font-size: 0.7rem;
}

.ws-tag--action:hover {
  border-color: var(--primary-color);
  color: var(--primary-color);
}

.ws-tag .pi {
  font-size: 0.65rem;
}

.ws-panels {
  padding: 1rem 1.25rem 1.5rem;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.ws-panel {
  min-width: 0;
}

.ws-sections {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(380px, 1fr));
  gap: 1rem;
  padding: 1rem 1.25rem 1.5rem;
  align-content: start;
}

.ws-section {
  border: 1px solid var(--surface-border);
  border-radius: 8px;
  background: var(--surface-card);
  padding: 0.6rem 0.75rem 0.75rem;
  min-width: 0;
}

.ws-section-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding-bottom: 0.5rem;
  margin-bottom: 0.4rem;
  border-bottom: 1px solid var(--surface-border);
  font-size: 0.85rem;
}

.ws-section-head > .pi {
  color: var(--primary-color);
}

.ws-section-title {
  font-weight: 600;
}

.ws-count {
  font-size: 0.7rem;
  padding: 0 0.4rem;
  border-radius: 999px;
  background: var(--surface-hover);
  color: var(--text-color-secondary);
}

.ws-section-add {
  margin-left: auto;
}

.ws-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.ws-row {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.35rem 0.25rem;
  border-radius: 6px;
}

.ws-row:hover {
  background: var(--surface-hover);
}

.ws-row-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.ws-row-label {
  font-size: 0.85rem;
}

.ws-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.ws-dot--ok { background: var(--p-green-500, #22c55e); }
.ws-dot--bad { background: var(--p-red-500, #ef4444); }
.ws-dot--idle { background: var(--p-amber-500, #f59e0b); }
.ws-dot--off { background: var(--text-color-secondary); opacity: 0.5; }
.ws-dot--plain { background: var(--text-color-secondary); }

.ws-preview-tag {
  font-size: 0.7rem;
  padding: 0.1rem 0.5rem;
  border-radius: 999px;
  border: 1px solid var(--surface-border);
  color: var(--text-color-secondary);
}

.ws-status {
  font-size: 0.7rem;
  white-space: nowrap;
  color: var(--text-color-secondary);
}

.ws-status--bad { color: var(--p-red-500, #ef4444); }

.ws-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-color-secondary);
  cursor: pointer;
}

.ws-icon-btn:hover:not(:disabled) {
  background: var(--surface-hover);
  color: var(--text-color);
}

.ws-icon-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.ws-icon-btn--danger:hover:not(:disabled) {
  color: var(--p-red-500, #ef4444);
}

.ws-adding {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  margin-bottom: 0.5rem;
  padding: 0.35rem;
  border-radius: 6px;
  background: var(--surface-ground);
  max-height: 12rem;
  overflow: auto;
}

.ws-adding-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.3rem 0.4rem;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--text-color);
  font-size: 0.8rem;
  text-align: left;
  cursor: pointer;
}

.ws-adding-item:hover {
  background: var(--surface-hover);
}

.ws-adding-item .pi {
  color: var(--primary-color);
}

.ws-adding-new {
  font-weight: 600;
}

.ws-new-form {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.25rem 0.4rem;
}

.ws-new-form .pi {
  color: var(--primary-color);
}

.ws-new-input {
  flex: 1;
  min-width: 0;
  padding: 0.25rem 0.4rem;
  border: 1px solid var(--surface-border);
  border-radius: 4px;
  background: var(--surface-card);
  color: var(--text-color);
  font: inherit;
  font-size: 0.8rem;
}

.ws-adding-sep {
  width: 100%;
  margin: 0.2rem 0;
  border: none;
  border-top: 1px solid var(--surface-border);
}

.ws-notice {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0 0 0.75rem;
  padding: 0.5rem 0.75rem;
  border-radius: 6px;
  background: color-mix(in srgb, var(--p-orange-500, #f59e0b) 14%, transparent);
  color: var(--text-color);
  font-size: 0.85rem;
}

.ws-notice .pi {
  color: var(--p-orange-500, #f59e0b);
}

.ws-empty {
  margin: 0.4rem 0.25rem;
  font-size: 0.8rem;
  color: var(--text-color-secondary);
}
</style>
