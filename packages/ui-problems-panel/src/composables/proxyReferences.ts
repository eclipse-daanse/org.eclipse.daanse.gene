/**
 * Where an unresolved reference (a proxy) points, and whether that is worth a
 * problem.
 *
 * A reference into another XMI (`other.xmi#/0`) used to count as internal
 * always - a reference to a file that does not exist was never reported. Now
 * it is internal only when it points into the owner's own resource or into a
 * resource of the resource set; otherwise the file was not found.
 */

export type ProxyKind =
  /** Into the own resource or one that is loaded - it resolves */
  | 'internal'
  /** Into a model file that is not loaded - not found */
  | 'missing-file'
  /** Anything else, e.g. a metamodel element (`…#//Class`) */
  | 'other'

/** The file part of a URI - before '#' - or '' for a fragment only */
export function fileOf(uri: string): string {
  const hash = uri.indexOf('#')
  return hash < 0 ? uri : uri.slice(0, hash)
}

function hasScheme(path: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(path)
}

/** A path relative to the owner's file, resolved against its folder; '.' and '..' folded */
export function resolveAgainst(path: string, ownerFile: string | null | undefined): string {
  if (!ownerFile || hasScheme(path) || path.startsWith('/')) return normalize(path)
  const folder = ownerFile.includes('/') ? ownerFile.slice(0, ownerFile.lastIndexOf('/') + 1) : ''
  return normalize(folder + path)
}

function normalize(path: string): string {
  const out: string[] = []
  for (const part of path.split('/')) {
    if (part === '.') continue
    if (part === '..' && out.length > 0 && out[out.length - 1] !== '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

const MODEL_FILE = /\.(xmi|xml)$/i

/**
 * What kind of unresolved reference this is.
 *
 * @param proxyURI   the proxy's URI, e.g. 'other.xmi#/0'
 * @param ownerFile  the URI of the resource holding the reference
 * @param loaded     the URIs of the resources in the resource set
 */
export function classifyProxy(proxyURI: string, ownerFile: string | null | undefined, loaded: readonly string[]): ProxyKind {
  const file = fileOf(proxyURI)
  if (!file) return 'internal'
  const target = resolveAgainst(file, ownerFile)
  if (ownerFile && target === normalize(ownerFile)) return 'internal'
  if (loaded.some((uri) => normalize(uri) === target)) return 'internal'
  if (MODEL_FILE.test(file)) return 'missing-file'
  return 'other'
}
