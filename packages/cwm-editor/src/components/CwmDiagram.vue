<script setup lang="ts">
/**
 * The diagram of a row's object, drawn by the generic renderer of
 * ui-diagram-preview. Which diagram, from which root and focused on which
 * objects, the definitions' bindings decide; the object itself is the main
 * object. A click on a node selects its object.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, toRaw, watch } from 'tsm:vue'
import { DiagramRenderer, nodeId, presetsOf, useElkLayout } from 'ui-diagram-preview'
import { diagramFor } from '../composables/cwmDiagram'

const props = defineProps<{
  object: any
  /** Fill the given space (Vollbild); otherwise the area takes the graph's proportions */
  fill?: boolean
  /** The object marked as main object; none = the diagram's own object */
  highlight?: any
  /** Rows (columns, attributes …) are picked on their own and marked when they are `highlight` */
  selectableRows?: boolean
  /** The name of an object to edit in place with a double click; null where it has none */
  nameOf?: (object: any) => string | null
  /** A plus at each node and row: `add` with its object and where it was clicked */
  addable?: boolean
  /** Zoom buttons and an overview map of where the view is in the diagram (Vollbild) */
  navigator?: boolean
}>()

const emit = defineEmits<{ select: [object: any]; open: [object: any]; rename: [object: any, value: string]; add: [object: any, row: boolean, x: number, y: number] }>()

/** The object a row stands for: found under the node's object by its id; the node's own row stands for the node */
function rowObject(rowObjId: string, nodeObj: any): any {
  const owner = toRaw(nodeObj)
  if (!rowObjId.includes('::')) {
    const all = owner?.eAllContents?.()
    for (const x of all ? [...all] : []) if (nodeId(x) === rowObjId) return x
  }
  return owner
}

const definition = shallowRef<any | null>(null)
const loading = ref(true)

const root = shallowRef<any[] | null>(null)
const focus = shallowRef<any[] | null>(null)

watch(() => toRaw(props.object), async o => {
  loading.value = true
  const d = await diagramFor(o)
  definition.value = d?.definition ?? null
  root.value = d?.roots ?? null
  focus.value = d?.focus ?? null
  loading.value = false
}, { immediate: true })

/** The row's own object is the main object - marked even when it is the container - unless another is named */
const highlightId = computed(() => nodeId(toRaw(props.highlight ?? props.object)))

/* Detail level: the definition's presets; "full" when it has one, else the first */
const variants = computed(() => presetsOf(definition.value))
const chosen = ref<string | undefined>(undefined)
watch(variants, list => {
  if (!list.some(v => v.name === chosen.value)) chosen.value = (list.find(v => v.name === 'full') ?? list[0])?.name
}, { immediate: true })

const { laidOut, nodeIndex, edgeMeta, renderVersion, portNodeMap, layoutPending, layoutError } = useElkLayout(definition, root, chosen, focus)

const renderer = ref<any>(null)

const container = ref<HTMLElement | null>(null)

/* In the row the area follows the graph's proportions - as large as the width allows - within bounds */
const sizeStyle = computed(() => {
  const g = laidOut.value
  if (props.fill || !g?.width || !g?.height) return {}
  return { aspectRatio: `${g.width} / ${g.height}`, height: 'auto' }
})

/** Every node of the laid-out graph in diagram units, containers before what they hold */
const nodeRects = computed(() => {
  const out: { x: number; y: number; w: number; h: number; depth: number }[] = []
  const walk = (parent: any, offX: number, offY: number, depth: number) => {
    for (const c of parent.children ?? []) {
      const x = offX + (c.x ?? 0)
      const y = offY + (c.y ?? 0)
      out.push({ x, y, w: c.width ?? 0, h: c.height ?? 0, depth })
      walk(c, x, y, depth + 1)
    }
  }
  if (laidOut.value) walk(laidOut.value, 0, 0, 0)
  return out
})

/** The graph's extent with a margin all round, so nothing touches the edge */
const bounds = computed(() => {
  const list = nodeRects.value
  if (!list.length) return null
  const pad = 24
  const minX = Math.min(...list.map(r => r.x))
  const minY = Math.min(...list.map(r => r.y))
  const maxX = Math.max(...list.map(r => r.x + r.w))
  const maxY = Math.max(...list.map(r => r.y + r.h))
  return { x: minX - pad, y: minY - pad, w: maxX - minX + 2 * pad, h: maxY - minY + 2 * pad }
})

/* Fit the whole graph into the area - once it is laid out and shown, and again when the area changes size (Vollbild) */
async function fit(): Promise<void> {
  if (!laidOut.value || layoutPending.value) return
  await nextTick()
  // Wait until the renderer has drawn the graph and the area has its size
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  if (!laidOut.value || layoutPending.value) return
  const r = renderer.value
  const el = container.value
  const b = bounds.value
  if (!r || !el || el.clientWidth === 0 || !b) return
  r.fitToContent(b, el.clientWidth, el.clientHeight)
}

/* ── navigator: zoom buttons and the overview map ── */

/** The area's size, for the view's frame in the map */
const areaSize = ref({ w: 0, h: 0 })

/** The renderer's view (pan and scale) - reactive */
const view = computed<{ x: number; y: number; scale: number } | null>(() => renderer.value?.view ?? null)

const zoomPercent = computed(() => Math.round((view.value?.scale ?? 1) * 100))

/** Zoom around the area's centre */
function zoomTo(scale: number): void {
  const v = view.value
  if (!v) return
  const s = Math.max(0.1, Math.min(5, scale))
  const cx = areaSize.value.w / 2
  const cy = areaSize.value.h / 2
  v.x = cx - (cx - v.x) * (s / v.scale)
  v.y = cy - (cy - v.y) * (s / v.scale)
  v.scale = s
}

/** The part of the diagram in sight, in diagram units */
const viewFrame = computed(() => {
  const v = view.value
  if (!v || !areaSize.value.w) return null
  return { x: -v.x / v.scale, y: -v.y / v.scale, w: areaSize.value.w / v.scale, h: areaSize.value.h / v.scale }
})

/** The map only helps while part of the diagram is out of sight */
const allInSight = computed(() => {
  const f = viewFrame.value
  const b = bounds.value
  if (!f || !b) return true
  const tol = 2
  return f.x <= b.x + tol && f.y <= b.y + tol && f.x + f.w >= b.x + b.w - tol && f.y + f.h >= b.y + b.h - tol
})

const minimap = ref<SVGSVGElement | null>(null)
let mapDragging = false

/** Centres the view on the point of the map under the pointer */
function centreOnMap(e: PointerEvent): void {
  const svg = minimap.value
  const v = view.value
  const m = svg?.getScreenCTM()
  if (!svg || !v || !m) return
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
  v.x = areaSize.value.w / 2 - p.x * v.scale
  v.y = areaSize.value.h / 2 - p.y * v.scale
}

function onMapDown(e: PointerEvent): void {
  mapDragging = true
  ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
  centreOnMap(e)
}

function onMapMove(e: PointerEvent): void {
  if (mapDragging) centreOnMap(e)
}

function onMapUp(): void {
  mapDragging = false
}

/*
 * Fitted once per diagram: an edit (a new name, a new column) lays the graph
 * out anew but keeps the zoom and place the user chose
 */
let fitted = false
watch(() => [toRaw(props.object), definition.value, chosen.value], () => { fitted = false })
watch([laidOut, layoutPending], () => {
  if (fitted || !laidOut.value || layoutPending.value) return
  fitted = true
  void fit()
})

let resizeObserver: ResizeObserver | null = null
onMounted(() => {
  resizeObserver = new ResizeObserver(() => {
    if (container.value) areaSize.value = { w: container.value.clientWidth, h: container.value.clientHeight }
    void fit()
  })
  if (container.value) resizeObserver.observe(container.value)
})
onBeforeUnmount(() => resizeObserver?.disconnect())
</script>

<template>
  <div ref="container" class="cwm-diagram" :class="{ fill }" :style="sizeStyle">
    <select
      v-if="variants.length > 1"
      v-model="chosen"
      class="variant"
      aria-label="Detailstufe"
      title="Detailstufe des Diagramms"
      data-testid="cwm.Editor.Diagram.Variant"
    >
      <option v-for="v in variants" :key="v.name" :value="v.name">{{ v.label }}</option>
    </select>
    <!-- Loading: placeholder boxes where the diagram's nodes will be -->
    <div v-if="loading || layoutPending" class="state skeleton" role="status" aria-label="Diagramm wird gezeichnet">
      <span class="node" style="left: 8%; top: 14%; width: 22%; height: 30%"></span>
      <span class="node" style="left: 42%; top: 8%; width: 18%; height: 22%"></span>
      <span class="node" style="left: 70%; top: 20%; width: 22%; height: 34%"></span>
      <span class="node" style="left: 20%; top: 58%; width: 24%; height: 28%"></span>
      <span class="node" style="left: 56%; top: 62%; width: 20%; height: 24%"></span>
    </div>
    <div v-else-if="!definition || !root" class="state">Kein Diagramm verfügbar</div>
    <!-- The layout failed: say so, with the reason, instead of a skeleton that never ends -->
    <div v-else-if="layoutError" class="state error" role="alert" data-testid="cwm.Editor.Diagram.Error">
      <i class="pi pi-exclamation-triangle"></i>
      <span>Diagramm konnte nicht gezeichnet werden: {{ layoutError }}</span>
    </div>
    <DiagramRenderer
      v-show="!loading && !layoutPending && !layoutError && definition && root"
      ref="renderer"
      :laid-out="laidOut"
      :node-index="nodeIndex"
      :edge-meta="edgeMeta"
      :render-version="renderVersion"
      :port-node-map="portNodeMap"
      :highlight-id="highlightId"
      :wheel-zoom-needs-modifier="!fill"
      :selectable-rows="selectableRows"
      :rename-value="nameOf ? (n: any, id: string | null) => nameOf!(id ? rowObject(id, n) : toRaw(n)) : undefined"
      @navigate="o => emit('select', o)"
      @open="o => emit('open', o)"
      @navigate-row="(id: string, n: any) => emit('select', rowObject(id, n))"
      @open-row="(id: string, n: any) => emit('open', rowObject(id, n))"
      :addable="addable"
      @add="(n: any, id: string | null, x: number, y: number) => emit('add', id ? rowObject(id, n) : toRaw(n), !!id, x, y)"
      @rename="(n: any, id: string | null, v: string) => emit('rename', id ? rowObject(id, n) : toRaw(n), v)"
    />
    <!-- Bottom right: the overview map (while part of the diagram is out of sight), the zoom buttons below it -->
    <div v-if="navigator && !loading && !layoutPending && !layoutError && bounds" class="navigator" data-testid="cwm.Editor.Diagram.Navigator">
      <svg
        v-if="!allInSight"
        ref="minimap"
        class="minimap"
        :viewBox="`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`"
        preserveAspectRatio="xMidYMid meet"
        aria-label="Übersicht - klicken oder ziehen verschiebt die Ansicht"
        data-testid="cwm.Editor.Diagram.Minimap"
        @pointerdown="onMapDown"
        @pointermove="onMapMove"
        @pointerup="onMapUp"
        @pointercancel="onMapUp"
      >
        <rect v-for="(r, i) in nodeRects" :key="i" :x="r.x" :y="r.y" :width="r.w" :height="r.h" class="map-node" :class="{ inner: r.depth > 0 }" />
        <rect v-if="viewFrame" :x="viewFrame.x" :y="viewFrame.y" :width="viewFrame.w" :height="viewFrame.h" class="map-view" vector-effect="non-scaling-stroke" />
      </svg>
      <div class="zoom" role="group" aria-label="Zoom">
        <button type="button" title="Verkleinern" data-testid="cwm.Editor.Diagram.ZoomOut" @click="zoomTo((view?.scale ?? 1) / 1.25)"><i class="pi pi-minus"></i></button>
        <button type="button" class="percent" title="Auf 100 %" data-testid="cwm.Editor.Diagram.Zoom100" @click="zoomTo(1)">{{ zoomPercent }} %</button>
        <button type="button" title="Vergrößern" data-testid="cwm.Editor.Diagram.ZoomIn" @click="zoomTo((view?.scale ?? 1) * 1.25)"><i class="pi pi-plus"></i></button>
        <button type="button" title="Alles zeigen" data-testid="cwm.Editor.Diagram.Fit" @click="fit()"><i class="pi pi-expand"></i></button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.navigator {
  position: absolute;
  right: 0.75rem;
  bottom: 0.75rem;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.4rem;
}

.zoom {
  display: flex;
  border: 1px solid var(--surface-border);
  border-radius: 6px;
  overflow: hidden;
  background: var(--surface-card, var(--surface-ground));
  box-shadow: 0 2px 8px rgb(0 0 0 / 0.12);
}

.zoom button {
  min-width: 1.9rem;
  height: 1.7rem;
  padding: 0 0.4rem;
  border: none;
  border-right: 1px solid var(--surface-border);
  background: none;
  font: inherit;
  font-size: 0.72rem;
  color: var(--text-color);
  cursor: pointer;
}

.zoom button:last-child {
  border-right: none;
}

.zoom button:hover {
  color: var(--primary-color);
  background: color-mix(in srgb, var(--primary-color) 8%, transparent);
}

.zoom button i {
  font-size: 0.7rem;
}

.zoom .percent {
  min-width: 3.2rem;
  font-variant-numeric: tabular-nums;
}

.minimap {
  width: 200px;
  height: 130px;
  border: 1px solid var(--surface-border);
  border-radius: 6px;
  background: var(--surface-card, var(--surface-ground));
  box-shadow: 0 2px 8px rgb(0 0 0 / 0.12);
  cursor: pointer;
  touch-action: none;
}

.map-node {
  fill: color-mix(in srgb, var(--text-color) 14%, transparent);
  stroke: none;
}

.map-node.inner {
  fill: color-mix(in srgb, var(--text-color) 22%, transparent);
}

.map-view {
  fill: color-mix(in srgb, var(--primary-color) 12%, transparent);
  stroke: var(--primary-color);
  stroke-width: 1.5;
}

.cwm-diagram {
  position: relative;
  width: 100%;
  height: 20rem;
  min-height: 15rem;
  max-height: 75vh;
  overflow: hidden;
  border-radius: 4px;
  /* Lies on the row's card like the tables: a light tint, no black panel */
  background: color-mix(in srgb, var(--text-color) 3%, transparent);
  border: 1px solid var(--surface-border);
}

.cwm-diagram.fill {
  height: 100%;
  max-height: none;
}

/* The renderer brings its own ground colour; here the card shows through */
.cwm-diagram :deep(.diagram-svg) {
  background: transparent;
}

/* Group boxes (a package, DATENTYPEN): between the diagram ground and the classes' cards - a tint
   of the text colour read as a dark panel, the card's colour alone was too bright */
.cwm-diagram :deep(.frame-container) {
  fill: color-mix(in srgb, var(--surface-card, var(--surface-ground)) 50%, var(--surface-ground));
}

/* Detail level, top left above the graph */
.variant {
  position: absolute;
  top: 0.4rem;
  left: 0.4rem;
  z-index: 1;
  font: inherit;
  font-size: 0.75rem;
  padding: 0.1rem 0.3rem;
  color: var(--text-color);
  background: var(--surface-card, var(--surface-ground));
  border: 1px solid var(--surface-border);
  border-radius: 3px;
}

.state {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  font-size: 0.8rem;
  color: var(--text-color-secondary);
}

.state.error {
  padding: 0 1rem;
  text-align: left;
  color: var(--red-500, #ef4444);
  word-break: break-word;
}

/* Diagram placeholder: shimmering boxes */
.state.skeleton {
  display: block;
}

.state.skeleton .node {
  position: absolute;
  border-radius: 6px;
  background:
    linear-gradient(90deg, transparent 0, color-mix(in srgb, var(--surface-card, #fff) 60%, transparent) 50%, transparent 100%) 0 0 / 200% 100% no-repeat,
    color-mix(in srgb, var(--text-color) 7%, transparent);
  animation: cwm-diagram-shimmer 1.4s ease-in-out infinite;
}

@keyframes cwm-diagram-shimmer {
  from { background-position: -150% 0, 0 0; }
  to { background-position: 250% 0, 0 0; }
}

@media (prefers-reduced-motion: reduce) {
  .state.skeleton .node {
    animation: none;
  }
}
</style>
