/**
 * The metamodels a loaded document stands on, entered in the model browser.
 *
 * Wherever they came from - the workspace, a contributed source, the
 * registry - the editor asks the model browser's list.
 */

/**
 * Registers the metamodels a loaded document uses as models, too.
 *
 * The loader only needs them in the package registry, and that is where its
 * URI converter puts them. The model browser keeps its own list, and the
 * editor asks *that* one which classes fit a reference — so a metamodel that
 * arrived only through the converter leaves the "Add child" menu empty for
 * every abstract type (#155).
 *
 * Registered is the **package instance the objects already stand on**, never a
 * freshly parsed copy: two instances of the same nsURI look alike but compare
 * false, and every "is this class a subtype of that reference's type?" is an
 * identity check.
 *
 * Returns the nsURIs newly registered.
 */
export function registerUsedModels(
  resource: unknown,
  deps: {
    modelBrowserComposables?: {
      registerLoadedPackage?: (ePackage: unknown, sourceFile: string) => unknown
      useSharedModelRegistry?: () => { allPackages: { value: Array<{ nsURI: string }> } }
    }
  },
): string[] {
  const register = deps.modelBrowserComposables?.registerLoadedPackage
  const registry = deps.modelBrowserComposables?.useSharedModelRegistry?.()
  if (!register || !registry) return []

  const known = new Set(registry.allPackages.value.map((p) => p.nsURI))
  const registered: string[] = []
  for (const ePackage of packagesOf(resource)) {
    const nsURI = ePackage.getNsURI?.()
    if (!nsURI || known.has(nsURI)) continue
    try {
      // The source is the nsURI: it did not come from a file, and the model
      // browser shows it under that name.
      register(ePackage, nsURI)
      known.add(nsURI)
      registered.push(nsURI)
    } catch (e) {
      console.warn('[UsedModels] Metamodell nicht als Modell registrierbar:', nsURI, e)
    }
  }
  return registered
}

/** Every package the objects of a resource stand on — the instances themselves. */
function packagesOf(resource: unknown): Array<{ getNsURI?: () => string | null }> {
  const contents = (resource as { getContents?: () => Iterable<unknown> })?.getContents?.()
  if (!contents) return []
  const found = new Map<string, { getNsURI?: () => string | null }>()
  const visit = (obj: any) => {
    const ePackage = obj?.eClass?.()?.getEPackage?.()
    const nsURI = ePackage?.getNsURI?.()
    if (nsURI && !found.has(nsURI)) found.set(nsURI, ePackage)
    for (const child of obj?.eContents?.() ?? []) visit(child)
  }
  for (const root of contents) visit(root)
  return [...found.values()]
}
