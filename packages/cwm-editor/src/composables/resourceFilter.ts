/**
 * The resource filter of a view over the whole workspace: which of its files
 * the view shows - none chosen, all of them. Each tab has its own; whoever
 * opens a tab may set it first (the overview after "in which resource?", the
 * explorer opening one file in an aspect).
 */
import { computed, reactive, shallowRef, toRaw, watch, type InjectionKey, type Ref } from 'tsm:vue'

const filters = reactive(new Map<string, string[]>())

/** The files a tab shows; empty: all */
export function resourceFilter(tabId: string): string[] {
  return filters.get(tabId) ?? []
}

export function setResourceFilter(tabId: string, paths: readonly string[]): void {
  filters.set(tabId, [...paths])
}

export function forgetResourceFilter(tabId: string): void {
  filters.delete(tabId)
}

/** The files the view around shows - the reference picker starts with them */
export const CWM_RESOURCE_FILTER: InjectionKey<Readonly<Ref<string[]>>> = Symbol('cwm.resourceFilter')

/** The views that, in a CWM workspace, are one tab over the whole workspace with a resource filter (the aspect views besides) */
export const WORKSPACE_VIEWS: ReadonlySet<string> = new Set(['cwm', 'cwm-model', 'cwm-modeling'])

/**
 * The files of a tab's document and its filter - for a view over the whole
 * workspace. Outside a workspace (`workspace` false) the tab shows its one
 * file and the filter plays no part.
 */
export function useWorkspaceResources(tabDocument: any, tabId: string, workspace: boolean) {
  const resources = shallowRef<any[]>([])
  watch(() => tabDocument?.resources?.value, list => { resources.value = [...(list ?? [])].map((r: any) => toRaw(r)) }, { immediate: true })
  const filterPaths = computed<string[]>(() => (workspace ? resourceFilter(tabId) : []))
  /** The files shown: those the filter names, none named - all; outside a workspace the first */
  const shown = computed<any[]>(() => {
    if (!workspace) return resources.value.slice(0, 1)
    const paths = filterPaths.value
    return paths.length ? resources.value.filter(r => paths.includes(pathOf(r))) : resources.value
  })
  const shownSet = computed(() => new Set(shown.value))
  /** A resource the filter leaves out - the tree shows it paler, its objects too */
  const resourceDimmed = (r: any): boolean => workspace && filterPaths.value.length > 0 && !shownSet.value.has(toRaw(r))
  const objectDimmed = (o: any): boolean => resourceDimmed(toRaw(o)?.eResource?.())
  const setFilter = (paths: readonly string[]) => setResourceFilter(tabId, paths)
  return { resources, filterPaths, shown, shownSet, resourceDimmed, objectDimmed, setFilter }
}

export const pathOf = (r: any): string => String(toRaw(r)?.getURI?.()?.toString?.() ?? '')
export const fileNameOf = (r: any): string => pathOf(r).split('/').pop() || pathOf(r)
