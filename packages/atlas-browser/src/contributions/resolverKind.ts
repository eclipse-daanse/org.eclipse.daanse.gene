/**
 * The Model Atlas as a package resolver kind (`gene.resolver.kinds`): the
 * workspace settings offer it, with these fields, only while this plugin is
 * loaded. The metamodel source reads the resolvers of this kind.
 */
import type { ResolverKind } from 'gene-contracts'

export const ATLAS_RESOLVER_KIND: ResolverKind = {
  kind: 'MODEL_ATLAS',
  label: 'Model Atlas',
  icon: 'pi pi-globe',
  defaultName: 'Atlas Server',
  fields: [
    { name: 'baseUrl', label: 'Server URL', placeholder: 'http://localhost:8185/rest', required: true },
    { name: 'scopeName', label: 'Scope', placeholder: 'main', required: true },
    { name: 'stage', label: 'Stage', placeholder: 'release', initial: 'release' },
    { name: 'token', label: 'Token (optional)', placeholder: 'Bearer token', type: 'password' },
  ],
  describe: (v) => `${v.baseUrl ?? ''} / ${v.scopeName ?? ''} @ ${v.stage || 'release'}`,
}
