/**
 * Where a new object of a class tab goes. The model says little: a schema's
 * `ownedElement` takes any model element, so nearly every namespace could
 * hold a table. The file says more: the containers its tables already live
 * in. So the candidates are the objects of the classes that already hold
 * objects of the class - in the field they use - and only when there are none
 * yet, every object with a containment field made for the class (not one
 * that takes any model element); failing that, the packages (a model, a
 * schema), whose owned elements take anything. The filters of the view narrow
 * them further.
 */
import { toRaw } from 'tsm:vue'
import { many } from '../composables/documentation'
import { containmentFeatures } from '../composables/childCreation'
import { conforms, referenceType } from '../composables/references'

export interface Placement {
  container: any
  feature: any
}

/** Field types that take nearly anything - no hint where an object belongs */
const GENERIC = new Set(['ModelElement', 'Element', 'EObject'])

/** A containment field of the container that can take objects of the class */
function fieldFor(container: any, eClass: any, preferred?: string): any | null {
  const fields = containmentFeatures(container).filter(f => conforms(eClass, referenceType(f)))
  return fields.find(f => f.getName?.() === preferred) ?? fields[0] ?? null
}

/**
 * Containers for a new object of `eClass` among the file's objects, each with
 * the field to put it in; `keep` narrows them (the view's filters).
 */
export function placementsFor(eClass: any, objects: any[], keep: (container: any) => boolean): Placement[] {
  // Where objects of the class already live: the container's class and the field
  const used = new Map<any, string>()
  for (const o of objects) {
    const raw = toRaw(o)
    if (raw?.eClass?.() !== eClass) continue
    const parent = raw.eContainer?.()
    if (parent && !used.has(parent.eClass())) used.set(parent.eClass(), String(raw.eContainingFeature?.()?.getName?.() ?? ''))
  }

  const out: Placement[] = []
  for (const o of objects) {
    const raw = toRaw(o)
    const c = raw?.eClass?.()
    if (!c) continue
    let feature: any = null
    if (used.size) {
      if (used.has(c)) feature = fieldFor(raw, eClass, used.get(c))
    } else {
      const f = fieldFor(raw, eClass)
      if (f && !GENERIC.has(String(referenceType(f)?.getName?.()))) feature = f
    }
    if (feature && keep(raw)) out.push({ container: raw, feature })
  }
  if (out.length || used.size) return out

  // Nothing made for the class yet (a new model's elements sit in owned elements): the packages
  for (const o of objects) {
    const raw = toRaw(o)
    if (!isPackage(raw?.eClass?.())) continue
    const feature = fieldFor(raw, eClass, 'ownedElement')
    if (feature && keep(raw)) out.push({ container: raw, feature })
  }
  return out
}

/** A package of CWM core, or a class inheriting from it (Model, Schema …) */
function isPackage(c: any): boolean {
  if (!c) return false
  return [c, ...many(c.getEAllSuperTypes?.())].some((x: any) => x.getName?.() === 'Package')
}

/**
 * A concrete class matching the tab's, to create: among the classes in use
 * and the other classes of their packages (no trigger in the file yet, its
 * package still has the class)
 */
export function creatableClass(classes: any[], matches: (c: any) => boolean): any | null {
  const concrete = (c: any) => typeof c?.isAbstract === 'function' && !c.isAbstract() && !c.isInterface?.() && matches(c)
  const known = classes.find(concrete)
  if (known) return known
  const packages = new Set(classes.map(c => c.getEPackage?.()).filter(Boolean))
  for (const p of packages) {
    const found = many(p.getEClassifiers?.()).find(concrete)
    if (found) return found
  }
  return null
}

/** The containers from the file's root down, for telling candidates apart */
export function containerPath(o: any): any[] {
  const out: any[] = []
  for (let p = toRaw(o); p; p = p.eContainer?.()) out.unshift(p)
  return out
}
