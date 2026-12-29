/**
 * Where a node stands in the modeling editor: kept on the element itself as
 * the tagged value `gene.diagram.pos` ("x,y", relative to the frame of its
 * container), so the model file carries its own layout and no second file
 * is needed.
 */
import { toRaw } from 'tsm:vue'
import { setTag, tagValue } from '../composables/taggedValues'

export const TAG_POSITION = 'gene.diagram.pos'

export interface Point { x: number; y: number }

export function storedPosition(object: any): Point | null {
  const text = tagValue(toRaw(object), TAG_POSITION)
  if (!text) return null
  const [x, y] = text.split(',').map(Number)
  return Number.isFinite(x) && Number.isFinite(y) ? { x: x!, y: y! } : null
}

export function storePosition(object: any, p: Point): void {
  setTag(toRaw(object), TAG_POSITION, `${Math.round(p.x)},${Math.round(p.y)}`)
}

export function clearPosition(object: any): void {
  setTag(toRaw(object), TAG_POSITION, null)
}
