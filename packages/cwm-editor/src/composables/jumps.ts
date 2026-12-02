/**
 * Jumps between the CWM views of a file: from a table to the description
 * pointing at it in the handbook, from a geometry feature to its column in
 * the databases. An object can be opened in every aspect it belongs to - one
 * of its classes, inside one of its elements, or shown in full in its tree.
 *
 * The views of one file share one model (ui-instance-tree `tabDokumente`), so
 * a jump opens - or brings to the front - the other view's tab and selects
 * the very same object there; nothing is written to text and read again.
 *
 * A view that offers jumps provides `CWM_JUMPS`; rows and tables inject it
 * optionally and show no jump buttons without it.
 */
import { toRaw, type InjectionKey } from 'tsm:vue'
import { ASPECTS, isOfClass, type Aspect } from '../aspects/aspects'

export interface CwmJumps {
  /** The aspect of the view offering the jumps, never a target */
  current: string | null
  /** The other aspects the object belongs to */
  targetsFor(object: any): Aspect[]
  /** Opens the aspect's view of the file and selects the object there */
  open(aspectId: string, object: any): Promise<void>
}

export const CWM_JUMPS: InjectionKey<CwmJumps> = Symbol('cwm.jumps')

/** One of the aspect's own classes, or one its tree shows in full */
function inAspect(o: any, aspect: Aspect): boolean {
  return isOfClass(o, aspect.focus) || (!!aspect.alsoInTree && isOfClass(o, aspect.alsoInTree))
}

/**
 * Every aspect the object belongs to: those naming its class. An object no
 * aspect names - a measure assignment under a criticality rating - belongs
 * where its nearest such container does. Only the nearest: nearly everything
 * lies in some package, and the class view would be offered everywhere.
 */
export function aspectsFor(object: any): Aspect[] {
  const o = toRaw(object)
  if (!o?.eClass) return []
  const all = Object.values(ASPECTS)
  const own = all.filter(a => inAspect(o, a))
  if (own.length) return own
  for (let p = o.eContainer?.(); p; p = p.eContainer?.()) {
    const hosts = all.filter(a => isOfClass(p, a.focus))
    if (hosts.length) return hosts
  }
  return []
}

/**
 * The jumps of a view on the file at `filePath`. `resource` gives the file's
 * resource, for the rare editor outside the sharing that needs the text.
 */
export function createJumps(tsm: any, filePath: string, current: string | null, resource: () => any): CwmJumps {
  const trees = tsm?.getService?.('ui.instance-tree.composables')

  async function open(aspectId: string, object: any): Promise<void> {
    const aspect = ASPECTS[aspectId]
    const art = tsm?.getService?.('gene.editor.context')?.alleEditorArten?.().find((a: any) => a.id === aspect?.editorId)
    const res = toRaw(resource())
    if (!aspect || !art?.open || !res) return
    const tabId = `${aspect.editorId}:${filePath}`
    // The other view takes this view's model; only an editor outside the sharing reads the text
    const shared = !!trees?.geteiltesModellUebernehmen?.(tabId)
    const content: string = shared ? '' : res.saveToString()
    const fragment = res.getURIFragment?.(toRaw(object)) ?? null
    await art.open({ name: filePath.split('/').pop() ?? filePath, path: filePath }, content)
    const target = trees?.instanzTabDokument?.(tabId)
    const targetRes = toRaw(target?.resources?.value?.[0] ?? null)
    if (!targetRes) return
    const obj = shared ? toRaw(object) : (fragment ? targetRes.getEObject?.(fragment) : null)
    if (!obj) return
    // The tree's node cache fills when read; select once the tab has drawn
    setTimeout(() => {
      void target.instance.treeNodes?.value
      target.instance.selectObject?.(obj)
    }, 50)
  }

  return {
    current,
    targetsFor: (object: any) => aspectsFor(object).filter(a => a.id !== current),
    open
  }
}
