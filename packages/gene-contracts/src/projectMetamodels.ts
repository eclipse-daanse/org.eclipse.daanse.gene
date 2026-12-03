/**
 * Which metamodels belong to the open project.
 *
 * The model browser's registry holds every package the application has met:
 * Ecore, gene's own models, whatever a file needed. What a project's
 * instances are made of is narrower - in a CWM project the CWM metamodels, in
 * an EMF project the metamodels its workspace names. The workspace owner
 * (gene-app) answers that here; an editor offering classes to create asks it
 * instead of the registry.
 */
import { serviceId } from '@eclipse-daanse/tsm'

export interface ProjectMetamodels {
  /**
   * The nsURIs of the project's metamodels, subpackages included; null when
   * no project is open or it names none (then nothing narrows the choice).
   * Reactive where the owner's state is.
   */
  nsURIs(): ReadonlySet<string> | null
  /** Loads those that are not loaded yet - e.g. the bundled CWM metamodels */
  ensureLoaded(): Promise<void>
}

export const PROJECT_METAMODELS = serviceId<ProjectMetamodels>('gene.workspace.metamodels')
