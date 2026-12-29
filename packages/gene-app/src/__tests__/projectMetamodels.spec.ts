/**
 * Which metamodels belong to the open project: in a CWM project the CWM ones
 * (the catalogs), in an EMF project those its workspace names - never
 * everything the registry holds.
 */
import { describe, it, expect } from 'vitest'
import type { MetamodelSource } from 'gene-contracts'
import { createProjectMetamodels, locationVariants, type ProjectMetamodelsDeps } from '../services/projectMetamodels'

const bundled: MetamodelSource = {
  id: 'cwm',
  label: 'CWM',
  fetch: async () => ({ found: new Map(), searched: [] }),
  catalog: async () => ({ label: 'CWM', models: [{ name: 'core', nsURI: 'core' }, { name: 'rolap', nsURI: 'rolap', subNsURIs: ['rolap/catalog'] }] }),
} as unknown as MetamodelSource

const pkg = (ns: string, subs: any[] = []) => ({ getNsURI: () => ns, getESubpackages: () => subs })

function make(over: Partial<ProjectMetamodelsDeps> = {}) {
  const resolved: string[][] = []
  const deps: ProjectMetamodelsDeps = {
    workspaceKind: () => 'cwm',
    sources: () => [bundled],
    modelLocations: () => [],
    workspacePath: () => 'abc/test.cws',
    registryPackages: () => [],
    resolve: async (ns) => { resolved.push(ns) },
    ...over,
  }
  return { project: createProjectMetamodels(deps), resolved }
}

describe('project metamodels', () => {
  it('a CWM project: the catalogs\' metamodels with their subpackages, loaded on request', async () => {
    const { project, resolved } = make()
    await project.ensureLoaded()
    expect([...project.nsURIs()!]).toEqual(['core', 'rolap', 'rolap/catalog'])
    expect(resolved).toEqual([['core', 'rolap', 'rolap/catalog']])
  })

  it('an EMF project: the packages loaded from the files its workspace names', () => {
    const { project, resolved } = make({
      workspaceKind: () => 'emf',
      modelLocations: () => ['model/shop.ecore'],
      registryPackages: () => [
        { nsURI: 'shop', sourceFile: 'abc/model/shop.ecore', ePackage: pkg('shop', [pkg('shop/orders')]) },
        { nsURI: 'https://eclipse.org/fennec/ts/generic/ui', sourceFile: '<built-in>', ePackage: pkg('ui') },
      ],
    })
    expect([...project.nsURIs()!]).toEqual(['shop', 'shop/orders'])
    void project.ensureLoaded()
    expect(resolved).toEqual([])
  })

  it('no project open, or one naming nothing: no answer, nothing narrows', () => {
    expect(make({ workspaceKind: () => null }).project.nsURIs()).toBeNull()
    expect(make({ workspaceKind: () => 'emf' }).project.nsURIs()).toBeNull()
  })

  it('a location is found beside the workspace file or as stored', () => {
    expect(locationVariants('model/a.ecore', 'abc/test.wsp')).toEqual(['abc/model/a.ecore', 'model/a.ecore'])
    expect(locationVariants('/x/a.ecore', 'abc/test.wsp')).toEqual(['/x/a.ecore', 'x/a.ecore'])
  })
})
