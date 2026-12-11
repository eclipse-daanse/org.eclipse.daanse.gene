<script setup lang="ts">
/**
 * The context view - main area of the CWM editor (PH-1, PH-2, PH-6).
 *
 * A header with the hierarchy breadcrumb to the context object, the flow
 * breadcrumb of visited objects, the jumps up/back/forward and "set as
 * context object". Below it one ObjectRow per object under the context
 * object, depth first.
 *
 * The context object starts as the container of the object selected in the
 * tree. Selecting an object outside of it moves the context to that object's
 * container, so the selection always has its row.
 */
import { computed, inject, nextTick, onBeforeUnmount, reactive, ref, toRaw, watch } from 'tsm:vue'
import ContextObjectRow from './ContextObjectRow.vue'
import ElementDetail from './ElementDetail.vue'
import ContextHeader from './ContextHeader.vue'
import RowSkeleton from './RowSkeleton.vue'
import FieldRulesHost from './FieldRulesHost.vue'
import { children, contextRows, contextUp, filterRows, isInside, parentOf, pathTo, rowMode, visibleRows } from '../composables/contextView'
import { attr, slug } from '../composables/documentation'
import { provideCwmEditing } from '../composables/editingProvider'
import { CWM_TAB_STATE, createTabState } from '../composables/tabState'
import { childrenDefault, outlineNumbers } from '../composables/taggedValues'
import { numbering } from '../composables/toolbar'

const props = defineProps<{
  context: any
  /** A fixed context object: the view stays on it, a selection elsewhere does not move it */
  root?: any
  /** Only rows whose object passes, as a tree of their own (one aspect, e.g. responsible parties) */
  rowFilter?: (object: any) => boolean
  /** Rows as heads only at first (default) - off for a view of one element in full */
  startOutline?: boolean
  /**
   * An object picked inside the view that has no row here (a responsible
   * party named in a description's fields, seen from the handbook): the tab
   * may open it where it belongs. True when it did; the view then leaves its
   * own selection alone.
   */
  elsewhere?: (object: any) => boolean
  /** One element in full over the whole pane (ElementDetail), not as rows */
  single?: boolean
}>()

const emit = defineEmits<{
  /** The object of the topmost visible row, for the tree to mark (PH-3) */
  'top-object': [object: any]
}>()

/** How many visited objects the flow breadcrumb keeps */
const FLOW_LENGTH = 8

const version = computed<number>(() => props.context.version?.value ?? 0)
const selected = computed(() => toRaw(props.context.selectedObject?.value ?? null))

// The context object and the flow of visited objects are the tab's: the modeling view shares them
const tabState = inject(CWM_TAB_STATE, null) ?? createTabState()
const contextObject = tabState.contextObject
const visited = tabState.visited
const collapsed = reactive(new Set<any>())
const rootEl = ref<HTMLElement | null>(null)

const rows = computed(() => {
  void version.value
  const all = contextObject.value ? contextRows(contextObject.value) : []
  return props.rowFilter ? filterRows(all, props.rowFilter) : all
})
/** Children of a folded element opened one by one - they show in full, the others as heads */
const opened = reactive(new Set<any>())
/** Elements closed with their "−": only their name shows, their children not at all - "+" shows them again */
const shut = reactive(new Set<any>())
const shownRows = computed(() =>
  visibleRows(rows.value, collapsed, opened).filter(r => shut.size === 0 || !r.ancestors.some(a => shut.has(a)))
)
/*
 * Outline: every row as its head, nothing hidden - the whole tree at a
 * glance. A row opened on its own (its chevron) shows in full meanwhile.
 * On by default: a view starts as an overview, rows open on demand.
 */
const outline = ref(props.startOutline ?? true)
const headRows = computed(() => new Set(shownRows.value
  .filter(r => shut.has(r.object) || (outline.value ? !opened.has(r.object) : rowMode(r, collapsed, opened) === 'head'))
  .map(r => r.object)))

function toggleOutline(): void {
  outline.value = !outline.value
  opened.clear()
}

function toggleShut(o: any): void {
  if (shut.has(o)) shut.delete(o)
  else shut.add(o)
}

/*
 * Children folded at first: the tag gene.children = collapsed. Applied when a
 * row is first seen and whenever its tag changes; folding by hand in between
 * stays as it is.
 */
let appliedDefaults = new WeakMap<object, string>()
watch(rows, list => {
  for (const r of list) {
    if (!r.hasChildren) continue
    const wanted = childrenDefault(r.object)
    if (appliedDefaults.get(r.object) === wanted) continue
    const first = !appliedDefaults.has(r.object)
    appliedDefaults.set(r.object, wanted)
    if (wanted === 'collapsed') collapsed.add(r.object)
    else if (!first) collapsed.delete(r.object)
  }
}, { immediate: true })

/* Outline numbers on the rows - switched on in the toolbar, kept per browser */
const numbers = computed(() => (numbering.value ? outlineNumbers(rows.value) : new Map<any, string>()))

/**
 * Width of the widest type name on the page, in px (as the tags set it:
 * 0.68rem, semibold). All type tags take it, so the numbers before them
 * stand in one column.
 */
let measure: CanvasRenderingContext2D | null = null
const kindWidth = computed(() => {
  measure ??= document.createElement('canvas').getContext('2d')
  if (!measure) return 0
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  measure.font = `600 ${0.68 * rem}px ${getComputedStyle(document.body).fontFamily}`
  const kinds = new Set(rows.value.map(r => r.kind))
  return Math.ceil(Math.max(0, ...[...kinds].map(k => measure!.measureText(k).width)))
})

/*
 * Rendering many rows blocks the page for a moment. Before that the view
 * shows a loading animation for a frame: when the editor opens, and when the
 * context moves to an object with many descendants.
 */
const BIG_CONTEXT = 60
const rowsReady = ref(false)
let firstContext = true

function descendantsExceed(o: any, limit: number): boolean {
  let n = 0
  const stack = [toRaw(o)]
  while (stack.length) {
    const x = stack.pop()
    for (const c of children(x)) {
      if (++n > limit) return true
      stack.push(c)
    }
  }
  return false
}

watch(contextObject, o => {
  if (!o) return
  if (!firstContext && !descendantsExceed(o, BIG_CONTEXT)) {
    rowsReady.value = true
    return
  }
  firstContext = false
  rowsReady.value = false
  // Two frames: the animation gets painted before the rows block the page
  requestAnimationFrame(() => requestAnimationFrame(() => { rowsReady.value = true }))
}, { immediate: true })

/** Indentation of the placeholders while the view loads - like a small tree */
const SKELETON_DEPTHS = [0, 1, 2, 2, 1, 2, 3, 1]

/* ── virtual rows ────────────────────────────────────────────────── */

/*
 * Only the rows near the viewport are in the DOM. A row is a small form -
 * fields, tables, text, rail - and a large file has thousands of them; drawn
 * in full, the page spent most of a minute building and styling them.
 *
 * Every row's height is measured once it is drawn and remembered by its key;
 * until then an estimate stands in. Spacers before and after the drawn rows
 * keep the scroll height, so the scrollbar and a jump to a row work as if
 * all rows were there. Rows above the viewport that turn out taller or
 * shorter than estimated shift the content; the browser's scroll anchoring
 * keeps what is on screen in place.
 */
const ESTIMATED_ROW_HEIGHT = 120
/** Rows within this distance of the viewport are drawn too, so scrolling finds them ready */
const OVERSCAN_PX = 800

/** Measured heights by row key, kept across contexts */
const heights = new Map<string, number>()
/** Bumped when a measurement changes, so the offsets recompute */
const measuredVersion = ref(0)
const scrollTop = ref(0)
const viewportHeight = ref(0)
/** Where the rows begin inside the scroll content - below the header */
const rowsTop = ref(0)
const rowsEl = ref<HTMLElement | null>(null)

/** The top of every row relative to the rows container, plus the total at the end */
const offsets = computed(() => {
  void measuredVersion.value
  const list = shownRows.value
  const out = new Float64Array(list.length + 1)
  for (let i = 0; i < list.length; i++) {
    out[i + 1] = out[i]! + (heights.get(list[i]!.key) ?? ESTIMATED_ROW_HEIGHT)
  }
  return out
})
const totalHeight = computed(() => offsets.value[offsets.value.length - 1] ?? 0)

/** The last row whose top lies at or above y - rows are in order, so a binary search */
function indexAt(y: number): number {
  const o = offsets.value
  let lo = 0
  let hi = o.length - 2
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (o[mid]! <= y) lo = mid
    else hi = mid - 1
  }
  return Math.max(0, lo)
}

/** The drawn rows: those in the viewport and the overscan around it */
const range = computed(() => {
  const count = shownRows.value.length
  if (!count) return { start: 0, end: 0 }
  const top = scrollTop.value - rowsTop.value
  const start = indexAt(Math.max(0, top - OVERSCAN_PX))
  const end = Math.min(count, indexAt(Math.max(0, top + viewportHeight.value + OVERSCAN_PX)) + 1)
  return { start, end }
})
const windowRows = computed(() => shownRows.value.slice(range.value.start, range.value.end))

/** Reads where the viewport is; the rows follow through `range` */
function updateViewport(): void {
  const root = rootEl.value
  if (!root) return
  scrollTop.value = root.scrollTop
  viewportHeight.value = root.clientHeight
  const rows = rowsEl.value
  if (rows) rowsTop.value = rows.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop
}

/* Each drawn row is measured; a change of its height moves the rows below it */
const rowEls = new Map<string, HTMLElement>()
const measurer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => {
  let changed = false
  for (const entry of entries) {
    const key = (entry.target as HTMLElement).dataset.rowKey
    if (!key) continue
    const height = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height
    if (height > 0 && heights.get(key) !== height) {
      heights.set(key, height)
      changed = true
    }
  }
  if (changed) measuredVersion.value++
})

/** The ref of a drawn row: observed while it is in the DOM */
function observeRow(key: string, instance: any): void {
  const el = instance?.$el as HTMLElement | undefined
  const known = rowEls.get(key)
  if (el === known) return
  if (known) {
    measurer?.unobserve(known)
    rowEls.delete(key)
  }
  if (el && el.nodeType === 1) {
    rowEls.set(key, el)
    measurer?.observe(el)
  }
}

/* The viewport itself may change size - a resized panel, the glossary beside */
const viewportWatcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => updateViewport())
watch(rootEl, (el, old) => {
  if (old) viewportWatcher?.unobserve(old)
  if (el) viewportWatcher?.observe(el)
  updateViewport()
})
watch(rowsEl, () => updateViewport())

/** Scrolls so the row of o is drawn and lies at the top; its exact place follows once it is measured */
function ensureRendered(o: any): void {
  const target = o ? rowObjectFor(o) : null
  const index = target ? shownRows.value.findIndex(r => r.object === target) : -1
  if (index < 0) return
  const { start, end } = range.value
  if (index >= start && index < end) return
  const root = rootEl.value
  if (!root) return
  root.scrollTop = rowsTop.value + offsets.value[index]!
  updateViewport()
}

// A new context starts at the top
watch(contextObject, () => {
  rootEl.value?.scrollTo({ top: 0 })
  updateViewport()
})
watch([rowsReady, shownRows], () => { void nextTick(updateViewport) })

/** A jump asked for before the rows were there; done once they are */
let pendingJump: { object: any; gently: boolean } | null = null

watch(rowsReady, async ready => {
  if (!ready || !pendingJump) return
  const { object, gently } = pendingJump
  pendingJump = null
  await nextTick()
  ensureRendered(object)
  await nextTick()
  jumpTo(object, gently)
})

onBeforeUnmount(() => {
  measurer?.disconnect()
  viewportWatcher?.disconnect()
})
/** Context line plus one slot per level, plus one for the deepest row's toggle */
const gutter = computed(() => rows.value.reduce((m, r) => Math.max(m, r.depth), 0) + 2)

/* ── field rule editor ─────────────────────────────────────────── */

/** The field rule dialog lives in a component of its own - opening it does not re-render the rows */
const fieldRulesHost = ref<{ open: (o?: any, attributeName?: string, from?: { path: string; name: string } | null) => void } | null>(null)

function openFieldRules(o?: any, attributeName?: string): void {
  fieldRulesHost.value?.open(o, attributeName, ruleSource(o))
}

// One way to change the model, the indexes once per version, validation (PH-4)
const { everything, modelClasses, ruleSource } = provideCwmEditing(props.context, {
  contextObject,
  setContext: (o: any) => setContext(o),
  select: (o: any) => select(o),
  openFieldRules,
  describe: () => `${rows.value.length} Zeilen`
})


function setContext(o: any): void {
  if (!o) return
  // A fixed root stays the context
  if (props.root && toRaw(o) !== toRaw(props.root)) return
  contextObject.value = toRaw(o)
  collapsed.clear()
  opened.clear()
  shut.clear()
  appliedDefaults = new WeakMap()
}

// A fixed root is the context from the start
watch(() => props.root, r => { if (r) setContext(r) }, { immediate: true })

/** A selection made inside this view: keep the view where it is, only bring the row into sight */
let selectingFromView = false

function select(o: any): void {
  if (!o) return
  if (props.rowFilter && props.elsewhere && !rowObjectFor(toRaw(o)) && props.elsewhere(toRaw(o))) return
  selectingFromView = true
  props.context.selectObject?.(toRaw(o))
}

function toggle(o: any): void {
  if (collapsed.has(o)) collapsed.delete(o)
  else foldAll(o)
}

/** All children of o to heads - also those opened one by one */
function foldAll(o: any): void {
  collapsed.add(o)
  for (const r of rows.value) if (r.ancestors[r.ancestors.length - 1] === o) opened.delete(r.object)
}

/** Every element with children to its head - the toolbar's "Alle minimieren" */
function collapseAll(): void {
  outline.value = false
  opened.clear()
  for (const r of rows.value) if (r.hasChildren) collapsed.add(r.object)
  void nextTick(() => rootEl.value?.scrollTo({ top: 0 }))
}

/** Everything in full again, closed elements and the outline included - "Alle maximieren" */
function expandAll(): void {
  outline.value = false
  collapsed.clear()
  opened.clear()
  shut.clear()
}

/** One child of a folded element: in full, or back to its head */
function toggleOpened(o: any): void {
  if (opened.has(o)) opened.delete(o)
  else opened.add(o)
}

/** The row that shows o: its own, or the nearest ancestor's (a column shows in its table) */
function rowObjectFor(o: any): any | null {
  const own = new Set(rows.value.map(r => r.object))
  for (let p = o; p; p = parentOf(p)) if (own.has(p)) return p
  return null
}

const selectedRowObject = computed(() => (selected.value ? rowObjectFor(selected.value) : null))

/* ── topmost visible row (PH-3) ─────────────────────────────────── */

let frame = 0
let lastTop: any = null

/** The first row whose bottom lies below the sticky header */
let settle = 0

/** The first row whose bottom lies below the sticky header - rows are in order, so a binary search */
function reportTopRow(): void {
  frame = 0
  const root = rootEl.value
  if (!root) return
  const headerBottom = root.querySelector('.header')?.getBoundingClientRect().bottom ?? root.getBoundingClientRect().top
  const els = root.querySelectorAll<HTMLElement>('.rows > [data-wire-kind="LIST"]')
  let lo = 0
  let hi = els.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (els[mid]!.getBoundingClientRect().bottom > headerBottom + 1) {
      found = mid
      hi = mid - 1
    } else {
      lo = mid + 1
    }
  }
  if (found < 0) return
  // The drawn rows start at range.start (see "virtual rows")
  const top = shownRows.value[range.value.start + found]?.object ?? null
  if (top === lastTop) return
  lastTop = top
  // The tree follows once scrolling rests - marking it on every frame makes scrolling heavy
  clearTimeout(settle)
  settle = window.setTimeout(() => emit('top-object', top), 150)
}

function onScroll(): void {
  // The viewport first: rows drawn for the new position are what reportTopRow looks at
  updateViewport()
  if (!frame) frame = requestAnimationFrame(reportTopRow)
}

onBeforeUnmount(() => {
  if (frame) cancelAnimationFrame(frame)
  clearTimeout(settle)
})

// A new context or other rows change what is on top
watch(shownRows, () => { lastTop = null; void nextTick(reportTopRow) })

watch(selected, async (o) => {
  if (!o) return
  // Flow breadcrumb: most recent last, no duplicates
  visited.value = [...visited.value.filter(v => v !== o), o].slice(-FLOW_LENGTH)
  if (!props.root && (!contextObject.value || (o !== contextObject.value && !isInside(o, contextObject.value)))) {
    // A root object shows with its siblings: the file is the context
    setContext(contextUp(o) ?? o)
  }
  const fromView = selectingFromView
  selectingFromView = false
  // Rows of collapsed ancestors would hide the selection
  for (const a of pathTo(o)) collapsed.delete(a)
  await nextTick()
  if (!rowsReady.value) {
    pendingJump = { object: o, gently: fromView }
    return
  }
  ensureRendered(o)
  await nextTick()
  jumpTo(o, fromView)
}, { immediate: true })

/**
 * Brings the object into view. Picked in the tree, its row moves to the top;
 * a column or attribute shown inside its table's or class's row is scrolled
 * to and flashed. Picked inside the view, the row only comes into sight.
 */
function jumpTo(o: any, gently: boolean, attempt = 0): void {
  const target = selectedRowObject.value
  const row = target ? shownRows.value.find(r => r.object === target) : null
  if (!row) {
    if (!gently && o === contextObject.value) rootEl.value?.scrollTo({ top: 0 })
    return
  }
  const rowId = `cwm.Editor.ContextView.ObjectRow@${row.slug}`
  // By its key: objects of the same class and name share the test id (e.g. one "library" per model)
  const rowEl = rootEl.value?.querySelector<HTMLElement>(`[data-row-key="${row.key}"]`)
  if (!rowEl) {
    /*
     * The first scroll went by estimated row heights; once the rows above
     * were measured, the row lay outside the drawn ones again. Scroll anew
     * and look again - a few times at most.
     */
    if (attempt >= 8) return
    ensureRendered(o)
    void nextTick(() => requestAnimationFrame(() => jumpTo(o, gently, attempt + 1)))
    return
  }
  // A column or attribute inside the row's table
  const name = slug(String(attr(o, 'name') ?? ''))
  const inner = target !== o && parentOf(o) === target
    ? rowEl.querySelector<HTMLElement>(`[data-testid="${rowId}.Row.Body.Columns.Row@${name}"], [data-testid="${rowId}.Row.Body.Attributes.Row@${name}"], [data-testid="${rowId}.Row.Body.Ends.Row@${name}"]`)
    : null
  if (gently) {
    (inner ?? rowEl).scrollIntoView({ block: 'nearest' })
    return
  }
  if (inner) {
    inner.scrollIntoView({ block: 'center' })
    inner.classList.remove('cwm-flash')
    void inner.offsetWidth // restart the animation
    inner.classList.add('cwm-flash')
  } else {
    rowEl.scrollIntoView({ block: 'start' })
    settleJump(o, row.key)
  }
}

/** The jump being settled - a newer jump, another selection or the user's hand ends it */
let settleTimer = 0
let stopSettle: () => void = () => {}

/**
 * Rows drawn around the target are measured right after the jump; taller
 * than estimated, they push the target down again, and a far jump may land
 * among rows that are not the target's. For a short while after a jump the
 * target is checked every few frames and brought back to the top - until
 * the user wheels, types or points into the view.
 */
function settleJump(o: any, key: string): void {
  stopSettle()
  const root = rootEl.value
  if (!root) return
  const until = performance.now() + 1400
  const stop = () => {
    window.clearInterval(settleTimer)
    for (const ev of USER_EVENTS) root.removeEventListener(ev, stop)
    stopSettle = () => {}
  }
  stopSettle = stop
  for (const ev of USER_EVENTS) root.addEventListener(ev, stop, { passive: true })
  settleTimer = window.setInterval(() => {
    const current = selected.value
    if (performance.now() > until || (current && current !== o)) { stop(); return }
    const el = root.querySelector<HTMLElement>(`[data-row-key="${key}"]`)
    const headerBottom = root.querySelector('.header')?.getBoundingClientRect().bottom ?? root.getBoundingClientRect().top
    if (!el) ensureRendered(o)
    else if (Math.abs(el.getBoundingClientRect().top - headerBottom) > 4) el.scrollIntoView({ block: 'start' })
  }, 60)
}

/** What the user does to move the view on their own */
const USER_EVENTS = ['wheel', 'keydown', 'pointerdown', 'touchstart'] as const

onBeforeUnmount(() => stopSettle())

/** For the tab: make an object the context and start at the top */
function showAsContext(o: any): void {
  setContext(o)
  void nextTick(() => rootEl.value?.scrollTo({ top: 0 }))
}

defineExpose({
  setContext: showAsContext,
  openFieldRules: () => openFieldRules(),
  collapseAll,
  expandAll,
  toggleOutline,
  outlineOn: () => outline.value,
  objects: everything,
  modelClasses
})
</script>

<template>
  <div ref="rootEl" class="cwm-context-view" :class="{ single }" data-testid="cwm.Editor.ContextView" @scroll.passive="onScroll">
    <ContextHeader
      :context-object="contextObject"
      :selected="selected"
      :visited="visited"
      test-id="cwm.Editor.ContextView.Header"
      @set-context="setContext"
      @select="select"
    >
      <slot name="tools" />
    </ContextHeader>

    <FieldRulesHost ref="fieldRulesHost" :classes="() => modelClasses" />

    <div v-if="!contextObject" class="empty">
      <i class="pi pi-sitemap"></i>
      <p>Ein Element im Baum wählen — die Ansicht zeigt dann alles in seiner Umgebung.</p>
    </div>
    <!-- One element in full: its own layout, over the whole pane (an element only - before a pick the root is the resource) -->
    <ElementDetail v-else-if="single && typeof contextObject?.eClass === 'function'" :object="contextObject" :version="version" @select="select" />
    <!-- Loading: placeholders shaped like the rows to come -->
    <div v-else-if="!rowsReady" class="rows skeletons" data-testid="cwm.Editor.ContextView.Loading" role="status" aria-label="Ansicht wird aufgebaut">
      <RowSkeleton v-for="(d, n) in SKELETON_DEPTHS" :key="n" :depth="d" :lines="n % 3 === 0 ? 3 : 2" />
    </div>
    <div v-else ref="rowsEl" class="rows" :style="{ '--cwm-kind-width': `${kindWidth}px` }">
      <!-- Stands in for the rows above the drawn ones (see "virtual rows") -->
      <div class="spacer" :style="{ height: `${offsets[range.start]}px` }" aria-hidden="true"></div>
      <ContextObjectRow
        v-for="(row, i) in windowRows"
        :key="row.key"
        :ref="(instance: any) => observeRow(row.key, instance)"
        :row="row"
        :prev-depth="shownRows[range.start + i - 1]?.depth ?? -1"
        :next-depth="shownRows[range.start + i + 1]?.depth ?? -1"
        :context="contextObject"
        :gutter="gutter"
        :expanded="!collapsed.has(row.object)"
        :selected="row.object === selectedRowObject"
        :number="numbers.get(row.object)"
        :head="headRows.has(row.object)"
        :opened="opened.has(row.object)"
        :parent-folded="outline || collapsed.has(row.ancestors[row.ancestors.length - 1])"
        :numbering="numbering"
        :version="version"
        @toggle="toggle(row.object)"
        @toggle-opened="toggleOpened(row.object)"
        :shut="shut.has(row.object)"
        @toggle-shut="toggleShut(row.object)"
        @select="select"
      />
      <!-- And for the rows below -->
      <div class="spacer" :style="{ height: `${totalHeight - offsets[range.end]}px` }" aria-hidden="true"></div>
    </div>
  </div>
</template>

<style>
/* A column or attribute row jumped to from the tree; not scoped - it lives in a child table */
@keyframes cwm-flash {
  from { background: color-mix(in srgb, var(--primary-color) 30%, transparent); }
  to { background: transparent; }
}

.cwm-flash {
  animation: cwm-flash 1.5s ease-out;
}
</style>

<style scoped>
/* Not "context-view": Monaco styles that class globally (position: absolute) */
.cwm-context-view {
  /*
   * The type scale of the element view; the row parts take their sizes from
   * here. Two sizes below the titles: text - names, values, prose, references,
   * tables - and small - section heads, column heads, types, paths, actions.
   * Labels differ from values by colour, not by size. Prose - a description's
   * text - reads a step larger.
   */
  --cwm-fs-title-1: 1.15rem;
  --cwm-fs-title-2: 1rem;
  --cwm-fs-title-3: 0.92rem;
  --cwm-fs-prose: 0.95rem;
  --cwm-fs-text: 0.85rem;
  --cwm-fs-small: 0.72rem;
  height: 100%;
  overflow: auto;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
}

/* One element in full: header and element fill the pane, the element's action bar sits at the foot - no extra scroll */
.cwm-context-view.single {
  display: flex;
  flex-direction: column;
}

.rows {
  /* A little room to the document's top and left edge */
  padding: 5px 0.75rem 2rem calc(0.25rem + 5px);
}

/* Only the rows near the viewport are drawn (see "virtual rows"); the
   spacers hold the place of the others. Menus, dialogs and popups of a row
   are teleported to the page, since a row clips what reaches outside it. */
.rows > .spacer {
  flex: none;
}

.empty {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  color: var(--text-color-secondary);
  text-align: center;
}

.empty i {
  font-size: 2rem;
}

</style>
