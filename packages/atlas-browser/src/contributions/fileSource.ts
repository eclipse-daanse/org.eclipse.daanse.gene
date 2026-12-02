/**
 * A Model Atlas scope as an explorer source (`gene.filesystem.providers`,
 * type 'model-atlas'): registries and stages as folders, schemas as `.ecore`,
 * objects as `.xmi`. Read and written through the client - it knows the
 * paths, the authentication and the second attempt after a 401.
 *
 * Moved here from the explorer, which knew the Atlas by name before.
 */
import type { FileSourceEntry, FileSourceProvider } from 'gene-contracts'
import { ModelAtlasClient, parseMetadataListXmi, parseScopeXmi } from 'storage-model-atlas'

export const ATLAS_SOURCE_TYPE = 'model-atlas'

/**
 * Scan a Model Atlas scope and build the file tree, using EMFTs for the XMI
 */
async function scanAtlasScope(data: any, sourceId: string): Promise<FileSourceEntry[]> {
  const { baseUrl, scopeName, token, auth } = data

  const client = new ModelAtlasClient({ baseUrl, token, auth })

  // Get scope using XMI and parse with EMFTs
  const scopeXmi = await client.getScope(scopeName)
  if (!scopeXmi) throw new Error(`Scope '${scopeName}' not found`)

  const scope = parseScopeXmi(scopeXmi)
  if (!scope) throw new Error(`Failed to parse scope '${scopeName}'`)

  // Get registries and stages from the parsed Scope EObject
  const registries = scope.registries || []

  // Ob eine Registry Schemas oder Objekte fuehrt, sagt der Server ueber
  // Registry.type ('SCHEMA'). Frueher wurde das am Namen geraten
  // (registryName === 'schema'), was nur bei Servern zutraf, die ihre
  // Schema-Registry genau so nennen — bei 'atlas-schema-registry' landeten
  // Ecore-Schemas als .xmi im Baum und die Modell-Aktionen fehlten.
  const istSchemaRegistry = (r: any): boolean => r?.type === 'SCHEMA'

  const registryNames: string[] = registries.map((r: any) => r.name)
  // Nur wenn der Scope keine Schema-Registry ausweist, den Kurzweg
  // '/schema' als eigenen Ordner anbieten — sonst waere er leer.
  if (!registries.some(istSchemaRegistry) && !registryNames.includes('schema')) {
    registryNames.unshift('schema')
  }

  const entries: FileSourceEntry[] = []

  for (const registryName of registryNames) {
    const registryEntry: FileSourceEntry = {
      name: registryName,
      path: registryName,
      isDirectory: true,
      sourceId,
      children: []
    }

    // Get stages from registry definition or use defaults
    const registry = registries.find((r: any) => r.name === registryName)
    const stages: string[] = registry?.stages?.map((s: any) => s.name) || ['draft', 'review', 'approved', 'release']
    // Zwei verschiedene Fragen, die frueher ein Flag beantworten musste:
    //   isSchema        -> ist der Inhalt ein Metamodell? (Endung, Aktionen)
    //   nutztKurzweg    -> ueber '/schema/...' abrufen oder ueber
    //                      '/registries/<name>/...'?
    // Der Kurzweg gilt nur fuer die synthetische 'schema'-Registry; eine
    // echte Registry wird immer ueber ihren Namen angesprochen, auch wenn
    // sie Schemas fuehrt.
    const isSchema = registry ? istSchemaRegistry(registry) : registryName === 'schema'
    const nutztKurzweg = !registry && registryName === 'schema'

    for (const stageName of stages) {
      const stageEntry: FileSourceEntry = {
        name: stageName,
        path: `${registryName}/${stageName}`,
        isDirectory: true,
        sourceId,
        children: []
      }

      try {
        let metadataXmi: string
        if (nutztKurzweg) {
          metadataXmi = await client.listSchemas(scopeName, stageName)
        } else {
          metadataXmi = await client.listObjects(scopeName, registryName, stageName)
        }

        // Parse metadata list XMI with EMFTs
        const metadataList = parseMetadataListXmi(metadataXmi)

        for (const meta of metadataList) {
          const fileName = meta.objectName
            ? `${meta.objectName}${isSchema ? '.ecore' : '.xmi'}`
            : `${meta.objectId}${isSchema ? '.ecore' : '.xmi'}`
          const ext = isSchema ? '.ecore' : '.xmi'

          stageEntry.children!.push({
            name: fileName,
            path: `${registryName}/${stageName}/${fileName}`,
            isDirectory: false,
            sourceId,
            extension: ext,
            isWorkspace: false, // schemas and objects, never a workspace file
            handle: {
              atlasBaseUrl: baseUrl, scopeName, token, auth,
              registryName, stage: stageName,
              objectId: meta.objectId, isSchema, nutztKurzweg,
              metadata: meta
            }
          })
        }
      } catch {
        // Stage not available - skip
      }

      registryEntry.children!.push(stageEntry)
    }

    entries.push(registryEntry)
  }

  return entries
}

function clientFor(entry: FileSourceEntry): ModelAtlasClient {
  const h = entry.handle
  if (!h?.atlasBaseUrl) throw new Error('No Atlas handle for file')
  return new ModelAtlasClient({ baseUrl: h.atlasBaseUrl, token: h.token, auth: h.auth })
}

export const atlasFileSourceProvider: FileSourceProvider = {
  type: ATLAS_SOURCE_TYPE,
  icon: 'pi pi-globe',
  scan: scanAtlasScope,
  async read(entry) {
    const h = entry.handle
    const client = clientFor(entry)
    // The '/schema' shortcut is for the synthetic registry only; a real
    // schema registry is addressed by its name (otherwise 400).
    const content = h.nutztKurzweg
      ? await client.getSchemaContent(h.scopeName, h.stage, h.objectId)
      : await client.getObjectContent(h.scopeName, h.registryName, h.stage, h.objectId)
    if (content === null) throw new Error(`Atlas read failed: ${entry.path}`)
    return content
  },
  async write(entry, content) {
    const h = entry.handle
    const client = clientFor(entry)
    if (h.nutztKurzweg) {
      await client.updateSchemaContent(h.scopeName, h.stage, h.objectId, content)
    } else {
      await client.updateObjectContent(h.scopeName, h.registryName, h.stage, h.objectId, content, {
        version: '1.0.0'
      })
    }
  },
}
