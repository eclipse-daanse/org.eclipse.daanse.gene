<script setup lang="ts">
/**
 * The drawing area of the modeling editor: the class diagram of one package
 * (or of every package of the file), drawn by the generic renderer from the
 * diagram definition, with the nodes where the elements say they stand.
 *
 * Left of it the palette. A node tool puts its element where the ground is
 * clicked; a member tool adds to the element clicked; a connect tool draws a
 * band from one element to another. Dragging stores the new place on the
 * element; a double click renames a node or steps into a package. Delete
 * removes the selected element.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, toRaw, watch } from 'tsm:vue'
import { EContentAdapter, NotificationType, type Notification } from '@emfts/core'
import { DiagramRenderer, HEADER_H, interpret, nodeId, presetsOf, type EdgeMeta, type NodeRef } from 'ui-diagram-preview'
import type { ElkNode } from 'elkjs'
import { diagramDefinition } from '../composables/cwmDiagram'
import { attr, className } from '../composables/documentation'
import { displayName, isInside } from '../composables/contextView'
import { setByName } from '../composables/creation'
import { placeNodes, rectOf, relativeOf, FRAME_PAD } from './freeLayout'
import { clearPosition, storePosition } from './positions'
import {
  TOOLS, type Tool, canConnect, createAssociation, createConstraint, createDependency, createElement, defaultAttributeType,
  createGeneralization, isPackage, namespaceOf, packageOf, topPackages
} from './coreTools'
import { diagramScope } from './modelingToolbar'

const props = defineProps<{
  context: any
  /** The resource the tab edits */
  resource: any
}>()

const selected = computed(() => toRaw(props.context.selectedObject?.value ?? null))

function change(write: () => void): void {
  write()
  props.context.markDirty?.()
  props.context.triggerUpdate?.()
}

function select(o: any): void {
  if (o) props.context.selectObject?.(toRaw(o))
}

/** A new element is selected once the tree has taken it up - selected at once, the tree let it go */
function selectNew(o: any): void {
  if (!o) return
  void nextTick(() => setTimeout(() => select(o), 0))
}

/* ── what the diagram spans ──────────────────────────────────────── */

/** The package the diagram shows while the scope is one package */
const currentPackage = shallowRef<any>(null)

/** Counts the structural changes of the model (elements added or removed) - the package list follows it, not every edit */
const structureVersion = ref(0)

const packages = computed(() => {
  void structureVersion.value
  return props.resource ? topPackages(props.resource) : []
})

const roots = computed<any[]>(() => {
  if (diagramScope.value === 'file') return packages.value
  return currentPackage.value ? [currentPackage.value] : []
})

/** The packages from the top down to the current one, for the breadcrumb */
const crumbs = computed(() => {
  const out: any[] = []
  for (let p = currentPackage.value; p; p = packageOf(toRaw(p).eContainer?.() ?? null)) out.unshift(p)
  return out
})

// The selection leads: a selection outside the shown package shows its package
watch(selected, o => {
  if (!o || diagramScope.value === 'file') return
  const pkg = packageOf(o)
  if (!pkg) return
  if (!currentPackage.value || !(o === currentPackage.value || isInside(o, currentPackage.value))) currentPackage.value = pkg
}, { immediate: true })

// Without a selection: the first package of the file
watch(packages, list => {
  if (!currentPackage.value && list.length && !selected.value) currentPackage.value = list[0]
}, { immediate: true })

/* ── drawing: definition, interpretation, free placement ─────────── */

const definition = shallowRef<any>(null)
watch(roots, async list => {
  const first = list[0]
  definition.value = first ? await diagramDefinition(first, 'class') : null
}, { immediate: true })

const variants = computed(() => presetsOf(definition.value))
const preset = ref<string | undefined>(undefined)
watch(variants, list => {
  if (!list.some(v => v.name === preset.value)) preset.value = (list.find(v => v.name === 'full') ?? list[0])?.name
}, { immediate: true })

const laidOut = shallowRef<ElkNode | null>(null)
const nodeIndex = shallowRef<Map<string, NodeRef>>(new Map())
const edgeMeta = shallowRef<Map<string, EdgeMeta>>(new Map())
const portNodeMap = shallowRef<Map<string, string>>(new Map())
const renderVersion = ref(0)
const drawing = ref(false)
const drawError = ref('')
/** Places ELK gave nodes that have none stored yet - kept until the next "Layout neu" */
const remembered = new Map<string, { x: number; y: number }>()

let runId = 0
async function draw(): Promise<void> {
  const thisRun = ++runId
  const d = definition.value
  const r = roots.value
  if (!d || !r.length) {
    laidOut.value = null
    return
  }
  drawing.value = true
  drawError.value = ''
  try {
    const result = await interpret(d, r, preset.value, null)
    if (thisRun !== runId) return
    const placed = await placeNodes(result, remembered)
    if (thisRun !== runId) return
    nodeIndex.value = result.index
    edgeMeta.value = result.edgeMeta
    portNodeMap.value = result.portNodeMap
    laidOut.value = placed
    renderVersion.value++
  } catch (e) {
    if (thisRun !== runId) return
    console.error('[ModelingCanvas] drawing failed:', e)
    drawError.value = e instanceof Error ? e.message : String(e)
    laidOut.value = null
  }
  if (thisRun === runId) drawing.value = false
}

let timer: ReturnType<typeof setTimeout> | undefined
/** Once the component is gone no drawing is scheduled any more */
let unmounted = false
function redraw(delay = 80): void {
  clearTimeout(timer)
  if (unmounted) return
  timer = setTimeout(() => { void draw() }, delay)
}

watch([definition, roots, preset], () => redraw(0), { immediate: true })

const STRUCTURAL = new Set<number>([NotificationType.ADD, NotificationType.REMOVE, NotificationType.ADD_MANY, NotificationType.REMOVE_MANY])

/* Any change of the model redraws: new elements, renamed ones (their width), stored places */
class SyncAdapter extends EContentAdapter {
  notifyChanged(notification: Notification): void {
    super.notifyChanged(notification)
    if (notification.isTouch()) return
    if (STRUCTURAL.has(notification.getEventType())) structureVersion.value++
    redraw(notification.getEventType() === NotificationType.SET ? 150 : 80)
  }
}
const adapter = new SyncAdapter()
let watched: any = null

/** Takes the adapter off the watched root - eAdapterRemove also clears the children; splice only as a fallback */
function detachAdapter(): void {
  if (!watched) return
  if (watched.eAdapterRemove) watched.eAdapterRemove(adapter)
  else {
    const a = watched.eAdapters?.()
    const i = a?.indexOf?.(adapter) ?? -1
    if (i >= 0) a.splice(i, 1)
  }
  watched = null
}

watch(() => props.resource, r => {
  const target = (res: any) => toRaw(res)?.getContents?.()?.get?.(0) ?? null
  detachAdapter()
  watched = target(r)
  watched?.eAdapterAdd?.(adapter)
}, { immediate: true })

/* ── tools ───────────────────────────────────────────────────────── */

const tools = TOOLS
const toolId = ref('select')
const tool = computed<Tool>(() => tools.find(t => t.id === toolId.value) ?? tools[0]!)
/** What the renderer gets: select, connect, or the placing tool's id */
const rendererTool = computed(() => (tool.value.kind === 'connect' ? 'connect' : tool.value.kind === 'select' ? 'select' : tool.value.id))

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') { toolId.value = 'select'; renaming.value = null; return }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !renaming.value) {
    const o = selected.value
    if (!o || !nodeIndex.value.has(nodeId(o))) return
    e.preventDefault()
    if (!window.confirm(`${className(o)} ${displayName(o)} löschen?`)) return
    change(() => props.context.deleteObject?.(o))
  }
}

/** Where a new node goes, relative to the frame it lands in */
function placeIn(container: any, x: number, y: number): { x: number; y: number } {
  const rect = laidOut.value ? rectOf(laidOut.value, nodeId(container)) : null
  return rect ? { x: Math.max(FRAME_PAD.left, x - rect.x), y: Math.max(FRAME_PAD.top, y - rect.y) } : { x, y }
}

function onPlace(x: number, y: number, under: any): void {
  const t = tool.value
  if (t.kind === 'node') {
    const container = under && isPackage(under) ? under : under ? namespaceOf(under) : currentPackage.value ?? roots.value[0] ?? null
    if (!container) return
    let created: any = null
    change(() => {
      created = createElement(t, container)
      if (created) storePosition(created, placeIn(container, x, y))
    })
    if (created) selectNew(created)
    toolId.value = 'select'
    return
  }
  if (t.kind === 'member') {
    if (!under || !t.ownerClasses?.includes(className(under))) return
    let created: any = null
    change(() => {
      created = t.className === 'Constraint' ? createConstraint(t, under) : createElement(t, under, t.feature)
      if (created && t.className === 'Attribute') {
        const type = defaultAttributeType(under)
        if (type) setByName(created, 'type', type)
      }
    })
    if (created) selectNew(created)
    toolId.value = 'select'
  }
}

function onConnect(from: any, to: any): void {
  const t = tool.value
  if (t.kind !== 'connect' || !canConnect(t, from, to)) return
  let created: any = null
  change(() => {
    created = t.className === 'Generalization' ? createGeneralization(t, from, to)
      : t.className === 'Association' ? createAssociation(t, from, to)
      : createDependency(t, from, to)
  })
  if (created) selectNew(created)
  toolId.value = 'select'
}

function onMove(o: any, dx: number, dy: number): void {
  const g = laidOut.value
  if (!g) return
  const rel = relativeOf(g, nodeId(o))
  if (!rel) return
  const inFrame = !!packageOf(toRaw(o).eContainer?.() ?? null) && nodeIndex.value.has(nodeId(toRaw(o).eContainer()))
  const p = { x: rel.x + dx, y: rel.y + dy }
  if (inFrame) { p.x = Math.max(FRAME_PAD.left, p.x); p.y = Math.max(FRAME_PAD.top, p.y) }
  change(() => storePosition(o, p))
}

/* ── renaming in place ───────────────────────────────────────────── */

const renderer = ref<any>(null)
const area = ref<HTMLElement | null>(null)
const renaming = ref<{ object: any; left: number; top: number; width: number; height: number } | null>(null)
const nameDraft = ref('')
const nameInput = ref<HTMLInputElement | null>(null)

async function startRename(o: any): Promise<void> {
  const g = laidOut.value
  const rect = g ? rectOf(g, nodeId(o)) : null
  const v = renderer.value?.view
  if (!rect || !v) return
  nameDraft.value = String(attr(o, 'name') ?? '')
  renaming.value = {
    object: toRaw(o),
    left: rect.x * v.scale + v.x,
    top: rect.y * v.scale + v.y,
    width: rect.w * v.scale,
    height: HEADER_H * v.scale
  }
  await nextTick()
  nameInput.value?.focus()
  nameInput.value?.select()
}

function finishRename(): void {
  const r = renaming.value
  if (!r) return
  renaming.value = null
  const value = nameDraft.value.trim()
  if (value === String(attr(r.object, 'name') ?? '')) return
  change(() => setByName(r.object, 'name', value))
}

function onOpen(o: any): void {
  if (isPackage(o) && diagramScope.value === 'package' && o !== currentPackage.value) {
    currentPackage.value = toRaw(o)
    select(o)
    return
  }
  void startRename(o)
}

/* ── view: fit, relayout ─────────────────────────────────────────── */

async function fit(): Promise<void> {
  await nextTick()
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const g = laidOut.value
  const r = renderer.value
  const el = area.value
  if (!g || !r || !el || el.clientWidth === 0) return
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  const walk = (parent: any, offX: number, offY: number) => {
    for (const c of parent.children ?? []) {
      const x = offX + (c.x ?? 0)
      const y = offY + (c.y ?? 0)
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x + (c.width ?? 0))
      maxY = Math.max(maxY, y + (c.height ?? 0))
      walk(c, x, y)
    }
  }
  walk(g, 0, 0)
  if (minX === Infinity) return
  const pad = 24
  r.fitToContent({ x: minX - pad, y: minY - pad, w: maxX - minX + 2 * pad, h: maxY - minY + 2 * pad }, el.clientWidth, el.clientHeight)
}

/* The first drawing of a package is fitted; later ones keep the view where the user put it */
let fittedFor: any = null
watch(laidOut, g => {
  if (!g) return
  const key = roots.value[0] ?? null
  if (fittedFor !== key) { fittedFor = key; void fit() }
})

function relayout(): void {
  remembered.clear()
  change(() => { for (const ref of nodeIndex.value.values()) clearPosition(ref.obj) })
  fittedFor = null
}

const highlightId = computed(() => (selected.value ? nodeId(selected.value) : null))

onMounted(() => area.value?.focus())
onBeforeUnmount(() => {
  unmounted = true
  clearTimeout(timer)
  detachAdapter()
})

function newTopPackage(): void {
  const holder = props.resource?.getContents?.()?.get?.(0) ?? null
  if (!holder || !holder.eClass?.()?.getEStructuralFeature?.('ownedElement')) return
  const t = tools.find(x => x.id === 'package')!
  let created: any = null
  change(() => { created = createElement(t, holder) })
  if (created) { currentPackage.value = created; selectNew(created) }
}

defineExpose({ fit, relayout })
</script>

<template>
  <div class="modeling-canvas" data-testid="cwm.Modeling" tabindex="0" @keydown="onKeydown">
    <div class="head" data-testid="cwm.Modeling.Header">
      <template v-if="diagramScope === 'package'">
        <nav class="crumbs" data-testid="cwm.Modeling.Header.Breadcrumb">
          <template v-for="(p, i) in crumbs" :key="i">
            <span v-if="i > 0" class="sep">›</span>
            <a class="crumb" :class="{ current: p === currentPackage }" @click="currentPackage = p">{{ displayName(p) || className(p) }}</a>
          </template>
          <span v-if="!crumbs.length" class="muted">Kein Paket gewählt</span>
        </nav>
        <select v-if="packages.length > 1 && !crumbs.length" class="pick" aria-label="Paket" @change="currentPackage = packages[Number(($event.target as HTMLSelectElement).value)]">
          <option value="" disabled selected>Paket wählen …</option>
          <option v-for="(p, i) in packages" :key="i" :value="i">{{ displayName(p) }}</option>
        </select>
      </template>
      <span v-else class="muted">Alle Pakete der Datei ({{ packages.length }})</span>
      <span class="spacer"></span>
      <select v-if="variants.length > 1" v-model="preset" class="pick" aria-label="Detailstufe" data-testid="cwm.Modeling.Header.Variant">
        <option v-for="v in variants" :key="v.name" :value="v.name">{{ v.label }}</option>
      </select>
      <button type="button" class="tool-btn" :class="{ active: diagramScope === 'file' }" title="Umfang: ein Paket oder die ganze Datei" data-testid="cwm.Modeling.Header.Scope" @click="diagramScope = diagramScope === 'file' ? 'package' : 'file'">
        <i class="pi pi-clone"></i> {{ diagramScope === 'file' ? 'Datei' : 'Paket' }}
      </button>
      <button type="button" class="tool-btn" title="Diagramm einpassen" @click="fit()"><i class="pi pi-expand"></i></button>
      <button type="button" class="tool-btn" title="Layout neu: Positionen verwerfen" @click="relayout()"><i class="pi pi-sitemap"></i></button>
    </div>

    <div class="body">
      <div class="palette" role="toolbar" aria-label="Werkzeuge" data-testid="cwm.Modeling.Palette">
        <button
          v-for="t in tools"
          :key="t.id"
          type="button"
          class="tool"
          :class="{ active: toolId === t.id, [t.kind]: true }"
          :title="`${t.label}: ${t.hint}`"
          :aria-pressed="toolId === t.id"
          :data-testid="`cwm.Modeling.Palette.${t.id}`"
          @click="toolId = t.id"
        ><span class="glyph">{{ t.icon }}</span><span class="label">{{ t.label }}</span></button>
      </div>

      <div ref="area" class="area" data-testid="cwm.Modeling.Diagram">
        <div v-if="!roots.length" class="start">
          <i class="pi pi-objects-column"></i>
          <p v-if="packages.length">Ein Paket wählen, um darin zu modellieren:</p>
          <p v-else>Die Datei hat noch kein Paket.</p>
          <div class="choices">
            <button v-for="(p, i) in packages" :key="i" type="button" @click="currentPackage = p">▣ {{ displayName(p) || className(p) }}</button>
            <button type="button" class="new" @click="newTopPackage">+ Neues Paket</button>
          </div>
        </div>
        <template v-else>
          <div v-if="drawError" class="state error" role="alert">{{ drawError }}</div>
          <div v-else-if="drawing && !laidOut" class="state">Diagramm wird gezeichnet …</div>
          <DiagramRenderer
            v-show="laidOut"
            ref="renderer"
            :laid-out="laidOut"
            :node-index="nodeIndex"
            :edge-meta="edgeMeta"
            :render-version="renderVersion"
            :port-node-map="portNodeMap"
            :highlight-id="highlightId"
            editable
            :tool="rendererTool"
            @navigate="select"
            @open="onOpen"
            @move="onMove"
            @place="onPlace"
            @connect="onConnect"
          />
          <input
            v-if="renaming"
            ref="nameInput"
            v-model="nameDraft"
            class="rename"
            :style="{ left: `${renaming.left}px`, top: `${renaming.top}px`, width: `${renaming.width}px`, height: `${renaming.height}px` }"
            aria-label="Name"
            data-testid="cwm.Modeling.Rename"
            @keydown.enter.prevent="finishRename"
            @keydown.esc.prevent="renaming = null"
            @blur="finishRename"
          />
        </template>
      </div>
    </div>
    <div class="hint" data-testid="cwm.Modeling.Hint">{{ tool.hint }}</div>
  </div>
</template>

<style scoped>
.modeling-canvas {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  outline: none;
}

.head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.35rem 0.6rem;
  border-bottom: 1px solid var(--surface-border);
  background: var(--surface-ground);
  font-size: 0.8rem;
}

.crumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.3rem;
}

.crumb {
  cursor: pointer;
  color: var(--primary-color);
}

.crumb.current {
  color: var(--text-color);
  font-weight: 600;
}

.sep,
.muted {
  color: var(--text-color-secondary);
}

.spacer {
  flex: 1 1 auto;
}

.pick,
.tool-btn {
  font: inherit;
  font-size: 0.75rem;
  padding: 0.15rem 0.4rem;
  border: 1px solid var(--surface-border);
  border-radius: 3px;
  background: transparent;
  color: var(--text-color);
  cursor: pointer;
}

.tool-btn.active {
  background: color-mix(in srgb, var(--primary-color) 18%, transparent);
  color: var(--primary-color);
}

.body {
  flex: 1 1 auto;
  display: flex;
  min-height: 0;
}

.palette {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 0.4rem 0.3rem;
  border-right: 1px solid var(--surface-border);
  background: var(--surface-ground);
  overflow: auto;
}

.palette .tool {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  width: 7.5rem;
  font: inherit;
  font-size: 0.75rem;
  padding: 0.3rem 0.4rem;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--text-color);
  cursor: pointer;
  text-align: left;
}

.palette .tool:hover {
  border-color: var(--surface-border);
}

.palette .tool.active {
  background: color-mix(in srgb, var(--primary-color) 18%, transparent);
  border-color: var(--primary-color);
  color: var(--primary-color);
}

.palette .glyph {
  width: 1.2rem;
  text-align: center;
  font-weight: 600;
}

.area {
  flex: 1 1 auto;
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: color-mix(in srgb, var(--text-color) 3%, transparent);
}

.area :deep(.diagram-svg) {
  width: 100%;
  height: 100%;
  background: transparent;
}

.area :deep(.frame-container) {
  fill: color-mix(in srgb, var(--surface-card, var(--surface-ground)) 50%, var(--surface-ground));
}

.state {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-color-secondary);
  font-size: 0.8rem;
}

.state.error {
  color: var(--red-500, #ef4444);
  padding: 1rem;
}

.start {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.6rem;
  color: var(--text-color-secondary);
  font-size: 0.85rem;
}

.start i {
  font-size: 2rem;
}

.choices {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.4rem;
  max-width: 40rem;
}

.choices button {
  font: inherit;
  font-size: 0.8rem;
  padding: 0.3rem 0.7rem;
  border: 1px solid var(--surface-border);
  border-radius: 4px;
  background: var(--surface-card, var(--surface-ground));
  color: var(--primary-color);
  cursor: pointer;
}

.choices button.new {
  color: var(--text-color);
}

.rename {
  position: absolute;
  box-sizing: border-box;
  font: inherit;
  font-weight: 600;
  padding: 0 0.3rem;
  border: 2px solid var(--primary-color);
  border-radius: 3px;
  background: var(--surface-card, var(--surface-ground));
  color: var(--text-color);
}

.hint {
  padding: 0.2rem 0.6rem;
  border-top: 1px solid var(--surface-border);
  font-size: 0.72rem;
  color: var(--text-color-secondary);
}
</style>
