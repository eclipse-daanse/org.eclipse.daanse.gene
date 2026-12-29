/**
 * The classes offered for a new instance come from the project's metamodels
 * (`gene.workspace.metamodels`), not from everything the model browser's
 * registry holds.
 */
import { PROJECT_METAMODELS, type ProjectMetamodels } from 'gene-contracts'

/** The service, when the workspace owner provides it */
export function projectMetamodelsOf(tsm: { getService?: <T>(id: string) => T | undefined } | null | undefined): ProjectMetamodels | null {
  return tsm?.getService?.<ProjectMetamodels>(PROJECT_METAMODELS) ?? null
}

/** Whether a package is the project's: it, or the package it sits in, has one of its nsURIs */
export function inProject(pkg: { getNsURI?: () => string | null; getESuperPackage?: () => any } | null | undefined, nsURIs: ReadonlySet<string>): boolean {
  for (let p = pkg; p; p = p.getESuperPackage?.()) {
    const ns = p.getNsURI?.()
    if (ns && nsURIs.has(ns)) return true
  }
  return false
}
