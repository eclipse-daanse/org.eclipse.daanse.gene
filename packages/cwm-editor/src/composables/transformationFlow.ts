/**
 * The classes of the CWM Transformation package (analysis/transformation)
 * and an activity's steps by stage - the base of the Transformation view
 * (`transformationView`, `TransformationFlows`).
 */
import { toRaw } from 'tsm:vue'
import { attr, className, many } from './documentation'
import { children } from './contextView'

const NS = 'analysis/transformation'

function nsOf(o: any): string {
  return String(toRaw(o)?.eClass?.()?.getEPackage?.()?.getNsURI?.() ?? '')
}

/** A feature's values as a list, single-valued or many */
function values(o: any, name: string): any[] {
  const v = attr(o, name)
  if (!v) return []
  return typeof v.eClass === 'function' ? [toRaw(v)] : many(v)
}

function isTransformationKind(o: any, names: string[]): boolean {
  return names.includes(className(o)) && nsOf(o).includes(NS)
}

const TRANSFORMATIONS = ['Transformation', 'TransformationMap', 'TransformationTree']

export const isActivity = (o: any) => isTransformationKind(o, ['TransformationActivity'])
export const isTransformation = (o: any) => isTransformationKind(o, TRANSFORMATIONS)
export const isTask = (o: any) => isTransformationKind(o, ['TransformationTask'])
export const isClassifierMap = (o: any) => isTransformationKind(o, ['ClassifierMap'])
const isStep = (o: any) => isTransformationKind(o, ['TransformationStep'])
const isStepPrecedence = (o: any) => isTransformationKind(o, ['StepPrecedence'])

/* ── an activity: steps by stage ────────────────────────────────── */

export interface StepCard {
  step: any
  task: any | null
  transformation: any | null
  /** The steps that must run before */
  after: any[]
  /** The StepPrecedence behind each of them, by position */
  via: any[]
}

/**
 * The activity's steps by stage: a step comes one stage after the latest of
 * the steps it depends on (StepPrecedence: the client step waits for the
 * supplier step). A cycle does not hang it - such steps land in the last stage.
 */
export function activityStages(activity: any): StepCard[][] {
  const owned = children(activity)
  const steps = owned.filter(isStep).map(toRaw)
  const before = new Map<any, Set<any>>(steps.map(s => [s, new Set<any>()]))
  const precedenceOf = new Map<any, Map<any, any>>()
  const add = (client: any, supplier: any, p: any) => {
    const c = toRaw(client)
    const s = toRaw(supplier)
    if (!before.has(c) || !before.has(s) || c === s) return
    before.get(c)!.add(s)
    if (!precedenceOf.has(c)) precedenceOf.set(c, new Map())
    if (!precedenceOf.get(c)!.has(s)) precedenceOf.get(c)!.set(s, p)
  }
  // Precedences of the activity, and those a step names as its client dependencies
  const precedences = new Set<any>([...owned.filter(isStepPrecedence), ...steps.flatMap(s => values(s, 'clientDependency').filter(isStepPrecedence))].map(toRaw))
  for (const p of precedences) {
    for (const c of values(p, 'client')) for (const s of values(p, 'supplier')) add(c, s, p)
  }
  const stage = new Map<any, number>()
  const visiting = new Set<any>()
  const stageOf = (s: any): number => {
    const known = stage.get(s)
    if (known !== undefined) return known
    if (visiting.has(s)) return steps.length
    visiting.add(s)
    let n = 0
    for (const b of before.get(s) ?? []) n = Math.max(n, stageOf(b) + 1)
    visiting.delete(s)
    const capped = Math.min(n, steps.length)
    stage.set(s, capped)
    return capped
  }
  const stages: StepCard[][] = []
  for (const s of steps) {
    const n = stageOf(s)
    const task = attr(s, 'task') ?? null
    ;(stages[n] ??= []).push({ step: s, task, transformation: task ? attr(task, 'transformation') ?? null : null, after: [...(before.get(s) ?? [])], via: [...(before.get(s) ?? [])].map(b => precedenceOf.get(s)?.get(b) ?? null) })
  }
  return stages.filter(Boolean)
}
