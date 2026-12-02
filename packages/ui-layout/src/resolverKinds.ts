/**
 * The package resolver kinds the workspace settings offer. The local registry
 * is built in; every other kind comes from the plugin that can resolve it.
 */
import type { ResolverKind } from 'gene-contracts'
import { createContributionRegistry } from './contributionRegistry'

export const resolverKinds = createContributionRegistry<ResolverKind>((k) => k.kind)

/** The built-in kind: the package registry itself */
export const LOCAL_RESOLVER_KIND: ResolverKind = {
  kind: 'LOCAL',
  label: 'Local Registry',
  icon: 'pi pi-folder',
  defaultName: 'Local',
  fields: [],
}

/** Every kind the settings know right now, the local registry first */
export function knownResolverKinds(): ResolverKind[] {
  return [LOCAL_RESOLVER_KIND, ...resolverKinds.items.value.filter((k) => k.kind !== 'LOCAL')]
}
