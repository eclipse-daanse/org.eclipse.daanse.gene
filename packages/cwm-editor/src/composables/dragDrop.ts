/**
 * Dragging a model object from one part of a CWM view to another - from the
 * overview below to a row above. What is being dragged is kept here while
 * the drag lasts, so the rows can mark the fields that would take it.
 */
import { many } from './documentation'
import { shallowRef, toRaw } from 'tsm:vue'
import { conforms, referenceType } from './references'

/** The object being dragged, or null */
export const dragged = shallowRef<any>(null)

export function startDrag(object: any, event?: DragEvent): void {
  dragged.value = toRaw(object)
  if (event?.dataTransfer) {
    event.dataTransfer.effectAllowed = 'link'
    // Some browsers start a drag only with data set
    event.dataTransfer.setData('text/plain', String(toRaw(object)?.eClass?.()?.getName?.() ?? 'object'))
  }
}

export function endDrag(): void {
  dragged.value = null
}

/**
 * The reference fields of `target` that would take `object`: not containment,
 * not derived, typed to fit, with room left, and not already holding it.
 */
export function dropFields(target: any, object: any): any[] {
  const t = toRaw(target)
  const o = toRaw(object)
  if (!t || !o || t === o) return []
  const eClass = o.eClass?.()
  return many(t.eClass?.()?.getEAllReferences?.()).filter((f: any) => {
    if (f.isContainment?.() || f.isContainer?.() || f.isDerived?.() || f.isTransient?.() || !f.isChangeable?.()) return false
    const type = referenceType(f)
    if (!type || !conforms(eClass, type)) return false
    const value = t.eGet(f)
    if (f.isMany?.()) return !many(value).some((x: any) => toRaw(x) === o)
    return !value
  })
}
