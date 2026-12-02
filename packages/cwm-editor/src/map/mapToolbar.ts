/**
 * The map's toolbar (menu "cwm-map"): save and a fresh assessment.
 */
import { shallowReactive } from 'tsm:vue'

export interface MapTabTools {
  refresh: () => void
}

const tabs = shallowReactive(new Map<string, MapTabTools>())

export function registerMapTools(tabId: string, tools: MapTabTools): () => void {
  tabs.set(tabId, tools)
  return () => { if (tabs.get(tabId) === tools) tabs.delete(tabId) }
}

export function mapMenu(frontTabId: () => string | undefined, emit: (event: string, payload?: any) => void): any[] {
  const front = () => {
    void tabs.size
    const id = frontTabId()
    return id ? tabs.get(id) ?? null : null
  }
  return [
    { id: 'cwmmap.save', icon: 'pi pi-save', label: 'Speichern', action: () => emit('save-instances-request') },
    { id: 'cwmmap.sep1', separator: true, icon: '', label: '', action: () => {} },
    { id: 'cwmmap.refresh', icon: 'pi pi-refresh', label: 'Stand neu bewerten', disabled: () => !front(), action: () => front()?.refresh() },
    { id: 'cwmmap.sep2', separator: true, icon: '', label: '', action: () => {} },
    { id: 'cwmmap.iconSettings', icon: 'pi pi-cog', label: 'Icon Settings', action: () => emit('show-workspace-settings', { section: 'icons' }) }
  ]
}
