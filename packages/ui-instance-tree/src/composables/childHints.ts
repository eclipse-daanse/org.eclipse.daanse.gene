/**
 * What a metamodel says about the children of a class, beyond the types of
 * its containment references: OCL constraints of the form
 * `self.<feature>->forAll(e | e.oclIsKindOf(A) or e.oclIsKindOf(B) …)` name
 * the classes a container is meant to hold in that feature (a GDPR record
 * holds its data processings in `ownedElement`, though the reference itself
 * takes any model element). GenModel annotations give a class its caption
 * (`caption.de`) and its documentation.
 */
import type { EClass, EReference } from '@emfts/core'

const OCL_SOURCE = 'http://www.eclipse.org/emf/2002/Ecore/OCL'
const GENMODEL_SOURCE = 'http://www.eclipse.org/emf/2002/GenModel'

const FOR_ALL = /^\s*self\.(\w+)->forAll\(\s*\w+\s*\|([\s\S]*)\)\s*$/
const KIND_OF = /oclIsKindOf\(\s*(?:\w+::)*(\w+)\s*\)/g

/** The details of an annotation as a map - real EMap, plain Map or a list of entries */
function detailsOf(element: any, source: string): Map<string, string> {
  const annotation = element?.getEAnnotation?.(source)
  const details = annotation?.getDetails?.()
  if (!details) return new Map()
  if (typeof details.toMap === 'function') return details.toMap()
  if (details instanceof Map) return details
  const out = new Map<string, string>()
  for (const entry of Array.from<any>(details)) {
    const key = entry?.getKey?.() ?? entry?.key
    const value = entry?.getValue?.() ?? entry?.value
    if (key != null) out.set(String(key), String(value ?? ''))
  }
  return out
}

/**
 * The class names a container's constraints allow in a feature, or null when
 * no constraint restricts it. Constraints of the supertypes count too.
 */
export function intendedChildClassNames(container: EClass | null | undefined, featureName: string): Set<string> | null {
  if (!container) return null
  const classes: any[] = [container, ...Array.from<any>((container as any).getEAllSuperTypes?.() ?? [])]
  let names: Set<string> | null = null
  for (const c of classes) {
    for (const body of detailsOf(c, OCL_SOURCE).values()) {
      const m = FOR_ALL.exec(body)
      if (!m || m[1] !== featureName) continue
      names ??= new Set()
      for (const k of m[2]!.matchAll(KIND_OF)) names.add(k[1]!)
    }
  }
  return names?.size ? names : null
}

/** Whether a class is one of the named ones or a subclass of one */
export function isOfNamedKind(eClass: EClass, names: Set<string>): boolean {
  if (names.has(String(eClass.getName?.()))) return true
  return Array.from<any>((eClass as any).getEAllSuperTypes?.() ?? []).some(s => names.has(String(s.getName?.())))
}

/** The German caption of a class, if its model gives one */
export function captionOf(eClass: EClass): string | null {
  return detailsOf(eClass, GENMODEL_SOURCE).get('caption.de') || null
}

/** The documentation of a class, if its model gives one */
export function documentationOf(eClass: EClass): string | null {
  return detailsOf(eClass, GENMODEL_SOURCE).get('documentation') || null
}

/** What the "Add Child" dialog shows of a class - read once when it opens, not on every keystroke */
export interface ClassInfo {
  eClass: EClass
  name: string
  /** Caption from the model (caption.de), else the name */
  title: string
  caption: string | null
  doc: string | null
  path: string
  /** The model it comes from, for grouping (gdpr for gdpr.assessment) */
  model: string
  /** Lower-case name, caption and package path, for the search */
  haystack: string
  /** A main element of the hosting view */
  preferred: boolean
  /** The icon its objects have in the tree */
  icon?: { iconClass?: string; iconDataUrl?: string }
}

/** A field that takes children, with the classes it takes */
export interface ChildOption {
  /** null for new root elements of a resource - no field takes them */
  ref: EReference | null
  name: string
  classes: ClassInfo[]
  /** The classes the container's constraints mean for this field (OCL forAll … oclIsKindOf), if any */
  intended: Set<EClass>
}
