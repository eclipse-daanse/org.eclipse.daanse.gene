/**
 * A registry for one of the places plugins add to (see `gene-contracts`,
 * contributions). Each owning module keeps its own copy of these few lines:
 * the contracts package carries no behaviour.
 */
import { shallowRef } from 'tsm:vue'
import type { ContributionRegistry } from 'gene-contracts'

export function createContributionRegistry<T>(keyOf: (item: T) => string): ContributionRegistry<T> {
  const items = shallowRef<T[]>([])
  const unregister = (key: string): void => {
    items.value = items.value.filter((i) => keyOf(i) !== key)
  }
  return {
    items,
    register(item: T) {
      const key = keyOf(item)
      items.value = [...items.value.filter((i) => keyOf(i) !== key), item]
      return () => {
        if (items.value.includes(item)) unregister(key)
      }
    },
    unregister,
  }
}
