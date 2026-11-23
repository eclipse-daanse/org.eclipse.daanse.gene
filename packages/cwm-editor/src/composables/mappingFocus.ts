/**
 * What the board of a mapping set shows: everything, the classes and tables
 * not mapped yet, or one managed type - chosen by the type or by the class it
 * maps (a class just mapped has its type only after the next update).
 *
 * Kept per mapping set outside the board: rows are drawn anew while
 * scrolling, and the choice survives that.
 */
import { shallowReactive, toRaw } from 'tsm:vue'

export type MappingFocus = 'all' | 'unmapped' | object

const chosen = shallowReactive(new WeakMap<object, MappingFocus>())

/** The choice for the mapping set, null before one was made */
export function focusOf(entityMappings: any): MappingFocus | null {
  const key = toRaw(entityMappings)
  return key ? chosen.get(key) ?? null : null
}

export function setFocusOf(entityMappings: any, focus: MappingFocus): void {
  const key = toRaw(entityMappings)
  if (key) chosen.set(key, typeof focus === 'string' ? focus : toRaw(focus))
}
