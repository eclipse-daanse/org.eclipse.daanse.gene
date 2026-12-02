/**
 * Explorer sources beyond the built-in ones (local, IndexedDB, Git): a plugin
 * registers how its source type is scanned, read and written.
 */
import type { FileSourceProvider } from 'gene-contracts'
import { createContributionRegistry } from './contributionRegistry'

export const fileSourceProviders = createContributionRegistry<FileSourceProvider>((p) => p.type)

export function sourceProviderFor(type: string): FileSourceProvider | undefined {
  return fileSourceProviders.items.value.find((p) => p.type === type)
}
