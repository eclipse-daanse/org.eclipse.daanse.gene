/**
 * The editing context of a CWM view (`CWM_EDITING`): one way to change the
 * model, the indexes built once per model version, validation and the
 * creation hook. The context view and the modeling view provide it alike;
 * only where the context object lives and how a view reacts differ, and
 * those come in as options.
 */
import { computed, inject, nextTick, provide, shallowReactive, shallowRef, toRaw, type ComputedRef, type ShallowRef } from 'tsm:vue'
import { CWM_EDITING, type CwmEditing } from './editing'
import { allObjects, buildReferenceIndex, referenceCandidates } from './references'
import { dataTypes } from './columnsEdit'
import { classifiers } from './attributes'
import { setCreatedHook } from './creation'
import { backendDefaults, resourcePathOf } from './fieldDefaults'
import { applyBackendDefaults } from './rowContent'
import { buildGrantIndex } from './grants'
import { isDescription } from './documentation'
import { contextUp, isInside } from './contextView'

export interface EditingOptions {
  contextObject: ShallowRef<any>
  setContext: (o: any) => void
  select: (o: any) => void
  openFieldRules: (o?: any, attributeName?: string) => void
  /** Appended to the timing report of a change, e.g. the number of rows */
  describe?: () => string
}

export interface CwmEditingProvider {
  editing: CwmEditing
  /** All objects of the resource set, once per model version */
  everything: ComputedRef<any[]>
  /** Classes of the loaded objects and their supertypes - what a field rule can name */
  modelClasses: ComputedRef<any[]>
  /** The resource of an object, else of the context: a field rule may be limited to it */
  ruleSource: (o?: any) => { path: string; name: string } | null
}

/** Must run in a component's setup: it provides `CWM_EDITING` to the view's children */
export function provideCwmEditing(context: any, options: EditingOptions): CwmEditingProvider {
  const { contextObject } = options
  const version = computed<number>(() => context.version?.value ?? 0)
  const selected = computed(() => toRaw(context.selectedObject?.value ?? null))

  const tsm = inject<any>('tsm', null)
  const treeComposables = tsm?.getService?.('ui.instance-tree.composables')
  // New objects get their xmi:id by the instance tree's rules and the backend
  // defaults of the field rules (FR-1.2)
  setCreatedHook(o => {
    treeComposables?.assignXmiId?.(o)
    applyBackendDefaults(o, backendDefaults(o))
  })

  // OCL results (PH-4): the problems service's issues per object; a fresh
  // validation of one object replaces them for that object
  const problems = tsm?.getService?.('gene.problems') ?? null
  const revalidated = shallowReactive(new Map<any, any[]>())
  const issuesByObject = computed(() => {
    const map = new Map<any, any[]>()
    for (const issue of problems?.issues?.value ?? []) {
      const o = issue.object ? toRaw(issue.object) : null
      if (!o) continue
      const list = map.get(o) ?? []
      list.push(issue)
      map.set(o, list)
    }
    return map
  })

  async function validate(o: any): Promise<void> {
    if (!problems?.validateObject) return
    const raw = toRaw(o)
    try {
      revalidated.set(raw, await problems.validateObject(raw))
    } catch (e) {
      revalidated.set(raw, [{ severity: 'error', message: `Validierung fehlgeschlagen: ${e}` }])
    }
  }

  /*
   * Timing of an edit (temporary, to find what makes edits slow): the write
   * itself, and from there until the view has updated and painted. In the
   * console as "[cwm-perf]" and in DevTools' Performance panel as measures.
   */
  function reportTiming(what: string, t0: number, t1: number): void {
    void nextTick(() => requestAnimationFrame(() => {
      const t2 = performance.now()
      try { performance.measure(`cwm ${what}`, { start: t0, end: t2 }) } catch { /* older browsers */ }
      const extra = options.describe ? `, ${options.describe()}` : ''
      console.info(`[cwm-perf] ${what}: Schreiben ${(t1 - t0).toFixed(0)} ms, Aktualisieren und Zeichnen ${(t2 - t1).toFixed(0)} ms${extra}`)
    }))
  }

  // Indexes over the whole resource set, once per model version - not once per row
  const everything = computed(() => {
    void version.value
    return contextObject.value ? allObjects(contextObject.value) : []
  })

  const modelClasses = computed(() => {
    const classes = new Set<any>()
    for (const o of everything.value) {
      const c = o.eClass?.()
      if (!c || classes.has(c)) continue
      classes.add(c)
      for (const s of c.getEAllSuperTypes?.() ?? []) classes.add(s)
    }
    return [...classes]
  })

  function deleteObject(o: any): void {
    const raw = toRaw(o)
    // Deleting the context object, or what holds it, moves the context up
    if (contextObject.value && isInside(contextObject.value, raw)) options.setContext(contextUp(raw))
    context.deleteObject?.(raw)
    context.markDirty?.()
    context.triggerUpdate?.()
  }

  function ruleSource(o?: any): { path: string; name: string } | null {
    const path = resourcePathOf(o ?? contextObject.value)
    return path ? { path, name: path.split('/').pop() ?? path } : null
  }

  const editing: CwmEditing = {
    change(write: () => void) {
      const t0 = performance.now()
      write()
      const t1 = performance.now()
      context.markDirty?.()
      context.triggerUpdate?.()
      reportTiming('Änderung', t0, t1)
    },
    select: (o: any) => options.select(o),
    selected,
    hovered: shallowRef<any>(null),
    setContext: (o: any) => options.setContext(o),
    validate: (o: any) => { void validate(o) },
    issuesFor: (o: any) => {
      const raw = toRaw(o)
      return revalidated.get(raw) ?? issuesByObject.value.get(raw) ?? []
    },
    deleteObject,
    openFieldRules: options.openFieldRules,
    iconFor: (o: any) => treeComposables?.getObjectIconInfo?.(toRaw(o)) ?? null,
    objects: everything,
    dataTypes: computed(() => dataTypes(everything.value)),
    classifiers: computed(() => classifiers(everything.value)),
    descriptionClass: computed(() => everything.value.find(isDescription)?.eClass?.() ?? null),
    references: computed(() => {
      void version.value
      return contextObject.value ? buildReferenceIndex(contextObject.value) : new Map()
    }),
    grants: computed(() => buildGrantIndex(everything.value)),
    referenceCandidates: (target: any) => (contextObject.value ? referenceCandidates(contextObject.value, target) : [])
  }
  provide(CWM_EDITING, editing)

  return { editing, everything, modelClasses, ruleSource }
}
