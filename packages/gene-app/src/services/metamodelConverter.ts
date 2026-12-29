/**
 * Installs the route for missing metamodels before a document is loaded.
 *
 * Since @emfts/core 0.3 the loader fetches unknown nsURIs itself (emf.ts#88)
 * through the resource set's package URI converter. Which converter that is,
 * the contributed metamodel sources say (`gene.metamodel.sources`): the first
 * that has one for this document is installed. Without any source - the Atlas
 * plugin not loaded - nothing is installed and the loader reports the missing
 * nsURIs itself.
 */
import type { MetamodelSource } from 'gene-contracts'

export interface MetamodelConverterSetup {
  /** Where the loader will look - for messages */
  searched: string[]
  /** Why nothing was installed, if nothing was */
  note?: string
}

export async function prepareMetamodelConverter(
  entry: unknown,
  sources: readonly MetamodelSource[],
  install: ((converter: never) => void) | undefined,
): Promise<MetamodelConverterSetup> {
  if (!install) return { searched: [], note: 'Instanzbaum bietet keinen URIConverter-Haken' }
  for (const source of sources) {
    if (!source.converterFor) continue
    const found = await source.converterFor(entry)
    if (!found) continue
    install(found.converter as never)
    return { searched: found.searched }
  }
  return { searched: [], note: 'keine Fundstelle fuer fehlende Metamodelle' }
}
