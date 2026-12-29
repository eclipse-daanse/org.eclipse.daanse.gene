/**
 * The model behind the Transformation view (`TransformationFlows`): three
 * views from the schedule down to the column.
 *
 * - Ablauf: an activity's schedules (warehouse activities pointing at it,
 *   with their events), its steps by stage and the task of every step
 * - Ausführung: a task, the steps using it, what it reads and writes
 *   (its dependencies) and the transformations it runs
 * - Abbildung: a transformation's classifier maps, each with its feature maps
 *   (field → column) and classifier feature maps (the source as a whole →
 *   column)
 *
 * Activity, step, task and map are tied by references across packages, not
 * by containment; everything here follows those references.
 */
import { toRaw } from 'tsm:vue'
import { attr, className, many, remarks } from './documentation'
import { children, displayName, parentOf } from './contextView'
import { activityStages, isActivity, isClassifierMap, isTask, isTransformation, type StepCard } from './transformationFlow'

const WAREHOUSE = 'management/warehouseprocess'

function nsOf(o: any): string {
  return String(toRaw(o)?.eClass?.()?.getEPackage?.()?.getNsURI?.() ?? '')
}

/** A feature's values as a list, single-valued or many */
export function values(o: any, name: string): any[] {
  const v = attr(o, name)
  if (!v) return []
  return typeof v.eClass === 'function' ? [toRaw(v)] : many(v)
}

const isSchedule = (o: any) => className(o) === 'WarehouseActivity' && nsOf(o).includes(WAREHOUSE)
const isStep = (o: any) => className(o) === 'TransformationStep'
const isFeatureMap = (o: any) => className(o) === 'FeatureMap' || className(o) === 'ClassifierFeatureMap'

export { isActivity, isTask, isTransformation, isClassifierMap }

/* ── ablauf ─────────────────────────────────────────────────────── */

export interface EventCard {
  event: any
  name: string
  /** "täglich 02:00", "alle 15 min", "bei Fehler: 3× nach 15 min" */
  text: string
  /** Starts the activity (schedule, external) or reacts to it (retry, cascade) */
  catches: boolean
}

export interface ScheduleCard {
  schedule: any
  events: EventCard[]
  sequential: boolean
  /** Warehouse steps that do not match the activity's steps one to one */
  deviations: string[]
}

const two = (n: any) => String(Number(n) || 0).padStart(2, '0')

function duration(seconds: any): string {
  const s = Number(seconds) || 0
  if (s && s % 3600 === 0) return `${s / 3600} h`
  if (s && s % 60 === 0) return `${s / 60} min`
  return `${s} s`
}

/** What an event says, in words */
export function eventText(e: any): string {
  const kind = className(e)
  if (kind === 'RecurringPointInTimeEvent') {
    const time = `${two(attr(e, 'hour'))}:${two(attr(e, 'minute'))}`
    const type = String(attr(e, 'recurringType') ?? '')
    const month = Number(attr(e, 'month') ?? 0)
    const day = Number(attr(e, 'dayOfMonth') ?? 0)
    if (type === 'everyDay') return `täglich ${time}`
    if (month && day) return `jährlich ${two(day)}.${two(month)}. ${time}`
    return `${type || 'wiederkehrend'} ${time}`
  }
  if (kind === 'IntervalEvent') return `alle ${duration(attr(e, 'duration'))}`
  if (kind === 'RetryEvent') return `bei Fehler: ${attr(e, 'maxCount') ?? '?'}× nach ${duration(attr(e, 'waitDuration'))}`
  if (kind === 'CascadeEvent') return `nach ${displayName(attr(e, 'triggeringWP')) || '?'}`
  if (kind === 'ExternalEvent') return String(attr(e, 'description') ?? 'externes Ereignis')
  return kind
}

function eventCard(e: any): EventCard {
  const kind = className(e)
  return { event: toRaw(e), name: displayName(e), text: eventText(e), catches: kind === 'RetryEvent' || kind === 'CascadeEvent' }
}

/** The warehouse activities that run the activity, with their events and where they differ from it */
export function schedulesOf(activity: any, objects: any[]): ScheduleCard[] {
  const a = toRaw(activity)
  const steps = children(a).filter(isStep).map(toRaw)
  return objects.filter(isSchedule).filter(s => toRaw(attr(s, 'transformationActivity')) === a).map(s => {
    const wsteps = values(s, 'warehouseStep')
    const targets = wsteps.map(w => toRaw(attr(w, 'transformationStep')))
    const deviations: string[] = []
    wsteps.forEach((w, i) => {
      if (!targets[i]) deviations.push(`warehouseStep ${displayName(w)} zeigt auf keinen Step`)
      else if (!steps.includes(targets[i])) deviations.push(`warehouseStep ${displayName(w)} zeigt auf einen Step einer anderen Aktivität`)
    })
    for (const st of steps) if (!targets.includes(st)) deviations.push(`Step ${displayName(st)} fehlt im Zeitplan`)
    return {
      schedule: toRaw(s),
      events: values(s, 'warehouseEvent').map(eventCard),
      sequential: !!attr(s, 'isSequential'),
      deviations
    }
  })
}

export type { StepCard }
export { activityStages }

/* ── wer führt aus ──────────────────────────────────────────────── */

export interface Dependency {
  dependency: any
  kind: string
  /** The supplier; null while none is chosen */
  target: any | null
}

/** The steps (of any activity) that run the task */
export function stepsUsing(task: any, objects: any[]): any[] {
  const t = toRaw(task)
  return objects.filter(isStep).filter(s => toRaw(attr(s, 'task')) === t).map(toRaw)
}

/** What the task reads, writes or otherwise depends on */
export function dependenciesOf(task: any): Dependency[] {
  return values(task, 'clientDependency')
    .filter(d => className(d) === 'Dependency')
    .flatMap(d => {
      const kind = String(attr(d, 'kind') ?? '')
      const suppliers = values(d, 'supplier')
      // a new dependency has no supplier yet - it still shows, to be completed
      return suppliers.length
        ? suppliers.map(target => ({ dependency: toRaw(d), kind, target: toRaw(target) }))
        : [{ dependency: toRaw(d), kind, target: null }]
    })
}

export const transformationsOf = (task: any): any[] => values(task, 'transformation')

/* ── was ────────────────────────────────────────────────────────── */

export interface FieldMap {
  map: any
  source: any | null
  target: any | null
  /** The function's text, empty when the field is copied as it is */
  fn: string
}

export interface WholeMap {
  map: any
  targets: any[]
  fn: string
}

export interface ClassifierCard {
  map: any
  source: any | null
  target: any | null
  text: string
  fields: FieldMap[]
  whole: WholeMap[]
}

const body = (m: any) => String(attr(attr(m, 'function'), 'body') ?? '').trim()

/** A classifier map with its feature maps and the columns filled from the source as a whole */
export function classifierCard(cm: any): ClassifierCard {
  const fields = values(cm, 'featureMap').map(f => {
    const source = values(f, 'source')[0] ?? null
    const fn = body(f)
    return { map: toRaw(f), source, target: values(f, 'target')[0] ?? null, fn: fn === displayName(source) ? '' : fn }
  })
  const whole = values(cm, 'cfMap').filter(c => attr(c, 'classifierToFeature') !== false).map(c => ({
    map: toRaw(c),
    targets: values(c, 'feature'),
    fn: body(c) || displayName(c)
  }))
  return {
    map: toRaw(cm),
    source: values(cm, 'source')[0] ?? null,
    target: values(cm, 'target')[0] ?? null,
    text: String(attr(cm, 'functionDescription') ?? ''),
    fields,
    whole
  }
}

export const classifierMapsOf = (transformation: any): any[] => children(transformation).filter(isClassifierMap)

/* ── marks: remark, constraints, function ──────────────────────── */

/** The remark about the object: in the object itself or the nearest namespace above */
export function remarkOf(o: any): string {
  const x = toRaw(o)
  for (let ns = x; ns; ns = parentOf(ns)) {
    const r = children(ns).find(d => remarks(d, x))
    if (r) return String(attr(r, 'body') ?? '')
  }
  return ''
}

export interface ConstraintCard {
  constraint: any
  name: string
  /** OCL, Java, … - the language of its body */
  language: string
  body: string
}

/** The core constraints on the object (ModelElement.constraint) */
export function constraintsOf(o: any): ConstraintCard[] {
  return values(o, 'constraint').map(c => {
    const b = attr(c, 'body')
    return { constraint: toRaw(c), name: displayName(c), language: String(attr(b, 'language') ?? ''), body: String(attr(b, 'body') ?? '') }
  })
}

const QVT = /^qvt/i

export interface FunctionCard {
  /** The ProcedureExpression, null where none is set */
  function: any | null
  language: string
  body: string
  /** QVT kept in a file: the Document pointing at it (Daanse convention) */
  document: any | null
  reference: string
}

/** The function of a transformation, classifier map or feature map, and a QVT file attached as Document */
export function functionOf(o: any, objects: any[]): FunctionCard {
  const x = toRaw(o)
  const fn = toRaw(attr(x, 'function')) ?? null
  const document = objects.find(d => className(d) === 'Document' && QVT.test(String(attr(d, 'type') ?? '')) &&
    many(attr(d, 'modelElement')).map(toRaw).includes(x)) ?? null
  return {
    function: fn,
    language: String(attr(fn, 'language') ?? ''),
    body: String(attr(fn, 'body') ?? '').trim(),
    document: document ? toRaw(document) : null,
    reference: document ? String(attr(document, 'reference') ?? '') : ''
  }
}

/** Whether the function is QVT, in the model or in a file */
export const isQvt = (f: FunctionCard) => !!f.document || QVT.test(f.language)

/* ── where a selected object belongs ────────────────────────────── */

export type FlowView = 'ablauf' | 'ausfuehrung' | 'abbildung'

export interface FlowTarget {
  view: FlowView
  activity?: any
  step?: any
  task?: any
  transformation?: any
  classifierMap?: any
}

/** The view and the path an object picked elsewhere (tree, other view) opens at */
export function targetOf(o: any, objects: any[]): FlowTarget | null {
  const x = toRaw(o)
  if (!x?.eClass) return null
  if (isActivity(x)) return { view: 'ablauf', activity: x }
  if (isStep(x)) return { view: 'ablauf', activity: toRaw(x.eContainer?.()), step: x }
  if (isSchedule(x)) {
    const a = toRaw(attr(x, 'transformationActivity'))
    return a ? { view: 'ablauf', activity: a } : null
  }
  if (isTask(x)) {
    const step = stepsUsing(x, objects)[0]
    return { view: 'ausfuehrung', task: x, step, activity: step ? toRaw(step.eContainer?.()) : undefined }
  }
  if (isTransformation(x)) return { view: 'abbildung', transformation: x }
  if (isClassifierMap(x)) return { view: 'abbildung', transformation: toRaw(x.eContainer?.()), classifierMap: x }
  if (isFeatureMap(x)) {
    const cm = toRaw(x.eContainer?.())
    return isClassifierMap(cm) ? { view: 'abbildung', transformation: toRaw(cm.eContainer?.()), classifierMap: cm } : null
  }
  return null
}
