/**
 * The places in gene-app plugins add to: metamodel sources for the resolver,
 * sections for the workspace view. Registered as services in `activate`.
 */
import type { InstanceTemplate, MetamodelSource, WorkspaceFileTagger, WorkspacePanel, WorkspaceSection } from 'gene-contracts'
import { createContributionRegistry } from './contributionRegistry'

export const metamodelSources = createContributionRegistry<MetamodelSource>((s) => s.id)
export const workspaceSections = createContributionRegistry<WorkspaceSection>((s) => s.id)
/** New instance files the workspace view offers at its instances */
export const instanceTemplates = createContributionRegistry<InstanceTemplate>((t) => t.id)
/** Views of their own in the workspace tab, e.g. the CWM overview */
export const workspacePanels = createContributionRegistry<WorkspacePanel>((p) => p.id)
/** Tags at the workspace's files, e.g. the CWM aspects in a resource */
export const workspaceFileTags = createContributionRegistry<WorkspaceFileTagger>((t) => t.id)
