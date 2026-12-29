<script setup lang="ts">
/**
 * Read-only SVG diagram renderer with Pan/Zoom.
 * Simplified copy of DiagramViewComposer.vue — no node dragging.
 */
import { ref, computed, nextTick } from 'tsm:vue'
import type { EObject } from '@emfts/core'
import type { ElkNode } from 'elkjs/lib/elk.bundled.js'
import { usePanZoom } from '../diagram/usePanZoom'
import { HEADER_H, ROW_H, MIN_NODE_W, resolveNodeView, nodeHeaderColor, layoutNode, connectorCount } from '../diagram/interpret'
import type { LayoutItem } from '../diagram/interpret'
import { routeAllEdges, type NodeRect, type EdgeInput } from '../diagram/orthogonalRouter'
import type { NodeRef, EdgeMeta } from '../diagram/interpret'
import { nodeId as getNodeId } from '../diagram/interpret'

const props = defineProps<{
  laidOut: ElkNode | null
  nodeIndex: Map<string, NodeRef>
  edgeMeta: Map<string, EdgeMeta>
  renderVersion: number
  portNodeMap: Map<string, string>
  highlightId?: string | null
  /** Zoom with the wheel only while Ctrl/Cmd is held - for diagrams inside a scrolling page */
  wheelZoomNeedsModifier?: boolean
  /** An editor: nodes can be dragged, the ground clicked, nodes connected (see `tool`) */
  editable?: boolean
  /** The editor's tool: 'select' drags nodes, 'connect' draws a band from node to node, anything else reports clicks */
  tool?: string
  /** Rows take clicks of their own (`navigateRow`, `openRow`); a row whose object is `highlightId` is marked */
  selectableRows?: boolean
  /**
   * Names editable in place: the name of a node (rowObjId null) or row to
   * edit, null where there is none. With it a double click edits the name
   * (`rename`) instead of opening the object.
   */
  renameValue?: (nodeObj: EObject, rowObjId: string | null) => string | null
  /** A small plus at a node's header and at each row, on hover: `add` */
  addable?: boolean
}>()

const emit = defineEmits<{
  (e: 'navigate', obj: EObject): void
  /** Double click on a node - an editor may step into the object */
  (e: 'open', obj: EObject): void
  /** A node was dragged by (dx, dy) in diagram units - the editor stores the new place */
  (e: 'move', obj: EObject, dx: number, dy: number): void
  /** A click on the ground, or on a node with a tool other than select: where, and the innermost node there */
  (e: 'place', x: number, y: number, obj: EObject | null): void
  /** The connect tool was dragged from one node to another */
  (e: 'connect', source: EObject, target: EObject): void
  /** With `selectableRows`: a click on a row - its row object id and the node's object */
  (e: 'navigateRow', rowObjId: string, nodeObj: EObject): void
  /** With `selectableRows`: a double click on a row */
  (e: 'openRow', rowObjId: string, nodeObj: EObject): void
  /** With `renameValue`: the new name of a node (rowObjId null) or row */
  (e: 'rename', nodeObj: EObject, rowObjId: string | null, value: string): void
  /** With `addable`: the plus of a node (rowObjId null) or row was clicked, at this point of the page */
  (e: 'add', nodeObj: EObject, rowObjId: string | null, clientX: number, clientY: number): void
}>()

function onAdd(node: RNode, rowId: string | null, e: MouseEvent): void {
  const ref = props.nodeIndex.get(node.id)
  if (ref) emit('add', ref.obj, rowId, e.clientX, e.clientY)
}

/* ── long names: cut with "…" to the node's width (the full name in the tooltip) ── */

let measureCtx: CanvasRenderingContext2D | null | undefined
const fitCache = new Map<string, string>()

const widthCache = new Map<string, number>()

/** The text's width in the font, in px; null where there is nothing to measure with */
function measureText(text: string, font: string): number | null {
  const key = `${font}|${text}`
  const hit = widthCache.get(key)
  if (hit !== undefined) return hit
  if (measureCtx === undefined) measureCtx = document.createElement('canvas').getContext('2d')
  if (!measureCtx) return null
  measureCtx.font = font
  const w = measureCtx.measureText(text).width
  if (widthCache.size > 5000) widthCache.clear()
  widthCache.set(key, w)
  return w
}

/** text, as long as it fits into maxW in the given font, else shortened and ended with "…" */
function fitText(text: string, maxW: number, font: string): string {
  if (!text || maxW <= 0) return text
  const key = `${font}|${maxW}|${text}`
  const hit = fitCache.get(key)
  if (hit !== undefined) return hit
  if (measureCtx === undefined) measureCtx = document.createElement('canvas').getContext('2d')
  const ctx = measureCtx
  if (!ctx) return text
  ctx.font = font
  let out = text
  if (ctx.measureText(text).width > maxW) {
    let lo = 0
    let hi = text.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid
      else hi = mid - 1
    }
    out = text.slice(0, lo).trimEnd() + '…'
  }
  if (fitCache.size > 2000) fitCache.clear()
  fitCache.set(key, out)
  return out
}

/** A node's name in its header, cut to the node's width */
function fitTitle(node: RNode): string {
  const x = node.icon ? 28 : 10
  return fitText(node.name, node.w - x - 8, `${node.italic ? 'italic ' : ''}600 13px sans-serif`)
}

/** The name being edited in place: over the node's header or the row, in diagram units */
const renaming = ref<{ nodeId: string; rowId: string | null; x: number; y: number; w: number; h: number; value: string } | null>(null)
const renameInput = ref<HTMLInputElement | null>(null)

/** Starts editing the name of a node or one of its rows; false where there is nothing to edit */
function startRename(node: RNode, rowId: string | null): boolean {
  if (!props.renameValue || props.editable) return false
  const ref = props.nodeIndex.get(node.id)
  if (!ref) return false
  const value = props.renameValue(ref.obj, rowId)
  if (value == null) return false
  let y = node.y
  let h = HEADER_H
  if (rowId) {
    const item = node.items.find(i => i.type === 'row' && i.row.rowObjId === rowId)
    if (!item) return false
    y = node.y + HEADER_H + item.y
    h = item.h
  }
  renaming.value = { nodeId: node.id, rowId, x: node.x, y, w: node.w, h, value }
  nextTick(() => {
    renameInput.value?.focus()
    renameInput.value?.select()
  })
  return true
}

function finishRename(commit: boolean): void {
  const r = renaming.value
  if (!r) return
  renaming.value = null
  if (!commit) return
  const ref = props.nodeIndex.get(r.nodeId)
  if (ref) emit('rename', ref.obj, r.rowId, r.value)
}

function onRowClick(node: RNode, item: LayoutItem, open: boolean): void {
  if (item.type !== 'row') return
  if (suppressClick) { suppressClick = false; return }
  const ref = props.nodeIndex.get(node.id)
  if (!ref) return
  if (open && startRename(node, item.row.rowObjId)) return
  if (open) emit('openRow', item.row.rowObjId, ref.obj)
  else emit('navigateRow', item.row.rowObjId, ref.obj)
}

function onNodeClick(node: RNode, e?: MouseEvent) {
  if (suppressClick) { suppressClick = false; return }
  if (props.editable && props.tool && props.tool !== 'select' && props.tool !== 'connect') {
    // A placing tool: the click goes to the ground handler with the node under it
    const p = e ? diagramPoint(e) : { x: node.x, y: node.y }
    const ref = props.nodeIndex.get(node.id)
    emit('place', p.x, p.y, ref?.obj ?? null)
    return
  }
  const ref = props.nodeIndex.get(node.id)
  if (ref) emit('navigate', ref.obj)
}

function onNodeOpen(node: RNode) {
  if (startRename(node, null)) return
  const ref = props.nodeIndex.get(node.id)
  if (ref) emit('open', ref.obj)
}

const { view, onWheel, onPanStart, onPanMove, onPanEnd, fitToContent } = usePanZoom()

const svgEl = ref<SVGSVGElement | null>(null)

/* ── editing: dragging nodes, connecting them, clicking the ground ─ */

/** The node being dragged and how far, in diagram units */
const dragging = ref<{ id: string; dx: number; dy: number; startX: number; startY: number; moved: boolean } | null>(null)
/** The connect band: from a node to the pointer (diagram units) */
const connecting = ref<{ id: string; x: number; y: number } | null>(null)
/** A click right after a drag is not a selection */
let suppressClick = false
/** Where a pan began (client units); a pan that moved swallows the click that follows it */
let panStart: { x: number; y: number } | null = null

/** The click that follows this pointer-up is swallowed; afterwards clicks count again */
function swallowNextClick(): void {
  suppressClick = true
  setTimeout(() => { suppressClick = false }, 0)
}

/** Keeps the pointer on the svg while dragging; a synthetic pointer (tests) has none to capture */
function capturePointer(e: PointerEvent): void {
  try { svgEl.value?.setPointerCapture(e.pointerId) } catch { /* no active pointer */ }
}

/** Pointer position in diagram units */
function diagramPoint(e: PointerEvent | MouseEvent): { x: number; y: number } {
  const rect = svgEl.value?.getBoundingClientRect()
  const px = e.clientX - (rect?.left ?? 0)
  const py = e.clientY - (rect?.top ?? 0)
  return { x: (px - view.x) / view.scale, y: (py - view.y) / view.scale }
}

function onNodePointerDown(node: RNode, e: PointerEvent): void {
  if (!props.editable || e.button !== 0) return
  const tool = props.tool ?? 'select'
  if (tool === 'connect') {
    e.stopPropagation()
    e.preventDefault()
    const p = diagramPoint(e)
    connecting.value = { id: node.id, x: p.x, y: p.y }
    capturePointer(e)
    return
  }
  if (tool !== 'select') return
  e.stopPropagation()
  e.preventDefault()
  dragging.value = { id: node.id, dx: 0, dy: 0, startX: e.clientX, startY: e.clientY, moved: false }
  capturePointer(e)
}

/** What the pointer went down on - the pan captures the pointer, so the click lands on the svg, not there */
let downTarget: Element | null = null

function onSvgPointerDown(e: PointerEvent): void {
  downTarget = e.target instanceof Element ? e.target : null
  if (e.button === 0 || e.button === 1) panStart = { x: e.clientX, y: e.clientY }
  onPanStart(e)
}

function onSvgPointerMove(e: PointerEvent): void {
  const d = dragging.value
  if (d) {
    d.dx = (e.clientX - d.startX) / view.scale
    d.dy = (e.clientY - d.startY) / view.scale
    if (Math.abs(e.clientX - d.startX) > 2 || Math.abs(e.clientY - d.startY) > 2) d.moved = true
    return
  }
  const c = connecting.value
  if (c) {
    const p = diagramPoint(e)
    c.x = p.x
    c.y = p.y
    return
  }
  onPanMove(e)
}

/** The innermost node at a point in diagram units, or null */
function nodeAt(x: number, y: number): RNode | null {
  let best: RNode | null = null
  let bestArea = Infinity
  for (const n of nodes.value) {
    if (x < n.x || y < n.y || x > n.x + n.w || y > n.y + n.h) continue
    const area = n.w * n.h
    if (area < bestArea) { best = n; bestArea = area }
  }
  return best
}

function onSvgPointerUp(e: PointerEvent): void {
  const d = dragging.value
  if (d) {
    dragging.value = null
    if (d.moved) {
      swallowNextClick()
      const ref = props.nodeIndex.get(d.id)
      if (ref) emit('move', ref.obj, d.dx, d.dy)
    }
    return
  }
  const c = connecting.value
  if (c) {
    connecting.value = null
    swallowNextClick()
    const target = nodeAt(c.x, c.y)
    const from = props.nodeIndex.get(c.id)
    const to = target ? props.nodeIndex.get(target.id) : null
    if (from && to && from.obj !== to.obj) emit('connect', from.obj, to.obj)
    return
  }
  if (panStart && (Math.abs(e.clientX - panStart.x) > 2 || Math.abs(e.clientY - panStart.y) > 2)) swallowNextClick()
  panStart = null
  onPanEnd()
}

/** The pointer is gone (cancelled, capture lost): whatever was under way ends without effect */
function onSvgPointerCancel(): void {
  dragging.value = null
  connecting.value = null
  panStart = null
  onPanEnd()
}

/** A click on the ground, or on a node while a tool other than select is active */
/**
 * A click the pan's pointer capture took from a node or row: hand it to
 * them as if it had reached them. True when there was one.
 */
function clickOnDownTarget(open: boolean, e?: MouseEvent): boolean {
  const nodeEl = downTarget?.closest?.('[data-node-id]')
  if (!nodeEl) return false
  const node = nodes.value.find(n => n.id === nodeEl.getAttribute('data-node-id'))
  if (!node) return false
  const rowId = downTarget?.closest?.('[data-row-id]')?.getAttribute('data-row-id')
  // The plus: a click adds, a double click does nothing more
  if (downTarget?.closest?.('[data-add]')) {
    if (!open && e) onAdd(node, rowId ?? null, e)
    return true
  }
  const item = rowId ? node.items.find(i => i.type === 'row' && i.row.rowObjId === rowId) : undefined
  if (item && props.selectableRows) onRowClick(node, item, open)
  else if (open) onNodeOpen(node)
  else onNodeClick(node)
  return true
}

function onSvgClick(e: MouseEvent): void {
  if (suppressClick) { suppressClick = false; return }
  if (!props.editable) {
    clickOnDownTarget(false, e)
    return
  }
  const p = diagramPoint(e)
  const n = nodeAt(p.x, p.y)
  emit('place', p.x, p.y, n ? props.nodeIndex.get(n.id)?.obj ?? null : null)
}

/** The connect band's start: the centre of the node it comes from */
const bandStart = computed(() => {
  const c = connecting.value
  if (!c) return null
  const n = nodes.value.find(x => x.id === c.id)
  return n ? { x: n.x + n.w / 2, y: n.y + n.h / 2 } : null
})

/** Without the modifier (when it is needed) the wheel scrolls the page as usual */
function onWheelEvent(e: WheelEvent): void {
  if (props.wheelZoomNeedsModifier && !e.ctrlKey && !e.metaKey) return
  onWheel(e)
}

interface RNode {
  id: string
  x: number; y: number; w: number; h: number
  name: string
  stereotype: string
  subtitle: string
  icon: string
  headerColor: string
  items: LayoutItem[]
  container: boolean
  bracketLane: number
  highlighted: boolean
  headerBadges: { icon: string; color: string }[]
  italic: boolean
  /** The object's note, shown while the node is hovered */
  note: string
}

const nodeParentId = new Map<string, string>()

const nodes = computed<RNode[]>(() => {
  void props.renderVersion
  const g = props.laidOut
  if (!g) return []
  const out: RNode[] = []
  nodeParentId.clear()
  // A node being dragged moves with the pointer, its children with it
  const d = dragging.value
  const walk = (parent: any, offX: number, offY: number, parentNodeId?: string, shifted = false) => {
    for (const c of parent.children ?? []) {
      const drag = shifted || (d?.id === c.id)
      const x = offX + (c.x ?? 0) + (drag && !shifted ? d!.dx : 0)
      const y = offY + (c.y ?? 0) + (drag && !shifted ? d!.dy : 0)
      if (parentNodeId) nodeParentId.set(c.id, parentNodeId)
      const ref = props.nodeIndex.get(c.id)
      if (ref) {
        const nv = resolveNodeView(ref.obj, ref.mapping, ref.ctx)
        const nodeItems = layoutNode(nv).items
        const bc = countBrackets(nodeItems) + connectorCount(nodeItems)
        out.push({
          id: c.id,
          x, y,
          w: c.width ?? MIN_NODE_W,
          h: c.height ?? HEADER_H + ROW_H,
          name: nv.title,
          stereotype: nv.stereotype,
          subtitle: nv.subtitle,
          icon: nv.icon,
          headerColor: nodeHeaderColor(ref.mapping),
          items: nodeItems,
          container: (c.children?.length ?? 0) > 0,
          bracketLane: bc > 0 ? 6 + bc * 9 : 0,
          highlighted: isHighlighted(ref.obj),
          headerBadges: nv.headerBadges,
          italic: nv.italic,
          note: ref.note ?? '',
        })
      } else if (c.children?.length) {
        out.push({
          id: c.id,
          x, y,
          w: c.width ?? MIN_NODE_W,
          h: c.height ?? HEADER_H,
          name: c.labels?.[0]?.text ?? '',
          stereotype: '', subtitle: '', icon: '',
          headerColor: '#475569',
          items: [],
          container: true,
          bracketLane: 0,
          highlighted: false,
          headerBadges: [],
          italic: false,
          note: '',
        })
      }
      walk(c, x, y, c.id, drag)
    }
  }
  walk(g, 0, 0)
  return out
})

function isHighlighted(obj: EObject): boolean {
  if (!props.highlightId) return false
  return getNodeId(obj) === props.highlightId
}

const containerNodes = computed(() => nodes.value.filter((n) => n.container))
const leafNodes = computed(() => nodes.value.filter((n) => !n.container))

interface NodeCols {
  labelX: number
  typeX: number
  multX: number
  badgeStart: number
  markerX: number
}
function computeNodeCols(items: LayoutItem[], w: number, bracketLane: number): NodeCols {
  let hasKey = false, hasFk = false, hasOp = false, hasMarker = false, hasMult = false, maxBadges = 0
  for (const item of items) {
    if (item.type === 'row') {
      if (item.row.key) hasKey = true
      if (item.row.fk) hasFk = true
      if (item.row.op) hasOp = true
      if (item.row.marker) hasMarker = true
      if (item.row.multiplicity) hasMult = true
      if (item.row.badges.length > maxBadges) maxBadges = item.row.badges.length
    }
  }
  let maxGlyphs = 0
  for (const item of items) if (item.type === 'row') maxGlyphs = Math.max(maxGlyphs, item.row.glyphs.length)
  const labelX = (hasKey || hasFk ? 26 : hasOp ? 22 : maxGlyphs ? 8 : 12) + maxGlyphs * 12
  const R = w - bracketLane - 8
  const markerX = R - 5
  let right = hasMarker ? R - 14 : R
  const badgeStart = right - maxBadges * 13
  if (maxBadges) right = badgeStart - 4
  const multX = right
  const typeX = multX - (hasMult ? 34 : 2)
  return { labelX, typeX, multX, badgeStart, markerX }
}

const nodeColsMap = computed(() => {
  const m = new Map<string, NodeCols>()
  for (const n of nodes.value) m.set(n.id, computeNodeCols(n.items, n.w, n.bracketLane))
  return m
})

function countBrackets(items: LayoutItem[]): number {
  const counts = new Map<string, number>()
  for (const item of items) {
    if (item.type === 'row' && item.row.rowObjId) {
      counts.set(item.row.rowObjId, (counts.get(item.row.rowObjId) ?? 0) + 1)
    }
  }
  let n = 0
  for (const c of counts.values()) if (c >= 2) n++
  return n
}

interface Bracket {
  topY: number
  bottomY: number
  x: number
  /** Connector: the rows it reaches (y), drawn as ticks; the source row is topY or bottomY */
  ticks?: number[]
  sourceY?: number
  color?: string
  /** The rows it joins (by rowObjId) - marked while the bracket is hovered */
  rowIds: string[]
}
function computeBrackets(node: RNode): Bracket[] {
  const byId = new Map<string, number[]>()
  for (const item of node.items) {
    if (item.type === 'row' && item.row.rowObjId) {
      const arr = byId.get(item.row.rowObjId)
      if (arr) arr.push(HEADER_H + item.y + ROW_H / 2)
      else byId.set(item.row.rowObjId, [HEADER_H + item.y + ROW_H / 2])
    }
  }
  const brackets: Bracket[] = []
  for (const [rowObjId, positions] of byId) {
    if (positions.length >= 2) {
      brackets.push({
        topY: positions[0],
        bottomY: positions[positions.length - 1],
        x: 0,
        rowIds: [rowObjId],
      })
    }
  }
  // Connectors: a row (index, unique, trigger ...) to the rows of its objects
  const rowY = new Map<string, number>()
  for (const item of node.items) {
    if (item.type === 'row' && item.row.rowObjId && !rowY.has(item.row.rowObjId)) rowY.set(item.row.rowObjId, HEADER_H + item.y + ROW_H / 2)
  }
  for (const item of node.items) {
    if (item.type !== 'row') continue
    const ys = item.row.links.map(l => rowY.get(l)).filter((y): y is number => y != null)
    if (!ys.length) continue
    const sourceY = HEADER_H + item.y + ROW_H / 2
    const all = [...ys, sourceY]
    brackets.push({
      topY: Math.min(...all),
      bottomY: Math.max(...all),
      x: 0,
      ticks: ys,
      sourceY,
      color: item.row.color || undefined,
      rowIds: [item.row.rowObjId, ...item.row.links.filter(l => rowY.has(l))],
    })
  }
  /*
   * Left to right in the order their sections come in the node: indexes,
   * uniques, checks, defaults, triggers - a bracket's own row (a connector's
   * source, the lower row of a repeated object) decides
   */
  brackets.sort((a, b) => (a.sourceY ?? a.bottomY) - (b.sourceY ?? b.bottomY))
  brackets.forEach((br, i) => { br.x = node.w - node.bracketLane + 2 + i * 9 })
  return brackets
}

const DECO: Record<string, string> = {
  OPEN_ARROW: 'url(#mk-assoc)',
  TRIANGLE_HOLLOW: 'url(#mk-inherit)',
  TRIANGLE_FILLED: 'url(#mk-tri-filled)',
  DIAMOND_HOLLOW: 'url(#mk-diamond-hollow)',
  DIAMOND_FILLED: 'url(#mk-diamond-filled)',
  NONE: '',
}

function edgeStyle(meta?: { kind?: string; lineStyle?: string; sourceDecoration?: string; targetDecoration?: string }) {
  const kind = meta?.kind ?? ''
  const base = kind === 'INHERITANCE' ? 'edge-inherit'
    : kind === 'ASSOCIATION' ? 'edge-assoc'
    : kind === 'DEPENDENCY' ? 'edge-dep' : 'edge-fk'
  const cls = meta?.lineStyle === 'DASHED' ? `${base} edge-dashed` : meta?.lineStyle === 'SOLID' ? `${base} edge-solid` : base
  const start = DECO[meta?.sourceDecoration ?? ''] ?? ''
  let end = DECO[meta?.targetDecoration ?? ''] ?? ''
  if (!meta?.sourceDecoration && !meta?.targetDecoration) {
    if (kind === 'INHERITANCE') end = 'url(#mk-inherit)'
    else if (kind === 'ASSOCIATION' || kind === 'DEPENDENCY') end = 'url(#mk-assoc)'
  }
  return { cls, start, end }
}

/** Simple straight-line fallback for large graphs where tsrouter is too slow. */
/** Where the line from a node's centre towards (x, y) leaves the node */
function onBorder(n: NodeRect, x: number, y: number): { x: number; y: number } {
  const cx = n.x + n.w / 2, cy = n.y + n.h / 2
  const dx = x - cx, dy = y - cy
  if (!dx && !dy) return { x: cx, y: cy }
  const scale = Math.min(dx ? (n.w / 2) / Math.abs(dx) : Infinity, dy ? (n.h / 2) / Math.abs(dy) : Infinity)
  return { x: cx + dx * scale, y: cy + dy * scale }
}

function straightEdges(
  nodeRects: NodeRect[],
  edgeInputs: EdgeInput[],
): Map<string, EdgeRoute> {
  const nodeMap = new Map<string, NodeRect>()
  for (const n of nodeRects) nodeMap.set(n.id, n)
  const result = new Map<string, EdgeRoute>()
  for (const edge of edgeInputs) {
    const src = nodeMap.get(edge.srcId)
    const tgt = nodeMap.get(edge.tgtId)
    if (!src || !tgt) continue
    // From border to border on the line between the centres - not through the nodes
    const s0 = onBorder(src, tgt.x + tgt.w / 2, tgt.y + tgt.h / 2)
    const t0 = onBorder(tgt, src.x + src.w / 2, src.y + src.h / 2)
    result.set(edge.id, { path: [s0, t0], d: `M${s0.x},${s0.y} L${t0.x},${t0.y}` })
  }
  return result
}

/** The arrow heads reach this far along the edge from its end (the largest marker) */
const ARROW_LENGTH = 16

/**
 * The point on the edge `dist` along it from that end, round its bends - a
 * port's straight piece is only 24px, and a tag kept to its half sat on the
 * arrow head. Never past the edge's middle.
 */
function alongEdge(path: { x: number; y: number }[], atEnd: boolean, dist: number): { x: number; y: number } {
  if (path.length === 0) return { x: 0, y: 0 }
  const pts = atEnd ? [...path].reverse() : path
  let total = 0
  for (let i = 0; i + 1 < pts.length; i++) total += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y)
  let left = Math.min(dist, total / 2)
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1]
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    if (left <= len) return { x: a.x + ((b.x - a.x) / len) * left, y: a.y + ((b.y - a.y) / len) * left }
    left -= len
  }
  return pts[pts.length - 1] ?? { x: 0, y: 0 }
}

/** Whether the edge's last stretch at that end runs across rather than up or down */
function endsHorizontal(path: { x: number; y: number }[], atEnd: boolean): boolean {
  if (path.length < 2) return true
  const a = atEnd ? path[path.length - 1] : path[0]
  const b = atEnd ? path[path.length - 2] : path[1]
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
}

/**
 * Where an end's cardinality sits: beside the edge, past its arrow head -
 * left of a line coming down or up, below one coming across. On the line
 * it covered the arrow, and with bundled edges several arrows at once.
 */
function cardinalityAt(path: { x: number; y: number }[], atEnd: boolean): { x: number; y: number } {
  const p = alongEdge(path, atEnd, ARROW_LENGTH + 8)
  return endsHorizontal(path, atEnd) ? { x: p.x, y: p.y + 9 } : { x: p.x - 11, y: p.y }
}

/** Where an end's role name sits: on the other side of the edge than the cardinality, as far along */
function endLabelAt(path: { x: number; y: number }[], atEnd: boolean): { x: number; y: number; anchor: string } {
  const p = alongEdge(path, atEnd, ARROW_LENGTH + 8)
  if (path.length < 2) return { ...p, anchor: 'start' }
  const a = atEnd ? path[path.length - 1] : path[0]
  const b = atEnd ? path[path.length - 2] : path[1]
  // Horizontal end: above the line; vertical end: to the right of it
  return endsHorizontal(path, atEnd)
    ? { x: p.x, y: p.y - 6, anchor: b.x > a.x ? 'start' : 'end' }
    : { x: p.x + 6, y: p.y + 3, anchor: 'start' }
}

const TSROUTER_LIMIT = 50 // max nodes for full orthogonal routing

/** The colours edges take (EdgeMapping.color), each with an arrow marker of its own */
const edgeColors = computed(() => {
  const set = new Set<string>()
  for (const m of props.edgeMeta.values()) if (m.color) set.add(m.color)
  return [...set]
})
const colorIndex = (c: string) => edgeColors.value.indexOf(c)

const edges = computed(() => {
  const g = props.laidOut
  if (!g) return []
  // The outer frame (the diagram's root) is no obstacle - only when it is one: a frame alone at the top, holding all
  // (a focus diagram has several frames or plain nodes at the top)
  const topLevel = nodes.value.filter(n => !nodeParentId.has(n.id))
  const root = topLevel.length === 1 && topLevel[0].container ? topLevel[0] : null
  const nodeRects: NodeRect[] = nodes.value
    .filter(n => n !== root)
    .map(n => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h, parentId: nodeParentId.get(n.id) }))
  // Edges live in the innermost container holding both ends - gather them from every level,
  // with where that container lies (ELK gives an edge's bends relative to it)
  const elkEdges: any[] = []
  const edgeOffset = new Map<string, { x: number; y: number }>()
  const gather = (n: any, ox: number, oy: number) => {
    for (const e of n.edges ?? []) { elkEdges.push(e); edgeOffset.set(e.id, { x: ox, y: oy }) }
    for (const c of n.children ?? []) gather(c, ox + (c.x ?? 0), oy + (c.y ?? 0))
  }
  gather(g, 0, 0)
  // Edges lifted for the layout (gene.liftEdges): the real ones come along on the graph
  const lifted = (g as any).routeEdges as any[] | undefined
  if (lifted) elkEdges.splice(0, elkEdges.length, ...lifted)
  const edgeInputs: EdgeInput[] = elkEdges.map(e => {
    const rawSrcId = e.sources?.[0] as string
    const tgtId = e.targets?.[0] as string
    const srcNodeId = props.portNodeMap.get(rawSrcId) ?? rawSrcId
    const meta = props.edgeMeta.get(e.id)
    // A definition may let edges come in from above, those of one kind (colour) together (gene.edgeEntry = top)
    const entryTop = g.layoutOptions?.['gene.edgeEntry'] === 'top'
    return { id: e.id, srcId: srcNodeId, tgtId, sourcePortY: meta?.sourcePortY, entryTop, group: entryTop ? `${meta?.kind ?? ''}${meta?.color ?? ''}` : undefined, kind: meta?.kind, targetPortY: meta?.targetPortY }
  })
  // Use tsrouter for small graphs, straight lines for large ones
  // A definition may keep the layout's own edge routes (gene.edgeRouting = elk) - layered diagrams route cleanly themselves
  const elkRoutes = g.layoutOptions?.['gene.edgeRouting'] === 'elk'
  // A definition may widen the berth lines keep around nodes (gene.edgeMargin, px)
  const edgeMargin = Number(g.layoutOptions?.['gene.edgeMargin'])
  const routeOptions = { margin: Number.isFinite(edgeMargin) && edgeMargin > 0 ? edgeMargin : undefined }
  const routes = elkRoutes
    ? new Map<string, EdgeRoute>()
    : nodeRects.length <= TSROUTER_LIMIT
      ? routeAllEdges(nodeRects, edgeInputs, routeOptions)
      : straightEdges(nodeRects, edgeInputs)
  if (elkRoutes) {
    for (const e of elkEdges) {
      const sec = e.sections?.[0]
      const off = edgeOffset.get(e.id)
      if (!sec || !off) continue
      const pts = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint].map((p: any) => ({ x: p.x + off.x, y: p.y + off.y }))
      routes.set(e.id, { path: pts, d: 'M' + pts.map(p => `${p.x},${p.y}`).join(' L') })
    }
  }
  /*
   * An edge the router found no way for among all the others - the lines
   * before it took every corridor into its target - gets a second go on its
   * own, round the nodes only: orthogonal, if over some line. What fails even
   * then is drawn straight - not left out (its label would sit at 0,0).
   */
  let unrouted = edgeInputs.filter(e => !routes.has(e.id))
  if (unrouted.length && !elkRoutes && nodeRects.length <= TSROUTER_LIMIT) {
    for (const [id, r] of routeAllEdges(nodeRects, unrouted, routeOptions)) routes.set(id, r)
    unrouted = unrouted.filter(e => !routes.has(e.id))
  }
  if (unrouted.length) for (const [id, r] of straightEdges(nodeRects, unrouted)) routes.set(id, r)
  const byId = new Map(edgeInputs.map(e => [e.id, e]))
  // What a name must not lie on: the classes (not the packages around them) and the names placed before it
  const taken: Box[] = nodes.value
    .filter(n => n !== root && !n.container)
    .map(n => ({ x0: n.x, y0: n.y, x1: n.x + n.w, y1: n.y + n.h }))
  const list = elkEdges.map((e: any) => {
    const lbl = e.labels?.[0]
    const meta = props.edgeMeta.get(e.id)
    const { cls, start, end } = edgeStyle(meta)
    const route = routes.get(e.id)
    const path = route?.path ?? []
    const sp = path[0] ?? { x: 0, y: 0 }
    const ep = path[path.length - 1] ?? { x: 0, y: 0 }
    const label = lbl?.text ?? ''
    const others = [...routes.entries()].filter(([id]) => id !== e.id).map(([, r]) => r.path)
    const at = placeLabel(path, label, others, taken)
    if (label && at.box) taken.push(at.box)
    const color = meta?.color ?? ''
    const colored = (m: string) => (color && m === 'url(#mk-assoc)' ? `url(#mk-assoc-c${colorIndex(color)})` : m)
    const input = byId.get(e.id)
    return { id: e.id, d: route?.d ?? '', path, lx: at.x, ly: at.y, color,
      srcId: input?.srcId ?? '', tgtId: input?.tgtId ?? '',
      start: colored(start), end: colored(end),
      label, cls, sp, ep,
      sourceCard: meta?.sourceCardinality ?? '', targetCard: meta?.targetCardinality ?? '',
      note: meta?.note ?? '',
      sourceLabel: meta?.sourceLabel ?? '', targetLabel: meta?.targetLabel ?? '',
      sl: endLabelAt(path, false), tl: endLabelAt(path, true),
      sc: cardinalityAt(path, false), tc: cardinalityAt(path, true),
      scd: endDirection(path, false), tcd: endDirection(path, true) }
  })
  spreadCards(list)
  return list
})

type Pt = { x: number; y: number }
type Box = { x0: number; y0: number; x1: number; y1: number }

/**
 * The width of an edge's name tag: the text measured in its font (10px
 * sans-serif), 6px either side. An estimate per glyph was too small for
 * capitals and underscores (FK_ORDER_LINE_PRODUCT): the text ran out of the
 * tag, and tags placed as if narrower lay on one another.
 */
function tagW(text: string): number {
  const measured = measureText(text, '10px sans-serif')
  return (measured ?? text.length * 6.5) + 12
}

/** How many stretches of the paths run through the box, with a little room around it */
function crossings(box: Box, paths: Pt[][], room = 4): number {
  const x0 = box.x0 - room, y0 = box.y0 - room, x1 = box.x1 + room, y1 = box.y1 + room
  let n = 0
  for (const p of paths) {
    for (let i = 0; i + 1 < p.length; i++) {
      const a = p[i], b = p[i + 1]
      const sx0 = Math.min(a.x, b.x), sx1 = Math.max(a.x, b.x), sy0 = Math.min(a.y, b.y), sy1 = Math.max(a.y, b.y)
      // Orthogonal stretches (and the box of a slanted one): overlapping extents is crossing
      if (sx1 >= x0 && sx0 <= x1 && sy1 >= y0 && sy0 <= y1) n++
    }
  }
  return n
}

/** How many of the boxes the box lies on, with a little room around it */
function overlaps(box: Box, boxes: Box[], room = 2): number {
  return boxes.filter(b => box.x1 + room >= b.x0 && box.x0 - room <= b.x1 && box.y1 + room >= b.y0 && box.y0 - room <= b.y1).length
}

/**
 * Where an edge's name tag goes: on the edge, over a stretch of it that no
 * other line runs through - neither another edge nor the edge's own next
 * bend - and off the classes and the tags placed before. The stretches are
 * tried longest first, each at its middle and then further out. If every
 * place is taken, the one with the least in the way.
 */
function placeLabel(path: Pt[], text: string, others: Pt[][], taken: Box[]): { x: number; y: number; box?: Box } {
  if (path.length < 2 || !text) return { x: path[0]?.x ?? 0, y: path[0]?.y ?? 0 }
  const stretches = []
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i], b = path[i + 1]
    stretches.push({ a, b, len: Math.hypot(b.x - a.x, b.y - a.y), i })
  }
  stretches.sort((s, t) => t.len - s.len)
  const w = tagW(text), h = 14
  const candidates: { x: number; y: number; box: Box; cut: boolean; own: Pt[][] }[] = []
  for (const s of stretches) {
    const horizontal = Math.abs(s.b.x - s.a.x) >= Math.abs(s.b.y - s.a.y)
    // The tag has to fit on the stretch, along it, with a little line showing either side
    const cut = s.len < (horizontal ? w : h) + 8
    // The edge's other stretches: a tag on a short stretch must not cover the bend after it
    const own = stretches.filter(o => o.i !== s.i).map(o => [o.a, o.b])
    for (const f of [0.5, 0.3, 0.7, 0.15, 0.85]) {
      const x = s.a.x + (s.b.x - s.a.x) * f, y = s.a.y + (s.b.y - s.a.y) * f
      candidates.push({ x, y, box: { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 }, cut, own })
    }
  }
  // A cut stretch counts as one thing in the way; so does each line and each box
  const cost = (c: typeof candidates[number]) =>
    (c.cut ? 1 : 0) + crossings(c.box, others) + crossings(c.box, c.own) + overlaps(c.box, taken)
  let pick = candidates[0], best = Infinity
  for (const c of candidates) {
    const k = cost(c)
    if (k === 0) { pick = c; break }
    if (k < best) { best = k; pick = c }
  }
  return { x: pick.x, y: pick.y, box: pick.box }
}

/** Unit vector pointing from an end of the path along it, away from the node there */
function endDirection(path: { x: number; y: number }[], atEnd: boolean): { x: number; y: number } {
  if (path.length < 2) return { x: 0, y: 0 }
  const a = atEnd ? path[path.length - 1] : path[0]
  const b = atEnd ? path[path.length - 2] : path[1]
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
  return { x: (b.x - a.x) / len, y: (b.y - a.y) / len }
}

/**
 * Edges sharing a port (bundled into one node) put their cardinalities on
 * one spot, unreadable. The same text shows once there; different ones line
 * up along the edge, each a tag's width further from the node.
 */
function spreadCards(list: { sourceCard: string; targetCard: string; sc: { x: number; y: number }; tc: { x: number; y: number }; scd: { x: number; y: number }; tcd: { x: number; y: number } }[]): void {
  const spots: { x: number; y: number; next: number; texts: Set<string> }[] = []
  for (const edge of list) {
    for (const end of ['sc', 'tc'] as const) {
      const text = end === 'sc' ? edge.sourceCard : edge.targetCard
      if (!text) continue
      const p = edge[end]
      // The same spot: within a tag's height - bundled lines a few pixels apart count as one
      let spot = spots.find(s => Math.abs(s.x - p.x) < 12 && Math.abs(s.y - p.y) < 12)
      if (!spot) spots.push(spot = { x: p.x, y: p.y, next: 0, texts: new Set() })
      if (spot.texts.has(text)) {
        if (end === 'sc') edge.sourceCard = ''
        else edge.targetCard = ''
        continue
      }
      spot.texts.add(text)
      if (spot.next > 0) {
        const d = end === 'sc' ? edge.scd : edge.tcd
        const step = cardW(text) + 4
        edge[end] = { x: p.x + d.x * step * spot.next, y: p.y + d.y * step * spot.next }
      }
      spot.next++
    }
  }
}

/*
 * Hovering a node brings out its edges and their other ends; hovering an
 * edge (its line or its name tag) brings out the edge, its two nodes and
 * the rows it starts and ends at. The rest of the diagram steps back
 * (dimmed). Nothing moves, so the eye stays where it was.
 */
const hoveredId = ref<string | null>(null)
const hoveredEdgeId = ref<string | null>(null)
/** The row under the mouse, with its note and where the note's line starts (the row's right end) */
const hoveredRow = ref<{ note: string; x: number; y: number } | null>(null)

function enterRow(node: RNode, item: LayoutItem): void {
  if (item.type !== 'row') return
  hoveredRow.value = { note: item.row.note, x: node.x + node.w, y: node.y + HEADER_H + item.y + item.h / 2 }
}

const hoverRelated = computed(() => {
  const edgeId = hoveredEdgeId.value
  if (edgeId) {
    const e = edges.value.find(x => x.id === edgeId)
    if (!e) return null
    const meta = props.edgeMeta.get(edgeId)
    const rows = new Set<string>()
    if (meta?.sourceRowId) rows.add(`${e.srcId}|${meta.sourceRowId}`)
    if (meta?.targetRowId) rows.add(`${e.tgtId}|${meta.targetRowId}`)
    return { nodes: new Set([e.srcId, e.tgtId]), edges: new Set([edgeId]), rows }
  }
  const id = hoveredId.value
  if (!id) return null
  const nodes = new Set<string>([id])
  const edgeIds = new Set<string>()
  for (const e of edges.value) {
    if (e.srcId === id || e.tgtId === id) {
      edgeIds.add(e.id)
      nodes.add(e.srcId)
      nodes.add(e.tgtId)
    }
  }
  return { nodes, edges: edgeIds, rows: new Set<string>() }
})

/** The bracket under the mouse (lines inside a node: index to its columns …), with the rows it joins */
const hoveredBracket = ref<{ key: string; nodeId: string; rows: Set<string> } | null>(null)

function enterBracket(node: RNode, index: number, br: Bracket): void {
  hoveredBracket.value = { key: `${node.id}#${index}`, nodeId: node.id, rows: new Set(br.rowIds) }
}

/** Whether the row (by its object) in the node is an end of the hovered edge or bracket */
function rowHighlighted(nodeId: string, rowObjId: string | undefined): boolean {
  if (!rowObjId) return false
  if (props.selectableRows && props.highlightId && rowObjId === props.highlightId) return true
  const hb = hoveredBracket.value
  if (hb && hb.nodeId === nodeId && hb.rows.has(rowObjId)) return true
  return !!hoverRelated.value?.rows.has(`${nodeId}|${rowObjId}`)
}

const NOTE_COLS = 36
const NOTE_LINES = 8

/** A note's text in lines of at most NOTE_COLS glyphs, broken at spaces; a long one ends in … */
function noteLines(text: string): string[] {
  const lines: string[] = []
  for (const para of text.split(/\r?\n/)) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (line && line.length + 1 + word.length > NOTE_COLS) { lines.push(line); line = word }
      else line = line ? `${line} ${word}` : word
    }
    if (line) lines.push(line)
  }
  if (lines.length > NOTE_LINES) return [...lines.slice(0, NOTE_LINES - 1), lines[NOTE_LINES - 1].slice(0, NOTE_COLS - 1) + '…']
  return lines
}

/*
 * The note of the hovered element, as a UML note (a sheet with a folded
 * corner) beside it, tied to the element by a dashed straight line - slanted
 * where it must be, so it is not taken for an association or inheritance.
 * A node's note hangs at its top right corner, an edge's at its name tag.
 */
const hoverNote = computed(() => {
  let text = '', ax = 0, ay = 0
  if (hoveredRow.value?.note) {
    // A row's note hangs at the row's right end
    text = hoveredRow.value.note
    ax = hoveredRow.value.x; ay = hoveredRow.value.y
  } else if (hoveredEdgeId.value) {
    const e = edges.value.find(x => x.id === hoveredEdgeId.value)
    if (!e) return null
    text = props.edgeMeta.get(e.id)?.note ?? ''
    // From the tag's upper right corner
    if (e.label) { ax = e.lx + tagW(e.label) / 2; ay = e.ly - 7 }
    else { const m = midpoint(e.path); if (!m) return null; ax = m.x; ay = m.y }
  } else if (hoveredId.value) {
    const n = nodes.value.find(x => x.id === hoveredId.value)
    if (!n) return null
    text = n.note
    ax = n.x + n.w; ay = n.y
  }
  if (!text) return null
  const lines = noteLines(text)
  // A card: accent bar and padding left, a caption line above the text
  const w = Math.max(...lines.map(l => l.length)) * 5.5 + 30
  const h = lines.length * 13 + 32
  // Up and to the right of the anchor; the line runs from the note's lower left corner
  const x = ax + 36, y = ay - h - 28
  return { lines, x, y, w, h, ax, ay, lx: x, ly: y + h }
})

/** The middle of an edge's path, for a note on an edge without a name tag */
function midpoint(path: Pt[]): Pt | null {
  if (path.length < 2) return null
  const i = Math.floor((path.length - 1) / 2)
  return { x: (path[i].x + path[i + 1].x) / 2, y: (path[i].y + path[i + 1].y) / 2 }
}

function nodeDimmed(id: string): boolean {
  // A hovered bracket: only its node stays in full
  if (hoveredBracket.value) return id !== hoveredBracket.value.nodeId
  const r = hoverRelated.value
  return !!r && !r.nodes.has(id)
}

function edgeDimmed(id: string): boolean {
  // A hovered bracket: every edge recedes
  if (hoveredBracket.value) return true
  const r = hoverRelated.value
  return !!r && !r.edges.has(id)
}

function edgeRelated(id: string): boolean {
  if (hoveredBracket.value) return false
  return !!hoverRelated.value?.edges.has(id)
}

function headerBadgeW(text: string): number {
  return Math.max(22, text.length * 6 + 12)
}

/** Header badges sit right-aligned in a row, the first rightmost */
function headerBadgeOffset(badges: { icon: string }[], index: number): number {
  let x = 0
  for (let i = 0; i < index; i++) x += headerBadgeW(badges[i].icon) + 4
  return x
}

function cardW(text: string): number {
  return Math.max(12, text.length * 5.5 + 6)
}

const viewTransform = computed(() => `translate(${view.x}, ${view.y}) scale(${view.scale})`)

defineExpose({ fitToContent, view })
</script>

<template>
  <svg
    ref="svgEl"
    class="diagram-svg"
    :class="{ editable, [`tool-${tool ?? 'select'}`]: editable }"
    @wheel="onWheelEvent"
    @pointerdown="onSvgPointerDown"
    @pointermove="onSvgPointerMove"
    @pointerup="onSvgPointerUp"
    @pointercancel="onSvgPointerCancel"
    @lostpointercapture="onSvgPointerCancel"
    @click="onSvgClick"
    @dblclick="!editable && clickOnDownTarget(true)"
  >
    <defs>
      <marker id="mk-inherit" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="14"
          markerHeight="14" orient="auto-start-reverse">
        <path d="M1,1 L11,6 L1,11 Z" class="mk-hollow" />
      </marker>
      <marker id="mk-assoc" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="11"
          markerHeight="11" orient="auto-start-reverse">
        <path d="M1,1 L9,5 L1,9" class="mk-open" />
      </marker>
      <!-- The open arrow once per edge colour, so the arrow takes its line's colour -->
      <marker v-for="(c, i) in edgeColors" :id="`mk-assoc-c${i}`" :key="c" viewBox="0 0 10 10" refX="9" refY="5"
          markerWidth="11" markerHeight="11" orient="auto-start-reverse">
        <path d="M1,1 L9,5 L1,9" class="mk-open" :style="{ stroke: c }" />
      </marker>
      <marker id="mk-tri-filled" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12"
          markerHeight="12" orient="auto-start-reverse">
        <path d="M1,1 L11,6 L1,11 Z" class="mk-filled" />
      </marker>
      <marker id="mk-diamond-hollow" viewBox="0 0 16 12" refX="15" refY="6" markerWidth="16"
          markerHeight="12" orient="auto-start-reverse">
        <path d="M1,6 L8,1 L15,6 L8,11 Z" class="mk-hollow" />
      </marker>
      <marker id="mk-diamond-filled" viewBox="0 0 16 12" refX="15" refY="6" markerWidth="16"
          markerHeight="12" orient="auto-start-reverse">
        <path d="M1,6 L8,1 L15,6 L8,11 Z" class="mk-filled" />
      </marker>
      <!-- Highlight glow filter -->
      <!-- Soft shadow under a note card -->
      <filter id="note-shadow" x="-10%" y="-10%" width="120%" height="130%">
        <feDropShadow dx="0" dy="2" stdDeviation="3" flood-opacity="0.25" />
      </filter>
      <filter id="highlight-glow" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="0" stdDeviation="4" flood-opacity="0.5" class="highlight-shadow" />
      </filter>
    </defs>

    <g :transform="viewTransform">
      <!-- containers -->
      <g v-for="node in containerNodes" :key="node.id"
        :transform="`translate(${node.x}, ${node.y})`"
        class="node clickable" :class="{ highlighted: node.highlighted, dimmed: nodeDimmed(node.id) }"
        :data-node-id="node.id"
        @pointerdown="onNodePointerDown(node, $event)"
        @click.stop="onNodeClick(node, $event)" @dblclick.stop="onNodeOpen(node)">
        <rect class="frame frame-container" x="0" y="0" :width="node.w" :height="node.h" rx="4" ry="4"
           />
        <rect class="header" x="0" y="0" :width="node.w" :height="HEADER_H" rx="4" ry="4"
          :style="{ fill: node.headerColor, fillOpacity: 0.16 }" />
        <line x1="0" :y1="HEADER_H" :x2="node.w" :y2="HEADER_H" class="header-rule" :style="{ stroke: node.headerColor }" />
        <!-- The plus: what can go into the node -->
        <g v-if="addable && !editable" class="add-btn" data-add="" :transform="`translate(${node.w}, ${HEADER_H / 2})`"
          @click.stop="onAdd(node, null, $event)" @dblclick.stop>
          <title>Hinzufügen …</title>
          <circle r="8" />
          <text y="4" text-anchor="middle">+</text>
        </g>
        <text v-if="node.icon" x="11" y="22" class="type-icon" :style="{ fill: node.headerColor }">{{ node.icon }}</text>
        <template v-if="node.subtitle">
          <text :x="node.icon ? 28 : 10" y="15" class="title-dark" :class="{ italic: node.italic }"><title>{{ node.name }}</title>{{ fitTitle(node) }}</text>
          <text :x="node.icon ? 28 : 10" y="27" class="subtitle-dim">{{ node.subtitle }}</text>
        </template>
        <template v-else-if="node.stereotype">
          <text :x="node.icon ? 28 : 10" y="14" class="kind">{{ node.stereotype }}</text>
          <text :x="node.icon ? 28 : 10" y="27" class="title-dark" :class="{ italic: node.italic }"><title>{{ node.name }}</title>{{ fitTitle(node) }}</text>
        </template>
        <text v-else :x="node.icon ? 28 : 10" y="21" class="title-dark" :class="{ italic: node.italic }"><title>{{ node.name }}</title>{{ fitTitle(node) }}</text>
        <g v-for="(b, bi) in node.headerBadges" :key="`hb-${bi}`" class="header-badge"
          :transform="`translate(${node.w - 8 - headerBadgeOffset(node.headerBadges, bi)}, 9)`">
          <rect :x="-headerBadgeW(b.icon)" y="0" :width="headerBadgeW(b.icon)" height="15" rx="7.5"
            :style="{ fill: `color-mix(in srgb, ${b.color || '#f59e0b'} 25%, var(--diagram-surface))`, stroke: b.color || '#f59e0b' }" />
          <text :x="-headerBadgeW(b.icon) / 2" y="11" text-anchor="middle">{{ b.icon }}</text>
        </g>
        <g v-if="node.highlighted" class="main-badge" :transform="`translate(${node.w}, 0)`">
          <rect x="-30" y="-9" width="34" height="14" rx="7" />
          <text x="-13" y="2" text-anchor="middle">main</text>
        </g>
      </g>

      <!-- edges -->
      <g v-for="edge in edges" :key="edge.id" class="edge" :class="{ dimmed: edgeDimmed(edge.id), related: edgeRelated(edge.id) }"
        @mouseenter="hoveredEdgeId = edge.id" @mouseleave="hoveredEdgeId = null">
        <!-- A wide, unseen stroke under the line, so the line is easy to hover -->
        <path :d="edge.d" class="edge-hit" />
        <path :d="edge.d" class="edge-line" :class="edge.cls" :style="edge.color ? { stroke: edge.color } : undefined"
          :marker-start="edge.start || undefined" :marker-end="edge.end || undefined" />
        <text v-if="edge.sourceLabel" :x="edge.sl.x" :y="edge.sl.y" :text-anchor="edge.sl.anchor" class="end-label">{{ edge.sourceLabel }}</text>
        <text v-if="edge.targetLabel" :x="edge.tl.x" :y="edge.tl.y" :text-anchor="edge.tl.anchor" class="end-label">{{ edge.targetLabel }}</text>
      </g>

      <!-- The edges' names as tags on their lines and their multiplicities, above every line: the line's colour as border and text, white inside -->
      <template v-for="edge in edges" :key="`tag:${edge.id}`">
        <g v-if="edge.sourceCard || edge.targetCard" class="edge-cards" :class="{ dimmed: edgeDimmed(edge.id), related: edgeRelated(edge.id) }"
          @mouseenter="hoveredEdgeId = edge.id" @mouseleave="hoveredEdgeId = null">
          <g v-if="edge.sourceCard" :transform="`translate(${edge.sc.x}, ${edge.sc.y})`" class="card">
            <rect :x="-cardW(edge.sourceCard) / 2" y="-6" :width="cardW(edge.sourceCard)" height="12" rx="6" />
            <text y="3" text-anchor="middle">{{ edge.sourceCard }}</text>
          </g>
          <g v-if="edge.targetCard" :transform="`translate(${edge.tc.x}, ${edge.tc.y})`" class="card">
            <rect :x="-cardW(edge.targetCard) / 2" y="-6" :width="cardW(edge.targetCard)" height="12" rx="6" />
            <text y="3" text-anchor="middle">{{ edge.targetCard }}</text>
          </g>
        </g>
        <g v-if="edge.label" :transform="`translate(${edge.lx}, ${edge.ly})`" class="edge-tag"
          :class="{ dimmed: edgeDimmed(edge.id), related: edgeRelated(edge.id) }"
          @mouseenter="hoveredEdgeId = edge.id" @mouseleave="hoveredEdgeId = null">
          <rect :x="-tagW(edge.label) / 2" y="-7" :width="tagW(edge.label)" height="14" rx="7"
            :style="edge.color ? { stroke: edge.color } : undefined" />
          <text y="3.5" text-anchor="middle" :style="edge.color ? { fill: edge.color } : undefined">{{ edge.label }}</text>
          <circle v-if="edge.note" :cx="tagW(edge.label) / 2" cy="-7" r="3" class="note-dot" />
        </g>
      </template>

      <!-- leaf nodes -->
      <g v-for="node in leafNodes" :key="node.id"
        :transform="`translate(${node.x}, ${node.y})`"
        class="node clickable" :class="{ highlighted: node.highlighted, dimmed: nodeDimmed(node.id) }"
        :data-node-id="node.id"
        @pointerdown="onNodePointerDown(node, $event)"
        @click.stop="onNodeClick(node, $event)" @dblclick.stop="onNodeOpen(node)"
        @mouseenter="hoveredId = node.id" @mouseleave="hoveredId = null">
        <rect class="frame" x="0" y="0" :width="node.w" :height="node.h" rx="4" ry="4"
           />
        <rect class="header" x="0" y="0" :width="node.w" :height="HEADER_H" rx="4" ry="4"
          :style="{ fill: node.headerColor, fillOpacity: 0.16 }" />
        <line x1="0" :y1="HEADER_H" :x2="node.w" :y2="HEADER_H" class="header-rule" :style="{ stroke: node.headerColor }" />
        <!-- The plus: what can go into the node -->
        <g v-if="addable && !editable" class="add-btn" data-add="" :transform="`translate(${node.w}, ${HEADER_H / 2})`"
          @click.stop="onAdd(node, null, $event)" @dblclick.stop>
          <title>Hinzufügen …</title>
          <circle r="8" />
          <text y="4" text-anchor="middle">+</text>
        </g>
        <!-- A dot where a note hangs: the node has a remark -->
        <circle v-if="node.note" :cx="node.w" cy="0" r="3.5" class="note-dot" />
        <text v-if="node.icon" x="11" y="22" class="type-icon" :style="{ fill: node.headerColor }">{{ node.icon }}</text>
        <template v-if="node.subtitle">
          <text :x="node.icon ? 28 : 10" y="15" class="title-dark" :class="{ italic: node.italic }"><title>{{ node.name }}</title>{{ fitTitle(node) }}</text>
          <text :x="node.icon ? 28 : 10" y="27" class="subtitle-dim">{{ node.subtitle }}</text>
        </template>
        <template v-else-if="node.stereotype">
          <text :x="node.icon ? 28 : 10" y="14" class="kind">{{ node.stereotype }}</text>
          <text :x="node.icon ? 28 : 10" y="27" class="title-dark" :class="{ italic: node.italic }"><title>{{ node.name }}</title>{{ fitTitle(node) }}</text>
        </template>
        <text v-else :x="node.icon ? 28 : 10" y="21" class="title-dark" :class="{ italic: node.italic }"><title>{{ node.name }}</title>{{ fitTitle(node) }}</text>
        <g v-for="(b, bi) in node.headerBadges" :key="`hb-${bi}`" class="header-badge"
          :transform="`translate(${node.w - 8 - headerBadgeOffset(node.headerBadges, bi)}, 9)`">
          <rect :x="-headerBadgeW(b.icon)" y="0" :width="headerBadgeW(b.icon)" height="15" rx="7.5"
            :style="{ fill: `color-mix(in srgb, ${b.color || '#f59e0b'} 25%, var(--diagram-surface))`, stroke: b.color || '#f59e0b' }" />
          <text :x="-headerBadgeW(b.icon) / 2" y="11" text-anchor="middle">{{ b.icon }}</text>
        </g>
        <g v-if="node.highlighted" class="main-badge" :transform="`translate(${node.w}, 0)`">
          <rect x="-30" y="-9" width="34" height="14" rx="7" />
          <text x="-13" y="2" text-anchor="middle">main</text>
        </g>

        <g v-for="(item, idx) in node.items" :key="idx" class="item" :transform="`translate(0, ${HEADER_H + item.y})`">
          <template v-if="item.type === 'title'">
            <line v-if="item.sep" x1="0" y1="0" :x2="node.w" y2="0" class="compartment-sep" />
            <rect x="1" y="0" :width="node.w - 2" :height="item.h" class="section-band"
              :style="item.color ? { fill: `color-mix(in srgb, ${item.color} 30%, var(--diagram-surface))` } : undefined" />
            <text x="10" y="11" class="section-title" :style="item.color ? { fill: `color-mix(in srgb, ${item.color} 75%, var(--diagram-text))` } : undefined">{{ item.title }}</text>
          </template>
          <template v-else-if="item.type === 'subrow'">
            <text x="26" y="12" class="col-sub">&bull; {{ item.sub.label }}</text>
            <text :x="nodeColsMap.get(node.id)!.typeX" y="12" text-anchor="end" class="col-sub-type">{{ item.sub.detail }}</text>
            <text v-if="item.sub.multiplicity" :x="nodeColsMap.get(node.id)!.multX" y="12" text-anchor="end" class="col-mult">{{ item.sub.multiplicity }}</text>
          </template>
          <template v-else>
            <line v-if="item.sep" x1="0" y1="0" :x2="node.w" y2="0" class="compartment-sep" />
            <rect v-if="item.row.color" x="1" y="0" :width="node.w - 2" :height="item.h"
              :style="{ fill: `color-mix(in srgb, ${item.row.color} 9%, transparent)` }" />
            <!-- The row an edge being hovered starts or ends at -->
            <rect v-if="rowHighlighted(node.id, item.row.rowObjId)" x="1" y="0" :width="node.w - 2" :height="item.h" class="row-hl" />
            <!-- A row with a note takes the mouse, so the note shows while the row is hovered -->
            <rect v-if="item.row.note" x="1" y="0" :width="node.w - 2" :height="item.h" class="row-hit"
              @mouseenter="enterRow(node, item)" @mouseleave="hoveredRow = null" />
            <circle v-if="item.row.note" :cx="node.w" :cy="item.h / 2" r="2.5" class="note-dot" />
            <text v-if="item.row.key" x="4" y="14" class="key-icon">&#9911;</text>
            <text v-if="item.row.fk" x="13" y="14" class="fk-icon">&#8888;</text>
            <text v-for="(g, gi) in item.row.glyphs" :key="`g-${gi}`"
              :x="(item.row.key || item.row.fk ? 26 : 8) + gi * 12" y="14" class="row-glyph"
              :style="g.color ? { fill: g.color } : undefined">{{ g.glyph }}</text>
            <text v-if="item.row.op" x="11" y="14" class="op-icon">&#402;</text>
            <text :x="nodeColsMap.get(node.id)!.labelX" y="14" class="col" :class="{ 'col-key': item.row.key }">{{ item.row.label }}</text>
            <text :x="nodeColsMap.get(node.id)!.typeX" y="14" text-anchor="end" class="col-type">{{ item.row.detail }}</text>
            <text v-if="item.row.multiplicity" :x="nodeColsMap.get(node.id)!.multX" y="14" text-anchor="end" class="col-mult">{{ item.row.multiplicity }}</text>
            <g v-for="(b, bi) in item.row.badges" :key="bi">
              <rect :x="nodeColsMap.get(node.id)!.badgeStart + bi * 13" y="3" width="11" height="13" rx="2" class="flag-box"
                :style="item.row.badgeColors[bi] ? { fill: `color-mix(in srgb, ${item.row.badgeColors[bi]} 22%, var(--diagram-surface))`, stroke: item.row.badgeColors[bi] } : undefined" />
              <text :x="nodeColsMap.get(node.id)!.badgeStart + bi * 13 + 5.5" y="13" text-anchor="middle" class="flag-text">{{ b }}</text>
            </g>
            <text v-if="item.row.marker" :x="nodeColsMap.get(node.id)!.markerX" y="15" text-anchor="middle" class="ref-marker">{{ item.row.marker === 'diamond' ? '\u25C6' : '\u203A' }}</text>
            <!-- Selectable rows: over the row's texts, so a click anywhere on it picks the row's object -->
            <rect v-if="selectableRows && item.row.rowObjId" x="1" y="0" :width="node.w - 2" :height="item.h" class="row-hit row-select" :data-row-id="item.row.rowObjId"
              @click.stop="onRowClick(node, item, false)" @dblclick.stop="onRowClick(node, item, true)"
              @mouseenter="item.row.note && enterRow(node, item)" @mouseleave="hoveredRow = null" />
            <!-- The plus of a row: what can go beside it (or into it); right of the node, clear of the remark dot on its edge -->
            <g v-if="addable && !editable && item.row.rowObjId" class="add-btn row-add"
              data-add="" :data-row-id="item.row.rowObjId" :transform="`translate(${node.w + 12}, ${item.h / 2})`"
              @click.stop="onAdd(node, item.row.rowObjId, $event)" @dblclick.stop>
              <title>Hinzufügen …</title>
              <!-- Bridges the gap to the row, so the plus stays while the mouse moves over to it -->
              <rect x="-12" :y="-item.h / 2" width="20" :height="item.h" class="add-bridge" />
              <circle r="7" />
              <text y="3.5" text-anchor="middle">+</text>
            </g>
          </template>
        </g>

        <!-- brackets -->
        <g v-for="(br, bi) in computeBrackets(node)" :key="`br-${bi}`" class="bracket"
          :class="{ related: hoveredBracket?.key === `${node.id}#${bi}`, dimmed: !!hoveredBracket && hoveredBracket.key !== `${node.id}#${bi}` }"
          :style="br.color ? { '--bracket-color': br.color } : undefined"
          @mouseenter="enterBracket(node, bi, br)" @mouseleave="hoveredBracket = null">
          <!-- Hit area over the bracket's lane, so the thin lines are easy to hover -->
          <rect :x="br.x - 3" :y="br.topY - 3" width="10" :height="br.bottomY - br.topY + 6" class="bracket-hit" />
          <template v-if="br.ticks">
            <path :d="`M${br.x + 4},${br.topY} L${br.x + 4},${br.bottomY}`" class="bracket-line" />
            <path v-for="(ty, ti) in br.ticks" :key="ti" :d="`M${br.x - 2},${ty} L${br.x + 4},${ty}`" class="bracket-line" />
            <path :d="`M${br.x - 2},${br.sourceY} L${br.x + 4},${br.sourceY}`" class="bracket-line" />
            <circle :cx="br.x - 2" :cy="br.sourceY" r="1.8" class="bracket-dot" />
          </template>
          <template v-else>
            <path
              :d="`M${br.x},${br.topY} L${br.x + 4},${br.topY} L${br.x + 4},${br.bottomY} L${br.x},${br.bottomY}`"
              class="bracket-line"
            />
            <circle :cx="br.x" :cy="br.topY" r="1.6" class="bracket-dot" />
            <circle :cx="br.x" :cy="br.bottomY" r="1.6" class="bracket-dot" />
          </template>
        </g>
      </g>

      <!-- The hovered element's note: a card on a dashed line, above everything, not in the way of the mouse -->
      <g v-if="hoverNote" class="note">
        <line :x1="hoverNote.ax" :y1="hoverNote.ay" :x2="hoverNote.lx" :y2="hoverNote.ly" class="note-link" />
        <circle :cx="hoverNote.lx" :cy="hoverNote.ly" r="2.5" class="note-end" />
        <g :transform="`translate(${hoverNote.x}, ${hoverNote.y})`">
          <rect x="0" y="0" :width="hoverNote.w" :height="hoverNote.h" rx="6" class="note-card" filter="url(#note-shadow)" />
          <!-- Accent bar at the left, clipped to the card's rounded corners -->
          <path :d="`M6,0 H3 A3,3 0 0 0 0,3 V${hoverNote.h - 3} A3,3 0 0 0 3,${hoverNote.h} H6 Z`" class="note-accent" />
          <text x="16" y="15" class="note-caption">REMARK</text>
          <text x="16" y="31" class="note-text">
            <tspan v-for="(l, li) in hoverNote.lines" :key="li" x="16" :dy="li ? 13 : 0">{{ l }}</tspan>
          </text>
        </g>
      </g>

      <!-- A name edited in place, over the node's header or the row -->
      <foreignObject v-if="renaming" :x="renaming.x" :y="renaming.y" :width="Math.max(renaming.w, 160)" :height="renaming.h" class="rename">
        <input
          ref="renameInput"
          v-model="renaming.value"
          class="rename-input"
          aria-label="Name"
          @keydown.enter.prevent="finishRename(true)"
          @keydown.esc.prevent="finishRename(false)"
          @blur="finishRename(true)"
          @pointerdown.stop
          @click.stop
          @dblclick.stop
          @wheel.stop
        />
      </foreignObject>

      <!-- the connect tool's band, from the node it started at to the pointer -->
      <line v-if="connecting && bandStart" :x1="bandStart.x" :y1="bandStart.y" :x2="connecting.x" :y2="connecting.y" class="connect-band" />
    </g>
  </svg>
</template>

<style scoped>
/* ── Theme-aware diagram styles ── */
.diagram-svg {
  width: 100%;
  height: 100%;
  cursor: grab;
  background: var(--surface-ground, #f8fafc);
  display: block;
  --diagram-text: var(--text-color, #1f2937);
  --diagram-text-secondary: var(--text-color-secondary, #6b7280);
  --diagram-border: var(--surface-border, #374151);
  --diagram-surface: var(--surface-card, #fff);
  --diagram-surface-alt: var(--surface-ground, #f8fafc);
  --diagram-section: var(--surface-hover, #f1f5f9);
  --diagram-highlight: var(--primary-color, #3b82f6);
  /* Lines and arrow heads: the surface border is meant to be faint - on the light theme it is
     nearly the ground's colour, and the edges vanished. The secondary text colour reads on both. */
  --diagram-line: var(--text-color-secondary, #6b7280);
}
.diagram-svg:active { cursor: grabbing; }
.node { cursor: default; }
.node.clickable { cursor: pointer; }
.node.clickable:hover .frame { filter: drop-shadow(0 1px 4px rgba(99, 102, 241, 0.3)); }
/* Main object: a crisp grey accent outline plus the "main" badge, no glow */
.node.highlighted .frame {
  stroke: var(--diagram-text-secondary);
  stroke-width: 2;
}
.frame { fill: var(--diagram-surface); stroke: var(--diagram-border); stroke-width: 1; }
.frame-container { fill: var(--diagram-surface-alt); stroke: var(--diagram-text-secondary); stroke-dasharray: 4 3; }
.header-rule { stroke-width: 1; }
.type-icon { font: 12px sans-serif; }
.title-dark { font: 600 13px sans-serif; fill: var(--diagram-text); }
.kind { font: 9px sans-serif; fill: var(--diagram-text-secondary); letter-spacing: 0.3px; }
.subtitle-dim { font: 9px monospace; fill: var(--diagram-text-secondary); }
.section-band { fill: var(--diagram-section); }
.section-title { font: 700 8px sans-serif; fill: var(--diagram-text-secondary); letter-spacing: 0.6px; }
.compartment-sep { stroke: var(--diagram-border); stroke-width: 1; }
.col { font: 11px sans-serif; fill: var(--diagram-text); }
.key-icon { font: 11px sans-serif; fill: #d97706; }
.op-icon { font: italic 700 11px serif; fill: #7c3aed; }
.col-type { font: 10px monospace; fill: var(--diagram-text-secondary); }
.col-sub { font: italic 10px sans-serif; fill: var(--diagram-text-secondary); }
.col-sub-type { font: 9px monospace; fill: var(--diagram-text-secondary); }
.col-mult { font: 10px monospace; fill: var(--diagram-text-secondary); }
.flag-box { fill: color-mix(in srgb, #f59e0b 20%, var(--diagram-surface)); stroke: #f59e0b; stroke-width: 0.7; }
.flag-text { font: 700 8px monospace; fill: #b45309; }
.ref-marker { font: 11px sans-serif; fill: var(--diagram-text); }
.edge-line { fill: none; stroke: var(--diagram-line); stroke-width: 1.4; }
.edge-inherit { stroke: var(--diagram-line); }
.edge-assoc { stroke: var(--diagram-line); }
.edge-dep { stroke: var(--diagram-text-secondary); stroke-dasharray: 5 3; }
.edge-dashed { stroke-dasharray: 5 3; }
.edge-solid { stroke-dasharray: none; }
.header-badge text { font: 700 8px sans-serif; fill: var(--diagram-text); letter-spacing: 0.3px; }
.main-badge rect { fill: var(--diagram-surface); stroke: var(--diagram-text-secondary); stroke-width: 1; }
.main-badge text { font: 700 8px sans-serif; fill: var(--diagram-text-secondary); }
.row-glyph { font: 11px sans-serif; fill: var(--diagram-text-secondary); }
.title-dark.italic { font-style: italic; }
.edge-fk { stroke: var(--diagram-text-secondary); stroke-width: 1.3; }
/* Names carry a halo in the ground's colour: a line crossing under them does not cut them */
.edge-tag rect { fill: #fff; stroke: var(--diagram-line); stroke-width: 1; }
.edge-tag text { font: 10px sans-serif; fill: var(--diagram-line); }
.end-label { font: italic 9px sans-serif; fill: var(--diagram-text-secondary); stroke: var(--diagram-surface-alt); stroke-width: 3px; paint-order: stroke; }

/* Hovering a node: its edges and neighbours stay, everything else steps back */
.node, .edge { transition: opacity 0.15s ease-out; }
.node.dimmed, .edge.dimmed, .edge-tag.dimmed, .edge-cards.dimmed { opacity: 0.18; }
.edge.related .edge-line { stroke-width: 2.2; }
.edge-hit { fill: none; stroke: transparent; stroke-width: 12; pointer-events: stroke; }
.row-hit { fill: transparent; pointer-events: all; }
.row-select { cursor: pointer; }
/* The plus: only on hover of its node or row */
.add-btn { cursor: pointer; opacity: 0; transition: opacity 0.12s; }
.node:hover > .add-btn,
.item:hover > .add-btn { opacity: 1; }
.add-btn circle { fill: var(--diagram-highlight); stroke: var(--diagram-surface, #fff); stroke-width: 1.5; }
.add-bridge { fill: transparent; }
.add-btn text { fill: #fff; font-size: 12px; font-weight: 700; pointer-events: none; }
.add-btn:hover circle { filter: brightness(1.15); }
.rename-input {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: 0 8px;
  border: 2px solid var(--diagram-highlight);
  border-radius: 4px;
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  color: var(--diagram-text, inherit);
  background: var(--diagram-surface, #fff);
  outline: none;
}
.row-select:hover { fill: color-mix(in srgb, var(--diagram-highlight) 10%, transparent); }
/* Marks an element with a remark, where its note will hang */
.note-dot { fill: #f59e0b; stroke: var(--diagram-surface); stroke-width: 1; pointer-events: none; }
.note { pointer-events: none; }
.note-link { stroke: var(--diagram-text-secondary); stroke-width: 1; stroke-dasharray: 3 3; stroke-linecap: round; opacity: 0.8; }
.note-end { fill: #f59e0b; }
.note-card { fill: var(--diagram-surface); stroke: var(--diagram-border); stroke-width: 1; }
.note-accent { fill: #f59e0b; }
.note-caption { font: 600 7.5px sans-serif; letter-spacing: 0.12em; fill: #f59e0b; }
.note-text { font: 10px sans-serif; fill: var(--diagram-text); }
.row-hl { fill: color-mix(in srgb, var(--diagram-highlight) 22%, transparent); stroke: var(--diagram-highlight); stroke-width: 1; }
.card rect { fill: var(--diagram-surface); stroke: var(--diagram-text-secondary); stroke-width: 0.8; }
.card text { font: 8px sans-serif; fill: var(--diagram-text); }
.fk-icon { font: 11px sans-serif; fill: var(--diagram-text-secondary); }
.col-key { font-weight: 600; }
.bracket-line { fill: none; stroke: var(--bracket-color, var(--diagram-text-secondary)); stroke-width: 1.4; stroke-linecap: round; }
.bracket-dot { fill: var(--bracket-color, var(--diagram-text-secondary)); }
.bracket-hit { fill: transparent; pointer-events: all; }
/* A hovered bracket as a hovered edge: in its colour, a little stronger; the other lines, inside and outside, recede */
.bracket.related .bracket-line { stroke-width: 2.2; }
.bracket.dimmed { opacity: 0.18; }
/* SVG marker styles */
.mk-hollow { fill: var(--diagram-surface); stroke: var(--diagram-line); stroke-width: 1.2; }
.mk-open { fill: none; stroke: var(--diagram-line); stroke-width: 1.4; }
.mk-filled { fill: var(--diagram-line); stroke: var(--diagram-line); stroke-width: 1; }
.highlight-shadow { flood-color: var(--diagram-highlight); }
.diagram-svg.editable .node.clickable {
  cursor: grab;
}

.diagram-svg.editable.tool-connect .node.clickable {
  cursor: crosshair;
}

.diagram-svg.editable:not(.tool-select):not(.tool-connect) {
  cursor: copy;
}

.connect-band {
  stroke: var(--primary-color, #6366f1);
  stroke-width: 1.5;
  stroke-dasharray: 5 3;
  pointer-events: none;
}
</style>
