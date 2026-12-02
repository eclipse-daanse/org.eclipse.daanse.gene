/**
 * The C-OCL constraints of an object's class, and the way from a row to them.
 *
 * The constraint files of a workspace are loaded by the problems service
 * (`.c-ocl` beside the `.wsp`); their validation results already show as the
 * OCL dot of a row. Here a row's actions menu gets the way to the
 * constraints themselves: "Constraints für Table" opens the file holding
 * them in the constraint editor, at the first one; "Constraint für Table
 * anlegen" opens the file and starts a new one for the class.
 *
 * A constraint names its context class as `nsURI#//Name`, `pkg.Name`,
 * `pkg::Name` or just `Name`; a constraint on a supertype (ModelElement)
 * applies to the class too.
 */
import { toRaw } from 'tsm:vue'
import type { CwmAction } from './actions'

type Services = (id: string) => any

export interface ConstraintHit {
  file: string
  name: string
  contextClass: string
  severity: string
  role: string
}

/** The class and its supertypes, nearest first */
function classChain(eClass: any): any[] {
  return [eClass, ...Array.from<any>(eClass?.getEAllSuperTypes?.() ?? [])].filter(Boolean)
}

/** The names a constraint may give a class by */
function namesOf(eClass: any): string[] {
  const name = String(eClass.getName?.() ?? '')
  const pkg = eClass.getEPackage?.()
  const nsURI = String(pkg?.getNsURI?.() ?? '')
  const pkgName = String(pkg?.getName?.() ?? '')
  return [`${nsURI}#//${name}`, `${pkgName}.${name}`, `${pkgName}::${name}`, name]
}

/** Whether a context class names the class: by nsURI where it gives one, else by name */
function names(contextClass: string, eClass: any): boolean {
  const name = String(eClass.getName?.() ?? '')
  const hash = contextClass.indexOf('#//')
  if (hash >= 0) {
    return contextClass.slice(hash + 3) === name &&
      contextClass.slice(0, hash) === String(eClass.getEPackage?.()?.getNsURI?.() ?? '')
  }
  const tail = contextClass.split(/::|\./).pop()
  return tail === name
}

function loadedSets(services: Services): any[] {
  try {
    return services('ui.problems-panel.service')?.getLoadedConstraintSets?.() ?? []
  } catch {
    return []
  }
}

/** The loaded constraint files, by path */
export function constraintFiles(services: Services): string[] {
  return loadedSets(services).map(s => String(s.sourceFile ?? '')).filter(Boolean)
}

/** The constraints that apply to the object's class: on it or a supertype, in any loaded file */
export function constraintsFor(services: Services, object: any): ConstraintHit[] {
  const chain = classChain(toRaw(object)?.eClass?.())
  if (!chain.length) return []
  const hits: ConstraintHit[] = []
  for (const set of loadedSets(services)) {
    for (const c of set.constraints ?? []) {
      if (!c?.contextClass || !chain.some(k => names(c.contextClass, k))) continue
      hits.push({ file: String(set.sourceFile ?? ''), name: c.name, contextClass: c.contextClass, severity: c.severity, role: c.role })
    }
  }
  return hits
}

/** Where a new constraint for the class goes: a file already holding constraints of its model, else the first */
function fileForNew(services: Services, eClass: any): string | null {
  const nsURI = String(eClass?.getEPackage?.()?.getNsURI?.() ?? '')
  const sets = loadedSets(services).filter(s => s.sourceFile)
  const own = sets.find(s => (s.targetModelNsURIs ?? []).includes(nsURI) ||
    (s.constraints ?? []).some((c: any) => String(c.contextClass ?? '').startsWith(`${nsURI}#//`)))
  return String((own ?? sets[0])?.sourceFile ?? '') || null
}

/** The explorer entry of a file, by path */
function fileEntry(services: Services, path: string): any | null {
  const sources: Map<string, any[]> | undefined = services('gene.filesystem')?.filesBySource
  const walk = (list: any[] | undefined): any | null => {
    for (const e of list ?? []) {
      if (!e.isDirectory && e.path === path) return e
      const found = e.isDirectory ? walk(e.children) : null
      if (found) return found
    }
    return null
  }
  for (const tree of sources?.values?.() ?? []) {
    const found = walk(tree)
    if (found) return found
  }
  return null
}

/**
 * Opens a constraint file in the constraint editor, at the class: its first
 * constraint, or a new one. A tab already open comes to the front and keeps
 * its unsaved changes.
 */
export async function openConstraintFile(services: Services, path: string, eClass: any, create: boolean): Promise<boolean> {
  const chain = classChain(eClass)
  services('ui.cocl-editor.composables')?.requestFocus?.(path, {
    contextClass: namesOf(eClass)[0],
    matches: chain.flatMap(namesOf),
    create
  })
  const tabId = `cocl:${path}`
  if (services('ui.cocl-editor.composables')?.openTabIds?.()?.includes(tabId)) {
    services('ui.layout.state')?.useLayoutState?.()?.selectEditor?.(tabId)
    return true
  }
  const art = services('gene.editor.context')?.alleEditorArten?.()?.find((a: any) => a.id === 'cocl')
  const entry = fileEntry(services, path)
  const fs = services('gene.filesystem')
  if (!art?.open || !entry || !fs?.readTextFile) return false
  const content = await fs.readTextFile(entry)
  if (content == null) return false
  await art.open(entry, content)
  return true
}

/** The actions of a row for its class's constraints */
export function constraintActions(services: Services): CwmAction[] {
  const editorThere = () => !!services('ui.cocl-editor.composables')?.requestFocus
  const className = (o: any) => String(toRaw(o)?.eClass?.()?.getName?.() ?? '')
  return [
    {
      id: 'cwm.ocl.constraints',
      label: o => {
        const hits = constraintsFor(services, o)
        const files = new Set(hits.map(h => h.file))
        return `Constraints für ${className(o)} (${hits.length}${files.size > 1 ? ` in ${files.size} Dateien` : ''})`
      },
      appliesTo: o => editorThere() && constraintsFor(services, o).length > 0,
      run: o => {
        const hit = constraintsFor(services, o)[0]
        if (hit) void openConstraintFile(services, hit.file, toRaw(o).eClass(), false)
      }
    },
    {
      id: 'cwm.ocl.newConstraint',
      label: o => {
        const file = fileForNew(services, toRaw(o)?.eClass?.())
        return file
          ? `Constraint für ${className(o)} anlegen (${file.split('/').pop()})`
          : `Constraint für ${className(o)} anlegen (keine .c-ocl im Workspace)`
      },
      appliesTo: o => editorThere() && !!toRaw(o)?.eClass,
      enabled: o => !!fileForNew(services, toRaw(o)?.eClass?.()),
      run: o => {
        const eClass = toRaw(o).eClass()
        const file = fileForNew(services, eClass)
        if (file) void openConstraintFile(services, file, eClass, true)
      }
    }
  ]
}
