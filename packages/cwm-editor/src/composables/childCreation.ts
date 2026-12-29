/**
 * Creating children and siblings in the context view: the containment
 * features an object offers, the classes each can hold - grouped so the
 * classes of the parent's own namespace come first - and the creation itself.
 */
import { EPackageRegistry } from '@emfts/core'
import { toRaw, type InjectionKey } from 'tsm:vue'
import { attr, many } from './documentation'
import { createIn, setByName } from './creation'
import { classKey, conforms, referenceType } from './references'

/** Containment features that can take another object: lists, or single ones still empty */
export function containmentFeatures(object: any): any[] {
  const o = toRaw(object)
  return many(o?.eClass?.()?.getEAllReferences?.()).filter((f: any) =>
    f.isContainment?.() && !f.isDerived?.() && !f.isTransient?.() && (f.isMany?.() || !o.eIsSet?.(f)))
}

/** Every package the model can reach: its resource set's registry, the global one, the packages in use */
function knownPackages(object: any, objects: any[]): Set<any> {
  const packages = new Set<any>()
  const add = (p: any) => {
    if (!p || packages.has(p)) return
    packages.add(p)
    many(p.getESubpackages?.()).forEach(add)
  }
  const registries = [toRaw(object)?.eResource?.()?.getResourceSet?.()?.getPackageRegistry?.(), EPackageRegistry.INSTANCE]
  for (const r of registries) for (const ns of r?.keys?.() ?? []) add(r.getEPackage?.(ns))
  for (const x of objects) add(x.eClass?.()?.getEPackage?.())
  return packages
}

export interface CreatableGroups {
  /** Label of the parent's namespace (its package) */
  nearLabel: string
  /** Classes of the parent's own namespace */
  near: any[]
  /** All other classes the feature can hold */
  more: any[]
}

/** Concrete classes a containment feature of the parent can hold - its own namespace first */
export function creatableGroups(parent: any, feature: any, objects: any[]): CreatableGroups {
  const type = referenceType(feature)
  const ownPkg = toRaw(parent)?.eClass?.()?.getEPackage?.()
  const ownNs = ownPkg?.getNsURI?.()
  const seen = new Set<any>()
  const near: any[] = []
  const more: any[] = []
  if (type) {
    for (const p of knownPackages(parent, objects)) {
      for (const c of many(p.getEClassifiers?.())) {
        // The same class may come from several copies of a package - once is enough
        if (typeof c.isAbstract !== 'function' || c.isAbstract() || c.isInterface?.() || seen.has(classKey(c))) continue
        if (!conforms(c, type)) continue
        seen.add(classKey(c))
        ;(p.getNsURI?.() === ownNs ? near : more).push(c)
      }
    }
  }
  const byName = (a: any, b: any) => String(a.getName()).localeCompare(String(b.getName()))
  return { nearLabel: String(ownPkg?.getName?.() ?? ''), near: near.sort(byName), more: more.sort(byName) }
}

function freeName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base
  for (let i = 2; ; i++) if (!taken.includes(`${base}_${i}`)) return `${base}_${i}`
}

/**
 * Creates an object of `eClass` in the parent's `feature` - at `index` when
 * given, else at the end - named "neu_<class>" (made unique among its
 * siblings) when the class has a name. Returns it, or null.
 */
export function createChild(parent: any, feature: any, eClass: any, index?: number): any | null {
  const p = toRaw(parent)
  const created = createIn(p, feature.getName(), eClass, index)
  if (!created) return null
  if (created.eClass().getEStructuralFeature('name')) {
    const siblings = feature.isMany?.() ? many(p.eGet(feature)).filter((x: any) => x !== created) : []
    const taken = siblings.map((x: any) => String(attr(x, 'name') ?? ''))
    setByName(created, 'name', freeName(`neu_${String(eClass.getName()).toLowerCase()}`, taken))
  }
  return created
}

/**
 * The classes the hosting view is about (an aspect's classes): what an insert
 * zone offers is kept to them, so a column is not offered a ContactValue
 */
export const CWM_PREFERRED_CLASS: InjectionKey<(eClass: any) => boolean> = Symbol('cwm.preferredClass')

/** How deep a class sits in its hierarchy - its number of supertypes */
const depthOf = (c: any): number => many(c?.getEAllSuperTypes?.()).length

/**
 * The feature that fits a class most closely: of those that take it, the one
 * with the most specific type - a column goes into a table's `feature`
 * (Feature), not into its `ownedElement` (ModelElement). `fallback` wins ties.
 */
export function closestFeature(features: any[], eClass: any, fallback?: any): any | null {
  const takes = (f: any) => { const t = referenceType(f); return !!t && conforms(eClass, t) }
  let best = fallback && takes(fallback) ? fallback : null
  let bestDepth = best ? depthOf(referenceType(best)) : -1
  for (const f of features) {
    if (!takes(f)) continue
    const d = depthOf(referenceType(f))
    if (d > bestDepth) { best = f; bestDepth = d }
  }
  return best
}

/** Field types that take nearly anything - no hint where an object belongs */
const GENERIC = new Set(['ModelElement', 'Element', 'EObject'])

/** A package of CWM core, or a class inheriting from it (Model, Schema, Catalog …) */
function isPackage(c: any): boolean {
  return !!c && [c, ...many(c.getEAllSuperTypes?.())].some((x: any) => x.getName?.() === 'Package')
}

/**
 * Whether an object of `eClass` belongs in `parent`'s `feature`, beyond the
 * type: where the file already has objects of the class, only containers of
 * those classes; otherwise a field made for the class, or - as packages
 * take any owned element - a package for a class that is no package itself.
 * So a table is offered a column and a primary key, not a catalog.
 */
function belongsIn(parent: any, feature: any, eClass: any, objects: any[]): boolean {
  const key = classKey(eClass)
  const used = new Set<string>()
  for (const o of objects) {
    const raw = toRaw(o)
    if (classKey(raw?.eClass?.()) !== key) continue
    const container = raw.eContainer?.()
    if (container) used.add(classKey(container.eClass?.()))
  }
  const parentClass = toRaw(parent)?.eClass?.()
  if (used.size) return used.has(classKey(parentClass))
  if (!GENERIC.has(String(referenceType(feature)?.getName?.() ?? ''))) return true
  return isPackage(parentClass) && !isPackage(eClass)
}

/** A class offered right in an insert zone, with the feature it goes into */
export interface ClassSuggestion {
  feature: any
  eClass: any
}

/**
 * Up to `limit` classes to offer right in an insert zone, without the dialog:
 * the class of `like` first (a sibling is mostly of the same kind), then the
 * classes already in the features, then the classes of the view (`preferred`)
 * - or, without a view, those of the parent's own namespace. The features
 * are taken in order - ownedElement first, as in the dialog.
 */
export function suggestedClasses(parent: any, features: any[], objects: any[], like?: any, preferred?: (eClass: any) => boolean, limit = 4): ClassSuggestion[] {
  const p = toRaw(parent)
  const ordered = [...features].sort((a, b) => Number(b.getName?.() === 'ownedElement') - Number(a.getName?.() === 'ownedElement'))
  const out: ClassSuggestion[] = []
  const seen = new Set<string>()
  const add = (feature: any, c: any) => {
    if (!c || out.length >= limit || typeof c.isAbstract !== 'function' || c.isAbstract() || c.isInterface?.()) return
    const key = classKey(c)
    if (seen.has(key)) return
    const type = referenceType(feature)
    if (type && !conforms(c, type)) return
    seen.add(key)
    out.push({ feature: closestFeature(ordered, c, feature) ?? feature, eClass: c })
  }
  if (like && ordered[0]) add(ordered[0], toRaw(like)?.eClass?.())
  for (const f of ordered) {
    const value = p?.eGet?.(f)
    for (const x of f.isMany?.() ? many(value) : value ? [toRaw(value)] : []) add(f, x?.eClass?.())
  }
  for (const f of ordered) {
    if (out.length >= limit) break
    const groups = creatableGroups(p, f, objects)
    const candidates = preferred ? [...groups.near, ...groups.more].filter(preferred) : groups.near
    for (const c of candidates) {
      if (out.length >= limit) break
      const target = closestFeature(ordered, c, f) ?? f
      if (belongsIn(p, target, c, objects)) add(f, c)
    }
  }
  // Together by feature - in the order each feature first came up - so each is named once
  const firstSeen = new Map<any, number>()
  out.forEach((s, i) => { if (!firstSeen.has(s.feature)) firstSeen.set(s.feature, i) })
  return out
    .map((s, i) => ({ s, i }))
    .sort((a, b) => firstSeen.get(a.s.feature)! - firstSeen.get(b.s.feature)! || a.i - b.i)
    .map(x => x.s)
}
