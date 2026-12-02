/**
 * The places in gene-app plugins add to: metamodel sources for the resolver,
 * sections for the workspace view. Registered as services in `activate`.
 */
import type { InstanceTemplate, MetamodelSource, WorkspaceSection } from 'gene-contracts'
import { createContributionRegistry } from './contributionRegistry'

export const metamodelSources = createContributionRegistry<MetamodelSource>((s) => s.id)
export const workspaceSections = createContributionRegistry<WorkspaceSection>((s) => s.id)
/** New instance files the workspace view offers at its instances */
export const instanceTemplates = createContributionRegistry<InstanceTemplate>((t) => t.id)
