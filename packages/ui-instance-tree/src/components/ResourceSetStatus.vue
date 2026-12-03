<script setup lang="ts">
/**
 * The ResourceSet in the status bar (concept 4.1a, 4.4): the summary, e.g.
 * „ResourceSet: 2 offen · 3 mitgeladen · 1 ohne Tab“ - references not found
 * in yellow. Always there; a click shows what the set holds:
 *
 * - Ressourcen: the workspace files in the set, with their state.
 * - Metamodelle: those in the set and those the metamodel sources bring along
 *   (e.g. the bundled CWM models); choosing one shows its class diagram.
 *   One not loaded is only read for that - it does not land in the set.
 */
import { computed, ref, shallowRef } from 'tsm:vue'
import { Dialog } from 'tsm:primevue'
import type { EPackage } from '@emfts/core'
import { EcoreDiagramPreview } from 'ui-diagram-preview'
import {
  fileStates, summaryOf, currentMetamodelRows, removeFromResourceSet, showProblems as openProblems,
  readMetamodelCatalogs, packageChoices, firstDrawable, packageToLookAt,
  type FileStatus, type MetamodelRow, type PackageChoice
} from '../composables/resourceSetState'
import { alleEditorArten } from '../context/editorRegistry'

const summary = computed(() => summaryOf(fileStates.value))

type Tab = 'files' | 'metamodels'
const visible = ref(false)
const tab = ref<Tab>('files')

/* ── files ──────────────────────────────────────────────────────── */

const files = computed(() =>
  [...fileStates.value.entries()]
    .map(([path, status]) => ({ path, status }))
    .sort((a, b) => a.path.localeCompare(b.path))
)

const STATE_LABEL: Record<FileStatus['state'], string> = {
  open: 'Offen',
  along: 'Mitgeladen',
  orphan: 'Ohne Tab',
}

function stateLabel(status: FileStatus): string {
  return STATE_LABEL[status.state]
}

function fileName(path: string): string {
  return path.split('/').pop() || path
}

function folderOf(path: string): string {
  const at = path.lastIndexOf('/')
  return at > 0 ? path.slice(0, at) : ''
}

function details(status: FileStatus): string {
  if (status.state === 'open') {
    return status.openIn.map((id) => alleEditorArten().find((a) => a.id === id)?.name ?? id).join(', ')
  }
  if (status.state === 'along') return `weil ${fileName(status.referrer ?? '')} darauf verweist`
  return 'kein Tab hält sie mehr'
}

function showProblems(): void {
  visible.value = false
  openProblems()
}

/* ── metamodels ─────────────────────────────────────────────────── */

interface ModelEntry {
  nsURI: string
  name: string
  origin: string
  loaded: boolean
  /** The package, when it lies in the set */
  pkg?: EPackage
  /** Reads it without loading it */
  read?: () => Promise<string>
}

const loadedModels = ref<ModelEntry[]>([])
interface Bundle { label: string; version?: string; models: ModelEntry[] }
const bundles = ref<Bundle[]>([])
const modelCount = computed(() =>
  loadedModels.value.length + bundles.value.reduce((n: number, b: Bundle) => n + b.models.length, 0)
)

function open(): void {
  // What the set holds does not change while one looks - read it when opening
  const rows = currentMetamodelRows()
  loadedModels.value = rows.map((r: MetamodelRow) => ({ nsURI: r.nsURI, name: r.name, origin: r.origin, loaded: true, pkg: r.pkg }))
  const loaded = new Set<string>(rows.map((r: MetamodelRow) => r.nsURI))
  bundles.value = []
  void readMetamodelCatalogs().then((found) => {
    bundles.value = found
      .map((c) => ({
        label: c.label,
        version: c.version,
        models: c.models
          .filter((m) => !loaded.has(m.nsURI))
          .map((m) => ({ nsURI: m.nsURI, name: m.name, origin: '', loaded: false, read: c.read ? () => c.read!(m.nsURI) : undefined }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .filter((b) => b.models.length > 0)
  })
  visible.value = true
}

const selected = shallowRef<ModelEntry | null>(null)
const choices = shallowRef<PackageChoice[]>([])
const current = shallowRef<PackageChoice | null>(null)
const diagramLoading = ref(false)
const diagramError = ref<string | null>(null)

async function select(entry: ModelEntry): Promise<void> {
  selected.value = entry
  choices.value = []
  current.value = null
  diagramError.value = null
  diagramLoading.value = true
  try {
    const pkg = entry.pkg ?? (entry.read ? await packageToLookAt(await entry.read(), entry.nsURI) : null)
    if (selected.value !== entry) return // another one was chosen meanwhile
    if (!pkg) throw new Error('Das Metamodell ließ sich nicht lesen.')
    choices.value = packageChoices(pkg)
    current.value = firstDrawable(choices.value)
  } catch (e) {
    if (selected.value === entry) diagramError.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (selected.value === entry) diagramLoading.value = false
  }
}

function choose(label: string): void {
  current.value = choices.value.find((c: PackageChoice) => c.label === label) ?? current.value
}
</script>

<template>
  <span
    class="rs-status"
    role="button"
    tabindex="0"
    data-testid="gene.StatusBar.ResourceSet"
    @click="open"
    @keydown.enter="open"
  >
    {{ summary.text }}<span v-if="summary.notFound > 0" class="rs-status__missing"> · {{ summary.notFound }} nicht gefunden</span>
  </span>

  <Dialog
    v-model:visible="visible"
    header="ResourceSet"
    :modal="true"
    :dismissable-mask="true"
    :style="{ width: '1120px', maxWidth: '95vw' }"
    :content-style="{ padding: 0 }"
    data-testid="gene.ResourceSetDialog"
  >
    <div class="rs-tabs" role="tablist">
      <button
        type="button"
        role="tab"
        class="rs-tab"
        :class="{ 'is-active': tab === 'files' }"
        :aria-selected="tab === 'files'"
        data-testid="gene.ResourceSetDialog.Tab.Resources"
        @click="tab = 'files'"
      >Ressourcen <span class="rs-tab__count">{{ files.length }}</span></button>
      <button
        type="button"
        role="tab"
        class="rs-tab"
        :class="{ 'is-active': tab === 'metamodels' }"
        :aria-selected="tab === 'metamodels'"
        data-testid="gene.ResourceSetDialog.Tab.Metamodels"
        @click="tab = 'metamodels'"
      >Metamodelle <span class="rs-tab__count">{{ modelCount }}</span></button>
    </div>

    <!-- Resources -->
    <div v-if="tab === 'files'" class="rs-pane" data-testid="gene.ResourceSetDialog.Resources">
      <p v-if="files.length === 0" class="rs-empty">Keine Ressource im ResourceSet.</p>
      <table v-else class="rs-table">
        <thead>
          <tr>
            <th>Ressource</th>
            <th class="rs-col-state">Zustand</th>
            <th>Grund</th>
            <th class="rs-col-num">Nicht aufgelöst</th>
            <th class="rs-col-action"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in files" :key="row.path">
            <td>
              <div class="rs-file">{{ fileName(row.path) }}</div>
              <div v-if="folderOf(row.path)" class="rs-sub">{{ folderOf(row.path) }}</div>
            </td>
            <td>
              <span class="rs-chip" :class="`rs-chip--${row.status.state}`">
                <i v-if="row.status.state === 'along'" class="pi pi-link"></i>{{ stateLabel(row.status) }}
              </span>
            </td>
            <td class="rs-muted">{{ details(row.status) }}</td>
            <td class="rs-col-num">
              <button v-if="row.status.unresolved > 0" type="button" class="rs-link rs-link--warn" @click="showProblems">
                <i class="pi pi-exclamation-triangle"></i> {{ row.status.unresolved }}
              </button>
              <span v-else class="rs-muted">–</span>
            </td>
            <td class="rs-col-action">
              <button
                v-if="row.status.state === 'orphan'"
                type="button"
                class="rs-link"
                data-testid="gene.ResourceSetDialog.Remove"
                @click="removeFromResourceSet(row.path)"
              >Entfernen</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Metamodels: list and class diagram -->
    <div v-else class="rs-split" data-testid="gene.ResourceSetDialog.Metamodels">
      <div class="rs-list" role="listbox" aria-label="Metamodelle">
        <div class="rs-group">Geladen <span class="rs-group__count">{{ loadedModels.length }}</span></div>
        <p v-if="loadedModels.length === 0" class="rs-empty">Kein Metamodell im ResourceSet.</p>
        <button
          v-for="m in loadedModels"
          :key="m.nsURI"
          type="button"
          role="option"
          class="rs-item"
          :class="{ 'is-selected': selected?.nsURI === m.nsURI }"
          :aria-selected="selected?.nsURI === m.nsURI"
          :data-testid="`gene.ResourceSetDialog.Model.${m.name}`"
          @click="select(m)"
        >
          <span class="rs-item__name">{{ m.name }}</span>
          <span class="rs-item__ns">{{ m.nsURI }}</span>
          <span v-if="m.origin" class="rs-item__origin">{{ m.origin }}</span>
        </button>

        <template v-for="bundle in bundles" :key="bundle.label">
          <div class="rs-group" data-testid="gene.ResourceSetDialog.Catalog">
            {{ bundle.label }} <span class="rs-group__count">{{ bundle.models.length }}</span>
            <div class="rs-group__sub">
              nicht geladen, kommt bei Bedarf<template v-if="bundle.version"> · {{ bundle.version }}</template>
            </div>
          </div>
          <button
            v-for="m in bundle.models"
            :key="m.nsURI"
            type="button"
            role="option"
            class="rs-item rs-item--unloaded"
            :class="{ 'is-selected': selected?.nsURI === m.nsURI }"
            :aria-selected="selected?.nsURI === m.nsURI"
            :disabled="!m.read"
            :data-testid="`gene.ResourceSetDialog.Model.${m.name}`"
            @click="select(m)"
          >
            <span class="rs-item__name">{{ m.name }}</span>
            <span class="rs-item__ns">{{ m.nsURI }}</span>
          </button>
        </template>
      </div>

      <div class="rs-diagram">
        <div v-if="!selected" class="rs-placeholder">
          <i class="pi pi-sitemap"></i>
          <span>Ein Metamodell wählen, um seine Klassen zu sehen.</span>
        </div>
        <template v-else>
          <div class="rs-diagram__head">
            <div>
              <div class="rs-diagram__title">{{ selected.name }}</div>
              <div class="rs-sub">
                {{ selected.nsURI }}<template v-if="!selected.loaded"> · nur angesehen, nicht geladen</template>
              </div>
            </div>
            <select
              v-if="choices.length > 1"
              class="rs-select"
              aria-label="Paket"
              data-testid="gene.ResourceSetDialog.Package"
              :value="current?.label"
              @change="choose(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="c in choices" :key="c.label" :value="c.label">
                {{ c.label }} ({{ c.classifiers }})
              </option>
            </select>
          </div>
          <div class="rs-diagram__body">
            <div v-if="diagramLoading" class="rs-placeholder">Wird gelesen …</div>
            <div v-else-if="diagramError" class="rs-placeholder rs-placeholder--error">{{ diagramError }}</div>
            <div v-else-if="current && current.classifiers === 0" class="rs-placeholder">
              Dieses Paket hat keine eigenen Klassen.
            </div>
            <EcoreDiagramPreview
              v-else-if="current"
              :key="current.label + selected.nsURI"
              :selected-object="current.pkg"
              mode="metamodel"
            />
          </div>
        </template>
      </div>
    </div>
  </Dialog>
</template>

<style scoped>
.rs-status {
  cursor: pointer;
}

.rs-status__missing {
  color: var(--p-yellow-500, #eab308);
}

/* Tabs */
.rs-tabs {
  display: flex;
  gap: 4px;
  padding: 0 1.25rem;
  border-bottom: 1px solid var(--p-content-border-color, #e5e7eb);
}

.rs-tab {
  border: none;
  background: none;
  padding: 0.6rem 0.75rem;
  font: inherit;
  font-size: 0.85rem;
  color: var(--p-text-muted-color, #64748b);
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  cursor: pointer;
}

.rs-tab.is-active {
  color: var(--p-text-color, #1e293b);
  border-bottom-color: var(--p-primary-color, #3b82f6);
  font-weight: 600;
}

.rs-tab__count,
.rs-group__count {
  display: inline-block;
  min-width: 1.4em;
  padding: 0 0.4em;
  margin-left: 4px;
  border-radius: 999px;
  background: var(--p-content-hover-background, #f1f5f9);
  font-size: 0.7rem;
  font-weight: 500;
  text-align: center;
}

/* Files */
/* Both tabs the same fixed height - switching does not make the dialog jump */
.rs-pane {
  padding: 0.75rem 1.25rem 1.25rem;
  height: 70vh;
  box-sizing: border-box;
  overflow: auto;
}

.rs-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.8rem;
}

.rs-table th {
  position: sticky;
  top: 0;
  background: var(--p-content-background, #fff);
  padding: 6px 10px;
  text-align: left;
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--p-text-muted-color, #64748b);
  border-bottom: 1px solid var(--p-content-border-color, #e5e7eb);
}

.rs-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--p-content-border-color, #f1f5f9);
  vertical-align: middle;
}

.rs-table tbody tr:hover {
  background: var(--p-content-hover-background, #f8fafc);
}

.rs-col-state { width: 120px; }
.rs-col-num { width: 120px; text-align: right; }
.rs-col-action { width: 90px; text-align: right; }

.rs-file {
  font-weight: 500;
}

.rs-sub,
.rs-muted {
  color: var(--p-text-muted-color, #64748b);
}

.rs-sub {
  font-size: 0.72rem;
  word-break: break-all;
}

.rs-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 500;
  background: var(--p-content-hover-background, #f1f5f9);
}

.rs-chip--open::before,
.rs-chip--orphan::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.rs-chip--open::before { background: var(--p-green-500, #22c55e); }
.rs-chip--orphan::before { background: var(--p-orange-500, #f97316); }
.rs-chip .pi { font-size: 0.65rem; }

.rs-link {
  border: none;
  background: none;
  padding: 0;
  cursor: pointer;
  color: var(--p-primary-color, #3b82f6);
  font: inherit;
}

.rs-link--warn {
  color: var(--p-yellow-600, #ca8a04);
}

.rs-empty {
  margin: 0.5rem 0;
  font-size: 0.8rem;
  color: var(--p-text-muted-color, #64748b);
}

/* Metamodels */
.rs-split {
  display: grid;
  grid-template-columns: 320px 1fr;
  height: 70vh;
}

.rs-list {
  overflow: auto;
  border-right: 1px solid var(--p-content-border-color, #e5e7eb);
  padding: 0.5rem 0;
}

.rs-group {
  padding: 0.75rem 1rem 0.35rem;
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--p-text-muted-color, #64748b);
}

.rs-group__sub {
  margin-top: 2px;
  font-weight: 400;
  letter-spacing: 0;
  text-transform: none;
}

.rs-item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  width: 100%;
  padding: 6px 1rem;
  border: none;
  border-left: 3px solid transparent;
  background: none;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.rs-item:hover {
  background: var(--p-content-hover-background, #f8fafc);
}

.rs-item.is-selected {
  background: var(--p-highlight-background, #eff6ff);
  border-left-color: var(--p-primary-color, #3b82f6);
}

.rs-item:disabled {
  cursor: default;
}

.rs-item__name {
  font-size: 0.82rem;
  font-weight: 500;
}

.rs-item--unloaded .rs-item__name {
  color: var(--p-text-muted-color, #64748b);
}

.rs-item__ns,
.rs-item__origin {
  font-size: 0.7rem;
  color: var(--p-text-muted-color, #64748b);
  word-break: break-all;
}

.rs-item__origin {
  font-style: italic;
}

.rs-diagram {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.rs-diagram__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.6rem 1rem;
  border-bottom: 1px solid var(--p-content-border-color, #e5e7eb);
}

.rs-diagram__title {
  font-weight: 600;
}

.rs-select {
  max-width: 50%;
  padding: 3px 6px;
  font: inherit;
  font-size: 0.8rem;
  border: 1px solid var(--p-content-border-color, #cbd5e1);
  border-radius: 4px;
  background: var(--p-content-background, #fff);
  color: inherit;
}

.rs-diagram__body {
  flex: 1;
  min-height: 0;
  position: relative;
}

.rs-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  height: 100%;
  font-size: 0.82rem;
  color: var(--p-text-muted-color, #64748b);
}

.rs-placeholder .pi {
  font-size: 1.6rem;
  opacity: 0.5;
}

.rs-placeholder--error {
  color: var(--p-red-500, #ef4444);
}
</style>
