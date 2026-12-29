/**
 * The aspect views of a CWM model - each one view split in two, like the
 * CWM documentation editor: above, the elements of the aspect as a tree
 * table (the context view's rows, kept to the aspect's classes); below, the
 * overview of any classifiers, linked by drag and drop. The tree on the left
 * shows the aspect's elements in full and everything else paler.
 *
 * An aspect is data: which classes it is about and what the overview shows
 * first. Adding an aspect is adding an entry (and its editor art).
 */
import { toRaw } from 'tsm:vue'
import { className } from '../composables/documentation'

/**
 * A class by name, optionally only in packages whose nsURI contains `ns`
 * (Schema, Table, Document … occur in several). The name `*` stands for
 * every class of those packages.
 */
export type ClassRef = string | { name: string; ns: string }

export interface Aspect {
  id: string
  /** The editor art that opens it, also the tab id prefix (`<editorId>:<path>`) */
  editorId: string
  title: string
  icon: string
  /** The classes the aspect is about */
  focus: ClassRef[]
  /** Classes shown in full in the tree too, though they get no row of their own (a class's attributes, a table's columns) */
  alsoInTree?: ClassRef[]
  /** Classes the overview starts with */
  overview: ClassRef[]
  /**
   * A tab per class instead of the rows above: each a sortable table of its
   * objects (optionally with what they own as a tree), the picked one in
   * full below
   */
  classTabs?: ClassRef[]
  /**
   * Instead of the rows: a tab per mapping set of the file, each only its
   * mapping board (the relational mapping)
   */
  boards?: boolean
  /**
   * Instead of the rows: the transformation flows - Ablauf, Wer führt aus,
   * Was - from the schedule down to the column (the CWM Transformation package)
   */
  flows?: boolean
  /** Prefix of the test ids */
  testId: string
}

const RELATIONAL = 'cwm/1.1/resource/relational'
const BUSINESSINFO = 'cwm/1.1/foundation/businessinformation'
const XML = 'cwm/1.1/resource/xml'
const RECORD = 'cwm/1.1/resource/record'
const ROLAP = 'org.eclipse.daanse.rolap.mapping'
const GOVERNANCE = ['daanse.governance.', 'daanse.gdpr']
const UNITS = 'cwm.model.daanse.units'
const SPATIAL = 'cwm.model.daanse.spatial'
const SPATIAL_FEATURE = 'cwm.model.daanse.resource.spatial.feature'
const SENSINACT = 'cwm.model.daanse.resource.sensinact'
const SENSINACT_MAPPING = 'cwm.model.daanse.mapping.sensinact'
const TRANSFORMATION = 'cwm/1.1/analysis/transformation'

const rel = (name: string): ClassRef => ({ name, ns: RELATIONAL })

function nsOfClass(c: any): string {
  return String(c?.getEPackage?.()?.getNsURI?.() ?? '').toLowerCase()
}

/** Whether an EClass is the one a reference names */
export function classMatches(eClass: any, ref: ClassRef): boolean {
  if (!eClass) return false
  if (typeof ref === 'string') return String(eClass.getName?.()) === ref
  return (ref.name === '*' || String(eClass.getName?.()) === ref.name) && nsOfClass(eClass).includes(ref.ns.toLowerCase())
}

/** Whether an object is an instance of one of the classes (by its own class, not its supertypes) */
export function isOfClass(o: any, refs: ClassRef[]): boolean {
  const name = className(o)
  if (!refs.some(r => (typeof r === 'string' ? r : r.name) === name || (typeof r !== 'string' && r.name === '*'))) return false
  const eClass = toRaw(o)?.eClass?.()
  return refs.some(r => classMatches(eClass, r))
}

const all = (ns: string): ClassRef => ({ name: '*', ns })
const rolap = (name: string): ClassRef => ({ name, ns: ROLAP })

const ROLAP_FOCUS: ClassRef[] = [
  rolap('Catalog'), rolap('PhysicalCube'), rolap('VirtualCube'),
  rolap('StandardDimension'), rolap('TimeDimension'), rolap('ExplicitHierarchy'), rolap('ParentChildHierarchy'), rolap('Level'),
  ...['SumMeasure', 'CountMeasure', 'AvgMeasure', 'MinMeasure', 'MaxMeasure', 'NoneMeasure', 'TextAggMeasure', 'BitAggMeasure', 'PercentileMeasure', 'NthAggMeasure', 'CustomMeasure'].map(rolap)
]

const GOVERNANCE_FOCUS: ClassRef[] = [
  'DataProcessingRecord', 'DataProcessing', 'DataProtectionImpactAssessment',
  'TransparencyAssessment', 'TransparencyClassRating',
  'CriticalityAssessment', 'CriticalityRating',
  'DeidentificationPolicy', 'PseudonymizationDomain',
  'RetentionSchedule',
  'LegalSource', 'RetentionObligation', 'DeletionObligation', 'RetentionHold', 'DeletionClass',
  'AbsoluteChangeRule', 'RelativeChangeRule', 'RangeChangeRule', 'SamplingRule', 'ThrottleRule', 'ChangedValueRule', 'SwingingDoorRule', 'HistorisationRule'
]

export const ASPECTS: Record<string, Aspect> = {
  handbook: {
    id: 'handbook',
    editorId: 'cwm-handbook',
    title: 'Handbuch',
    icon: 'pi pi-book',
    // Chapters, sections and the descriptions of elements - descriptions nest
    focus: [{ name: 'Description', ns: BUSINESSINFO }],
    overview: ['Class', rel('Table')],
    testId: 'cwm.Handbook'
  },
  parties: {
    id: 'parties',
    editorId: 'cwm-parties',
    title: 'Verantwortliche',
    icon: 'pi pi-users',
    focus: ['ResponsibleParty'],
    overview: ['Contact'],
    classTabs: ['ResponsibleParty', 'Contact'],
    testId: 'cwm.Parties'
  },
  taxonomy: {
    id: 'taxonomy',
    editorId: 'cwm-taxonomy',
    title: 'Taxonomie',
    icon: 'pi pi-tags',
    focus: ['BusinessDomain', 'Glossary', 'Taxonomy', 'Concept', 'Term'],
    overview: ['Term'],
    classTabs: ['BusinessDomain', 'Glossary', 'Taxonomy', 'Concept', 'Term'],
    testId: 'cwm.Taxonomy'
  },
  classes: {
    id: 'classes',
    editorId: 'cwm-classes',
    title: 'Klassen',
    icon: 'pi pi-objects-column',
    // Classes show their attributes and operations in their own rows; packages and classes carry their diagram
    focus: ['Package', 'Class', 'Interface', 'Enumeration', 'DataType', 'Association'],
    alsoInTree: [{ name: 'Attribute', ns: 'objectmodel/core' }, 'Operation', 'Method', { name: 'Parameter', ns: 'objectmodel/behavioral' }, 'EnumerationLiteral', 'AssociationEnd', 'Generalization'],
    overview: ['Class'],
    classTabs: [
      'Package', 'Class', 'Interface', 'Enumeration', 'DataType', 'Association',
      { name: 'Attribute', ns: 'objectmodel/core' }, 'Operation', 'EnumerationLiteral', 'AssociationEnd', 'Generalization'
    ],
    testId: 'cwm.Classes'
  },
  data: {
    id: 'data',
    editorId: 'cwm-data',
    title: 'Datenbanken',
    icon: 'pi pi-database',
    // Tables show their columns, keys and remarks in their own rows
    focus: [rel('Catalog'), rel('Schema'), rel('Table'), rel('View'), rel('PrimaryKey'), rel('UniqueConstraint'), rel('ForeignKey'), rel('SQLIndex')],
    alsoInTree: [rel('Column'), rel('CheckConstraint'), rel('Trigger')],
    overview: [rel('Table')],
    classTabs: [rel('Catalog'), rel('Schema'), rel('Table'), rel('View'), rel('Column'), rel('PrimaryKey'), rel('UniqueConstraint'), rel('ForeignKey'), rel('SQLIndex'), rel('CheckConstraint'), rel('Trigger')],
    testId: 'cwm.Data'
  },
  orm: {
    id: 'orm',
    editorId: 'cwm-orm',
    title: 'Relationales Mapping',
    icon: 'pi pi-arrows-h',
    // The mapping board of a set shows its entities itself
    focus: ['EntityMappings'],
    overview: ['Class', rel('Table')],
    boards: true,
    testId: 'cwm.Orm'
  },
  architecture: {
    id: 'architecture',
    editorId: 'cwm-architecture',
    title: 'Architektur',
    icon: 'pi pi-server',
    focus: ['Site', 'Machine', 'SoftwareSystem', 'Component', 'DeployedSoftwareSystem', 'DeployedComponent', 'DataManager', 'DataProvider', 'ProviderConnection'],
    overview: ['Machine'],
    classTabs: ['Site', 'Machine', 'SoftwareSystem', 'Component', 'DeployedSoftwareSystem', 'DeployedComponent', 'DataManager', 'DataProvider', 'ProviderConnection'],
    testId: 'cwm.Architecture'
  },
  changes: {
    id: 'changes',
    editorId: 'cwm-changes',
    title: 'Change Requests',
    icon: 'pi pi-pencil',
    focus: ['ChangeRequest'],
    overview: ['Class', rel('Table')],
    classTabs: ['ChangeRequest'],
    testId: 'cwm.Changes'
  },
  measures: {
    id: 'measures',
    editorId: 'cwm-measures',
    title: 'Measures',
    icon: 'pi pi-gauge',
    focus: ['Measurement'],
    overview: ['Class', rel('Table')],
    classTabs: ['Measurement'],
    testId: 'cwm.Measures'
  },
  files: {
    id: 'files',
    editorId: 'cwm-files',
    title: 'Files',
    icon: 'pi pi-folder',
    // Record definitions show their fields in their own rows, like classes
    focus: [{ name: 'Document', ns: BUSINESSINFO }, { name: 'Schema', ns: XML }, { name: 'ElementType', ns: XML }, { name: 'RecordFile', ns: RECORD }, { name: 'RecordDef', ns: RECORD }, { name: 'Group', ns: RECORD }],
    alsoInTree: [all(RECORD), all(XML)],
    overview: ['Class', rel('Table')],
    classTabs: [
      { name: 'Document', ns: BUSINESSINFO }, { name: 'Schema', ns: XML }, { name: 'ElementType', ns: XML },
      { name: 'RecordFile', ns: RECORD }, { name: 'RecordDef', ns: RECORD }, { name: 'Group', ns: RECORD }, { name: 'Field', ns: RECORD }
    ],
    testId: 'cwm.Files'
  },
  rolap: {
    id: 'rolap',
    editorId: 'cwm-rolap',
    title: 'Daanse ROLAP-Mapping',
    icon: 'pi pi-chart-bar',
    focus: ROLAP_FOCUS,
    alsoInTree: [all(ROLAP)],
    overview: [rel('Table')],
    classTabs: ROLAP_FOCUS,
    testId: 'cwm.Rolap'
  },
  governance: {
    id: 'governance',
    editorId: 'cwm-governance',
    title: 'Governance',
    icon: 'pi pi-shield',
    focus: GOVERNANCE_FOCUS,
    // What the assessments, policies and schedules contain
    alsoInTree: GOVERNANCE.map(all),
    overview: ['Class', rel('Table')],
    classTabs: GOVERNANCE_FOCUS,
    testId: 'cwm.Governance'
  },
  units: {
    id: 'units',
    editorId: 'cwm-units',
    title: 'Units',
    icon: 'pi pi-calculator',
    focus: ['SystemOfUnits', 'Quantity', 'BaseUnit', 'DerivedUnit', 'ScaledUnit', 'PrefixedUnit', 'AlternateUnit', 'LogarithmicUnit', 'Prefix', 'QuantityKind', { name: 'Dimension', ns: UNITS }],
    alsoInTree: [all(UNITS)],
    overview: [{ name: 'Attribute', ns: 'objectmodel/core' }],
    // Systems first, then what units are built from, the units by kind, last the quantities using them
    classTabs: [
      'SystemOfUnits', 'Dimension', 'QuantityKind', 'Prefix',
      'BaseUnit', 'DerivedUnit', 'ScaledUnit', 'PrefixedUnit', 'AlternateUnit', 'LogarithmicUnit',
      'Quantity'
    ].map(name => ({ name, ns: UNITS })),
    testId: 'cwm.Units'
  },
  geo: {
    id: 'geo',
    editorId: 'cwm-geo',
    title: 'Geodaten',
    icon: 'pi pi-globe',
    // Geometry columns, reference and grid systems, the rules deriving keys from geometry, feature collections
    focus: [
      { name: 'GeometryFeature', ns: SPATIAL }, { name: 'ReferenceSystem', ns: SPATIAL }, { name: 'GridSystem', ns: SPATIAL },
      { name: 'GridLevel', ns: SPATIAL }, { name: 'SpatialRelation', ns: SPATIAL }, { name: 'DistanceBand', ns: SPATIAL },
      { name: 'FeatureCollection', ns: SPATIAL_FEATURE }
    ],
    alsoInTree: [all(SPATIAL), all(SPATIAL_FEATURE)],
    // The columns a geometry feature describes
    overview: [rel('Column')],
    classTabs: [
      { name: 'GeometryFeature', ns: SPATIAL }, { name: 'ReferenceSystem', ns: SPATIAL }, { name: 'GridSystem', ns: SPATIAL },
      { name: 'GridLevel', ns: SPATIAL }, { name: 'SpatialRelation', ns: SPATIAL }, { name: 'DistanceBand', ns: SPATIAL },
      { name: 'FeatureCollection', ns: SPATIAL_FEATURE }, { name: 'FeatureProperty', ns: SPATIAL_FEATURE }
    ],
    testId: 'cwm.Geo'
  },
  sensinact: {
    id: 'sensinact',
    editorId: 'cwm-sensinact',
    title: 'sensiNact',
    icon: 'pi pi-wifi',
    // Services show their resources as attributes; mappings their sources
    focus: [{ name: 'Provider', ns: SENSINACT }, { name: 'Service', ns: SENSINACT }, 'ProviderMapping', 'ServiceMapping', 'ResourceMapping', 'AdminMapping'],
    alsoInTree: [all(SENSINACT), all(SENSINACT_MAPPING)],
    overview: ['Class'],
    classTabs: [{ name: 'Provider', ns: SENSINACT }, { name: 'Service', ns: SENSINACT }, 'ProviderMapping', 'ServiceMapping', 'ResourceMapping', 'AdminMapping'],
    testId: 'cwm.Sensinact'
  },
  transformation: {
    id: 'transformation',
    editorId: 'cwm-transformation',
    title: 'Transformation',
    icon: 'pi pi-sync',
    // Activities, steps, tasks and transformations; the flows show how they hang together
    focus: [
      'TransformationActivity', 'TransformationStep', 'TransformationTask',
      'Transformation', 'TransformationMap', 'TransformationTree',
      'ClassifierMap', 'DataObjectSet'
    ].map(name => ({ name, ns: TRANSFORMATION })),
    alsoInTree: [all(TRANSFORMATION)],
    // What data object sets and maps name: classes and tables
    overview: ['Class', rel('Table')],
    flows: true,
    testId: 'cwm.Transformation'
  }
}
