<script setup lang="ts">
/**
 * InstanceTree Component
 *
 * Tree view of EMF model instances (or Ecore elements in Metamodeler mode).
 * Supports drag-drop from Model Browser to create new instances.
 *
 * Uses EditorContext via inject() to support both:
 * - Instance Editor: shows .xmi instances
 * - Metamodeler: shows .ecore elements as instances of Ecore.ecore
 */

import { ref, shallowRef, computed, watch, inject, nextTick, toRaw, onBeforeUnmount } from 'tsm:vue'
import { Tree } from 'tsm:primevue'
import { Button } from 'tsm:primevue'
import { ContextMenu } from 'tsm:primevue'
import { Menu } from 'tsm:primevue'
import { Dialog } from 'tsm:primevue'
import { Dropdown } from 'tsm:primevue'
import { InputText } from 'tsm:primevue'
import { EDITOR_CONTEXT_KEY, type EditorContext } from '../context/editorContext'
import { createInstanceContext } from '../context/instanceContext'
import { useSharedViews, getTypeUri, getElementUri } from '../composables/useViews'
import type { InstanceTreeNode } from '../types'
import { getClassIconInfo } from '../types'
import { captionOf, documentationOf, intendedChildClassNames, isOfNamedKind } from '../composables/childHints'
import AddChildDialog from './AddChildDialog.vue'
import type { ChildOption, ClassInfo } from '../composables/childHints'
import type { EObject, EClass, EReference } from '@emfts/core'
import ViewsEditorDialog from './ViewsEditorDialog.vue'
import { originTooltip } from '../composables/resourceOrigin'
import { inProject, projectMetamodelsOf } from '../composables/projectMetamodels'

// Props - context can be provided by parent (for different perspectives)
const props = defineProps<{
  context?: EditorContext
  /** Test id per object entry; entries then also carry data-depth (containment depth) */
  nodeTestId?: (object: EObject) => string | undefined
  /**
   * An object to mark without selecting it - e.g. what another view is
   * showing. Its entry (or, if filtered out, its nearest shown ancestor's)
   * gets aria-current, its ancestors are expanded and it is scrolled into view.
   */
  currentObject?: EObject | null
  /**
   * Extra entries at the top of an object's context menu, from the view that
   * hosts the tree - e.g. "set as context object" in the CWM editor.
   */
  contextMenuExtras?: (object: EObject) => { label: string; icon?: string; disabled?: boolean; command: () => void }[]
  /**
   * The type as a tag behind the name instead of "Type: name" - for views
   * where the icon already says what an entry is.
   */
  typeAsTag?: boolean
  /** With typeAsTag: entries whose type needs no tag (the view's own kind, clear from its icon) */
  hideTypeTag?: (object: EObject) => boolean
  /** Entries the hosting view is not about - shown paler */
  nodeDimmed?: (object: EObject) => boolean
  /** Resources the hosting view filters out - shown paler */
  resourceDimmed?: (resource: any) => boolean
  /** Classes the hosting view is about - offered first under "Add Child", the rest by model */
  preferredClass?: (eClass: EClass) => boolean
  /**
   * An entry whose children lie in more than one containment feature shows
   * them under one group entry per feature (`feature`, `ownedElement` …), so
   * it is clear where each child hangs. Entries with one feature stay as they are.
   */
  groupByFeature?: boolean
  /**
   * A rule of the hosting view on where an object may live, beyond what the
   * metamodel's types allow: the reason it may not go into `container`
   * (null: the resource's top level), or null when it may. Moving and
   * pasting honour it - the object then stays where it was.
   */
  placementRule?: (object: EObject, container: EObject | null) => string | null
}>()

/** "Type: name" without the type, when the type goes into a tag */
function nameOf(node: any): string {
  const label = String(node.label ?? '')
  const type = typeOf(node)
  return type && label.startsWith(`${type}: `) ? label.slice(type.length + 2) : label
}

function typeOf(node: any): string {
  try { return String(toRaw(node.data)?.eClass?.()?.getName?.() ?? '') } catch { return '' }
}

const emit = defineEmits<{
  'object-select': [object: EObject | null]
  'object-create': [object: EObject]
  'object-delete': [object: EObject]
}>()

// TSM for service access
const tsm = inject<any>('tsm')

/*
 * The context comes from the tab: as a prop, or provided by the tab component
 * that renders this tree. Never from a global "current" context - that is what
 * let one tab's tree show up in another. Without a tab (the tree used on its
 * own) a context over the shared document is built as a last resort.
 */
const ctx = props.context
  ?? inject(EDITOR_CONTEXT_KEY, null)
  ?? createInstanceContext()
const eventBus = tsm?.getService('gene.eventbus') as any

/*
 * Events from the menu and the command palette. Only the tree of the tab in
 * front is mounted, so it is the one that answers - as long as the listeners
 * go with the tree. A tree left subscribed after its tab went to the back
 * would answer too, and create the instance in that other document.
 */
// "Create Instance": with a class name it is created right away, else the dialog asks
function onNewInstanceRequest(payload?: { className?: string }) {
  loadProjectMetamodels()
  const wanted = payload?.className
  if (wanted) {
    const match = availableClasses.value.find((cls: any) => cls.qualifiedName === wanted)
      ?? availableClasses.value.find((cls: any) => cls.name === wanted)
    if (match) {
      createRootOf(match)
      return
    }
  }
  openNewInstance()
}
// The header "+" opens a menu: New Instance / New Resource
function onAddMenuRequest(e: any) {
  loadProjectMetamodels()
  addMenu.value?.show?.(e)
}
eventBus?.on?.('show-new-instance-dialog', onNewInstanceRequest)
eventBus?.on?.('show-add-menu', onAddMenuRequest)
onBeforeUnmount(() => {
  eventBus?.off?.('show-new-instance-dialog', onNewInstanceRequest)
  eventBus?.off?.('show-add-menu', onAddMenuRequest)
})


// Helper to get name from ENamedElement - handles both native and DynamicEObject
function getElementName(element: any): string {
  if (!element) return 'unknown'
  // Try native getName first
  if (typeof element.getName === 'function') {
    const name = element.getName()
    if (name) return name
  }
  // DynamicEObject - try eGet
  try {
    const eClass = element.eClass?.()
    if (eClass) {
      const nameFeature = eClass.getEStructuralFeature?.('name')
      if (nameFeature) {
        const name = element.eGet?.(nameFeature)
        if (name) return String(name)
      }
    }
  } catch { /* ignore */ }
  // Try eSettings Map
  try {
    if (element.eSettings instanceof Map) {
      const name = element.eSettings.get('name')
      if (name) return String(name)
    }
  } catch { /* ignore */ }
  return 'unknown'
}

// Create reactive computed properties from the context
const ctxTreeNodes = computed(() => ctx.treeNodes.value)
const ctxSelectedKeys = computed({
  get: () => ctx.selectedKeys.value,
  set: (v) => { ctx.selectedKeys.value = v }
})
const ctxExpandedKeys = computed({
  get: () => ctx.expandedKeys.value,
  set: (v) => { ctx.expandedKeys.value = v }
})
const ctxSelectedObject = computed(() => ctx.selectedObject.value)

/*
 * Search: keeps the entries whose label matches, with the entries above
 * them; while searching, everything shown is expanded (as in the model browser).
 */
const search = ref('')
const searchQuery = computed(() => search.value.trim().toLowerCase())

function matchingNodes(nodes: any[], q: string): any[] {
  const out: any[] = []
  for (const n of nodes) {
    if (String(n.label ?? '').toLowerCase().includes(q)) {
      out.push(n)
      continue
    }
    const children = matchingNodes(n.children ?? [], q)
    if (children.length) out.push({ ...n, children })
  }
  return out
}

const filteredNodes = computed(() => (searchQuery.value ? matchingNodes(ctxTreeNodes.value, searchQuery.value) : ctxTreeNodes.value))

/* ── groups by containment feature (groupByFeature) ───────────────── */

/** The keys of the group entries shown now - open unless closed by hand */
const featureGroupKeys = new Set<string>()
const closedFeatureGroups = ref(new Set<string>())

/** The children of an entry, under one group entry per feature when they lie in several */
function groupByFeatureIn(nodes: any[]): any[] {
  return nodes.map(node => {
    if (!node.children?.length) return node
    const children = groupByFeatureIn(node.children)
    if (node.kind === 'resource') return { ...node, children }
    const byRef = new Map<any, any[]>()
    for (const child of children) {
      const ref = child.containmentRef ?? null
      if (!byRef.has(ref)) byRef.set(ref, [])
      byRef.get(ref)!.push(child)
    }
    if (byRef.size < 2) return { ...node, children }
    const groups = [...byRef].map(([ref, items]) => {
      const name = String(ref?.getName?.() ?? '')
      const key = `${node.key}::${name}`
      featureGroupKeys.add(key)
      return {
        kind: 'feature',
        key,
        label: name,
        ref,
        owner: node.data,
        count: items.length,
        children: items,
        leaf: false,
        selectable: false,
        draggable: false
      }
    })
    return { ...node, children: groups }
  })
}

const shownNodes = computed(() => {
  if (!props.groupByFeature) return filteredNodes.value
  featureGroupKeys.clear()
  return groupByFeatureIn(filteredNodes.value)
})

/** Expansion while searching: every entry above a hit */
const searchExpandedKeys = computed(() => {
  const keys: Record<string, boolean> = {}
  const walk = (nodes: any[]) => {
    for (const n of nodes) {
      if (n.children?.length && !String(n.label ?? '').toLowerCase().includes(searchQuery.value)) {
        keys[n.key] = true
        walk(n.children)
      }
    }
  }
  walk(shownNodes.value)
  return keys
})

const treeExpandedKeys = computed({
  get: () => {
    const base = searchQuery.value ? searchExpandedKeys.value : ctxExpandedKeys.value
    if (!props.groupByFeature) return base
    void shownNodes.value
    const open: Record<string, boolean> = { ...base }
    for (const key of featureGroupKeys) if (!closedFeatureGroups.value.has(key)) open[key] = true
    return open
  },
  set: (v: Record<string, boolean>) => {
    if (props.groupByFeature) {
      // Group entries keep their own open state; the rest goes to the tree
      const closed = new Set(closedFeatureGroups.value)
      const rest: Record<string, boolean> = {}
      for (const [k, on] of Object.entries(v ?? {})) if (!featureGroupKeys.has(k)) rest[k] = on as boolean
      for (const key of featureGroupKeys) { if (v?.[key]) closed.delete(key); else closed.add(key) }
      closedFeatureGroups.value = closed
      if (!searchQuery.value) ctxExpandedKeys.value = rest
      return
    }
    if (!searchQuery.value) ctxExpandedKeys.value = v
  }
})
const ctxSelectedNode = computed(() => ctx.selectedNode.value)
const ctxAllPackages = computed(() => ctx.allPackages.value)

/** Containment depth of an object: 0 for a root */
function depthOf(object: EObject): number {
  let depth = 0
  for (let c = toRaw(object).eContainer?.(); c; c = c.eContainer?.()) depth++
  return depth
}

function findNode(nodes: InstanceTreeNode[], object: EObject): InstanceTreeNode | null {
  for (const node of nodes) {
    if (node.data === object) return node
    const hit = node.children ? findNode(node.children as InstanceTreeNode[], object) : null
    if (hit) return hit
  }
  return null
}

/** The entry of the object - or, when a view filter hides it, of its nearest shown ancestor */
function entryFor(object: EObject | null | undefined): InstanceTreeNode | null {
  for (let o = object ? toRaw(object) : null; o; o = o.eContainer?.() ?? null) {
    const node = findNode(ctxTreeNodes.value as InstanceTreeNode[], o)
    if (node) return node
  }
  return null
}

const currentKey = computed(() => entryFor(props.currentObject)?.key ?? null)

// Mark the current object: expand its ancestors, scroll its entry into view
watch(() => props.currentObject, async (object) => {
  const node = entryFor(object)
  if (!node) return
  const expanded = { ...ctxExpandedKeys.value }
  let changed = false
  for (let p = node.parent; p; p = p.parent) {
    if (!expanded[p.key]) { expanded[p.key] = true; changed = true }
  }
  if (changed) ctxExpandedKeys.value = expanded
  await nextTick()
  treeContainerRef.value
    ?.querySelector(`[data-node-key="${CSS.escape(String(node.key))}"]`)
    ?.scrollIntoView({ block: 'nearest' })
})

// Context menu ref
const contextMenu = ref<InstanceType<typeof ContextMenu> | null>(null)

// Node captured on right-click — may be a resource node (which has no selectedNode)
const ctxMenuNode = ref<any>(null)

function onNodeContextMenu(node: any, event: MouseEvent) {
  if (node?.kind === 'feature') return
  loadProjectMetamodels()
  ctxMenuNode.value = node
  ctx.selectNode(node)
  handleContextMenu(event)
}

// ── Node drag-and-drop via PrimeVue Tree (draggableNodes / droppableNodes) ──
/**
 * PrimeVue's node-drop event does NOT expose the drop position (before/into/after);
 * `dropPosition` is internal to the node component. Derive the zone ourselves from
 * the pointer position relative to the target row, using the SAME thresholds as
 * PrimeVue's own drag-over (top 25% → before, bottom 25% → after, middle → into),
 * so the visual indicator (drop-line vs. into-box) matches what actually happens.
 */
function getDropZone(event: any): 'before' | 'into' | 'after' {
  const oe = event?.originalEvent
  const y = oe?.clientY
  const tgt = oe?.target as HTMLElement | undefined
  if (typeof y !== 'number' || !tgt?.closest) return 'after'
  const nodeEl = tgt.closest('.p-tree-node') as HTMLElement | null
  const rowEl = (nodeEl?.querySelector(':scope > .p-tree-node-content') as HTMLElement | null) || nodeEl
  const rect = rowEl?.getBoundingClientRect?.()
  if (!rect || !rect.height) return 'after'
  const rel = (y - rect.top) / rect.height
  if (rel < 0.25) return 'before'
  if (rel > 0.75) return 'after'
  return 'into'
}

// ── FLIP animation: after a reorder/move, glide rows to their new positions ──
const treeContainerRef = ref<HTMLElement | null>(null)

/** Snapshot each visible row's viewport position, keyed by node key. */
function captureRowRects(): Map<string, { top: number; left: number }> {
  const map = new Map<string, { top: number; left: number }>()
  const root = treeContainerRef.value
  if (!root) return map
  root.querySelectorAll<HTMLElement>('.tree-node[data-node-key]').forEach(el => {
    const key = el.getAttribute('data-node-key')
    const row = el.closest('.p-tree-node-content') as HTMLElement | null
    if (!key || !row) return
    const r = row.getBoundingClientRect()
    map.set(key, { top: r.top, left: r.left })
  })
  return map
}

/** FLIP: invert to the old positions, then play back to the new ones. */
async function animateReorder(first: Map<string, { top: number; left: number }>) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  await nextTick()
  const root = treeContainerRef.value
  if (!root) return
  const rows: HTMLElement[] = []
  root.querySelectorAll<HTMLElement>('.tree-node[data-node-key]').forEach(el => {
    const key = el.getAttribute('data-node-key')
    const row = el.closest('.p-tree-node-content') as HTMLElement | null
    if (!key || !row) return
    const prev = first.get(key)
    if (!prev) return
    const now = row.getBoundingClientRect()
    const dx = prev.left - now.left
    const dy = prev.top - now.top
    if (!dx && !dy) return
    // Invert: place the row where it used to be, without transition
    row.style.transition = 'none'
    row.style.transform = `translate(${dx}px, ${dy}px)`
    rows.push(row)
  })
  if (rows.length === 0) return
  // Force reflow so the inverted state is committed before playing
  void root.offsetHeight
  // Play: animate back to the natural (new) position
  for (const row of rows) {
    row.style.transition = 'transform 0.22s cubic-bezier(0.2, 0, 0, 1)'
    row.style.transform = ''
  }
  window.setTimeout(() => {
    for (const row of rows) {
      row.style.transition = ''
      row.style.transform = ''
    }
  }, 280)
}

// ── Drop validation feedback ────────────────────────────────────────────────
// Key of the row currently highlighted as an INVALID drop target (during drag).
const invalidDropKey = ref<string | null>(null)
// Transient message shown when a drop is rejected.
const dropMessage = ref<string | null>(null)
let dropMessageTimer: number | undefined

function showDropMessage(reason?: string) {
  dropMessage.value = reason || 'Verschieben an dieser Stelle nicht möglich.'
  if (dropMessageTimer) window.clearTimeout(dropMessageTimer)
  dropMessageTimer = window.setTimeout(() => { dropMessage.value = null }, 3000)
}

/** Find a tree node by its key by walking the current tree. */
function findTreeNode(key: string | null): any {
  if (!key) return null
  const stack = [...(ctxTreeNodes.value || [])]
  while (stack.length) {
    const n = stack.pop()
    if (!n) continue
    if (n.key === key) return n
    if (n.children) stack.push(...n.children)
  }
  return null
}

/** Resolve the object currently being dragged via PrimeVue's data-p-dragging marker. */
function resolveDraggingObject(): any {
  const root = treeContainerRef.value
  const src = root?.querySelector('.p-tree-node-content[data-p-dragging="true"]')
  const key = src?.querySelector('[data-node-key]')?.getAttribute('data-node-key') ?? null
  return findTreeNode(key)?.data ?? null
}

// Mark an object row red while hovering it during a drag when NEITHER inserting
// beside it NOR into it is possible (a fully invalid target).
function onNodeDragEnter(e: any) {
  const target = e?.node
  if (target?.kind === 'feature') {
    // A group entry takes what its owner takes in that feature
    const dragged = resolveDraggingObject()
    const ok = !!dragged && !refusal(dragged, target.owner) && ((ctx as any).canDropInto?.(dragged, target.owner)?.refs ?? []).some((r: any) => toRaw(r) === toRaw(target.ref))
    invalidDropKey.value = ok ? null : target.key
    return
  }
  if (!target || target.kind === 'resource' || !target.data) { invalidDropKey.value = null; return }
  const dragged = resolveDraggingObject()
  if (!dragged) { invalidDropKey.value = null; return }
  const beside = ((ctx as any).canMoveBeside?.(dragged, target.data)?.ok ?? true) && !refusal(dragged, containerBeside(target.data))
  const into = ((ctx as any).canDropInto?.(dragged, target.data)?.ok ?? false) && !refusal(dragged, target.data)
  invalidDropKey.value = (beside || into) ? null : target.key
}
function clearDragFeedback() { invalidDropKey.value = null }

/** The view's reason the object may not go into the container - or null */
function refusal(object: any, container: any): string | null {
  return props.placementRule ? props.placementRule(toRaw(object), container ? toRaw(container) : null) : null
}

/** The container an object would get placed beside `target` */
function containerBeside(target: any): any {
  return toRaw(target)?.eContainer?.() ?? null
}

/** The object on the clipboard, for the view's rule */
function clipboardObject(): any {
  return (ctx as any).clipboard?.value?.element ?? null
}

/** Perform a move + FLIP animation (snapshots positions just before the change). */
function performMove(fn: () => boolean) {
  const first = captureRowRects()
  if (fn()) animateReorder(first)
}

function onTreeNodeDrop(event: any) {
  clearDragFeedback()
  const dragNode = event?.dragNode
  const dropNode = event?.dropNode
  const draggedObj = dragNode?.data
  // Only object nodes are moved; resource and group nodes are not draggable
  if (!draggedObj || dragNode?.kind === 'resource' || dragNode?.kind === 'feature') return
  if (!dropNode || dropNode === dragNode) return

  // Dropped onto a feature group → into its owner, in that feature
  if (dropNode.kind === 'feature') {
    const no = refusal(draggedObj, dropNode.owner)
    if (no) { showDropMessage(no); return }
    const res = (ctx as any).canDropInto?.(draggedObj, dropNode.owner) ?? { ok: false, refs: [] }
    const ref = (res.refs ?? []).find((r: any) => toRaw(r) === toRaw(dropNode.ref))
    if (!ref) { showDropMessage(res.reason ?? `Passt nicht in „${dropNode.label}“.`); return }
    performMove(() => !!(ctx as any).moveInto?.(draggedObj, dropNode.owner, ref))
    return
  }

  // Dropped onto a resource → make it a root of that resource (any type allowed)
  if (dropNode.kind === 'resource') {
    const no = refusal(draggedObj, null)
    if (no) { showDropMessage(no); return }
    performMove(() => !!(ctx as any).moveToResource?.(draggedObj, dropNode.resource))
    return
  }
  if (!dropNode.data) return

  const zone = getDropZone(event)
  if (zone === 'into') {
    // Drop INTO the target as a child — resolve the containment reference.
    const no = refusal(draggedObj, dropNode.data)
    if (no) { showDropMessage(no); return }
    const res = (ctx as any).canDropInto?.(draggedObj, dropNode.data) ?? { ok: false, refs: [] }
    if (!res.ok) { showDropMessage(res.reason); return }
    if (res.refs.length === 1) {
      performMove(() => !!(ctx as any).moveInto?.(draggedObj, dropNode.data, res.refs[0]))
    } else {
      openIntoDialog(draggedObj, dropNode.data, res.refs)
    }
    return
  }

  // Dropped next to the target → reorder/move to that side (before/after)
  const check = (ctx as any).canMoveBeside?.(draggedObj, dropNode.data) ?? { ok: true }
  if (!check.ok) { showDropMessage(check.reason); return }
  const no = refusal(draggedObj, containerBeside(dropNode.data))
  if (no) { showDropMessage(no); return }
  performMove(() => !!(ctx as any).moveObjectBeside?.(draggedObj, dropNode.data, zone === 'after'))
}

/**
 * Tastenkürzel für die Zwischenablage (#63).
 *
 * Am Baum-Container statt am Dokument: Sonst griffe Strg+C auch, während
 * jemand in einem Eingabefeld Text kopiert. Eingabefelder werden zusätzlich
 * ausgenommen, weil der Fokus dort innerhalb des Containers liegen kann.
 */
/** Holt den Fokus in den Baum, damit Tastenkürzel dort ankommen. */
function focusTree(event: PointerEvent): void {
  const ziel = event.currentTarget as HTMLElement | null
  if ((event.target as HTMLElement)?.closest?.('input, textarea, [contenteditable="true"]')) return
  if (ziel && !ziel.contains(document.activeElement)) ziel.focus({ preventScroll: true })
}

function handleClipboardShortcut(event: KeyboardEvent): void {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return

  const ziel = event.target as HTMLElement | null
  if (ziel?.closest?.('input, textarea, [contenteditable="true"]')) return

  const taste = event.key.toLowerCase()
  const knoten = ctxSelectedNode.value
  const objekt = knoten?.data as any

  /*
   * Ist gerade ein Resource-Knoten ausgewählt? `selectNode` setzt dafür
   * selectedNode und selectedObject auf null und merkt sich nur die aktive
   * Resource — an den Knoten selbst kommt man hier also nicht. Die Auswahl
   * erkennt man daran, dass ein Schlüssel gesetzt, aber kein Objekt gewählt
   * ist. (Ohne diese Unterscheidung fiele Strg+V auf einer Resource ins
   * Leere, weil `knoten` null bleibt.)
   */
  const hatAuswahl = Object.keys((ctx as any).selectedKeys?.value ?? {}).length > 0
  const resource = (!knoten && hatAuswahl)
    ? ((ctx as any).activeResource?.value ?? null)
    : null

  if (taste === 'c' || taste === 'x') {
    if (!objekt) return
    if (taste === 'c') (ctx as any).copyToClipboard?.(objekt)
    else (ctx as any).cutToClipboard?.(objekt)
  } else if (taste === 'v') {
    if (resource) {
      if (!((ctx as any).canPasteIntoResource?.(resource)?.ok)) return
      const no = clipboardObject() ? refusal(clipboardObject(), null) : null
      if (no) { showDropMessage(no); event.preventDefault(); return }
      (ctx as any).pasteIntoResource?.(resource)
    } else {
      if (!objekt) return
      // Die Prüfung samt Begründung steckt in pasteIntoObject — hier nicht
      // doppelt urteilen.
      pasteIntoObject(objekt)
    }
  } else {
    return
  }
  event.preventDefault()
}

// ── "Insert into" dialog (when a target has several matching containment refs) ──
const showIntoDialog = ref(false)
const intoDragged = ref<any>(null)
const intoTarget = ref<any>(null)
const intoRefs = ref<any[]>([])
// Dieselbe Frage, zwei Wege: gezogen wird verschoben, aus der Ablage eingefügt.
const intoMode = ref<'move' | 'paste'>('move')

function openIntoDialog(dragged: any, target: any, refs: any[], mode: 'move' | 'paste' = 'move') {
  intoDragged.value = dragged
  intoTarget.value = target
  intoRefs.value = refs
  intoMode.value = mode
  showIntoDialog.value = true
}
function closeIntoDialog() {
  showIntoDialog.value = false
  intoDragged.value = null
  intoTarget.value = null
  intoRefs.value = []
}
function chooseIntoRef(ref: any) {
  const dragged = intoDragged.value
  const target = intoTarget.value
  const mode = intoMode.value
  closeIntoDialog()
  if (!target || !ref) return
  if (mode === 'paste') {
    (ctx as any).pasteInto?.(target, ref)
    return
  }
  if (dragged) performMove(() => !!(ctx as any).moveInto?.(dragged, target, ref))
}

/**
 * Einfügen in ein Objekt (#148).
 *
 * Steckte das Element schon einmal in einer der passenden Referenzen, kommt es
 * dorthin zurück — das ist die Erwartung und braucht keine Rückfrage. Passen
 * mehrere und ist keine die Herkunft, entscheidet der Nutzer: sonst nähme das
 * Einfügen stillschweigend die erste, und das war in CWM die falsche.
 */
function pasteIntoObject(target: any): boolean {
  const no = clipboardObject() ? refusal(clipboardObject(), target) : null
  if (no) { showDropMessage(no); return false }
  const check = (ctx as any).canPasteInto?.(target) ?? { ok: false, refs: [] }
  if (!check.ok) { showDropMessage(check.reason); return false }
  if (check.refs.length > 1 && !check.origin) {
    openIntoDialog(null, target, check.refs, 'paste')
    return true
  }
  return !!(ctx as any).pasteInto?.(target)
}
function refLabel(ref: any): string { return ref?.getName?.() ?? 'Referenz' }
function refTypeLabel(ref: any): string {
  const t = typeof ref?.getEReferenceType === 'function' ? ref.getEReferenceType() : ref?.getEType?.()
  return t?.getName?.() ?? ''
}

// New Resource dialog (name + path)
const showNewResourceDialog = ref(false)
const newResourceName = ref('new-resource')
const newResourcePath = ref('instances')

const newResourcePreview = computed(() => {
  const folder = newResourcePath.value.trim().replace(/^\/+|\/+$/g, '')
  const base = (newResourceName.value.trim() || 'resource')
    .toLowerCase().replace(/[^a-z0-9äöüß_-]/gi, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'resource'
  return (folder ? `${folder}/` : '') + base + '.xmi'
})

function createResourcePrompt() {
  newResourceName.value = 'new-resource'
  newResourcePath.value = 'instances'
  showNewResourceDialog.value = true
}

function confirmNewResource() {
  const name = newResourceName.value.trim()
  if (!name) return
  ;(ctx as any).createResource?.(name, newResourcePath.value.trim())
  showNewResourceDialog.value = false
}

// Folder options for the New Resource dialog (scan existing workspace folders)
const editorConfigService = computed(() => tsm?.getService('gene.editor.config'))

const newResourceWorkspaceInfo = computed(() => {
  const ec: any = editorConfigService.value
  const entry = ec?.workspaceFileEntry?.value
  const path = ec?.workspaceFilePath?.value
  if (!entry || !path) return null
  const lastSlash = path.lastIndexOf('/')
  const parentPath = lastSlash > 0 ? path.substring(0, lastSlash) : ''
  return { parentPath, sourceId: entry.sourceId }
})

function collectResourceFolders(entries: any[], basePath: string, prefix: string, options: { label: string; value: string }[]) {
  if (!entries) return
  for (const entry of entries) {
    if (!entry.isDirectory) continue
    const entryPath = entry.path || ''
    if (basePath && !entryPath.startsWith(basePath)) continue
    const relativePath = basePath ? entryPath.substring(basePath.length + 1) : entryPath
    if (!relativePath || relativePath.startsWith('.')) continue
    const indent = prefix ? `${prefix}/${entry.name}` : entry.name
    if (!options.some(o => o.value === relativePath)) options.push({ label: indent, value: relativePath })
    if (entry.children) collectResourceFolders(entry.children, basePath, indent, options)
  }
}

const folderOptions = computed(() => {
  const options: { label: string; value: string }[] = [
    { label: '/ (workspace root)', value: '' },
    { label: 'instances', value: 'instances' }
  ]
  const geneFS: any = tsm?.getService('gene.filesystem')
  const info = newResourceWorkspaceInfo.value
  if (geneFS && info) {
    const source = geneFS.sources?.value?.find((s: any) => s.id === info.sourceId)
    if (source?.data?.entries) collectResourceFolders(source.data.entries, info.parentPath, '', options)
  }
  const cur = newResourcePath.value?.trim()
  if (cur && !options.some(o => o.value === cur)) options.push({ label: `${cur} (new)`, value: cur })
  return options
})

function renameResourcePrompt(res: any) {
  const cur = ctxMenuNode.value?.label || ''
  const name = window.prompt('Rename resource:', cur)
  if (name && name.trim()) (ctx as any).renameResource?.(res, name.trim())
}

// Drag state
const isDragOver = ref(false)

// Views editor dialog
const showViewsEditor = ref(false)

// View filter menu
const viewFilterMenu = ref<any>(null)

const viewFilterMenuItems = computed(() => {
  const items: any[] = [
    {
      label: 'Kein Filter',
      icon: views.activeView.value ? undefined : 'pi pi-check',
      command: () => views.setActiveView(null)
    },
    { separator: true }
  ]
  for (const v of views.views.value) {
    if (v.enabled) {
      items.push({
        label: v.name,
        icon: views.activeView.value?.id === v.id ? 'pi pi-check' : undefined,
        command: () => views.setActiveView(v.id)
      })
    }
  }
  return items
})

function toggleViewFilterMenu(event: Event) {
  viewFilterMenu.value?.toggle(event)
}

// "+" add menu: New Instance / New Resource
const addMenu = ref<any>(null)
const addMenuItems = computed(() => {
  const items: any[] = [
    { label: 'New Instance', icon: 'pi pi-plus', command: () => openNewInstance() }
  ]
  if (canManageResources.value) {
    items.push({ label: 'New Resource…', icon: 'pi pi-box', command: () => createResourcePrompt() })
  }
  return items
})

// Available classes for creating instances (filtered by active view)
// The view filter of this tree's editor; the instance editor's when the context has none
const views = ctx.views ?? useSharedViews()
/**
 * The packages whose classes can be created: in an instance editor the
 * project's metamodels (in a CWM project the CWM ones). Only the topmost of
 * them - the registry lists a subpackage with an nsURI of its own beside its
 * parent, and the classes are collected down through the subpackages, so
 * listing both would offer each of its classes twice.
 */
const offeredPackages = computed(() => {
  const projectNsURIs = ctx.mode === 'instance' ? projectMetamodelsOf(tsm)?.nsURIs() ?? null : null
  const chosen = ctxAllPackages.value.filter((pkg) => {
    if (projectNsURIs) return inProject(pkg.ePackage as any, projectNsURIs)
    // No project to ask: at least not Ecore, XMLType or gene's own built-in packages
    return !(ctx.mode === 'instance' && pkg.isBuiltIn)
  })
  const listed = new Set(chosen.map((pkg) => toRaw(pkg.ePackage)))
  const below = (ePackage: any): boolean => {
    for (let p = ePackage?.getESuperPackage?.(); p; p = p.getESuperPackage?.()) if (listed.has(toRaw(p))) return true
    return false
  }
  return chosen.filter((pkg) => !below(toRaw(pkg.ePackage)))
})

/** Whether the active view leaves a class to create */
function classOffered(eClass: any): boolean {
  return !views.activeView.value || !views.isTypeHidden(eClass)
}

const availableClasses = computed(() => {
  const classes: any[] = []
  for (const pkg of offeredPackages.value) classes.push(...ctx.getConcreteClasses(pkg))
  return views.activeView.value ? classes.filter(cls => classOffered(cls.eClass)) : classes
})


// The project's metamodels come along (in a CWM project the bundled ones), so their classes are there to create
function loadProjectMetamodels(): void {
  if (ctx.mode !== 'instance') return
  void projectMetamodelsOf(tsm)?.ensureLoaded().catch((e) => console.warn('[InstanceTree] Loading the project metamodels failed:', e))
}
loadProjectMetamodels()

// Check if we have any models loaded
const hasModels = computed(() => ctxAllPackages.value.length > 0)

// Check if we have any instances
const hasInstances = computed(() => ctxTreeNodes.value.length > 0)

// Whether the active editor context supports explicit resource management
const canManageResources = computed(() => typeof (ctx as any).createResource === 'function')

// Check if we're in instance mode (not metamodel mode)
const isInstanceMode = computed(() => ctx.mode === 'instance')

// Toolbar actions from ActionRegistry (contributed by plugins)
const toolbarActions = ref<any[]>([])
const executingActions = ref<Record<string, boolean>>({})

function loadToolbarActions() {
  const actionRegistry = tsm?.getService('gene.action.registry')
  if (!actionRegistry) return
  const perspectiveManager = tsm?.getService('ui.registry.perspectives')
  const perspectiveId = perspectiveManager?.state?.currentPerspectiveId || ''
  toolbarActions.value = actionRegistry.getActionsForPerspective(perspectiveId)
}

// Reload when registry changes — retry until registry is available
function initToolbarActions() {
  const actionRegistry = tsm?.getService('gene.action.registry')
  if (actionRegistry?.onChange) {
    actionRegistry.onChange(() => loadToolbarActions())
    loadToolbarActions()
  } else {
    // Registry not yet available, retry on next tick
    setTimeout(initToolbarActions, 500)
  }
}
initToolbarActions()

async function executeToolbarAction(action: any) {
  const actionManager = tsm?.getService('gene.action.manager')
  if (!actionManager) return

  const actionId = action.definition.actionId
  executingActions.value = { ...executingActions.value, [actionId]: true }
  try {
    const context = {
      selectedObject: ctxSelectedObject.value,
      selectedObjects: [],
      perspectiveId: '',
      timestamp: new Date()
    }
    await actionManager.execute(actionId, context)
  } finally {
    const { [actionId]: _, ...rest } = executingActions.value
    executingActions.value = rest
  }
}

/**
 * Check if a class is a subtype of another
 */
function isSubtypeOf(subClass: EClass, superClass: EClass): boolean {
  if (subClass === superClass) return true
  try {
    const superTypes = typeof subClass.getESuperTypes === 'function' ? subClass.getESuperTypes() : []
    if (superTypes && (Array.isArray(superTypes) || (superTypes as any)[Symbol.iterator])) {
      for (const superType of superTypes) {
        if (isSubtypeOf(superType, superClass)) return true
      }
    }
  } catch (e) {
    // Ignore errors
  }
  return false
}

/**
 * Resolve the EClass type of a reference, handling unresolved proxies
 */
function resolveReferenceType(ref: EReference): EClass | null {
  // Try native getEReferenceType first (may auto-resolve proxies)
  if (typeof ref.getEReferenceType === 'function') {
    try {
      const resolved = ref.getEReferenceType()
      if (resolved && typeof resolved.getEAllStructuralFeatures === 'function') {
        return resolved
      }
    } catch { /* fall through */ }
  }

  // Fallback: use getEType
  const eType = ref.getEType() as EClass
  if (!eType) return null

  // Check if it's a proper EClass (not a proxy)
  if (typeof eType.getEAllStructuralFeatures === 'function') {
    return eType
  }

  // Handle unresolved proxy: parse URI and look up in loaded packages
  if (typeof (eType as any).eIsProxy === 'function' && (eType as any).eIsProxy()) {
    const proxyURI = (eType as any).eProxyURI?.()?.toString?.() || ''
    const hashIdx = proxyURI.indexOf('#//')
    if (hashIdx >= 0) {
      const nsURI = proxyURI.substring(0, hashIdx)
      const className = proxyURI.substring(hashIdx + 3)
      for (const pkg of ctxAllPackages.value) {
        if (pkg.nsURI === nsURI) {
          const concreteClasses = ctx.getConcreteClasses(pkg)
          const found = concreteClasses.find(c => c.name === className)
          if (found) return found.eClass
          // Also check abstract classes via ePackage.getEClassifier
          const classifier = pkg.ePackage.getEClassifier?.(className)
          if (classifier && typeof (classifier as any).getEAllStructuralFeatures === 'function') {
            return classifier as EClass
          }
        }
      }
    }
  }

  return null
}

/**
 * Get all valid concrete classes for a containment reference
 */
/*
 * Klassenbeschriftung mit Package-Pfad kommt über den Model-Browser-Dienst.
 * Ein statischer Import waere kuerzer, ist aber verboten: Kein Modul darf
 * ui-model-browser als Wert einbinden (__tests__/tsm-module-dependencies).
 * Fehlt der Dienst, bleibt es beim Klassennamen — der Baum funktioniert dann
 * weiter, nur ohne Pfadangabe.
 */
function modelBrowser(): any {
  return tsm?.getService('ui.model-browser.composables')
}

function classLabelWithPackage(eClass: any): string {
  return modelBrowser()?.classLabelWithPackage?.(eClass) ?? eClass?.getName?.() ?? 'unknown'
}

function packagePathOf(eClass: any): string {
  return modelBrowser()?.packagePathOf?.(eClass) ?? ''
}

/** The model a class comes from, for grouping: the first segment of its package path (gdpr for gdpr.assessment) */
function modelOf(eClass: any): string {
  const path = packagePathOf(eClass) || String(eClass?.getEPackage?.()?.getName?.() ?? '')
  return path.split('.')[0] ?? path
}


/*
 * "Add Child" as a dialog (#104): on the left the fields that take a child
 * (ownedElement, taggedValue …), on the right the classes of the chosen
 * field grouped by model. The models of the hosting view come first and
 * open, the others folded; a search covers all of them. A cascade of
 * submenus misplaces itself once a list scrolls, and hides which model a
 * class comes from.
 */
const zeigeKlassenauswahl = ref(false)
const klassenauswahlOptionen = shallowRef<ChildOption[]>([])
const klassenauswahlStart = shallowRef<EReference | null>(null)
const klassenauswahlZiel = ref('')

/** What the dialog shows of a class - read once when it opens, not on every keystroke */
function classInfo(eClass: EClass): ClassInfo {
  const name = String(eClass.getName?.() ?? '')
  const caption = captionOf(eClass)
  const path = packagePathOf(eClass)
  return {
    eClass,
    name,
    title: caption ?? name,
    caption,
    doc: documentationOf(eClass),
    path,
    model: modelOf(eClass),
    haystack: `${name} ${caption ?? ''} ${path}`.toLowerCase(),
    preferred: !!props.preferredClass?.(eClass),
    icon: getClassIconInfo(eClass)
  }
}

/** Opens the dialog for the selected object; `only` limits it to one field */
function oeffneKlassenauswahl(only?: EReference): void {
  const refs: EReference[] = only ? [only] : ctx.getAvailableContainmentRefs()
  const container = (toRaw(ctxSelectedObject.value) as any)?.eClass?.() ?? null
  const infos = new Map<EClass, ClassInfo>()
  const infoOf = (c: EClass) => infos.get(c) ?? infos.set(c, classInfo(c)).get(c)!
  const options: ChildOption[] = refs
    .map(ref => {
      const classes = getValidClassesForRef(ref)
      const names = intendedChildClassNames(container, String(ref.getName?.()))
      return {
        ref,
        name: getElementName(ref),
        classes: classes.map(infoOf),
        intended: new Set(names ? classes.filter(c => isOfNamedKind(c, names)) : [])
      }
    })
    .filter(o => o.classes.length > 0)
  if (!options.length) return
  klassenauswahlOptionen.value = options
  // The field the model means children for, else the one the view's classes go into, else the largest
  klassenauswahlStart.value = (options.find(o => o.intended.size)
    ?? options.find(o => o.classes.some(i => i.preferred))
    ?? [...options].sort((a, b) => b.classes.length - a.classes.length)[0]!).ref
  klassenauswahlZiel.value = String(ctxSelectedNode.value?.label ?? '')
  zeigeKlassenauswahl.value = true
}

function waehleKlasse(eClass: EClass, ref: EReference | null): void {
  zeigeKlassenauswahl.value = false
  if (ref) handleAddChild(eClass, ref)
  klassenauswahlOptionen.value = []
}

/*
 * "New Instance": a new root element, chosen in the same dialog - one option
 * without a field, the classes of the project's metamodels grouped by model.
 */
const showNewInstance = ref(false)
const newInstanceOptions = shallowRef<ChildOption[]>([])
const newInstanceTarget = ref('')

function openNewInstance(): void {
  loadProjectMetamodels()
  newInstanceOptions.value = [{ ref: null, name: '', classes: availableClasses.value.map((c: any) => classInfo(c.eClass)), intended: new Set() }]
  const res: any = toRaw(ctxSelectedNode.value?.kind === 'resource' ? ctxSelectedNode.value?.data : null)
  newInstanceTarget.value = String(res?.getURI?.()?.toString?.()?.split('/').pop() ?? ctxSelectedNode.value?.label ?? 'die Ressource')
  showNewInstance.value = true
}

function chooseRootClass(eClass: EClass): void {
  showNewInstance.value = false
  createRootOf({ eClass })
  newInstanceOptions.value = []
}

function getValidClassesForRef(ref: EReference): EClass[] {
  const refType = resolveReferenceType(ref)
  if (!refType) return []

  const result: EClass[] = []

  // If the reference type itself is concrete, include it
  if (typeof refType.isAbstract === 'function' && !refType.isAbstract() &&
      typeof refType.isInterface === 'function' && !refType.isInterface()) {
    result.push(refType)
  }

  // Find all concrete subclasses from loaded packages
  for (const pkg of ctxAllPackages.value) {
    const concreteClasses = ctx.getConcreteClasses(pkg)
    for (const classInfo of concreteClasses) {
      if (classInfo.eClass !== refType && isSubtypeOf(classInfo.eClass, refType)) {
        if (!result.includes(classInfo.eClass)) {
          result.push(classInfo.eClass)
        }
      }
    }
  }

  // Apply view filter if active
  if (views.activeView.value) {
    return result.filter(cls => !views.isTypeHidden(cls))
  }
  return result
}

/*
 * Uploading to the Model Atlas.
 *
 * The entry hangs on the resource, because that is exactly what gets uploaded
 * — the instance tree can hold several at once. The Atlas connection and the
 * dialog come through TSM services; importing the Atlas plugin would be a
 * dependency this module does not need.
 */

/** Is there a connected Atlas? Otherwise the entry stays away. */
function isAtlasConnected(): boolean {
  const upload = tsm?.getService?.('gene.atlas.upload')
  if (!upload?.getConnections) return false
  try {
    return upload.getConnections().some((c: any) => c.status === 'connected')
  } catch {
    return false
  }
}

/** A resource's file name — the basis for the suggested objectId. */
function resourceFileName(res: any): string {
  const uri = toRaw(res)?.getURI?.()?.toString?.() || 'instances.xmi'
  const name = uri.split('/').pop() || uri
  return name.includes('.') ? name : `${name}.xmi`
}

function uploadResourceToAtlas(res: any): void {
  const openDialog = tsm?.getService?.('gene.atlas.openUpload')
  if (!openDialog) {
    console.warn('[InstanceTree] Atlas upload dialog not available')
    return
  }
  try {
    const content = (toRaw(res) as any).saveToString()
    openDialog(content, resourceFileName(res), 'object')
  } catch (e) {
    console.error('[InstanceTree] Resource could not be serialized:', e)
  }
}

// Context menu items
const contextMenuItems = computed(() => {
  const menuNode = ctxMenuNode.value

  // Resource-node menu (New / Save / Rename / Delete)
  if (menuNode?.kind === 'resource') {
    const res = menuNode.resource
    // Einfügen auf einer Resource macht das Element zum Wurzelobjekt (#63).
    const paste = (ctx as any).canPasteIntoResource?.(res) ?? { ok: false, reason: 'Nicht verfügbar.' }
    return [
      newInstanceItem(),
      { separator: true },
      {
        label: paste.ok ? 'Paste' : `Paste (${paste.reason ?? 'nicht möglich'})`,
        icon: 'pi pi-clipboard',
        disabled: !paste.ok,
        command: () => {
          const no = clipboardObject() ? refusal(clipboardObject(), null) : null
          if (no) { showDropMessage(no); return }
          (ctx as any).pasteIntoResource?.(res)
        }
      },
      { separator: true },
      { label: 'Save…', icon: 'pi pi-save', command: () => eventBus?.emit('save-instances-request') },
      ...(isAtlasConnected()
        ? [{
            label: 'In den Model Atlas…',
            icon: 'pi pi-cloud-upload',
            command: () => uploadResourceToAtlas(res)
          }]
        : []),
      { label: 'Rename…', icon: 'pi pi-pencil', command: () => renameResourcePrompt(res) },
      { label: 'Delete Resource', icon: 'pi pi-trash', command: () => (ctx as any).deleteResource?.(res) }
    ]
  }

  if (!ctxSelectedNode.value) return []

  const items = []

  // Entries of the hosting view first
  const selectedObject = ctxSelectedObject.value
  const extras = selectedObject && props.contextMenuExtras ? props.contextMenuExtras(toRaw(selectedObject)) : []
  if (extras.length > 0) {
    items.push(...extras)
    items.push({ separator: true })
  }

  // Add child: one class in one field is created at once, everything else goes to the dialog
  const containmentRefs = ctx.getAvailableContainmentRefs()
  if (containmentRefs.length > 0) {
    const options = containmentRefs.map(ref => ({ ref, classes: getValidClassesForRef(ref) })).filter(o => o.classes.length)
    const only = options.length === 1 && options[0]!.classes.length === 1 ? options[0]! : null
    items.push({
      label: only ? `Add ${only.classes[0]!.getName?.()}` : 'Add Child…',
      icon: 'pi pi-plus',
      disabled: options.length === 0,
      command: () => (only ? handleAddChild(only.classes[0]!, only.ref) : oeffneKlassenauswahl())
    })
  }

  items.push({ separator: true })

  // Delete
  items.push({
    label: 'Delete',
    icon: 'pi pi-trash',
    disabled: false,
    command: handleDelete
  })

  // Zwischenablage (#63) — dieselbe Containment-Prüfung wie beim Ziehen,
  // damit Einfügen und Verschieben nicht unterschiedlich urteilen.
  const clipObj = ctxSelectedNode.value?.data
  if (clipObj) {
    const paste = (ctx as any).canPasteInto?.(clipObj) ?? { ok: false, reason: 'Nicht verfügbar.' }
    items.push({ separator: true })
    items.push({
      label: 'Copy',
      icon: 'pi pi-copy',
      command: () => (ctx as any).copyToClipboard?.(clipObj)
    })
    items.push({
      label: 'Cut',
      icon: 'pi pi-scissors',
      command: () => (ctx as any).cutToClipboard?.(clipObj)
    })
    items.push({
      // Der Grund steht im Eintrag: ein ausgegrauter Menüpunkt ohne
      // Erklärung lässt den Nutzer weiter probieren.
      label: paste.ok ? 'Paste' : `Paste (${paste.reason ?? 'nicht möglich'})`,
      icon: 'pi pi-clipboard',
      disabled: !paste.ok,
      command: () => { pasteIntoObject(clipObj) }
    })
  }

  // Set Icon — opens the icon settings prefilled with this object's class.
  // Routed through the command framework (instance.setIcon, scope OBJECT).
  const setIconData = ctxSelectedNode.value?.data
  const setIconEClass = typeof setIconData?.eClass === 'function' ? setIconData.eClass() : null
  if (setIconEClass) {
    items.push({
      label: 'Set Icon…',
      icon: 'pi pi-palette',
      command: () => {
        const nsUri = setIconEClass.getEPackage?.()?.getNsURI?.() || ''
        const targetType = `${nsUri}#${setIconEClass.getName()}`
        const commandRegistry = tsm?.getService('gene.command.registry')
        commandRegistry?.execute('instance.setIcon', { targetType })
      }
    })
  }

  // Move to Resource — move the selected object's subtree into another resource
  const moveData = ctxSelectedNode.value?.data
  const moveTargets = (((ctx as any).resources?.value) || []).filter((ri: any) => {
    try { return ri.resource !== moveData?.eResource?.() } catch { return true }
  })
  if (moveData && moveTargets.length > 0) {
    items.push({
      label: 'Move to Resource',
      icon: 'pi pi-arrow-right',
      items: moveTargets.map((ri: any) => ({
        label: ri.name,
        icon: 'pi pi-folder',
        command: () => (ctx as any).moveToResource?.(moveData, ri.resource)
      }))
    })
  }

  // Quick Actions from ActionRegistry
  const selectedData = ctxSelectedNode.value?.data
  if (selectedData && tsm) {
    const actionRegistry = tsm.getService('gene.action.registry')
    const actionManager = tsm.getService('gene.action.manager')
    if (actionRegistry && actionManager) {
      const perspectiveManager = tsm.getService('ui.registry.perspectives')
      const perspectiveId = perspectiveManager?.state?.currentPerspectiveId || ''
      const availableActions = actionRegistry.getActionsForObject(selectedData, perspectiveId)

      if (availableActions.length > 0) {
        items.push({ separator: true })
        items.push({
          label: 'Actions',
          icon: 'pi pi-bolt',
          items: availableActions.map((ra: any) => ({
            label: ra.definition.label || ra.definition.actionId,
            icon: ra.definition.icon?.cssClass || 'pi pi-play',
            disabled: !actionManager.canExecute(ra.definition.actionId, {
              selectedObject: selectedData,
              selectedObjects: [selectedData],
              perspectiveId,
              timestamp: new Date()
            }),
            command: async () => {
              const result = await actionManager.execute(ra.definition.actionId, {
                selectedObject: selectedData,
                selectedObjects: [selectedData],
                perspectiveId,
                timestamp: new Date()
              })
              // Handle result (toast notification)
              if (result.status === 'SUCCESS') {
                console.log(`[Action] ${ra.definition.label}: Success`, result.logs)
              } else if (result.status === 'ERROR') {
                console.error(`[Action] ${ra.definition.label}: Error`, result.logs)
              }
              // Handle artifacts
              for (const artifact of result.artifacts || []) {
                handleActionArtifact(artifact)
              }
            }
          }))
        })
      }
    }
  }

  // View/Filter options
  if (views.activeView.value) {
    items.push({ separator: true })

    const selectedData = ctxSelectedNode.value?.data
    if (selectedData) {
      const eClass = typeof selectedData.eClass === 'function' ? selectedData.eClass() : null

      if (eClass) {
        items.push({
          label: `Hide "${getElementName(eClass)}" Type`,
          icon: 'pi pi-eye-slash',
          command: () => {
            views.hideTypeByClass(eClass, 'TYPE_ONLY')
          }
        })

        items.push({
          label: `Hide "${getElementName(eClass)}" & Subtypes`,
          icon: 'pi pi-eye-slash',
          command: () => {
            views.hideTypeByClass(eClass, 'TYPE_AND_SUBTYPES')
          }
        })
      }

      items.push({
        label: 'Hide This Element',
        icon: 'pi pi-eye-slash',
        command: () => {
          views.hideElementByObject(selectedData)
        }
      })
    }
  }

  return items
})


/**
 * Handle action result artifacts
 */
function handleActionArtifact(artifact: any) {
  switch (artifact.type) {
    case 'FILE':
      if (artifact.handling === 'DOWNLOAD' && artifact.content) {
        const blob = artifact.content instanceof Blob ? artifact.content : new Blob([artifact.content])
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = artifact.fileName || 'download'
        a.click()
        URL.revokeObjectURL(url)
      }
      break
    case 'VALIDATION_MESSAGES':
      // Validation results are stored in the job — visible in Jobs panel.
      // Not auto-applied to Problems panel (user navigates there manually).
      console.log('[Action] Validation result:', artifact.messages?.length, 'issue(s)')
      break
    case 'MARKDOWN':
      console.log('[Action] Markdown result:', artifact.content)
      break
    case 'XMI':
      console.log('[Action] XMI result:', artifact.xmiContent?.substring(0, 200))
      break
    default:
      console.log('[Action] Artifact:', artifact.type, artifact)
  }
}

/**
 * Handle tree node selection
 */
function handleNodeSelect(node: any) {
  if (node?.kind === 'feature') return
  ctx.selectNode(node as any)
  // Resource nodes have no EObject payload — clear the object selection
  emit('object-select', node?.kind === 'resource' ? null : node.data)
}

/**
 * Handle context menu
 */
function handleContextMenu(event: MouseEvent) {
  contextMenu.value?.show(event)
}

/**
 * Handle adding a child
 */
function handleAddChild(eClass: EClass, ref: EReference) {
  const newObj = ctx.createChildInSelected(eClass, ref)
  if (newObj) {
    emit('object-create', newObj)
  }
}

/**
 * Handle delete
 */
function handleDelete() {
  const obj = ctxSelectedObject.value
  if (obj && ctx.deleteSelected()) {
    emit('object-delete', obj)
    emit('object-select', null)
  }
}

/**
 * Handle drag over (for dropping EClasses from model browser)
 */
function handleDragOver(event: DragEvent) {
  if (event.dataTransfer?.types.includes('application/x-eclass')) {
    event.preventDefault()
    isDragOver.value = true
  }
}

/**
 * Handle drag leave
 */
function handleDragLeave() {
  isDragOver.value = false
}

/**
 * Handle drop (create instance from dropped EClass)
 */
function handleDrop(event: DragEvent) {
  isDragOver.value = false

  const qualifiedName = event.dataTransfer?.getData('application/x-eclass')
  if (!qualifiedName) return

  const classInfo = ctx.findClass(qualifiedName)
  if (!classInfo) {
    console.warn(`Class not found: ${qualifiedName}`)
    return
  }

  // If an object is selected, try to create the drop as its child
  if (ctxSelectedObject.value) {
    const containmentRefs = ctx.getAvailableContainmentRefs()
    for (const ref of containmentRefs) {
      const refType = ref.getEType() as EClass
      if (refType && isSubtypeOf(classInfo.eClass, refType)) {
        handleAddChild(classInfo.eClass, ref)
        return
      }
    }
  }

  // Otherwise (a resource node is active / nothing selected): create as a ROOT
  // object in the active resource.
  try {
    const factory = classInfo.eClass.getEPackage().getEFactoryInstance()
    const newObj = factory.create(classInfo.eClass)
    ctx.addRootObject(newObj)
    emit('object-create', newObj)
  } catch (e) {
    console.warn(`Could not create root instance for ${qualifiedName}:`, e)
  }
}

/** A root object of this class in the active resource */
function createRootOf(classInfo: any): void {
  const eClass = classInfo.eClass
  const factory = eClass.getEPackage().getEFactoryInstance()
  const newObj = factory.create(eClass)
  // Add to resource (create resource if needed)
  ctx.addRootObject(newObj)
  emit('object-create', newObj)
}


/*
 * "New Instance" on a resource row. With few classes to choose from - a view
 * that narrows them, a small model - they are listed right in the menu; with
 * many, the dialog with its search is the better place. The row's menu has
 * selected the resource already, so the root lands in it.
 */
const MAX_CLASSES_IN_MENU = 25
function newInstanceItem(): any {
  const classes = availableClasses.value
  if (classes.length > 0 && classes.length <= MAX_CLASSES_IN_MENU) {
    return {
      label: 'New Instance',
      icon: 'pi pi-plus',
      items: classes.map((cls: any) => ({
        label: cls.name,
        icon: 'pi pi-circle',
        command: () => createRootOf(cls)
      }))
    }
  }
  return {
    label: 'New Instance…',
    icon: 'pi pi-plus',
    disabled: classes.length === 0,
    command: () => openNewInstance()
  }
}

// Watch for selection changes to emit events
watch(ctxSelectedObject, (obj) => {
  emit('object-select', obj)
})
</script>

<template>
  <div
    class="instance-tree"
    :class="{ 'drag-over': isDragOver }"
    @dragover="handleDragOver"
    @dragleave="handleDragLeave"
    @drop="handleDrop"
  >

    <!-- No models loaded -->
    <div v-if="!hasModels" class="empty-state">
      <i class="pi pi-box"></i>
      <p>No models loaded</p>
      <p class="hint">Add a .ecore model from the File Explorer first</p>
    </div>

    <!-- Empty tree (no instances) -->
    <div v-else-if="ctxTreeNodes.length === 0" class="empty-state">
      <i class="pi pi-plus-circle"></i>
      <p>No instances</p>
      <p class="hint">Click + to create an instance, or drag a class from the Model Browser</p>
      <Button
        label="New Instance"
        icon="pi pi-plus"
        size="small"
        @click="openNewInstance()"
      />
      <Button
        v-if="canManageResources"
        label="New Resource"
        icon="pi pi-folder-plus"
        size="small"
        severity="secondary"
        outlined
        @click="createResourcePrompt"
      />
    </div>

    <!-- Instance tree -->
    <!-- pointerdown holt den Fokus in den Baum, sonst kommen die
         Tastenkuerzel nach einem Klick nicht an (#63) -->
    <div
      v-else
      class="tree-container"
      ref="treeContainerRef"
      tabindex="-1"
      @pointerdown="focusTree"
      @keydown="handleClipboardShortcut"
      @dragend.capture="clearDragFeedback"
    >
      <div class="tree-search">
        <i class="pi pi-search"></i>
        <input
          v-model="search"
          type="search"
          placeholder="Objekt suchen …"
          aria-label="Objekte durchsuchen"
          data-testid="InstanceTree.Search"
          @keydown.escape="search = ''"
          @keydown.stop
        />
      </div>
      <div v-if="searchQuery && shownNodes.length === 0" class="no-match">Nichts gefunden für „{{ search.trim() }}“</div>
      <Tree
        :value="shownNodes"
        v-model:selectionKeys="ctxSelectedKeys"
        v-model:expandedKeys="treeExpandedKeys"
        selectionMode="single"
        :draggableNodes="true"
        :droppableNodes="true"
        @node-select="handleNodeSelect"
        @node-drop="onTreeNodeDrop"
        @node-dragenter="onNodeDragEnter"
        @node-dragleave="clearDragFeedback"
        class="emf-tree"
      >
        <template #default="{ node }">
          <div
            class="tree-node"
            :class="{
              'tree-node--resource': node.kind === 'resource',
              'tree-node--invalid-drop': node.key === invalidDropKey,
              'tree-node--current': node.key === currentKey,
              'tree-node--feature': node.kind === 'feature',
              'tree-node--dimmed': node.kind === 'resource'
                ? !!resourceDimmed && resourceDimmed(node.resource)
                : node.kind !== 'feature' && !!nodeDimmed && nodeDimmed(node.data)
            }"
            :data-node-key="node.key"
            :data-testid="node.kind === 'feature' ? `gene.InstanceTree.Feature@${node.label}` : node.kind !== 'resource' && nodeTestId ? nodeTestId(node.data) : undefined"
            :data-depth="!node.kind && nodeTestId ? depthOf(node.data) : undefined"
            :aria-current="node.key === currentKey ? 'true' : undefined"
            @contextmenu.prevent="onNodeContextMenu(node, $event)"
          >
            <template v-if="node.kind === 'feature'">
              <i class="node-icon node-icon--feature pi pi-folder"></i>
              <span class="node-label node-label--feature" :title="`Feld „${node.label}“ von ${typeOf({ data: node.owner, label: '' }) || 'Element'}`">{{ node.label }}</span>
              <span class="node-feature-count">{{ node.count }}</span>
            </template>
            <template v-else-if="node.kind === 'resource'">
              <i
                class="node-icon node-icon--resource pi"
                :class="node.loadedBecauseOf ? 'pi-link' : 'pi-box'"
                :data-testid="node.loadedBecauseOf ? 'gene.InstanceTree.resource.LoadedAlong' : undefined"
              ></i>
              <span
                class="node-label node-label--resource"
                :class="{ 'node-label--loaded-along': !!node.loadedBecauseOf }"
                :title="node.loadedBecauseOf ? `${originTooltip(node.loadedBecauseOf)}\n${node.uri}` : node.uri"
              >{{ node.label }}</span>
              <span v-if="node.dirty" class="resource-dirty" title="Ungespeicherte Änderungen">●</span>
            </template>
            <template v-else>
              <img v-if="node.iconDataUrl" :src="node.iconDataUrl" class="node-icon node-icon--img" alt="" />
              <i v-else-if="node.iconClass" :class="node.iconClass" class="node-icon" />
              <template v-if="typeAsTag">
                <span class="node-label node-label--tagged" :title="node.xmiId ? `XMI-ID: ${node.xmiId}` : undefined">{{ nameOf(node) }}</span>
                <span v-if="!hideTypeTag || !hideTypeTag(node.data)" class="node-type-tag">{{ typeOf(node) }}</span>
              </template>
              <span v-else class="node-label" :title="node.xmiId ? `XMI-ID: ${node.xmiId}` : undefined">{{ node.label }}</span>
            </template>
            <!-- The row's menu: right click, or the "more" button shown on hover -->
            <span v-if="node.kind !== 'feature'" class="node-actions" @click.stop @dblclick.stop @mousedown.stop>
              <button class="node-action" title="Mehr" @click="onNodeContextMenu(node, $event)">
                <i class="pi pi-ellipsis-h"></i>
              </button>
            </span>
          </div>
        </template>
      </Tree>

      <!-- Transient feedback when a drop was rejected -->
      <transition name="drop-msg">
        <div v-if="dropMessage" class="drop-message">
          <i class="pi pi-ban"></i>
          <span>{{ dropMessage }}</span>
        </div>
      </transition>
    </div>

    <!-- Drag overlay -->
    <div v-if="isDragOver" class="drag-overlay">
      <i class="pi pi-download"></i>
      <span>Drop to create instance</span>
    </div>

    <!-- Context Menu -->
    <ContextMenu ref="contextMenu" :model="contextMenuItems">
      <!--
        Eigenes Item-Template nur fuer Klassen-Eintraege: Name links, Paketpfad
        rechts und gedaempft. Alle anderen Eintraege behalten die Standard-
        Darstellung, damit sich das Menue sonst nicht veraendert (#104).
      -->
      <template #item="{ item, props }">
        <a v-bind="props.action" class="menue-eintrag">
          <span v-if="item.icon" :class="item.icon" class="menue-eintrag__icon"></span>
          <span class="menue-eintrag__label">{{ item.label }}</span>
          <span v-if="item.paketPfad" class="menue-eintrag__paket">{{ item.paketPfad }}</span>
          <span v-if="item.items" class="pi pi-angle-right menue-eintrag__pfeil"></span>
        </a>
      </template>
    </ContextMenu>

    <!-- "Add Child": fields on the left, classes by model on the right (#104) -->
    <AddChildDialog
      v-model:visible="zeigeKlassenauswahl"
      :options="klassenauswahlOptionen"
      :start="klassenauswahlStart"
      :target="klassenauswahlZiel"
      @choose="waehleKlasse"
    />

    <!-- "+" add menu (New Instance / New Resource) -->
    <Menu ref="addMenu" :model="addMenuItems" :popup="true" />

    <!-- New Instance: the same dialog as "Element hinzufügen", without fields -->
    <AddChildDialog
      v-model:visible="showNewInstance"
      :options="newInstanceOptions"
      :start="null"
      :target="newInstanceTarget"
      header="New Instance"
      target-prefix="in"
      @choose="chooseRootClass"
    />

    <!-- Insert-into dialog: target has several matching containment references -->
    <Dialog
      v-model:visible="showIntoDialog"
      :header="intoMode === 'paste' ? 'Wohin einfügen?' : 'In welche Referenz einfügen?'"
      :modal="true"
      :style="{ width: '420px' }"
      @hide="closeIntoDialog"
    >
      <div class="into-options">
        <button
          v-for="r in intoRefs"
          :key="refLabel(r)"
          type="button"
          class="into-option"
          @click="chooseIntoRef(r)"
        >
          <i class="pi pi-sitemap"></i>
          <span class="into-ref">{{ refLabel(r) }}</span>
          <span v-if="refTypeLabel(r)" class="into-type">{{ refTypeLabel(r) }}</span>
        </button>
      </div>
      <template #footer>
        <Button label="Abbrechen" severity="secondary" @click="closeIntoDialog" />
      </template>
    </Dialog>

    <!-- New Resource Dialog -->
    <Dialog
      v-model:visible="showNewResourceDialog"
      header="New Resource"
      :modal="true"
      :style="{ width: '440px' }"
    >
      <div class="dialog-content">
        <div class="field">
          <label>Name</label>
          <InputText v-model="newResourceName" placeholder="my-instances" class="w-full" @keyup.enter="confirmNewResource" />
        </div>
        <div class="field">
          <label>Path (folder, relative to workspace)</label>
          <Dropdown
            v-model="newResourcePath"
            :options="folderOptions"
            optionLabel="label"
            optionValue="value"
            placeholder="Select or type a folder…"
            editable
            class="w-full"
          />
        </div>
        <p class="new-resource-preview">
          <i class="pi pi-box"></i>
          <span>{{ newResourcePreview }}</span>
        </p>
      </div>
      <template #footer>
        <Button label="Cancel" severity="secondary" @click="showNewResourceDialog = false" />
        <Button label="Create" icon="pi pi-plus" @click="confirmNewResource" :disabled="!newResourceName.trim()" />
      </template>
    </Dialog>

    <!-- Views Editor Dialog -->
    <ViewsEditorDialog
      v-model:visible="showViewsEditor"
      :packages="ctxAllPackages"
    />
  </div>
</template>

<style scoped>
.instance-tree {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--surface-ground);
  position: relative;
}

.instance-tree.drag-over {
  background: var(--primary-50);
}

.tree-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px;
  border-bottom: 1px solid var(--surface-border);
  background: var(--surface-section);
}

.validate-error {
  color: var(--red-500) !important;
}

.header-title {
  font-weight: 600;
  font-size: 0.875rem;
  text-transform: uppercase;
  color: var(--text-color-secondary);
}

.workspace-name {
  font-size: 0.75rem;
  color: var(--text-color-secondary);
  font-family: monospace;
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
  opacity: 0.7;
}

.tree-container {
  flex: 1;
  overflow: auto;
  position: relative;
}

.emf-tree {
  padding: 0.5rem;
  background: transparent;
}

/* Full row width, so the "more" button sits at the right edge */
.tree-node {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  min-width: 0;
}

.tree-node--current {
  box-shadow: inset 2px 0 0 var(--primary-color);
  background: color-mix(in srgb, var(--primary-color) 8%, transparent);
}

.node-actions {
  display: inline-flex;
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
  border-radius: var(--border-radius, 4px);
  background: transparent;
  color: var(--text-color-secondary);
  font-size: 0.7rem;
  cursor: pointer;
}

.node-action:hover {
  background: var(--surface-border);
  color: var(--text-color);
}

.node-icon {
  font-size: 0.875rem;
  color: var(--text-color-secondary);
  flex-shrink: 0;
}

.node-icon--img {
  width: 1rem;
  height: 1rem;
  object-fit: contain;
}

/* Dark mode: invert monochrome custom icons so they appear light */
:root.p-dark .node-icon--img,
.dark-theme .node-icon--img {
  filter: invert(0.85);
}

.tree-node--dimmed {
  opacity: 0.5;
}

.tree-node--dimmed:hover,
.tree-node--current {
  opacity: 1;
}

/* A feature group (groupByFeature): quiet, it only says where the children below hang */
.tree-node--feature .node-icon--feature {
  font-size: 0.75rem;
  opacity: 0.6;
}

.node-label--feature {
  font-size: 0.8rem;
  font-style: italic;
  color: var(--text-color-secondary);
}

.node-feature-count {
  margin-left: 0.35rem;
  padding: 0 0.35rem;
  border-radius: 999px;
  font-size: 0.68rem;
  color: var(--text-color-secondary);
  background: var(--surface-ground, #f1f3f5);
}

/* The type as a tag right behind the name (typeAsTag) */
.node-label.node-label--tagged {
  flex: 0 1 auto;
}

.node-type-tag {
  flex: 0 0 auto;
  font-size: 0.65rem;
  font-weight: 600;
  line-height: 1;
  padding: 0.15rem 0.35rem;
  border-radius: 3px;
  color: var(--text-color-secondary);
  background: color-mix(in srgb, var(--text-color) 7%, transparent);
  white-space: nowrap;
}

.node-label {
  font-size: 0.875rem;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Resource nodes: distinct from folders — box icon, bolder row, subtle band */
.tree-node--resource {
  background: var(--surface-ground, rgba(127, 127, 127, 0.08));
  border-radius: 4px;
  padding: 2px 6px;
  margin: 1px 0;
}

.node-label--resource {
  font-weight: 700;
  font-size: 0.9rem;
  letter-spacing: 0.01em;
}

.node-icon--resource {
  color: var(--primary-color, #6366f1);
}

.node-label--loaded-along {
  opacity: 0.6;
}

.resource-dirty {
  color: var(--primary-color, #6366f1);
  font-size: 0.7rem;
  line-height: 1;
  margin-left: 0.25rem;
}

.new-resource-preview {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 0 0;
  padding: 6px 10px;
  background: var(--surface-ground, rgba(127, 127, 127, 0.08));
  border-radius: 6px;
  font-family: monospace;
  font-size: 0.8125rem;
  color: var(--text-color-secondary);
}

.new-resource-preview i {
  color: var(--primary-color, #6366f1);
}

.drag-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background: var(--primary-100);
  opacity: 0.9;
  pointer-events: none;
}

.drag-overlay i {
  font-size: 3rem;
  color: var(--primary-500);
  margin-bottom: 1rem;
}

.drag-overlay span {
  font-size: 1rem;
  font-weight: 600;
  color: var(--primary-700);
}

/* Search above the tree, stays in view while it scrolls */
.tree-search {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0.5rem 0.5rem 0;
  padding: 0.2rem 0.5rem;
  border: 1px solid var(--surface-border);
  border-radius: var(--border-radius, 4px);
  background: var(--surface-ground);
  color: var(--text-color-secondary);
  font-size: 0.8rem;
}

.tree-search input {
  flex: 1 1 auto;
  min-width: 0;
  font: inherit;
  color: var(--text-color);
  background: transparent;
  border: none;
  outline: none;
}

.tree-search:focus-within {
  border-color: var(--primary-color);
}

.no-match {
  padding: 0.75rem 1rem;
  font-size: 0.8rem;
  color: var(--text-color-secondary);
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
  gap: 0.25rem;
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
  width: 1rem;
  height: 1rem;
  margin-right: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--text-color-secondary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

:deep(.p-tree-node-toggle-button .p-icon) {
  width: 0.75rem;
  height: 0.75rem;
}

:deep(.p-tree-node-toggle-button:hover) {
  background: var(--surface-hover);
  border-radius: var(--border-radius);
}

:deep(.p-tree-node-icon) {
  display: none;
}

/* The label takes the rest of the row; without this the row's content stops at the text */
:deep(.p-tree-node-label) {
  font-size: 0.875rem;
  flex: 1 1 auto;
  min-width: 0;
}

/* ── Drag & Drop feedback ─────────────────────────────────────────────── */
/* Source row while it is being dragged (PrimeVue sets data-p-dragging) */
:deep(.p-tree-node-content[data-p-dragging='true']) {
  opacity: 0.4;
}

/* Reorder indicator between rows: a clean thin line (not the default empty box) */
:deep(.p-tree-node-drop-point) {
  height: 0;
  margin: 0 0.25rem;
  border-top: 2px solid var(--primary-color, #3b82f6);
  border-radius: 2px;
  position: relative;
}
:deep(.p-tree-node-drop-point)::before {
  content: '';
  position: absolute;
  left: -1px;
  top: 50%;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--primary-color, #3b82f6);
  transform: translateY(-50%);
}

/* Middle-of-row hover = "insert into" (drop as child): soft highlight box */
:deep(.p-tree-node-content.p-tree-node-dragover) {
  background: var(--primary-50, rgba(59, 130, 246, 0.12));
  box-shadow: inset 0 0 0 1px var(--primary-color, #3b82f6);
}

/* Invalid drop target (type not allowed / not a multi-valued container) — mark red */
.tree-node--invalid-drop {
  cursor: not-allowed;
}
:deep(.p-tree-node-content:has(.tree-node--invalid-drop)) {
  outline: 1px dashed var(--red-500, #ef4444);
  outline-offset: -1px;
  border-radius: 4px;
  background: var(--red-50, rgba(239, 68, 68, 0.1));
}
/* Recolor the reorder line/dot on an invalid target */
:deep(.p-tree-node:has(.tree-node--invalid-drop) .p-tree-node-drop-point) {
  border-top-color: var(--red-500, #ef4444);
}
:deep(.p-tree-node:has(.tree-node--invalid-drop) .p-tree-node-drop-point)::before {
  background: var(--red-500, #ef4444);
}

/* Transient rejection message */
.drop-message {
  position: absolute;
  bottom: 0.75rem;
  left: 0.75rem;
  right: 0.75rem;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  background: var(--red-50, #fef2f2);
  color: var(--red-700, #b91c1c);
  border: 1px solid var(--red-200, #fecaca);
  border-radius: 6px;
  font-size: 0.8rem;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
  z-index: 20;
}
.drop-message i { flex-shrink: 0; }
.drop-msg-enter-active,
.drop-msg-leave-active { transition: opacity 0.2s ease, transform 0.2s ease; }
.drop-msg-enter-from,
.drop-msg-leave-to { opacity: 0; transform: translateY(0.5rem); }

/* Insert-into dialog options */
.into-options {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.into-option {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  width: 100%;
  text-align: left;
  padding: 0.6rem 0.75rem;
  background: var(--surface-card, var(--surface-0, #fff));
  border: 1px solid var(--surface-border, #e2e8f0);
  border-radius: 6px;
  color: var(--text-color, inherit);
  cursor: pointer;
  font-size: 0.875rem;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.into-option:hover {
  background: var(--primary-50, rgba(59, 130, 246, 0.12));
  border-color: var(--primary-color, #3b82f6);
}
.into-option i { color: var(--text-color-secondary, #64748b); }
.into-option .into-ref { font-weight: 600; }
.into-option .into-type {
  margin-left: auto;
  font-size: 0.75rem;
  color: var(--text-color-secondary, #64748b);
}

/* Dialog styles */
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

.w-full {
  width: 100%;
}

.class-option {
  display: flex;
  flex-direction: column;
  gap: 1px;
  width: 100%;
}

.class-name {
  font-weight: 500;
  font-size: 0.875rem;
}

.class-uri {
  font-size: 0.7rem;
  color: var(--text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
}


.header-actions {
  display: flex;
  gap: 0.25rem;
}

.header-actions :deep(.p-button) {
  width: 28px;
  height: 28px;
  padding: 0;
}

.header-actions :deep(.p-button-icon) {
  font-size: 0.875rem;
}

.header-actions :deep(.toggle-active) {
  color: var(--primary-color);
  background: var(--primary-50);
}

</style>

<!--
  Global (non-scoped) style for the drag ghost. PrimeVue clones the dragged row
  and appends it to <body> as the native drag image (data-pc-section="drag-image"),
  so it lives OUTSIDE this component's scoped styles and would otherwise render with
  no background/padding (looks broken). Give it a clean, solid card look here.
-->
<style>
[data-pc-section='drag-image'] {
  display: inline-flex !important;
  align-items: center;
  gap: 0.25rem;
  box-sizing: border-box;
  /* PrimeVue sets an inline width = full row width; force shrink-to-content */
  width: max-content !important;
  max-width: 320px !important;
  height: auto !important;
  padding: 0.25rem 0.6rem;
  background: var(--surface-0, #ffffff);
  color: var(--text-color, #1e293b);
  border: 1px solid var(--surface-border, #e2e8f0);
  border-radius: 6px;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.18);
  font-size: 0.875rem;
  white-space: nowrap;
  overflow: hidden;
  opacity: 0.95;
  pointer-events: none;
}
/* Keep inner elements from stretching the ghost to full width */
[data-pc-section='drag-image'] * {
  flex: 0 0 auto !important;
  width: auto !important;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}
[data-pc-section='drag-image'] .p-tree-node-toggle-button {
  display: none !important;
}



/* Klassen-Eintraege im Kontextmenue (#104) */
.menue-eintrag {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
}

.menue-eintrag__icon { flex-shrink: 0; }

.menue-eintrag__label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Der Pfad ordnet ein, ohne den Namen zu verdraengen: rechtsbuendig,
   kleiner, gedaempft — und er darf schrumpfen, bevor der Name es tut. */
.menue-eintrag__paket {
  flex-shrink: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.78rem;
  color: var(--text-color-secondary, #6c757d);
  padding-left: 1rem;
}

.menue-eintrag__pfeil {
  flex-shrink: 0;
  font-size: 0.75rem;
  color: var(--text-color-secondary, #6c757d);
}

</style>
