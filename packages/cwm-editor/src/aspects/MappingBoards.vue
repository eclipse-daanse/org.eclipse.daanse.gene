<script setup lang="ts">
/**
 * The relational mapping view: like the databases, a tab bar on top - one
 * tab per mapping set (EntityMappings) of the file - and below only the
 * board of the chosen set. What else a set holds (documentation, persistence
 * unit metadata and defaults) stays out; the tree and the other views show it.
 *
 * Test ids: `<testId>.Sets`, `.Sets.Tab@<name>`, `.Board`.
 */
import { computed, shallowRef, toRaw, watch } from 'tsm:vue'
import RowMapping from '../components/RowMapping.vue'
import { provideCwmEditing } from '../composables/editingProvider'
import { isOrmEntityMappings, managedTypesOf } from '../composables/ormMapping'
import { displayName } from '../composables/contextView'
import { objectSlug } from '../composables/documentation'

const props = defineProps<{
  context: any
  resource: any
  testId: string
}>()

const contextObject = shallowRef<any>(null)
watch(() => props.resource, r => { contextObject.value = r ?? null }, { immediate: true })

const { everything } = provideCwmEditing(props.context, {
  contextObject,
  setContext: () => {},
  select: (o: any) => props.context?.selectObject?.(toRaw(o)),
  openFieldRules: () => {}
})

const version = computed<number>(() => props.context?.version?.value ?? 0)

/** The mapping sets of this tab's file - other files share the resource set */
const sets = computed<any[]>(() => {
  void version.value
  const file = toRaw(props.resource)
  return file ? everything.value.filter(o => isOrmEntityMappings(o) && toRaw(o)?.eResource?.() === file).map(o => toRaw(o)) : []
})

const chosen = shallowRef<any>(null)
const current = computed(() => (sets.value.includes(chosen.value) ? chosen.value : sets.value[0] ?? null))

/** The set an object lies in, if any */
function setOf(o: any): any | null {
  for (let p = toRaw(o); p; p = p.eContainer?.()) if (sets.value.includes(p)) return p
  return null
}

// A selection in the tree, or a jump from another view, turns to its set's tab
watch(() => props.context?.selectedObject?.value, o => {
  const s = o ? setOf(o) : null
  if (s) chosen.value = s
}, { immediate: true })

function choose(s: any): void {
  chosen.value = s
  props.context?.selectObject?.(s)
}

const typeCount = (s: any) => { void version.value; return managedTypesOf(s).length }
</script>

<template>
  <div class="boards" :data-testid="testId">
    <nav class="tab-bar" role="tablist" :data-testid="`${testId}.Sets`">
      <button
        v-for="s in sets"
        :key="objectSlug(s)"
        type="button"
        role="tab"
        :aria-selected="s === current"
        :class="{ active: s === current }"
        :data-testid="`${testId}.Sets.Tab@${objectSlug(s)}`"
        @click="choose(s)"
      >{{ displayName(s) || 'Mapping' }}<span class="n">{{ typeCount(s) }}</span></button>
    </nav>
    <div class="board" :data-testid="`${testId}.Board`">
      <RowMapping v-if="current" :key="objectSlug(current)" :object="current" :test-id="`${testId}.Board.Mapping`" :version="version" />
      <div v-else class="hint">Die Datei enthält keine EntityMappings.</div>
    </div>
  </div>
</template>

<style scoped>
.boards {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.board {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 0.5rem 0.75rem;
}

.hint {
  color: var(--text-color-secondary);
  font-size: 0.85rem;
  padding: 1rem;
}

.tab-bar {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 0.15rem;
  padding: 0.3rem 0.5rem 0;
  border-bottom: 1px solid var(--surface-border);
}

.tab-bar button {
  font: inherit;
  font-size: 0.8rem;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.3rem 0.7rem;
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: 4px 4px 0 0;
  background: none;
  color: var(--text-color-secondary);
  cursor: pointer;
  margin-bottom: -1px;
}

.tab-bar button:hover {
  color: var(--text-color);
}

.tab-bar button.active {
  color: var(--text-color);
  background: var(--surface-card, var(--surface-ground));
  border-color: var(--surface-border);
}

.tab-bar .n {
  font-size: 0.7rem;
  padding: 0 0.35rem;
  border-radius: 999px;
  background: color-mix(in srgb, var(--primary-color) 15%, transparent);
}
</style>
