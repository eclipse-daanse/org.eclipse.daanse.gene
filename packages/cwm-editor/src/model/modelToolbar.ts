/**
 * The CWM model editor's toolbar (menu "cwm-model"): save, the class diagram
 * of the selection's package and the icon settings. The diagram entry acts
 * on the tab in front, which registers its handler here.
 */
import { shallowReactive } from 'tsm:vue'

export interface ModelTabTools {
  showDiagram: () => void
}

const tabs = shallowReactive(new Map<string, ModelTabTools>())

export function registerModelTools(tabId: string, tools: ModelTabTools): () => void {
  tabs.set(tabId, tools)
  return () => { if (tabs.get(tabId) === tools) tabs.delete(tabId) }
}

export function modelMenu(frontTabId: () => string | undefined, emit: (event: string, payload?: any) => void): any[] {
  const front = () => {
    void tabs.size
    const id = frontTabId()
    return id ? tabs.get(id) ?? null : null
  }
  return [
    { id: 'cwmmodel.save', icon: 'pi pi-save', label: 'Speichern', action: () => emit('save-instances-request') },
    { id: 'cwmmodel.sep1', separator: true, icon: '', label: '', action: () => {} },
    {
      id: 'cwmmodel.diagram',
      icon: 'pi pi-sitemap',
      label: 'Klassendiagramm des gewählten Pakets anzeigen',
      disabled: () => !front(),
      action: () => front()?.showDiagram()
    },
    { id: 'cwmmodel.sep2', separator: true, icon: '', label: '', action: () => {} },
    { id: 'cwmmodel.iconSettings', icon: 'pi pi-cog', label: 'Icon Settings', action: () => emit('show-workspace-settings', { section: 'icons' }) }
  ]
}
