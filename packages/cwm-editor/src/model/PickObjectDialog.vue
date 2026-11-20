<script setup lang="ts">
/**
 * Picks one object out of a list - a partner class for an association, a
 * superclass, a type. Search over name and class; the path of each object
 * stands beside it in grey. Resolves with the object, or null when closed.
 */
import { computed, ref } from 'tsm:vue'
import { Dialog, InputText, Button } from 'tsm:primevue'
import { className, objectSlug } from '../composables/documentation'
import { displayName, pathTo } from '../composables/contextView'

const props = defineProps<{
  title: string
  candidates: any[]
}>()

const emit = defineEmits<{ pick: [object: any]; close: [] }>()

const visible = ref(true)
const search = ref('')

const rows = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return props.candidates
    .map(o => ({ object: o, name: displayName(o), kind: className(o), path: pathTo(o).map(displayName).filter(Boolean).join(' › ') }))
    .filter(r => !needle || r.name.toLowerCase().includes(needle) || r.kind.toLowerCase().includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name))
})

function choose(o: any): void {
  visible.value = false
  emit('pick', o)
}
</script>

<template>
  <Dialog v-model:visible="visible" :header="title" modal :style="{ width: '32rem' }" data-testid="cwm.Model.Pick" @hide="emit('close')">
    <InputText v-model="search" placeholder="Suchen …" class="search" autofocus data-testid="cwm.Model.Pick.Search" />
    <ul class="list">
      <li v-for="(r, i) in rows" :key="i" :data-testid="`cwm.Model.Pick.Row@${objectSlug(r.object)}`" @click="choose(r.object)">
        <span class="name">{{ r.name || '(ohne Namen)' }}</span>
        <span class="kind">{{ r.kind }}</span>
        <span class="path">{{ r.path }}</span>
      </li>
      <li v-if="!rows.length" class="empty">Nichts gefunden</li>
    </ul>
    <template #footer>
      <span class="count">{{ rows.length }} von {{ candidates.length }}</span>
      <Button label="Abbrechen" severity="secondary" text @click="visible = false" />
    </template>
  </Dialog>
</template>

<style scoped>
.search {
  width: 100%;
  margin-bottom: 0.5rem;
}

.list {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 22rem;
  overflow: auto;
  border: 1px solid var(--surface-border);
  border-radius: 4px;
}

.list li {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0 0.6rem;
  padding: 0.3rem 0.6rem;
  cursor: pointer;
  border-bottom: 1px solid color-mix(in srgb, var(--surface-border) 50%, transparent);
  font-size: 0.85rem;
}

.list li:hover {
  background: color-mix(in srgb, var(--primary-color) 10%, transparent);
}

.list li.empty {
  color: var(--text-color-secondary);
  cursor: default;
}

.kind {
  color: var(--text-color-secondary);
  font-size: 0.7rem;
}

.path {
  grid-column: 1 / -1;
  color: var(--text-color-secondary);
  font-size: 0.7rem;
}

.count {
  margin-right: auto;
  color: var(--text-color-secondary);
  font-size: 0.75rem;
}
</style>
