/**
 * The map of a CWM model: its aspects, and how far each has come. An aspect
 * names what it counts and the rules that find its gaps; `assess` runs them
 * over a resource and returns counts, gaps and a state per aspect. The
 * aspects stand side by side, none comes first; some belong to a group
 * (Semantik, Relational, Transformation, Governance, sensiNact, Architektur, Operation, Files) and show as parts of one card. The rules are data,
 * like the guide - adding a rule is adding a line.
 */
import { toRaw } from 'tsm:vue'
import { attr, className, many } from '../composables/documentation'
import { inherits } from '../composables/attributes'
import { displayName } from '../composables/contextView'

export type StationState = 'empty' | 'partial' | 'complete'

export interface Gap {
  /** "Tabelle schueler: keine Beschreibung" */
  message: string
  object: any
  station: string
}

export interface Count {
  label: string
  value: number
}

/** One of an aspect's conditions ("Fertig, wenn …") and how it stands */
export interface Condition {
  label: string
  /** Objects the rule looked at */
  total: number
  failing: number
  ok: boolean
}

/** A group of aspects shown as one card */
export interface StationGroup {
  id: string
  title: string
  icon: string
}

export interface StationResult {
  id: string
  title: string
  icon: string
  /** What the aspect is about, one line */
  about: string
  group: StationGroup | null
  /** Not part of a project unless chosen */
  optional: boolean
  counts: Count[]
  conditions: Condition[]
  gaps: Gap[]
  state: StationState
  /** 0..100 */
  percent: number
  /** Where a click lands: the aspect's main object, or null */
  entry: any | null
  /** The editor the aspect leads into */
  editor: string
  /** Part of this project (see `TAG_STATIONS`); others are left out of the map */
  included: boolean
}

export interface MapResult {
  stations: StationResult[]
  /** Mean of the included aspects */
  percent: number
  gaps: Gap[]
}

/** Tagged value on the model naming the aspects of the project, comma separated; absent = all that are not optional */
export const TAG_STATIONS = 'gene.map.stations'

/** The overall view: the context view of the CWM documentation editor */
export const OVERVIEW_EDITOR = 'cwm'

/** A class to look for: its name, optionally only in one package (several packages share names: Catalog, Schema, Column, Document) */
type ClassRef = string | { name: string; ns: string }

interface Station {
  id: string
  title: string
  icon: string
  /** The editor an aspect leads into (an editor art id) */
  editor: string
  about: string
  group?: StationGroup
  optional?: boolean
  /** Classes the aspect is about - their number says whether it has begun */
  subjects: ClassRef[]
  /** What it counts */
  counts: { label: string; classes: ClassRef[] }[]
  /** Rules: a condition in words, the classes it looks at, a gap message for an object or null */
  rules: { label: string; classes: ClassRef[]; check: (o: any, ix: Index) => string | null }[]
  /** The object a click on the aspect leads to */
  entry: (ix: Index) => any | null
}

/** Indexes over the whole file, built once per assessment */
interface Index {
  all: any[]
  byClass: Map<string, any[]>
  /** target -> the descriptions about it */
  described: Set<any>
  /** target -> a responsible party names it */
  owned: Set<any>
  /** classes some orm mapping maps */
  mappedClasses: Set<any>
  /** tables some orm mapping uses */
  mappedTables: Set<any>
}

function nsOf(o: any): string {
  return String(toRaw(o)?.eClass?.()?.getEPackage?.()?.getNsURI?.() ?? '')
}

function of(ix: Index, ...classes: ClassRef[]): any[] {
  return classes.flatMap(c => typeof c === 'string'
    ? ix.byClass.get(c) ?? []
    : (ix.byClass.get(c.name) ?? []).filter(o => nsOf(o).startsWith(c.ns)))
}

const RELATIONAL = 'http://www.omg.org/spec/CWM/1.1/resource/relational'
const XML = 'http://www.omg.org/spec/CWM/1.1/resource/xml'
const RECORD = 'http://www.omg.org/spec/CWM/1.1/resource/record'
const BUSINESSINFO = 'http://www.omg.org/spec/CWM/1.1/foundation/businessinformation'
const ROLAP = 'https://www.daanse.org/spec/org.eclipse.daanse.rolap.mapping'
const SENSINACT = 'https://www.daanse.org/spec/org.eclipse.daanse.cwm.model.daanse.resource.sensinact'
const TRANSFORMATION = 'http://www.omg.org/spec/CWM/1.1/analysis/transformation'

const rel = (name: string): ClassRef => ({ name, ns: RELATIONAL })
const tr = (name: string): ClassRef => ({ name, ns: TRANSFORMATION })
const TRANSFORMATIONS: ClassRef[] = [tr('Transformation'), tr('TransformationMap'), tr('TransformationTree')]

const DESCRIBABLE: ClassRef[] = ['Model', 'Package', 'Class', rel('Table'), rel('View'), rel('Schema'), 'PhysicalCube', 'VirtualCube']
const OWNABLE: ClassRef[] = [rel('Table'), rel('Schema'), 'PhysicalCube', 'VirtualCube']

const ARCHITECTURE: StationGroup = { id: 'architecture', title: 'Architektur', icon: 'pi pi-server' }
const FILES: StationGroup = { id: 'files', title: 'Files', icon: 'pi pi-folder' }
const SEMANTICS: StationGroup = { id: 'semantics', title: 'Semantik', icon: 'pi pi-book' }
const RELATIONAL_GROUP: StationGroup = { id: 'relational', title: 'Relational', icon: 'pi pi-database' }
const GOVERNANCE: StationGroup = { id: 'governance', title: 'Governance', icon: 'pi pi-shield' }
const SENSINACT_GROUP: StationGroup = { id: 'sensinact', title: 'sensiNact', icon: 'pi pi-wifi' }
const OPERATION: StationGroup = { id: 'operation', title: 'Operation', icon: 'pi pi-wrench' }
const TRANSFORMATION_GROUP: StationGroup = { id: 'transformation', title: 'Transformation', icon: 'pi pi-sync' }

/** Text of a vocabulary element's definition, empty when unset */
function defined(o: any): boolean {
  return String(attr(o, 'definition') ?? '').trim().length > 0
}

export const STATIONS: Station[] = [
  {
    id: 'handbook', editor: 'cwm-handbook', title: 'Handbuch', icon: 'pi pi-book', group: SEMANTICS,
    about: 'Beschreibungen als Handbuch: Kapitel, Abschnitte, Beschreibungen der Elemente',
    subjects: ['Description'],
    counts: [
      { label: 'Beschreibungen', classes: ['Description'] }
    ],
    rules: [
      { label: 'Das Modell hat eine Beschreibung', classes: ['Model'], check: (o, ix) => (ix.described.has(toRaw(o)) ? null : `Modell ${displayName(o)}: keine Beschreibung`) },
      { label: 'Pakete, Klassen, Schemas, Tabellen und Cubes sind beschrieben', classes: DESCRIBABLE.filter(c => c !== 'Model'), check: (o, ix) => (ix.described.has(toRaw(o)) ? null : `${className(o)} ${displayName(o)}: keine Beschreibung`) }
    ],
    entry: ix => of(ix, 'Description')[0] ?? of(ix, 'Model')[0] ?? null
  },
  {
    id: 'taxonomy', editor: 'cwm-taxonomy', title: 'Taxonomie', icon: 'pi pi-tags', group: SEMANTICS,
    about: 'Business Nomenclature: Glossare, Taxonomien, Begriffe und Konzepte',
    subjects: ['Glossary', 'Taxonomy', 'Term', 'Concept'],
    counts: [
      { label: 'Glossare', classes: ['Glossary'] },
      { label: 'Taxonomien', classes: ['Taxonomy'] },
      { label: 'Begriffe', classes: ['Term'] },
      { label: 'Konzepte', classes: ['Concept'] }
    ],
    rules: [
      { label: 'Jeder Begriff hat eine Definition', classes: ['Term'], check: o => (defined(o) ? null : `Begriff ${displayName(o)}: keine Definition`) },
      { label: 'Jedes Konzept hat eine Definition', classes: ['Concept'], check: o => (defined(o) ? null : `Konzept ${displayName(o)}: keine Definition`) }
    ],
    entry: ix => of(ix, 'Glossary', 'Taxonomy', 'BusinessDomain')[0] ?? null
  },
  {
    id: 'classes', editor: 'cwm-classes', title: 'Klassen', icon: 'pi pi-objects-column',
    about: 'Klassen, Attribute und Beziehungen',
    subjects: ['Class'],
    counts: [
      { label: 'Klassen', classes: ['Class'] },
      { label: 'Attribute', classes: ['Attribute'] },
      { label: 'Assoziationen', classes: ['Association'] }
    ],
    rules: [
      { label: 'Jede Klasse hat Attribute', classes: ['Class'], check: o => (many(attr(o, 'feature')).length ? null : `Klasse ${displayName(o)}: keine Attribute`) },
      { label: 'Jedes Attribut hat einen Typ', classes: ['Attribute'], check: o => (attr(o, 'type') ? null : `Attribut ${displayName(toRaw(o).eContainer())}.${displayName(o)}: kein Typ`) }
    ],
    entry: ix => of(ix, 'Class')[0]?.eContainer?.() ?? null
  },
  {
    id: 'data', editor: 'cwm-data', title: 'Datenbanken', icon: 'pi pi-database', group: RELATIONAL_GROUP,
    about: 'Relationale Schemas, Tabellen, Spalten und Schlüssel',
    subjects: [rel('Table'), rel('View')],
    counts: [
      { label: 'Schemas', classes: [rel('Schema')] },
      { label: 'Tabellen', classes: [rel('Table'), rel('View')] },
      { label: 'Spalten', classes: [rel('Column')] }
    ],
    rules: [
      { label: 'Jede Tabelle hat einen Primärschlüssel', classes: [rel('Table')], check: o => (many(attr(o, 'ownedElement')).some((c: any) => className(c) === 'PrimaryKey') ? null : `Tabelle ${displayName(o)}: kein Primärschlüssel`) },
      { label: 'Jede Spalte hat einen Typ', classes: [rel('Column')], check: o => (attr(o, 'type') ? null : `Spalte ${displayName(toRaw(o).eContainer())}.${displayName(o)}: kein Typ`) }
    ],
    entry: ix => of(ix, rel('Schema'))[0] ?? null
  },
  {
    id: 'orm', editor: 'cwm-orm', title: 'Mapping', icon: 'pi pi-arrows-h', group: RELATIONAL_GROUP,
    about: 'Klasse zu Tabelle, Attribut zu Spalte: das relationale Mapping (mapping.relational)',
    subjects: ['EntityMappings', 'Entity', 'MappedSuperclass', 'Embeddable'],
    counts: [
      { label: 'Mapping-Sets', classes: ['EntityMappings'] },
      { label: 'Abgebildete Typen', classes: ['Entity', 'MappedSuperclass', 'Embeddable'] }
    ],
    rules: [
      { label: 'Jede Klasse ist auf eine Tabelle abgebildet', classes: ['Class'], check: (o, ix) => (ix.mappedClasses.has(toRaw(o)) ? null : `Klasse ${displayName(o)}: nicht auf eine Tabelle abgebildet`) },
      { label: 'Jede Entity hat eine Tabelle', classes: ['Entity'], check: o => (attr(o, 'cwmTable') || many(attr(o, 'joinedTable')).length ? null : `Entity ${displayName(o)}: keine Tabelle`) }
    ],
    entry: ix => of(ix, 'EntityMappings')[0] ?? null
  },
  {
    id: 'rolap', editor: 'cwm-rolap', title: 'Daanse ROLAP-Mapping', icon: 'pi pi-chart-bar',
    about: 'Kataloge, Cubes, Dimensionen und Hierarchien des Daanse-ROLAP-Mappings',
    subjects: [{ name: 'Catalog', ns: ROLAP }, 'PhysicalCube', 'VirtualCube'],
    counts: [
      { label: 'Kataloge', classes: [{ name: 'Catalog', ns: ROLAP }] },
      { label: 'Cubes', classes: ['PhysicalCube', 'VirtualCube'] },
      { label: 'Dimensionen', classes: ['StandardDimension', 'TimeDimension'] },
      { label: 'Hierarchien', classes: ['ExplicitHierarchy', 'ParentChildHierarchy'] }
    ],
    rules: [
      { label: 'Jeder Cube hat eine Faktentabelle', classes: ['PhysicalCube'], check: o => (attr(o, 'source') ? null : `Cube ${displayName(o)}: keine Faktentabelle`) },
      { label: 'Jeder Cube hat Dimensionen', classes: ['PhysicalCube', 'VirtualCube'], check: o => (many(attr(o, 'dimensionConnectors')).length ? null : `Cube ${displayName(o)}: keine Dimensionen`) }
    ],
    entry: ix => of(ix, { name: 'Catalog', ns: ROLAP })[0] ?? of(ix, 'PhysicalCube', 'VirtualCube')[0]?.eContainer?.() ?? null
  },
  {
    id: 'parties', editor: 'cwm-parties', title: 'Verantwortliche', icon: 'pi pi-id-card',
    about: 'Responsible Parties mit ihren Visitenkarten und Kontakten',
    subjects: ['ResponsibleParty'],
    counts: [
      { label: 'Verantwortliche', classes: ['ResponsibleParty'] },
      { label: 'Kontakte', classes: ['Contact'] }
    ],
    rules: [
      { label: 'Mindestens eine Verantwortliche Partei', classes: ['Model'], check: (o, ix) => (of(ix, 'ResponsibleParty').length ? null : `Modell ${displayName(o)}: keine Verantwortlichen`) },
      { label: 'Schemas, Tabellen und Cubes haben einen Verantwortlichen', classes: OWNABLE, check: (o, ix) => (ix.owned.has(toRaw(o)) ? null : `${className(o)} ${displayName(o)}: kein Verantwortlicher`) }
    ],
    entry: ix => of(ix, 'ResponsibleParty')[0] ?? null
  },
  {
    id: 'gdpr', editor: 'cwm-governance', title: 'GDPR', icon: 'pi pi-lock', group: GOVERNANCE, optional: true,
    about: 'Verzeichnis der Verarbeitungstätigkeiten, Übermittlungen, Löschungen und Datenschutz-Folgenabschätzungen',
    subjects: ['DataProcessingRecord', 'DataProcessing', 'DataProtectionImpactAssessment'],
    counts: [
      { label: 'Verzeichnisse', classes: ['DataProcessingRecord'] },
      { label: 'Verarbeitungen', classes: ['DataProcessing'] },
      { label: 'Folgenabschätzungen', classes: ['DataProtectionImpactAssessment'] }
    ],
    rules: [],
    entry: ix => of(ix, 'DataProcessingRecord', 'DataProcessing', 'DataProtectionImpactAssessment')[0] ?? null
  },
  {
    id: 'transparency', editor: 'cwm-governance', title: 'Transparenz', icon: 'pi pi-eye', group: GOVERNANCE, optional: true,
    about: 'Bewertungen öffentlicher Daten nach dem Thüringer Transparenzgesetz',
    subjects: ['TransparencyAssessment', 'TransparencyClassRating'],
    counts: [
      { label: 'Bewertungen', classes: ['TransparencyAssessment'] },
      { label: 'Klassenbewertungen', classes: ['TransparencyClassRating'] },
      { label: 'Feldbewertungen', classes: ['TransparencyFieldRating'] }
    ],
    rules: [],
    entry: ix => of(ix, 'TransparencyAssessment', 'TransparencyClassRating')[0] ?? null
  },
  {
    id: 'criticality', editor: 'cwm-governance', title: 'Kritis', icon: 'pi pi-exclamation-triangle', group: GOVERNANCE, optional: true,
    about: 'Kritikalität von Elementen: Bewertungen, Dimensionen, Maßnahmen und Nachweise',
    subjects: ['CriticalityAssessment', 'CriticalityRating'],
    counts: [
      { label: 'Bewertungen', classes: ['CriticalityAssessment'] },
      { label: 'Einstufungen', classes: ['CriticalityRating'] }
    ],
    rules: [],
    entry: ix => of(ix, 'CriticalityAssessment', 'CriticalityRating')[0] ?? null
  },
  {
    id: 'deidentification', editor: 'cwm-governance', title: 'De-Identifikation', icon: 'pi pi-user-minus', group: GOVERNANCE, optional: true,
    about: 'Pseudonymisierung und Anonymisierung: Richtlinien, Behandlungen und Pseudonymisierungsdomänen',
    subjects: ['DeidentificationPolicy', 'PseudonymizationDomain'],
    counts: [
      { label: 'Richtlinien', classes: ['DeidentificationPolicy'] },
      { label: 'Domänen', classes: ['PseudonymizationDomain'] }
    ],
    rules: [],
    entry: ix => of(ix, 'DeidentificationPolicy', 'PseudonymizationDomain')[0] ?? null
  },
  {
    id: 'lifecycle', editor: 'cwm-governance', title: 'Lifecycle', icon: 'pi pi-history', group: GOVERNANCE, optional: true,
    about: 'Aufbewahrungspläne mit ihren Stufen bis zur Löschung',
    subjects: ['RetentionSchedule'],
    counts: [
      { label: 'Aufbewahrungspläne', classes: ['RetentionSchedule'] }
    ],
    rules: [],
    entry: ix => of(ix, 'RetentionSchedule')[0] ?? null
  },
  {
    id: 'obligations', editor: 'cwm-governance', title: 'Pflichten', icon: 'pi pi-briefcase', group: GOVERNANCE, optional: true,
    about: 'Rechtliche Pflichten: Aufbewahrung, Löschung, Sperren und ihre Rechtsquellen',
    subjects: ['LegalSource', 'RetentionObligation', 'DeletionObligation', 'RetentionHold', 'DeletionClass'],
    counts: [
      { label: 'Rechtsquellen', classes: ['LegalSource'] },
      { label: 'Pflichten', classes: ['RetentionObligation', 'DeletionObligation'] },
      { label: 'Sperren', classes: ['RetentionHold'] }
    ],
    rules: [],
    entry: ix => of(ix, 'LegalSource', 'RetentionObligation', 'DeletionObligation', 'RetentionHold', 'DeletionClass')[0] ?? null
  },
  {
    id: 'recording', editor: 'cwm-governance', title: 'Recording', icon: 'pi pi-stopwatch', group: GOVERNANCE, optional: true,
    about: 'Aufzeichnungsregeln für Werte und die Historisierung von Klassen und Spalten',
    subjects: ['AbsoluteChangeRule', 'RelativeChangeRule', 'RangeChangeRule', 'SamplingRule', 'ThrottleRule', 'ChangedValueRule', 'SwingingDoorRule', 'HistorisationRule'],
    counts: [
      { label: 'Aufzeichnungsregeln', classes: ['AbsoluteChangeRule', 'RelativeChangeRule', 'RangeChangeRule', 'SamplingRule', 'ThrottleRule', 'ChangedValueRule', 'SwingingDoorRule'] },
      { label: 'Historisierungen', classes: ['HistorisationRule'] }
    ],
    rules: [],
    entry: ix => of(ix, 'AbsoluteChangeRule', 'RelativeChangeRule', 'RangeChangeRule', 'SamplingRule', 'ThrottleRule', 'ChangedValueRule', 'SwingingDoorRule', 'HistorisationRule')[0] ?? null
  },
  {
    id: 'units', editor: 'cwm-units', title: 'Units', icon: 'pi pi-calculator', optional: true,
    about: 'Maßeinheiten nach QUDT und JSR 385: Einheitensysteme, Einheiten und Größen',
    subjects: ['SystemOfUnits', 'Quantity', 'BaseUnit', 'DerivedUnit', 'ScaledUnit', 'PrefixedUnit', 'AlternateUnit', 'LogarithmicUnit'],
    counts: [
      { label: 'Einheitensysteme', classes: ['SystemOfUnits'] },
      { label: 'Einheiten', classes: ['BaseUnit', 'DerivedUnit', 'ScaledUnit', 'PrefixedUnit', 'AlternateUnit', 'LogarithmicUnit'] },
      { label: 'Größen', classes: ['Quantity'] }
    ],
    rules: [],
    entry: ix => of(ix, 'SystemOfUnits', 'Quantity', 'BaseUnit', 'DerivedUnit', 'ScaledUnit', 'PrefixedUnit', 'AlternateUnit', 'LogarithmicUnit')[0] ?? null
  },
  {
    id: 'geo', editor: 'cwm-geo', title: 'Geodaten', icon: 'pi pi-globe', optional: true,
    about: 'Geometriespalten, Koordinatenbezugs- und Rastersysteme, räumliche Schlüsselregeln und Feature-Collections nach OGC API Features',
    subjects: ['GeometryFeature', 'ReferenceSystem', 'GridSystem', 'GridLevel', 'SpatialRelation', 'DistanceBand', 'FeatureCollection'],
    counts: [
      { label: 'Geometrien', classes: ['GeometryFeature'] },
      { label: 'Bezugssysteme', classes: ['ReferenceSystem', 'GridSystem'] },
      { label: 'Schlüsselregeln', classes: ['SpatialRelation', 'GridLevel', 'DistanceBand'] },
      { label: 'Feature-Collections', classes: ['FeatureCollection'] }
    ],
    rules: [],
    entry: ix => of(ix, 'GeometryFeature', 'FeatureCollection', 'ReferenceSystem', 'GridSystem', 'SpatialRelation', 'GridLevel', 'DistanceBand')[0] ?? null
  },
  {
    id: 'sensinactResource', editor: 'cwm-sensinact', title: 'Provider', icon: 'pi pi-microchip', group: SENSINACT_GROUP, optional: true,
    about: 'sensiNact-Provider mit ihren Services und Ressourcen als CWM-Klassen (resource.sensinact)',
    subjects: [{ name: 'Provider', ns: SENSINACT }, { name: 'Service', ns: SENSINACT }, { name: 'Resource', ns: SENSINACT }],
    counts: [
      { label: 'Provider', classes: [{ name: 'Provider', ns: SENSINACT }] },
      { label: 'Services', classes: [{ name: 'Service', ns: SENSINACT }] },
      { label: 'Ressourcen', classes: [{ name: 'Resource', ns: SENSINACT }] }
    ],
    rules: [],
    entry: ix => of(ix, { name: 'Provider', ns: SENSINACT }, { name: 'Service', ns: SENSINACT }, { name: 'Resource', ns: SENSINACT })[0] ?? null
  },
  {
    id: 'sensinactMapping', editor: 'cwm-sensinact', title: 'Mapping', icon: 'pi pi-arrows-h', group: SENSINACT_GROUP, optional: true,
    about: 'Abbildung eines Klassenmodells auf sensiNact-Provider (mapping.sensinact)',
    subjects: ['ProviderMapping', 'ServiceMapping', 'ResourceMapping'],
    counts: [
      { label: 'Provider-Mappings', classes: ['ProviderMapping'] },
      { label: 'Service-Mappings', classes: ['ServiceMapping'] },
      { label: 'Ressourcen-Mappings', classes: ['ResourceMapping'] }
    ],
    rules: [],
    entry: ix => of(ix, 'ProviderMapping', 'ServiceMapping', 'ResourceMapping')[0] ?? null
  },
  {
    id: 'transformationMaps', editor: 'cwm-transformation', title: 'Abbildungen', icon: 'pi pi-sync', group: TRANSFORMATION_GROUP,
    about: 'Transformationen von Quell- zu Zieldaten: Data Object Sets, Classifier- und Feature-Maps (analysis.transformation)',
    subjects: [...TRANSFORMATIONS, tr('ClassifierMap')],
    counts: [
      { label: 'Transformationen', classes: TRANSFORMATIONS },
      { label: 'Data Object Sets', classes: [tr('DataObjectSet')] },
      { label: 'Classifier-Maps', classes: [tr('ClassifierMap')] }
    ],
    rules: [
      { label: 'Jede Transformation hat Quelle und Ziel', classes: TRANSFORMATIONS, check: o => (many(attr(o, 'source')).length && many(attr(o, 'target')).length ? null : `Transformation ${displayName(o)}: ${many(attr(o, 'source')).length ? 'kein Ziel' : 'keine Quelle'}`) },
      { label: 'Jede Transformation sagt, was sie tut', classes: TRANSFORMATIONS, check: o => (String(attr(o, 'functionDescription') ?? '').trim() ? null : `Transformation ${displayName(o)}: keine Funktionsbeschreibung`) },
      { label: 'Jedes Data Object Set nennt Elemente', classes: [tr('DataObjectSet')], check: o => (many(attr(o, 'element')).length ? null : `Data Object Set ${displayName(o)}: keine Elemente`) }
    ],
    entry: ix => of(ix, ...TRANSFORMATIONS)[0] ?? of(ix, tr('ClassifierMap'))[0] ?? null
  },
  {
    id: 'transformationRuns', editor: 'cwm-transformation', title: 'Abläufe', icon: 'pi pi-play', group: TRANSFORMATION_GROUP,
    about: 'Aktivitäten mit ihren Schritten, deren Reihenfolge und den Tasks, die Transformationen ausführen',
    subjects: [tr('TransformationActivity'), tr('TransformationTask')],
    counts: [
      { label: 'Aktivitäten', classes: [tr('TransformationActivity')] },
      { label: 'Schritte', classes: [tr('TransformationStep')] },
      { label: 'Tasks', classes: [tr('TransformationTask')] }
    ],
    rules: [
      { label: 'Jeder Schritt hat einen Task', classes: [tr('TransformationStep')], check: o => (attr(o, 'task') ? null : `Schritt ${displayName(o)}: kein Task`) },
      { label: 'Jeder Task führt eine Transformation aus', classes: [tr('TransformationTask')], check: o => (attr(o, 'transformation') ? null : `Task ${displayName(o)}: keine Transformation`) }
    ],
    entry: ix => of(ix, tr('TransformationActivity'))[0] ?? of(ix, tr('TransformationTask'))[0] ?? null
  },
  {
    id: 'hardware', editor: 'cwm-architecture', title: 'Hardware', icon: 'pi pi-server', group: ARCHITECTURE,
    about: 'Standorte und Maschinen',
    subjects: ['Site', 'Machine'],
    counts: [
      { label: 'Standorte', classes: ['Site'] },
      { label: 'Maschinen', classes: ['Machine'] }
    ],
    rules: [
      { label: 'Jede Maschine hat Komponenten', classes: ['Machine'], check: o => (many(attr(o, 'deployedComponent')).length ? null : `Maschine ${displayName(o)}: keine Komponenten`) }
    ],
    entry: ix => of(ix, 'Site')[0] ?? of(ix, 'Machine')[0] ?? null
  },
  {
    id: 'software', editor: 'cwm-architecture', title: 'Software', icon: 'pi pi-box', group: ARCHITECTURE,
    about: 'Softwaresysteme, Komponenten, Datenmanager und -anbieter',
    subjects: ['SoftwareSystem', 'DeployedComponent', 'DeployedSoftwareSystem', 'DataManager', 'DataProvider'],
    counts: [
      { label: 'Systeme', classes: ['SoftwareSystem', 'DeployedSoftwareSystem'] },
      { label: 'Komponenten', classes: ['DeployedComponent'] },
      { label: 'Datenmanager', classes: ['DataManager', 'DataProvider'] }
    ],
    rules: [
      { label: 'Jede Komponente läuft auf einer Maschine', classes: ['DeployedComponent', 'DataManager', 'DataProvider'], check: o => (attr(o, 'machine') || className(toRaw(o).eContainer?.()) === 'Machine' ? null : `${className(o)} ${displayName(o)}: keine Maschine`) }
    ],
    entry: ix => of(ix, 'SoftwareSystem', 'DeployedSoftwareSystem', 'DeployedComponent', 'DataManager')[0] ?? null
  },
  {
    id: 'changes', editor: 'cwm-changes', title: 'Change Requests', icon: 'pi pi-pencil', group: OPERATION, optional: true,
    about: 'Änderungsanträge an Elementen des Modells',
    subjects: ['ChangeRequest'],
    counts: [{ label: 'Change Requests', classes: ['ChangeRequest'] }],
    rules: [
      { label: 'Jeder Change Request nennt ein Element', classes: ['ChangeRequest'], check: o => (many(attr(o, 'modelElement')).length ? null : `Change Request ${displayName(o)}: kein Element`) }
    ],
    entry: ix => of(ix, 'ChangeRequest')[0] ?? null
  },
  {
    id: 'measures', editor: 'cwm-measures', title: 'Measures', icon: 'pi pi-gauge', group: OPERATION, optional: true,
    about: 'Messwerte an Elementen des Modells',
    subjects: ['Measurement'],
    counts: [{ label: 'Measures', classes: ['Measurement'] }],
    rules: [
      { label: 'Jeder Messwert hat einen Wert', classes: ['Measurement'], check: o => (attr(o, 'value') != null ? null : `Measure ${displayName(o)}: kein Wert`) }
    ],
    entry: ix => of(ix, 'Measurement')[0] ?? null
  },
  {
    id: 'documents', editor: 'cwm-files', title: 'Dokumente', icon: 'pi pi-file', group: FILES, optional: true,
    about: 'Dokumente mit ihrer Fundstelle',
    subjects: [{ name: 'Document', ns: BUSINESSINFO }],
    counts: [{ label: 'Dokumente', classes: [{ name: 'Document', ns: BUSINESSINFO }] }],
    rules: [
      { label: 'Jedes Dokument hat eine Fundstelle', classes: [{ name: 'Document', ns: BUSINESSINFO }], check: o => (String(attr(o, 'reference') ?? '').trim() ? null : `Dokument ${displayName(o)}: keine Fundstelle`) }
    ],
    entry: ix => of(ix, { name: 'Document', ns: BUSINESSINFO })[0] ?? null
  },
  {
    id: 'xml', editor: 'cwm-files', title: 'XML', icon: 'pi pi-code', group: FILES, optional: true,
    about: 'XML-Schemas und Elementtypen',
    subjects: [{ name: 'Schema', ns: XML }, { name: 'ElementType', ns: XML }],
    counts: [
      { label: 'Schemas', classes: [{ name: 'Schema', ns: XML }] },
      { label: 'Elementtypen', classes: [{ name: 'ElementType', ns: XML }] }
    ],
    rules: [],
    entry: ix => of(ix, { name: 'Schema', ns: XML })[0] ?? null
  },
  {
    id: 'records', editor: 'cwm-files', title: 'Records', icon: 'pi pi-list', group: FILES, optional: true,
    about: 'Satzbeschreibungen und Felder',
    subjects: [{ name: 'RecordDef', ns: RECORD }, { name: 'RecordFile', ns: RECORD }],
    counts: [
      { label: 'Satzarten', classes: [{ name: 'RecordDef', ns: RECORD }] },
      { label: 'Felder', classes: [{ name: 'Field', ns: RECORD }, { name: 'FixedOffsetField', ns: RECORD }] }
    ],
    rules: [
      { label: 'Jede Satzart hat Felder', classes: [{ name: 'RecordDef', ns: RECORD }], check: o => (many(attr(o, 'feature')).length ? null : `Satzart ${displayName(o)}: keine Felder`) }
    ],
    entry: ix => of(ix, { name: 'RecordDef', ns: RECORD }, { name: 'RecordFile', ns: RECORD })[0] ?? null
  }
]

/** One resource or several - the map of a file or of a whole workspace */
export type Resources = any | readonly any[]

function asList(resources: Resources): any[] {
  return Array.isArray(resources) ? [...resources] : resources ? [resources] : []
}

function buildIndex(resources: Resources): Index {
  const all: any[] = []
  const walk = (o: any) => { all.push(o); for (const c of many(toRaw(o).eContents?.())) walk(c) }
  for (const resource of asList(resources)) for (const r of many(toRaw(resource)?.getContents?.())) walk(r)
  const byClass = new Map<string, any[]>()
  for (const o of all) {
    const n = className(o)
    const list = byClass.get(n) ?? []
    list.push(o)
    byClass.set(n, list)
  }
  const described = new Set<any>()
  for (const d of byClass.get('Description') ?? []) {
    for (const t of many(attr(d, 'modelElement'))) described.add(toRaw(t))
    // A description inside a namespace describes it too, when it names nothing else
    if (!many(attr(d, 'modelElement')).length) described.add(toRaw(d).eContainer?.())
  }
  const owned = new Set<any>()
  for (const p of byClass.get('ResponsibleParty') ?? []) for (const t of many(attr(p, 'modelElement'))) owned.add(toRaw(t))
  const mappedClasses = new Set<any>()
  const mappedTables = new Set<any>()
  for (const o of all) {
    if (!inherits(o, 'ManagedType') && !['Entity', 'MappedSuperclass', 'Embeddable'].includes(className(o))) continue
    const c = attr(o, 'cwmClass')
    if (c) mappedClasses.add(toRaw(c))
    const t = attr(o, 'cwmTable')
    if (t) mappedTables.add(toRaw(t))
  }
  return { all, byClass, described, owned, mappedClasses, mappedTables }
}

/**
 * The stations the files name as their project - all named by any of them -,
 * or all that are not optional when none names any
 */
export function includedStations(resources: Resources): Set<string> {
  const ids = new Set<string>()
  for (const resource of asList(resources)) {
    const root = many(toRaw(resource)?.getContents?.())[0]
    const tag = root ? many(attr(root, 'taggedValue')).find((t: any) => String(attr(t, 'tag') ?? '') === TAG_STATIONS) : null
    const text = tag ? String(attr(tag, 'value') ?? '') : ''
    for (const id of text.split(',').map(x => x.trim()).filter(Boolean)) ids.add(id)
  }
  return ids.size ? ids : new Set(STATIONS.filter(s => !s.optional).map(s => s.id))
}

/** How many of a station's subjects a resource holds - 0 for a file that has none yet */
export function subjectsIn(stationId: string, resource: any): number {
  const station = STATIONS.find(s => s.id === stationId)
  return station ? of(buildIndex(resource), ...station.subjects).length : 0
}

/**
 * The stations a resource has something of - the aspects occurring in it:
 * objects of the classes they are about or count (an attribute is something
 * of the classes, though no class is there yet), with how many
 */
export function stationsIn(resource: any): Array<{ id: string; title: string; icon: string; about: string; editor: string; count: number }> {
  const ix = buildIndex(resource)
  return STATIONS
    .map(s => {
      const objects = new Set([...of(ix, ...s.subjects), ...s.counts.flatMap(c => of(ix, ...c.classes))].map(o => toRaw(o)))
      return { id: s.id, title: s.title, icon: s.icon, about: s.about, editor: s.editor, count: objects.size }
    })
    .filter(s => s.count > 0)
}

/** The station's main object in a resource, or null */
export function entryIn(stationId: string, resource: any): any | null {
  const station = STATIONS.find(s => s.id === stationId)
  return station ? station.entry(buildIndex(resource)) : null
}

/** Runs the stations over a file, or over all files of a workspace */
/**
 * The map of the resources. `aspects`: the project's aspects as its workspace
 * names them - none named, those the files name (or the default ones).
 */
export function assess(resources: Resources, aspects?: readonly string[] | null): MapResult {
  const ix = buildIndex(resources)
  const included = aspects?.length ? new Set(aspects) : includedStations(resources)
  const stations: StationResult[] = STATIONS.map(s => {
    const subjects = of(ix, ...s.subjects).length
    const gaps: Gap[] = []
    const conditions: Condition[] = []
    let checked = 0
    for (const rule of s.rules) {
      let total = 0
      let failing = 0
      for (const o of of(ix, ...rule.classes)) {
        total++
        const message = rule.check(o, ix)
        if (message) { failing++; gaps.push({ message, object: toRaw(o), station: s.id }) }
      }
      checked += total
      conditions.push({ label: rule.label, total, failing, ok: failing === 0 })
    }
    const counts: Count[] = s.counts.map(c => ({ label: c.label, value: of(ix, ...c.classes).length }))
    const begun = s.subjects.length ? subjects > 0 : checked > 0
    const state: StationState = !begun ? 'empty' : gaps.length ? 'partial' : 'complete'
    const percent = !begun ? 0 : checked ? Math.round(((checked - gaps.length) / checked) * 100) : 100
    return {
      id: s.id, title: s.title, icon: s.icon, about: s.about, group: s.group ?? null, optional: !!s.optional,
      counts, conditions, gaps, state, percent, entry: s.entry(ix), editor: s.editor, included: included.has(s.id)
    }
  })
  const counted = stations.filter(s => s.included)
  const percent = counted.length ? Math.round(counted.reduce((sum, s) => sum + s.percent, 0) / counted.length) : 0
  return { stations, percent, gaps: counted.flatMap(s => s.gaps) }
}
