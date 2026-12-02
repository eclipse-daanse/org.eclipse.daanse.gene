/**
 * The metamodel resolver looks where the instance loader looks: registry first,
 * then the workspace's .ecore files, then the sources plugins contribute.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { EPackageRegistry, BasicEPackage } from '@emfts/core'
import { createMetamodelResolver } from '../services/metamodelResolver'

const NS = 'http://test/resolver/sensor'
const ECORE = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="sensor" nsURI="${NS}" nsPrefix="sensor"/>`

function fakeWorkspace(files: { path: string; content: string }[]) {
  const entries = files.map(f => ({ name: f.path.split('/').pop(), path: f.path, isDirectory: false }))
  return {
    sources: { value: [{ id: 'ws', name: 'Workspace' }] },
    filesBySource: new Map([['ws', [{ name: 'model', path: 'model', isDirectory: true, children: entries }]]]),
    readTextFile: async (entry: any) => files.find(f => f.path === entry.path)!.content
  }
}

/** The model browser's part: parse and put the package into the registry */
const loaded: string[] = []
const modelBrowser = {
  async loadEcoreFile(content: string, sourceFile: string) {
    loaded.push(sourceFile)
    const nsURI = content.match(/nsURI="([^"]+)"/)![1]!
    const pkg = new BasicEPackage()
    pkg.setName('sensor'); pkg.setNsURI(nsURI)
    EPackageRegistry.INSTANCE.set(nsURI, pkg)
    return { nsURI }
  }
}

describe('Metamodell-Aufloesung des Hosts', () => {
  beforeEach(() => {
    EPackageRegistry.INSTANCE.delete?.(NS)
    loaded.length = 0
  })

  it('findet ein Modell in den .ecore-Dateien des Workspace und laedt es ueber den Model Browser', async () => {
    const resolver = createMetamodelResolver({
      fileSystem: () => fakeWorkspace([{ path: 'model/sensor.ecore', content: ECORE }, { path: 'model/other.ecore', content: ECORE.replace(NS, 'http://test/other') }]),
      workspaceSourceId: () => 'ws',
      modelBrowser: () => modelBrowser
    })
    const result = await resolver.resolve([NS])
    expect(result.resolved).toEqual([NS])
    expect(result.missing).toEqual([])
    expect(result.searched).toEqual(['Workspace Workspace'])
    expect(loaded).toEqual(['model/sensor.ecore'])
    expect(EPackageRegistry.INSTANCE.get(NS)).toBeTruthy()
  })

  it('laesst ein registriertes Modell in Ruhe', async () => {
    const pkg = new BasicEPackage(); pkg.setName('sensor'); pkg.setNsURI(NS)
    EPackageRegistry.INSTANCE.set(NS, pkg)
    const resolver = createMetamodelResolver({
      fileSystem: () => fakeWorkspace([{ path: 'model/sensor.ecore', content: ECORE }]),
      workspaceSourceId: () => 'ws',
      modelBrowser: () => modelBrowser
    })
    const result = await resolver.resolve([NS])
    expect(result.resolved).toEqual([NS])
    expect(loaded).toEqual([])
  })

  it('meldet, was nirgends liegt', async () => {
    const resolver = createMetamodelResolver({
      fileSystem: () => fakeWorkspace([]),
      workspaceSourceId: () => 'ws',
      modelBrowser: () => modelBrowser
    })
    const result = await resolver.resolve(['http://test/nowhere'])
    expect(result.resolved).toEqual([])
    expect(result.missing).toEqual(['http://test/nowhere'])
  })

  describe('beigetragene Quellen (Atlas-Plugin)', () => {
    it('ohne geladenes Plugin wird nur Registry und Workspace gefragt', async () => {
      const resolver = createMetamodelResolver({
        fileSystem: () => fakeWorkspace([]),
        workspaceSourceId: () => 'ws',
        modelBrowser: () => modelBrowser,
        sources: () => []
      })
      const result = await resolver.resolve([NS])
      expect(result.missing).toEqual([NS])
      expect(result.searched).toEqual([])
      expect(loaded).toEqual([])
    })

    it('mit einer Quelle laedt sie, was der Workspace nicht hat - unter <id>:<nsURI>', async () => {
      const asked: string[][] = []
      const resolver = createMetamodelResolver({
        fileSystem: () => fakeWorkspace([]),
        workspaceSourceId: () => 'ws',
        modelBrowser: () => modelBrowser,
        sources: () => [{
          id: 'atlas',
          async fetch(nsURIs: string[]) {
            asked.push(nsURIs)
            return { found: new Map([[NS, ECORE]]), searched: ['main@release'] }
          }
        }]
      })
      const result = await resolver.resolve([NS])
      expect(asked).toEqual([[NS]])
      expect(result.resolved).toEqual([NS])
      expect(result.searched).toEqual(['main@release'])
      expect(loaded).toEqual([`atlas:${NS}`])
    })

    it('fragt eine Quelle nicht nach dem, was der Workspace schon fand', async () => {
      const asked: string[][] = []
      const resolver = createMetamodelResolver({
        fileSystem: () => fakeWorkspace([{ path: 'model/sensor.ecore', content: ECORE }]),
        workspaceSourceId: () => 'ws',
        modelBrowser: () => modelBrowser,
        sources: () => [{ id: 'atlas', async fetch(n: string[]) { asked.push(n); return { found: new Map(), searched: [] } } }]
      })
      await resolver.resolve([NS])
      expect(asked).toEqual([])
    })

    it('eine fehlschlagende Quelle haelt die naechste nicht auf', async () => {
      const resolver = createMetamodelResolver({
        fileSystem: () => fakeWorkspace([]),
        workspaceSourceId: () => 'ws',
        modelBrowser: () => modelBrowser,
        sources: () => [
          { id: 'broken', async fetch() { throw new Error('offline') } },
          { id: 'atlas', async fetch() { return { found: new Map([[NS, ECORE]]), searched: ['x'] } } }
        ]
      })
      const result = await resolver.resolve([NS])
      expect(result.resolved).toEqual([NS])
    })

    it('what a source brings along - the metamodels the wanted one needs - is loaded too, first', async () => {
      const CORE = 'http://test/resolver/core'
      const coreEcore = `<ecore:EPackage xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="core" nsURI="${CORE}" nsPrefix="core"/>`
      EPackageRegistry.INSTANCE.delete?.(CORE)
      const resolver = createMetamodelResolver({
        fileSystem: () => fakeWorkspace([]),
        workspaceSourceId: () => 'ws',
        modelBrowser: () => modelBrowser,
        sources: () => [{ id: 'cwm', async fetch() { return { found: new Map([[CORE, coreEcore], [NS, ECORE]]), searched: ['bundle'] } } }]
      })
      const result = await resolver.resolve([NS])
      expect(loaded).toEqual([`cwm:${CORE}`, `cwm:${NS}`])
      expect(result.resolved).toEqual([NS])
      expect(result.missing).toEqual([])
      EPackageRegistry.INSTANCE.delete?.(CORE)
    })

    it('a wanted subpackage counts as found once the package holding it is loaded', async () => {
      const SUB = `${NS}/catalog`
      EPackageRegistry.INSTANCE.delete?.(SUB)
      const browser = {
        async loadEcoreFile(content: string, sourceFile: string) {
          await modelBrowser.loadEcoreFile(content, sourceFile)
          const sub = new BasicEPackage()
          sub.setName('catalog'); sub.setNsURI(SUB)
          EPackageRegistry.INSTANCE.set(SUB, sub)
        }
      }
      const resolver = createMetamodelResolver({
        fileSystem: () => fakeWorkspace([]),
        workspaceSourceId: () => 'ws',
        modelBrowser: () => browser,
        sources: () => [{ id: 'cwm', async fetch() { return { found: new Map([[NS, ECORE]]), searched: ['bundle'] } } }]
      })
      const result = await resolver.resolve([SUB])
      expect(result.resolved).toEqual([SUB])
      expect(result.missing).toEqual([])
      EPackageRegistry.INSTANCE.delete?.(SUB)
    })
  })
})
