/**
 * Free layout for the modeling editor: the interpreter says what the nodes
 * and edges are, the elements say where they stand (their stored position),
 * ELK places only what has no position yet. The result has the shape of an
 * ELK layout, so the generic renderer draws it and routes the edges.
 *
 * Positions are relative to the frame of the container, as ELK's are. A
 * frame is as large as its children need, at least as wide as its title.
 */
import { HEADER_H, layoutInWorker, type InterpretResult } from 'ui-diagram-preview'
import type { ElkNode } from 'elkjs'
import { type Point, storedPosition } from './positions'

/** Room a frame keeps around its children */
export const FRAME_PAD = { top: HEADER_H + 16, left: 20, bottom: 20, right: 20 }
const MIN_FRAME_W = 160
const MIN_FRAME_H = HEADER_H + 40

type Node = NonNullable<ElkNode['children']>[number]

/** Places every node: stored positions first, ELK for the rest, then sizes the frames */
export async function placeNodes(result: InterpretResult, remembered: Map<string, Point>): Promise<ElkNode> {
  const graph = result.graph
  const missing: string[] = []
  const walk = (parent: Node) => {
    for (const c of parent.children ?? []) {
      const ref = result.index.get(c.id)
      const p = (ref ? storedPosition(ref.obj) : null) ?? remembered.get(c.id) ?? null
      if (p) { c.x = p.x; c.y = p.y }
      else missing.push(c.id)
      walk(c)
    }
  }
  walk(graph)

  if (missing.length) {
    // ELK lays out the whole graph; only nodes without a place take theirs from it
    const laid = await layoutInWorker(cloneGraph(graph))
    const positions = new Map<string, Point>()
    const collect = (parent: Node) => {
      for (const c of parent.children ?? []) {
        positions.set(c.id, { x: c.x ?? 0, y: c.y ?? 0 })
        collect(c)
      }
    }
    collect(laid)
    const apply = (parent: Node) => {
      for (const c of parent.children ?? []) {
        if (missing.includes(c.id)) {
          const p = positions.get(c.id) ?? { x: FRAME_PAD.left, y: FRAME_PAD.top }
          c.x = p.x
          c.y = p.y
          remembered.set(c.id, p)
        }
        apply(c)
      }
    }
    apply(graph)
  }

  sizeFrames(graph)
  return graph
}

/** A frame grows round its children; nodes above the frame's top-left are pulled inside */
export function sizeFrames(parent: Node): void {
  for (const c of parent.children ?? []) sizeFrames(c)
  if (parent.id === 'root' || !parent.children?.length) return
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const c of parent.children) {
    minX = Math.min(minX, c.x ?? 0)
    minY = Math.min(minY, c.y ?? 0)
    maxX = Math.max(maxX, (c.x ?? 0) + (c.width ?? 0))
    maxY = Math.max(maxY, (c.y ?? 0) + (c.height ?? 0))
  }
  const shiftX = Math.max(0, FRAME_PAD.left - minX)
  const shiftY = Math.max(0, FRAME_PAD.top - minY)
  if (shiftX || shiftY) for (const c of parent.children) { c.x = (c.x ?? 0) + shiftX; c.y = (c.y ?? 0) + shiftY }
  const minSize = minimumSize(parent)
  parent.width = Math.max(minSize.w, maxX + shiftX + FRAME_PAD.right)
  parent.height = Math.max(minSize.h, maxY + shiftY + FRAME_PAD.bottom)
}

/** The frame's minimum from its layout options ("(w, h)"), else the defaults */
function minimumSize(n: Node): { w: number; h: number } {
  const text = String(n.layoutOptions?.['elk.nodeSize.minimum'] ?? '')
  const m = /\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)\)/.exec(text)
  return { w: m ? Math.max(MIN_FRAME_W, Number(m[1])) : MIN_FRAME_W, h: m ? Math.max(MIN_FRAME_H, Number(m[2])) : MIN_FRAME_H }
}

/** ELK mutates the graph it lays out; the worker gets a copy */
function cloneGraph(g: ElkNode): ElkNode {
  return JSON.parse(JSON.stringify(g))
}

/** The absolute rectangle of a node in the placed graph, or null */
export function rectOf(graph: ElkNode, id: string): { x: number; y: number; w: number; h: number } | null {
  const walk = (parent: Node, ox: number, oy: number): { x: number; y: number; w: number; h: number } | null => {
    for (const c of parent.children ?? []) {
      const x = ox + (c.x ?? 0)
      const y = oy + (c.y ?? 0)
      if (c.id === id) return { x, y, w: c.width ?? 0, h: c.height ?? 0 }
      const found = walk(c, x, y)
      if (found) return found
    }
    return null
  }
  return walk(graph, 0, 0)
}

/** The position of a node relative to its frame, or null */
export function relativeOf(graph: ElkNode, id: string): Point | null {
  const walk = (parent: Node): Point | null => {
    for (const c of parent.children ?? []) {
      if (c.id === id) return { x: c.x ?? 0, y: c.y ?? 0 }
      const found = walk(c)
      if (found) return found
    }
    return null
  }
  return walk(graph)
}
