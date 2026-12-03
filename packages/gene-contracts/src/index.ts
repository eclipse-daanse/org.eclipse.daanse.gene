/**
 * Contracts shared between gene modules.
 *
 * Nothing here has behaviour: a `serviceId` is the string it was given, and the
 * interfaces are gone after compilation. That is what lets every module import
 * this without importing any of the others - which is the whole point of having
 * it outside all of them.
 */
export { EDITOR_ART, type EditorArt, type OpenableFile } from './editorArt'
export {
  type ContributionRegistry,
  type MetamodelSource,
  METAMODEL_SOURCES,
  type WorkspaceEntryStatus,
  type WorkspaceSectionEntry,
  type WorkspaceSectionAction,
  type WorkspaceSection,
  WORKSPACE_SECTIONS,
  type ResolverKindField,
  type ResolverKind,
  RESOLVER_KINDS,
  type FileSourceEntry,
  type FileSourceProvider,
  FILE_SOURCE_PROVIDERS,
  type InstanceTemplate,
  INSTANCE_TEMPLATES,
} from './contributions'
export {
  type FileMarkerState,
  type FileMarker,
  type FileMarkerProvider,
  FILE_MARKERS,
} from './fileMarkers'
