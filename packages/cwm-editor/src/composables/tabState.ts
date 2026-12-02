/**
 * What the views of one CWM tab share: the context object and the flow of
 * visited objects. Both modes of the tab - the context view and the
 * modeling view - read and write the same refs, so switching the mode keeps
 * the place in the model.
 */
import { shallowRef, type InjectionKey, type ShallowRef } from 'tsm:vue'

export interface CwmTabState {
  /** The object whose surroundings the views show; a resource for the root objects of a file */
  contextObject: ShallowRef<any>
  /** Recently selected objects, most recent last - shallow, so the objects stay raw and compare by identity */
  visited: ShallowRef<any[]>
}

export function createTabState(): CwmTabState {
  return { contextObject: shallowRef<any>(null), visited: shallowRef<any[]>([]) }
}

// Symbol.for: a hot reload of this module keeps the same key
export const CWM_TAB_STATE: InjectionKey<CwmTabState> = Symbol.for('cwm-tab-state')
