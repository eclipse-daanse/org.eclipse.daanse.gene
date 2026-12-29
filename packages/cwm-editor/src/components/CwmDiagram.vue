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

/* Fit the whole graph into the area - once it is laid out and shown, and again when the area changes size (Vollbild) */
async function fit(): Promise<void> {
  if (!laidOut.value || layoutPending.value) return
  await nextTick()
  // Wait until the renderer has drawn the graph and the area has its size
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const g = laidOut.value
  if (!g || layoutPending.value) return
  const r = renderer.value
  const el = container.value
  if (!r || !el || el.clientWidth === 0) return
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
  // A margin all round, so nothing touches the edge
  const pad = 24
  r.fitToContent(
    { x: minX - pad, y: minY - pad, w: maxX - minX + 2 * pad, h: maxY - minY + 2 * pad },
    el.clientWidth,
    el.clientHeight
  )
}

watch([laidOut, layoutPending, renderVersion], () => { void fit() })

let resizeObserver: ResizeObserver | null = null
onMounted(() => {
  resizeObserver = new ResizeObserver(() => { void fit() })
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
  </div>
</template>

<style scoped>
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
