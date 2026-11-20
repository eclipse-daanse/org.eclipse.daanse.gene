/**
 * The modeling editor's own toolbar (menu "cwm-modeling"): save, the scope
 * of the diagram (one package or the whole file), a fresh automatic layout
 * and fitting the diagram into the view. Scope is kept per browser; the
 * other entries act on the tab in front, which registers its handlers here.
 */
import { ref, shallowReactive, watch } from 'tsm:vue'

export type DiagramScope = 'package' | 'file'

const SCOPE_KEY = 'cwm.modeling.scope'

/** What the diagram spans: the chosen package, or every package of the file */
export const diagramScope = ref<DiagramScope>((() => {
  try { return localStorage.getItem(SCOPE_KEY) === 'file' ? 'file' : 'package' } catch { return 'package' }
})())
watch(diagramScope, s => { try { localStorage.setItem(SCOPE_KEY, s) } catch { /* no storage */ } })

export interface ModelingTabTools {
  /** Forgets every stored position of the diagram and lets ELK place the nodes anew */
  relayout: () => void
  fit: () => void
}

const tabs = shallowReactive(new Map<string, ModelingTabTools>())

export function registerModelingTools(tabId: string, tools: ModelingTabTools): () => void {
  tabs.set(tabId, tools)
  return () => { if (tabs.get(tabId) === tools) tabs.delete(tabId) }
}

export function modelingMenu(frontTabId: () => string | undefined, emit: (event: string, payload?: any) => void): any[] {
  const front = () => {
    void tabs.size
    const id = frontTabId()
    return id ? tabs.get(id) ?? null : null
  }
  return [
    { id: 'cwmm.save', icon: 'pi pi-save', label: 'Speichern', action: () => emit('save-instances-request') },
    { id: 'cwmm.sep1', separator: true, icon: '', label: '', action: () => {} },
    {
      id: 'cwmm.scope',
      icon: 'pi pi-clone',
      label: 'Umfang: ganze Datei statt eines Pakets',
      active: () => diagramScope.value === 'file',
      action: () => { diagramScope.value = diagramScope.value === 'file' ? 'package' : 'file' }
    },
    {
      id: 'cwmm.relayout',
      icon: 'pi pi-sitemap',
      label: 'Layout neu: alle Positionen verwerfen und automatisch anordnen',
      disabled: () => !front(),
      action: () => front()?.relayout()
    },
    {
      id: 'cwmm.fit',
      icon: 'pi pi-expand',
      label: 'Diagramm einpassen',
      disabled: () => !front(),
      action: () => front()?.fit()
    },
    { id: 'cwmm.sep2', separator: true, icon: '', label: '', action: () => {} },
    { id: 'cwmm.iconSettings', icon: 'pi pi-cog', label: 'Icon Settings', action: () => emit('show-workspace-settings', { section: 'icons' }) }
  ]
}
