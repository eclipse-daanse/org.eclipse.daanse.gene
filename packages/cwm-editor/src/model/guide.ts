/**
 * The modeling guide: for each kind of element the sensible next steps, in
 * the order one models - a curated context menu instead of the forty classes
 * a package could hold. A step creates an element with a fitting name and
 * defaults, picks a partner, opens the description editor or the diagram.
 *
 * The lists are data; the editor runs them through `runStep` with what it
 * can do (select, change, pick, open a panel).
 */
import { toRaw } from 'tsm:vue'
import { createIn, setByName } from '../composables/creation'
import { attr, className, many } from '../composables/documentation'
import { inherits } from '../composables/attributes'
import {
  CORE_NS, RELATIONSHIPS_NS, TOOLS, eClassOf, namespaceOf,
  createAssociation, createGeneralization, defaultAttributeType
} from '../modeling/coreTools'

export const BUSINESSINFO_NS = 'http://www.omg.org/spec/CWM/1.1/foundation/businessinformation'
export const DATATYPES_NS = 'http://www.omg.org/spec/CWM/1.1/foundation/datatypes'

export type StepKind =
  | 'create'        // an element in a feature of the object
  | 'describe'      // a description about the object
  | 'associate'     // pick a class, then an association to it
  | 'generalize'    // pick a class, then a generalization to it
  | 'type'          // pick a classifier as the attribute's type
  | 'datatypes'     // the standard data types as a package
  | 'open-text'     // the description editor
  | 'diagram'       // the class diagram of the object's package
  | 'rename' | 'delete' | 'more' | 'separator'

export interface GuideStep {
  id: string
  label: string
  icon?: string
  kind: StepKind
  /** create: what and where */
  nsURI?: string
  className?: string
  feature?: string
  baseName?: string
  /** create: the new element also gets a description right away? */
  withText?: boolean
}

const sep = (id: string): GuideStep => ({ id, label: '', kind: 'separator' })
const create = (id: string, label: string, nsURI: string, className: string, feature: string, baseName: string, icon = 'pi pi-plus'): GuideStep =>
  ({ id, label, icon, kind: 'create', nsURI, className, feature, baseName })

const describe: GuideStep = { id: 'describe', label: '+ Beschreibung', icon: 'pi pi-align-left', kind: 'describe' }
const constraint = (feature = 'ownedElement') => create('constraint', '+ Constraint', CORE_NS, 'Constraint', feature, 'constraint', 'pi pi-check-square')
const diagram: GuideStep = { id: 'diagram', label: 'Klassendiagramm anzeigen', icon: 'pi pi-sitemap', kind: 'diagram' }
const tail: GuideStep[] = [
  sep('s-tail'),
  { id: 'rename', label: 'Umbenennen', icon: 'pi pi-pencil', kind: 'rename' },
  { id: 'delete', label: 'Löschen', icon: 'pi pi-trash', kind: 'delete' },
  { id: 'more', label: 'Weitere …', icon: 'pi pi-ellipsis-h', kind: 'more' }
]

const PACKAGE_STEPS: GuideStep[] = [
  create('class', '+ Klasse', CORE_NS, 'Class', 'ownedElement', 'NeueKlasse'),
  create('datatype', '+ Datentyp', CORE_NS, 'DataType', 'ownedElement', 'NeuerDatentyp'),
  create('enumeration', '+ Enumeration', DATATYPES_NS, 'Enumeration', 'ownedElement', 'NeueEnumeration'),
  create('package', '+ Unterpaket', CORE_NS, 'Package', 'ownedElement', 'NeuesPaket'),
  describe,
  constraint(),
  sep('s-view'),
  diagram
]

/** The steps for an object, by its class - the most specific list that applies */
export function guideFor(object: any): GuideStep[] {
  const o = toRaw(object)
  const name = className(o)
  let steps: GuideStep[]
  if (name === 'Model' || name === 'Subsystem') {
    steps = [
      describe,
      create('package', '+ Paket', CORE_NS, 'Package', 'ownedElement', 'NeuesPaket'),
      create('party', '+ Verantwortliche Partei', BUSINESSINFO_NS, 'ResponsibleParty', 'ownedElement', 'Verantwortliche', 'pi pi-user'),
      create('model', '+ Untermodell', CORE_NS, 'Model', 'ownedElement', 'NeuesModell'),
      { id: 'datatypes', label: '+ Standard-Datentypen', icon: 'pi pi-tags', kind: 'datatypes' },
      sep('s-view'),
      diagram
    ]
  } else if (name === 'Package') {
    steps = PACKAGE_STEPS
  } else if (name === 'Class') {
    steps = [
      create('attribute', '+ Attribut', CORE_NS, 'Attribute', 'feature', 'attribut'),
      { id: 'associate', label: '+ Assoziation zu …', icon: 'pi pi-arrows-h', kind: 'associate' },
      { id: 'generalize', label: '+ Oberklasse …', icon: 'pi pi-angle-double-up', kind: 'generalize' },
      describe,
      constraint(),
      sep('s-view'),
      { ...diagram, label: 'Im Klassendiagramm zeigen' }
    ]
  } else if (name === 'DataType') {
    steps = [create('attribute', '+ Attribut', CORE_NS, 'Attribute', 'feature', 'attribut'), describe, constraint()]
  } else if (name === 'Enumeration') {
    steps = [create('literal', '+ Literal', DATATYPES_NS, 'EnumerationLiteral', 'literal', 'LITERAL'), describe]
  } else if (name === 'Attribute' || name === 'AssociationEnd') {
    steps = [{ id: 'type', label: 'Typ setzen …', icon: 'pi pi-tag', kind: 'type' }, describe]
  } else if (name === 'Description') {
    steps = [
      { id: 'open-text', label: 'Text bearbeiten', icon: 'pi pi-file-edit', kind: 'open-text' },
      create('section', '+ Unterabschnitt', BUSINESSINFO_NS, 'Description', 'ownedElement', 'Abschnitt', 'pi pi-plus'),
      { id: 'sibling', label: '+ Geschwister', icon: 'pi pi-plus', kind: 'create', nsURI: BUSINESSINFO_NS, className: 'Description', feature: '', baseName: 'Abschnitt' }
    ]
  } else if (name === 'ResponsibleParty') {
    steps = [create('contact', '+ Kontakt', BUSINESSINFO_NS, 'Contact', 'ownedElement', 'Kontakt', 'pi pi-id-card'), describe]
  } else if (name === 'Association') {
    steps = [create('end', '+ Ende', RELATIONSHIPS_NS, 'AssociationEnd', 'feature', 'ende'), describe]
  } else {
    steps = inherits(o, 'Namespace') ? [describe, constraint()] : [describe]
  }
  // A create step whose class the model cannot resolve would do nothing - it stays out
  return [...steps, ...tail].filter(s => s.kind !== 'create' || !!eClassOf(o, s.nsURI!, s.className!))
}

/** What the editor lends a step */
export interface GuideHost {
  change: (write: () => void) => void
  select: (object: any) => void
  /** Lets the user pick one of the candidates; null when cancelled */
  pick: (title: string, candidates: any[]) => Promise<any | null>
  openText: (description: any) => void
  showDiagram: (object: any) => void
  rename: (object: any) => void
  remove: (object: any) => void
  more: (object: any) => void
}

function freeName(base: string, siblings: any[]): string {
  const taken = new Set(siblings.map(s => String(attr(s, 'name') ?? '')))
  if (!taken.has(base)) return base
  for (let i = 2; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`
}

/** Creates an element of the class in `container.feature`, named uniquely there */
export function createNamed(container: any, feature: string, nsURI: string, cls: string, baseName: string): any | null {
  const c = toRaw(container)
  const eClass = eClassOf(c, nsURI, cls)
  const f = c?.eClass?.()?.getEStructuralFeature?.(feature)
  if (!eClass || !f) return null
  const created = createIn(c, feature, eClass)
  if (!created) return null
  if (created.eClass().getEStructuralFeature('name')) {
    setByName(created, 'name', freeName(baseName, many(c.eGet(f)).filter((x: any) => x !== created)))
  }
  return created
}

/** A description about the object: in the nearest namespace's ownedElement, pointing at it, markdown */
export function createDescription(about: any, baseName = 'Beschreibung'): any | null {
  const o = toRaw(about)
  const holder = o.eClass().getEStructuralFeature('ownedElement') ? o : namespaceOf(o)
  if (!holder) return null
  const d = createNamed(holder, 'ownedElement', BUSINESSINFO_NS, 'Description', baseName)
  if (!d) return null
  const me = d.eClass().getEStructuralFeature('modelElement')
  if (me && holder !== o) d.eGet(me).add(o)
  else if (me) d.eGet(me).add(o)
  describeDefaults(d)
  return d
}

/** What every new description gets: markdown, German, an empty body (required; written in the panel below) */
export function describeDefaults(d: any): void {
  setByName(d, 'type', 'markdown')
  setByName(d, 'language', 'de')
  setByName(d, 'body', '')
}

/** Standard data types a model without any gets: a package "datatypes" with String, Integer, Boolean, Decimal, Date */
export function createStandardDataTypes(model: any): any | null {
  const m = toRaw(model)
  const pkg = createNamed(m, 'ownedElement', CORE_NS, 'Package', 'datatypes')
  if (!pkg) return null
  for (const n of ['String', 'Integer', 'Boolean', 'Decimal', 'Date']) createNamed(pkg, 'ownedElement', CORE_NS, 'DataType', n)
  return pkg
}

/** All classifiers of the object's resource - the partners a class can relate to, the types an attribute can take */
export function classifiersOf(object: any): any[] {
  const resource = toRaw(object)?.eResource?.()
  const all: any[] = []
  const walk = (o: any) => { if (inherits(o, 'Classifier')) all.push(o); for (const c of many(o.eContents?.())) walk(c) }
  for (const r of many(resource?.getContents?.())) walk(r)
  return all
}

/** Runs a step for an object; the host lends what the step needs */
export async function runStep(step: GuideStep, object: any, host: GuideHost): Promise<void> {
  const o = toRaw(object)
  const chosen = (created: any) => { if (created) host.select(created) }
  switch (step.kind) {
    case 'create': {
      if (step.feature === '') {
        // A sibling: in the feature of the container the object lies in
        const parent = toRaw(o.eContainer?.() ?? null)
        const f = o.eContainingFeature?.()
        if (!parent || !f) return
        let created: any = null
        host.change(() => {
          created = createNamed(parent, f.getName(), step.nsURI!, step.className!, step.baseName!)
          if (created && className(created) === 'Description') {
            describeDefaults(created)
            const me = created.eClass().getEStructuralFeature('modelElement')
            if (me) for (const t of many(o.eGet(o.eClass().getEStructuralFeature('modelElement')))) created.eGet(me).add(t)
          }
        })
        chosen(created)
        return
      }
      let created: any = null
      host.change(() => {
        created = createNamed(o, step.feature!, step.nsURI!, step.className!, step.baseName!)
        if (created && step.className === 'Attribute') {
          const type = defaultAttributeType(o)
          if (type) setByName(created, 'type', type)
        }
        if (created && step.className === 'Description') describeDefaults(created)
        if (created && step.className === 'Constraint') {
          const ce = created.eClass().getEStructuralFeature('constrainedElement')
          if (ce) created.eGet(ce).add(o)
        }
        if (created && step.className === 'Contact') {
          // The party also points at its new contact (ResponsibleParty.contact, many)
          const cf = o.eClass().getEStructuralFeature('contact')
          if (cf?.isMany?.()) o.eGet(cf).add(created)
        }
      })
      chosen(created)
      return
    }
    case 'describe': {
      let created: any = null
      host.change(() => { created = createDescription(o) })
      chosen(created)
      if (created) host.openText(created)
      return
    }
    case 'associate': {
      const partner = await host.pick('Assoziation zu …', classifiersOf(o).filter(c => className(c) === 'Class'))
      if (!partner) return
      let created: any = null
      host.change(() => { created = createAssociation(TOOLS.find(t => t.id === 'association')!, o, partner) })
      chosen(created)
      return
    }
    case 'generalize': {
      const parent = await host.pick('Oberklasse wählen', classifiersOf(o).filter(c => c !== o && className(c) === className(o)))
      if (!parent) return
      let created: any = null
      host.change(() => { created = createGeneralization(TOOLS.find(t => t.id === 'generalization')!, o, parent) })
      chosen(created)
      return
    }
    case 'type': {
      const type = await host.pick('Typ wählen', classifiersOf(o))
      if (!type) return
      host.change(() => setByName(o, 'type', type))
      return
    }
    case 'datatypes': {
      let created: any = null
      host.change(() => { created = createStandardDataTypes(o) })
      chosen(created)
      return
    }
    case 'open-text': host.openText(o); return
    case 'diagram': host.showDiagram(o); return
    case 'rename': host.rename(o); return
    case 'delete': host.remove(o); return
    case 'more': host.more(o); return
    default: return
  }
}
