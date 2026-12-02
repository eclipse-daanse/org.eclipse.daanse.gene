/**
 * The modeling editor's tools for CWM Core: what the palette offers and how
 * each tool writes into the model. Node tools create an element where the
 * ground was clicked; connect tools draw a relationship from one element to
 * another. Everything goes through `createIn`, so new objects get their
 * xmi:id and defaults like everywhere else.
 */
import { EPackageRegistry } from '@emfts/core'
import { toRaw } from 'tsm:vue'
import { createIn, setByName } from '../composables/creation'
import { attr, className, many } from '../composables/documentation'

export const CORE_NS = 'http://www.omg.org/spec/CWM/1.1/objectmodel/core'
export const RELATIONSHIPS_NS = 'http://www.omg.org/spec/CWM/1.1/objectmodel/relationships'

export interface Tool {
  id: string
  label: string
  /** Glyph in the palette */
  icon: string
  /** 'select' | 'node' | 'member' | 'connect' */
  kind: 'select' | 'node' | 'member' | 'connect'
  /** The class the tool creates (node, member, connect) */
  className?: string
  nsURI?: string
  /** Node tool: the containment it goes into; member tool: the feature of the clicked element */
  feature?: string
  /** Member tool: the classes the clicked element may have */
  ownerClasses?: string[]
  hint: string
}

export const TOOLS: Tool[] = [
  { id: 'select', label: 'Auswählen', icon: '↖', kind: 'select', hint: 'Klick wählt, Ziehen verschiebt, Doppelklick benennt um oder öffnet ein Paket' },
  { id: 'package', label: 'Paket', icon: '▣', kind: 'node', className: 'Package', nsURI: CORE_NS, feature: 'ownedElement', hint: 'Klick auf die Fläche oder in ein Paket legt ein Paket an' },
  { id: 'class', label: 'Klasse', icon: '◼', kind: 'node', className: 'Class', nsURI: CORE_NS, feature: 'ownedElement', hint: 'Klick auf die Fläche oder in ein Paket legt eine Klasse an' },
  { id: 'datatype', label: 'Datentyp', icon: '◈', kind: 'node', className: 'DataType', nsURI: CORE_NS, feature: 'ownedElement', hint: 'Klick legt einen Datentyp an' },
  { id: 'attribute', label: 'Attribut', icon: '−', kind: 'member', className: 'Attribute', nsURI: CORE_NS, feature: 'feature', ownerClasses: ['Class', 'DataType'], hint: 'Klick auf eine Klasse oder einen Datentyp legt ein Attribut an' },
  { id: 'constraint', label: 'Constraint', icon: '{}', kind: 'member', className: 'Constraint', nsURI: CORE_NS, feature: 'ownedElement', ownerClasses: ['Class', 'DataType', 'Package', 'Attribute'], hint: 'Klick auf ein Element legt ein Constraint an, das es einschränkt' },
  { id: 'generalization', label: 'Vererbung', icon: '▷', kind: 'connect', className: 'Generalization', nsURI: RELATIONSHIPS_NS, hint: 'Von der Unterklasse zur Oberklasse ziehen' },
  { id: 'association', label: 'Assoziation', icon: '—', kind: 'connect', className: 'Association', nsURI: RELATIONSHIPS_NS, hint: 'Von einer Klasse zur anderen ziehen; beide Enden entstehen' },
  { id: 'dependency', label: 'Abhängigkeit', icon: '⇢', kind: 'connect', className: 'Dependency', nsURI: CORE_NS, hint: 'Vom Nutzer (client) zum Genutzten (supplier) ziehen' }
]

/** The EClass of a CWM class by nsURI and name, from the model's registry or the global one */
export function eClassOf(anyObject: any, nsURI: string, name: string): any | null {
  const o = toRaw(anyObject)
  const registries = [o?.eResource?.()?.getResourceSet?.()?.getPackageRegistry?.(), EPackageRegistry.INSTANCE]
  for (const r of registries) {
    const pkg = r?.getEPackage?.(nsURI)
    const c = pkg?.getEClassifier?.(name)
    if (c) return c
  }
  return null
}

function nsUri(o: any): string {
  return String(toRaw(o)?.eClass?.()?.getEPackage?.()?.getNsURI?.() ?? '')
}

/** A Package, Model or Subsystem of CWM core */
export function isPackage(o: any): boolean {
  const c = toRaw(o)?.eClass?.()
  return !!c && nsUri(o) === CORE_NS && (c.getName() === 'Package' || many(c.getEAllSuperTypes?.()).some((s: any) => s.getName?.() === 'Package'))
}

/** A plain core Package - what the class diagram draws as a frame (a Model or Subsystem is only a container) */
export function isDrawablePackage(o: any): boolean {
  return nsUri(o) === CORE_NS && className(o) === 'Package'
}

/** The nearest drawable Package holding o - o itself when it is one */
export function packageOf(o: any): any | null {
  for (let p = toRaw(o); p; p = toRaw(p.eContainer?.() ?? null)) if (isDrawablePackage(p)) return p
  return null
}

/** The nearest namespace that can hold o's kind of element - a package, model or subsystem */
export function namespaceOf(o: any): any | null {
  for (let p = toRaw(o); p; p = toRaw(p.eContainer?.() ?? null)) if (isPackage(p)) return p
  return null
}

/** The top-most drawable packages under a root - a resource or an element: packages whose container is not one */
export function topPackages(root: any): any[] {
  const out: any[] = []
  const walk = (o: any) => {
    if (isDrawablePackage(o)) { out.push(toRaw(o)); return }
    for (const c of many(toRaw(o).eContents?.())) walk(c)
  }
  const r = toRaw(root)
  for (const c of r?.getContents ? many(r.getContents()) : r ? [r] : []) walk(c)
  return out
}

/** The innermost namespace both elements lie in, else the first one's */
export function commonNamespace(a: any, b: any): any | null {
  const chain = new Set<any>()
  for (let p = toRaw(a); p; p = toRaw(p.eContainer?.() ?? null)) if (isPackage(p)) chain.add(p)
  for (let p = toRaw(b); p; p = toRaw(p.eContainer?.() ?? null)) if (chain.has(p)) return p
  return namespaceOf(a)
}

function freeName(base: string, siblings: any[]): string {
  const taken = new Set(siblings.map(s => String(attr(s, 'name') ?? '')))
  if (!taken.has(base)) return base
  for (let i = 2; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`
}

const NEW_NAMES: Record<string, string> = {
  Package: 'NeuesPaket', Class: 'NeueKlasse', DataType: 'NeuerDatentyp', Attribute: 'attribut', Constraint: 'constraint'
}

/**
 * Creates the tool's element in the container's feature, named uniquely
 * among its siblings - `baseName` names it, else the tool's class does.
 * Every CWM model element needs a name.
 */
export function createElement(tool: Tool, container: any, feature = tool.feature ?? 'ownedElement', baseName?: string): any | null {
  const c = toRaw(container)
  const eClass = eClassOf(c, tool.nsURI!, tool.className!)
  if (!eClass) return null
  const created = createIn(c, feature, eClass)
  if (!created) return null
  const base = baseName ?? NEW_NAMES[tool.className!] ?? tool.className!.toLowerCase()
  setByName(created, 'name', freeName(base, many(c.eGet(c.eClass().getEStructuralFeature(feature))).filter((x: any) => x !== created)))
  return created
}

/** "Grundschule_Schule" - a relationship named after its two ends */
function pairName(a: any, b: any): string {
  return `${attr(a, 'name') ?? className(a)}_${attr(b, 'name') ?? className(b)}`
}

/** A new attribute gets a type right away: the model's String, else its first data type - so it validates */
export function defaultAttributeType(owner: any): any | null {
  const resource = toRaw(owner)?.eResource?.()
  const all: any[] = []
  const walk = (o: any) => { all.push(o); for (const c of many(o.eContents?.())) walk(c) }
  for (const r of many(resource?.getContents?.())) walk(r)
  const types = all.filter(o => className(o) === 'DataType' || className(o) === 'Enumeration')
  return types.find(t => /^string$/i.test(String(attr(t, 'name') ?? ''))) ?? types[0] ?? null
}

/** The constraint also names what it constrains */
export function createConstraint(tool: Tool, owner: any): any | null {
  const o = toRaw(owner)
  const holder = o.eClass().getEStructuralFeature('ownedElement') ? o : namespaceOf(o)
  if (!holder) return null
  const created = createElement(tool, holder, 'ownedElement')
  if (!created) return null
  const feature = created.eClass().getEStructuralFeature('constrainedElement')
  if (feature) created.eGet(feature).add(o)
  return created
}

/** A generalization in the child's package: child → parent */
export function createGeneralization(tool: Tool, child: any, parent: any): any | null {
  const holder = commonNamespace(child, parent)
  if (!holder) return null
  const g = createElement(tool, holder, 'ownedElement', pairName(child, parent))
  if (!g) return null
  setByName(g, 'child', toRaw(child))
  setByName(g, 'parent', toRaw(parent))
  return g
}

/** An association in the common package with an end at each class, named after the classes */
export function createAssociation(tool: Tool, from: any, to: any): any | null {
  const holder = commonNamespace(from, to)
  if (!holder) return null
  const a = createElement(tool, holder, 'ownedElement', pairName(from, to))
  if (!a) return null
  const endClass = eClassOf(a, RELATIONSHIPS_NS, 'AssociationEnd')
  if (!endClass) return a
  for (const [target, other] of [[toRaw(from), toRaw(to)], [toRaw(to), toRaw(from)]] as const) {
    const end = createIn(a, 'feature', endClass)
    if (!end) continue
    setByName(end, 'type', target)
    const name = String(attr(target, 'name') ?? className(target))
    setByName(end, 'name', name.charAt(0).toLowerCase() + name.slice(1))
    void other
  }
  return a
}

/** A dependency in the client's package: client → supplier */
export function createDependency(tool: Tool, client: any, supplier: any): any | null {
  const holder = commonNamespace(client, supplier)
  if (!holder) return null
  const d = createElement(tool, holder, 'ownedElement', pairName(client, supplier))
  if (!d) return null
  const c = d.eClass().getEStructuralFeature('client')
  const s = d.eClass().getEStructuralFeature('supplier')
  if (c) d.eGet(c).add(toRaw(client))
  if (s) d.eGet(s).add(toRaw(supplier))
  return d
}

/** Whether the connect tool may join these two */
export function canConnect(tool: Tool, from: any, to: any): boolean {
  const a = className(from), b = className(to)
  const classifier = (n: string) => n === 'Class' || n === 'DataType' || n === 'Enumeration' || n === 'Interface'
  if (tool.className === 'Generalization' || tool.className === 'Association') return classifier(a) && classifier(b)
  return true
}
