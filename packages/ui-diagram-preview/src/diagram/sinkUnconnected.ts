/**
 * Nodes no edge reaches go below the others: after the layout, inside each
 * container (and at the top level), the nodes without lines are laid out in
 * rows under the connected ones, so the graph of related nodes stays together
 * at the top. A container that grows by it pushes the siblings below and to
 * the right of it along, and grows its own container in turn.
 *
 * Off with the layout option `gene.unconnectedBelow = false`; also off where
 * the definition keeps the layout's own edge routes (`gene.edgeRouting = elk`),
 * whose lines would no longer meet the moved nodes.
 */
import type { ElkNode } from 'elkjs/lib/elk.bundled.js'

const GAP = 40
const PAD_BOTTOM = 20
const PAD_RIGHT = 20
/** Rows of unconnected nodes are at least this wide before they wrap */
const MIN_ROW_W = 600

export function sinkUnconnected(graph: ElkNode, portNodeMap: Map<string, string>): ElkNode {
  const options = (graph.layoutOptions ?? {}) as Record<string, string>
  if (options['gene.unconnectedBelow'] === 'false' || options['gene.edgeRouting'] === 'elk') return graph

  // Which nodes an edge reaches - with every container around them
  const parentOf = new Map<string, string>()
  const walk = (n: ElkNode) => {
    for (const c of n.children ?? []) {
      parentOf.set(c.id, n.id)
      walk(c)
    }
  }
  walk(graph)
  const connected = new Set<string>()
  const mark = (id: string | undefined) => {
    for (let x = id ? portNodeMap.get(id) ?? id : undefined; x; x = parentOf.get(x)) connected.add(x)
  }
  const edgesOf = (n: ElkNode): any[] => [...((n as any).routeEdges ?? []), ...(n.edges ?? []), ...(n.children ?? []).flatMap(edgesOf)]
  for (const e of edgesOf(graph)) {
    for (const s of e.sources ?? []) mark(String(s))
    for (const t of e.targets ?? []) mark(String(t))
  }
  if (!connected.size) return graph

  arrange(graph, connected, true)
  return graph
}

/** Arranges the children of n (theirs first); returns how much n grew */
function arrange(n: ElkNode, connected: Set<string>, isRoot: boolean): { dw: number; dh: number } {
  const children = n.children ?? []
  // Inner containers first: their sizes may change
  for (const c of children) {
    if (!c.children?.length) continue
    const oldRight = (c.x ?? 0) + (c.width ?? 0)
    const oldBottom = (c.y ?? 0) + (c.height ?? 0)
    const { dw, dh } = arrange(c, connected, false)
    if (!dw && !dh) continue
    // What lay below or right of the grown container moves along
    for (const s of children) {
      if (s === c) continue
      if (dh && (s.y ?? 0) >= oldBottom - 1) s.y = (s.y ?? 0) + dh
      if (dw && (s.x ?? 0) >= oldRight - 1) s.x = (s.x ?? 0) + dw
    }
  }

  const linked = children.filter(c => connected.has(c.id))
  const loose = children.filter(c => !connected.has(c.id))
  if (!linked.length || !loose.length) return isRoot ? { dw: 0, dh: 0 } : fitAround(n)

  const minX = Math.min(...linked.map(c => c.x ?? 0))
  const maxX = Math.max(...linked.map(c => (c.x ?? 0) + (c.width ?? 0)))
  const maxY = Math.max(...linked.map(c => (c.y ?? 0) + (c.height ?? 0)))
  const rowW = Math.max(maxX - minX, MIN_ROW_W)
  // In the order the layout had them: top to bottom, left to right
  loose.sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0))
  let x = minX
  let y = maxY + GAP
  let rowH = 0
  for (const c of loose) {
    const w = c.width ?? 0
    if (x > minX && x + w > minX + rowW) {
      x = minX
      y += rowH + GAP
      rowH = 0
    }
    c.x = x
    c.y = y
    x += w + GAP
    rowH = Math.max(rowH, c.height ?? 0)
  }
  return isRoot ? { dw: 0, dh: 0 } : fitAround(n)
}

/** Grows a container to hold all its children; returns by how much */
function fitAround(n: ElkNode): { dw: number; dh: number } {
  const children = n.children ?? []
  if (!children.length) return { dw: 0, dh: 0 }
  const right = Math.max(...children.map(c => (c.x ?? 0) + (c.width ?? 0))) + PAD_RIGHT
  const bottom = Math.max(...children.map(c => (c.y ?? 0) + (c.height ?? 0))) + PAD_BOTTOM
  const dw = Math.max(0, right - (n.width ?? 0))
  const dh = Math.max(0, bottom - (n.height ?? 0))
  n.width = (n.width ?? 0) + dw
  n.height = (n.height ?? 0) + dh
  return { dw, dh }
}
