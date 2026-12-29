/**
 * The CWM metamodels the UI brings along: in a CWM workspace whatever a file
 * needs comes from the bundle, together with what that needs in turn.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { closure, createBundledMetamodelSource, type BundledIndex } from '../contributions/bundledMetamodels'
import { CORE_NS } from '../modeling/coreTools'

const INDEX: BundledIndex = {
  models: [
    { name: 'core', nsURI: 'core', file: 'core.ecore', dependsOn: [] },
    { name: 'types', nsURI: 'types', file: 'types.ecore', dependsOn: ['core'] },
    { name: 'relational', nsURI: 'relational', file: 'relational.ecore', dependsOn: ['core', 'types'] },
    { name: 'olap', nsURI: 'olap', file: 'olap.ecore', dependsOn: ['core'] },
  ],
}

function source(active: boolean) {
  const read: string[] = []
  const files: Record<string, string> = { 'index.json': JSON.stringify(INDEX) }
  for (const m of INDEX.models) files[m.file] = `<${m.name}/>`
  const s = createBundledMetamodelSource({
    fetchText: async (file) => { read.push(file); return files[file]! },
    active: () => active,
  })
  return { s, read }
}

describe('bundled CWM metamodels', () => {
  it('what a metamodel needs comes along, each after what it needs; unknown ones are left out', () => {
    expect(closure(INDEX, ['relational', 'unknown']).map((m) => m.nsURI)).toEqual(['core', 'types', 'relational'])
    expect(closure(INDEX, ['olap']).map((m) => m.nsURI)).toEqual(['core', 'olap'])
  })

  it('a subpackage nsURI brings the metamodel that holds it', () => {
    const index: BundledIndex = {
      models: [
        { name: 'core', nsURI: 'core', file: 'core.ecore', dependsOn: [] },
        { name: 'rolap', nsURI: 'rolap', subNsURIs: ['rolap/catalog', 'rolap/database'], file: 'rolap.ecore', dependsOn: ['core'] },
      ],
    }
    expect(closure(index, ['rolap/catalog']).map((m) => m.nsURI)).toEqual(['core', 'rolap'])
  })

  it('in a CWM workspace the source delivers them in that order', async () => {
    const { s } = source(true)
    const result = await s.fetch(['relational'], null)
    expect([...result.found.keys()]).toEqual(['core', 'types', 'relational'])
    expect(result.found.get('core')).toBe('<core/>')
    expect(result.searched).toEqual(['Mitgelieferte CWM-Metamodelle'])
  })

  it('names the bundle and, once read, the commit it was taken from', async () => {
    const files: Record<string, string> = {
      'index.json': JSON.stringify({ ...INDEX, sources: [{ repository: 'cwm', commit: 'f56936410395fd89' }] }),
      'core.ecore': '<core/>',
    }
    const s = createBundledMetamodelSource({ fetchText: async (file) => files[file]!, active: () => true })
    expect(s.describeLocation!('cwm:core')).toBe('mitgeliefert')
    await s.texts(['core'])
    expect(s.describeLocation!('cwm:core')).toBe('mitgeliefert · cwm f569364')
    expect(s.describeLocation!('models/a.ecore')).toBeUndefined()
  })

  it('the catalog: everything in the bundle, with the commit - only in a CWM workspace', async () => {
    const files: Record<string, string> = {
      'index.json': JSON.stringify({ ...INDEX, sources: [{ repository: 'cwm', commit: 'f56936410395fd89' }] }),
    }
    const make = (active: boolean) => createBundledMetamodelSource({ fetchText: async (file) => files[file]!, active: () => active })
    const catalog = await make(true).catalog!()
    expect(catalog?.label).toBe('Mitgelieferte CWM-Metamodelle')
    expect(catalog?.version).toBe('cwm f569364')
    expect(catalog?.models.map((m) => m.nsURI)).toEqual(['core', 'types', 'relational', 'olap'])
    expect(await make(false).catalog!()).toBeNull()
    files['olap.ecore'] = '<olap/>'
    expect(await catalog!.read!('olap')).toBe('<olap/>')
    await expect(catalog!.read!('unknown')).rejects.toThrow('Nicht im Bundle')
  })

  it('outside a CWM workspace it delivers nothing and reads nothing', async () => {
    const { s, read } = source(false)
    const result = await s.fetch(['relational'], null)
    expect(result.found.size).toBe(0)
    expect(read).toEqual([])
  })

  it('the bundle in public/cwm-models has the CWM core first, and every one after what it needs', () => {
    const index = JSON.parse(readFileSync(join(__dirname, '../../../../public/cwm-models/index.json'), 'utf8')) as BundledIndex
    expect(index.models[0]!.nsURI).toBe(CORE_NS)
    // the ROLAP mapping comes along, with its subpackages
    const rolap = index.models.find((m) => m.nsURI === 'https://www.daanse.org/spec/org.eclipse.daanse.rolap.mapping')
    expect(rolap?.subNsURIs).toContain('https://www.daanse.org/spec/org.eclipse.daanse.rolap.mapping/catalog')
    const seen = new Set<string>()
    for (const m of index.models) {
      for (const dep of m.dependsOn) {
        // cycles aside, what a metamodel needs comes before it
        if (!index.models.find((x) => x.nsURI === dep)!.dependsOn.includes(m.nsURI)) expect(seen.has(dep)).toBe(true)
      }
      seen.add(m.nsURI)
    }
  })
})
