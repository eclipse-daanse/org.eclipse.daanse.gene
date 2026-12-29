/**
 * Helpers for creating in the Transformation view. Transformations and
 * classifier maps are created with GenE's class picker (CreateChildDialog);
 * here are only what the view adds on top:
 *
 * - where a new transformation goes (next to the others, "Abbildungen")
 * - a task's `transformation` references
 * - a feature map from dragging a field onto a column, `<field>_nach_<column>`,
 *   copying the field (function body = the field's name, in the
 *   transformation's language)
 *
 * The writing functions run inside `change`, so one undo step each.
 */
import { EPackageRegistry } from '@emfts/core'
import { toRaw } from 'tsm:vue'
import { attr, many } from './documentation'
import { createIn, setByName } from './creation'
import { displayName } from './contextView'
import { inherits } from './attributes'
import { placementsFor, type Placement } from '../aspects/placement'

export const TRANSFORMATION_NS = 'http://www.omg.org/spec/CWM/1.1/analysis/transformation'

/** The transformation package: from the resource set's registry or the global one */
export function transformationPackage(anyObject: any): any | null {
  const registry = toRaw(anyObject)?.eResource?.()?.getResourceSet?.()?.getPackageRegistry?.()
  return registry?.getEPackage?.(TRANSFORMATION_NS) ?? EPackageRegistry.INSTANCE.getEPackage(TRANSFORMATION_NS) ?? null
}

function classOf(anyObject: any, name: string): any | null {
  return transformationPackage(anyObject)?.getEClassifier?.(name) ?? null
}

function addRef(o: any, name: string, value: any): void {
  const x = toRaw(o)
  const f = x?.eClass?.()?.getEStructuralFeature?.(name)
  if (!f || !value) return
  if (f.isMany?.()) {
    const list = x.eGet(f)
    if (!many(list).map(toRaw).includes(toRaw(value))) list.add(toRaw(value))
  } else {
    x.eSet(f, toRaw(value))
  }
}

export function removeRef(o: any, name: string, value: any): void {
  const x = toRaw(o)
  const f = x?.eClass?.()?.getEStructuralFeature?.(name)
  if (!f?.isMany?.()) return
  const list = x.eGet(f)
  const item = many(list).find(v => toRaw(v) === toRaw(value))
  if (item) list.remove(item)
}

/** The function (ProcedureExpression) of a transformation, classifier map or feature map */
function setFunction(owner: any, language: string, body: string): void {
  const o = toRaw(owner)
  const feature = o.eClass().getEStructuralFeature('function')
  const type = feature?.getEReferenceType?.() ?? feature?.getEType?.()
  if (!type) return
  const fn = createIn(o, 'function', type)
  if (!fn) return
  setByName(fn, 'language', language)
  setByName(fn, 'body', body)
}

/** The next free name: `base`, `base_2`, … */
export function freeName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base
  for (let i = 2; ; i++) if (!taken.includes(`${base}_${i}`)) return `${base}_${i}`
}

/* ── transformation ─────────────────────────────────────────────── */

/** Where a new transformation can go: next to the transformations there are, else in any package */
export function transformationPlaces(objects: any[]): Placement[] {
  const any = objects[0]
  const eClass = classOf(any, 'TransformationMap')
  if (!eClass) return []
  // the packages already holding transformations first ("Abbildungen"), the most filled one leading
  const held = (p: Placement) => many(attr(p.container, 'ownedElement')).filter(o => inherits(o, 'Transformation')).length
  return placementsFor(eClass, objects, () => true)
    .map(p => ({ p, n: held(p) }))
    .sort((a, b) => b.n - a.n)
    .map(x => x.p)
}

/** The language of a transformation's function, SQL when it has none */
export function languageOf(transformation: any): string {
  return String(attr(attr(transformation, 'function'), 'language') ?? '') || 'SQL'
}

/* ── task ↔ transformation ──────────────────────────────────────── */

export const attachToTask = (task: any, transformation: any) => addRef(task, 'transformation', transformation)
export const detachFromTask = (task: any, transformation: any) => removeRef(task, 'transformation', transformation)

/* ── classifier map ─────────────────────────────────────────────── */

export const featuresOf = (classifier: any): any[] => many(attr(classifier, 'feature')).map(toRaw)

/* ── feature map ────────────────────────────────────────────────── */

/** Whether the field already goes to the column in this classifier map */
export function isMapped(cm: any, field: any, column: any): boolean {
  return many(attr(cm, 'featureMap')).some(f =>
    many(attr(f, 'source')).map(toRaw).includes(toRaw(field)) && many(attr(f, 'target')).map(toRaw).includes(toRaw(column)))
}

/** A feature map copying the field into the column */
export function createFeatureMap(cm: any, field: any, column: any): any | null {
  const c = toRaw(cm)
  if (isMapped(c, field, column)) return null
  const fmClass = classOf(c, 'FeatureMap')
  if (!fmClass) return null
  const fm = createIn(c, 'featureMap', fmClass)
  if (!fm) return null
  const taken = many(attr(c, 'featureMap')).filter(f => toRaw(f) !== fm).map(f => String(attr(f, 'name') ?? ''))
  setByName(fm, 'name', freeName(`${displayName(field)}_nach_${displayName(column)}`, taken))
  setByName(fm, 'functionDescription', 'Unverändert übernommen.')
  setFunction(fm, languageOf(c.eContainer?.()), displayName(field))
  addRef(fm, 'source', field)
  addRef(fm, 'target', column)
  return fm
}

/* ── dependency ─────────────────────────────────────────────────── */

/** The model's names: `<task>_liest_<connection>`, `<task>_schreibt_<connection>` */
const VERB: Record<string, string> = { reads: 'liest', writes: 'schreibt' }

/**
 * A Dependency of the task, of the given kind, next to the task (where the
 * model keeps them); its supplier - the ProviderConnection - is then chosen
 * in the detail row.
 */
export function createDependency(task: any, kind: string): any | null {
  const t = toRaw(task)
  const holder = t?.eContainer?.()
  const feature = t?.eContainingFeature?.()
  const type = t?.eClass?.()?.getEStructuralFeature?.('clientDependency')?.getEReferenceType?.()
  if (!holder || !feature?.isMany?.() || !type) return null
  const d = createIn(holder, String(feature.getName()), type)
  if (!d) return null
  const taken = many(holder.eGet(feature)).map(o => String(attr(o, 'name') ?? ''))
  setByName(d, 'name', freeName(`${displayName(t)}_${VERB[kind] ?? kind}`, taken))
  setByName(d, 'kind', kind)
  addRef(d, 'client', t)
  // the opposite end, in case the implementation does not keep it
  addRef(t, 'clientDependency', d)
  return d
}

/* ── activity: steps and their order ────────────────────────────── */

/** A new TransformationStep in the activity; its task is then chosen in the detail row */
export function createStep(activity: any): any | null {
  const a = toRaw(activity)
  const type = classOf(a, 'TransformationStep')
  if (!type) return null
  const s = createIn(a, 'ownedElement', type)
  if (!s) return null
  const taken = many(attr(a, 'ownedElement')).filter(o => toRaw(o) !== s).map(o => String(attr(o, 'name') ?? ''))
  setByName(s, 'name', freeName('neuer-step', taken))
  return s
}

/** Whether `step` already waits - directly or through others - for `other` */
export function waitsFor(step: any, other: any, after: (s: any) => any[]): boolean {
  const seen = new Set<any>()
  const visit = (s: any): boolean => {
    if (toRaw(s) === toRaw(other)) return true
    if (seen.has(s)) return false
    seen.add(s)
    return after(s).some(visit)
  }
  return after(step).some(visit)
}

/**
 * A StepPrecedence in the activity: `later` waits for `earlier` (client =
 * later, supplier = earlier, kind precedence), named as the model does,
 * `<earlier>_vor_<later>`
 */
export function createStepPrecedence(activity: any, earlier: any, later: any): any | null {
  const a = toRaw(activity)
  const type = classOf(a, 'StepPrecedence')
  if (!type) return null
  const p = createIn(a, 'ownedElement', type)
  if (!p) return null
  const taken = many(attr(a, 'ownedElement')).filter(o => toRaw(o) !== p).map(o => String(attr(o, 'name') ?? ''))
  setByName(p, 'name', freeName(`${displayName(earlier)}_vor_${displayName(later)}`, taken))
  setByName(p, 'kind', 'precedence')
  addRef(p, 'client', later)
  addRef(p, 'supplier', earlier)
  return p
}

/** FeatureMaps for the source's and the target's features of the same name not mapped yet; how many */
export function connectSameNamed(cm: any): number {
  const c = toRaw(cm)
  const source = many(attr(c, 'source'))[0]
  const target = many(attr(c, 'target'))[0]
  if (!source || !target) return 0
  const columns = featuresOf(target)
  let n = 0
  for (const field of featuresOf(source)) {
    const column = columns.find(x => displayName(x).toLowerCase() === displayName(field).toLowerCase())
    if (column && createFeatureMap(c, field, column)) n++
  }
  return n
}
