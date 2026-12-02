/**
 * The Atlas connections of a workspace, as a section of the workspace view
 * (`gene.workspace.sections`): what the `.wsp` declares, joined with what the
 * Atlas browser holds right now, with connect and disconnect.
 */
import type { WorkspaceSection, WorkspaceSectionEntry, WorkspaceEntryStatus } from 'gene-contracts'
import { featureValue } from './metamodelSource'

export interface LiveAtlasConnection {
  id: string
  baseUrl: string
  scopeName: string
  status: 'disconnected' | 'connecting' | 'connected' | 'error'
  error?: string
}

/** The part of the shared Atlas browser the section uses */
export interface AtlasBrowserLike {
  connections: { value: LiveAtlasConnection[] }
  connect(input: { baseUrl: string; scopeName: string; token: string; authKind: string; user?: string }): Promise<unknown>
  reconnect(id: string): Promise<unknown>
  disconnect(id: string): void
}

function text(obj: unknown, name: string): string {
  const value = featureValue(obj, name)
  return value === undefined || value === null ? '' : String(value)
}

/** The XMI carries booleans as strings; anything not saying no is yes. */
function isEnabled(obj: unknown): boolean {
  const value = featureValue(obj, 'enabled')
  return !(value === false || value === 'false')
}

function toArray(value: unknown): unknown[] {
  if (!value) return []
  const v = value as any
  if (Array.isArray(v)) return v
  if (typeof v.toArray === 'function') return v.toArray()
  if (typeof v[Symbol.iterator] === 'function') return [...v]
  return []
}

export function createAtlasWorkspaceSection(browser: AtlasBrowserLike): WorkspaceSection {
  function liveOf(entry: WorkspaceSectionEntry): LiveAtlasConnection | null {
    const baseUrl = featureValue(entry.source, 'baseUrl')
    const scopeName = featureValue(entry.source, 'scopeName')
    return browser.connections.value.find((c) => c.baseUrl === baseUrl && c.scopeName === scopeName) ?? null
  }

  async function connect(entry: WorkspaceSectionEntry): Promise<void> {
    const live = liveOf(entry)
    try {
      if (live) {
        await browser.reconnect(live.id)
        return
      }
      const token = featureValue(entry.source, 'token')
      await browser.connect({
        baseUrl: featureValue(entry.source, 'baseUrl'),
        scopeName: featureValue(entry.source, 'scopeName'),
        token: token || '',
        authKind: featureValue(entry.source, 'authKind') || (token ? 'bearer' : 'none'),
        user: featureValue(entry.source, 'user') || undefined,
      })
    } catch (e) {
      console.warn('[Workspace] Connecting to the Atlas failed:', e)
    }
  }

  return {
    id: 'atlas',
    title: 'Atlas',
    icon: 'pi pi-globe',
    emptyText: 'Keine Atlas-Verbindungen eingetragen.',
    entries(config, live) {
      const declared = toArray(featureValue(config, 'atlasConnections'))
      return declared.map((source, index) => {
        const baseUrl = text(source, 'baseUrl')
        const scopeName = text(source, 'scopeName')
        const entry: WorkspaceSectionEntry = {
          key: `atlas:${index}:${baseUrl}:${scopeName}`,
          label: text(source, 'name') || `${scopeName}@${baseUrl}`,
          location: baseUrl,
          status: 'disconnected',
          detail: scopeName,
          source,
        }
        const connection = live
          ? browser.connections.value.find((c) => c.baseUrl === baseUrl && c.scopeName === scopeName)
          : undefined
        if (!isEnabled(source)) entry.status = 'disabled'
        else if (connection) {
          entry.status = connection.status as WorkspaceEntryStatus
          if (connection.status === 'error' && connection.error) entry.detail = connection.error
        }
        return entry
      })
    },
    actions(entry) {
      if (entry.status === 'connected' || entry.status === 'connecting') {
        return [{
          id: 'disconnect',
          title: 'Trennen',
          icon: 'pi pi-times-circle',
          run: () => {
            const live = liveOf(entry)
            if (live) browser.disconnect(live.id)
          },
        }]
      }
      return [{
        id: 'connect',
        title: 'Verbinden',
        icon: 'pi pi-sync',
        disabled: entry.status === 'disabled',
        run: () => connect(entry),
      }]
    },
  }
}
