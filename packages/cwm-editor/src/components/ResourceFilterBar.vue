<script setup lang="ts">
/**
 * The resource filter of a view over the whole workspace: one chip per file.
 * Several may be chosen - none chosen, all - or, with `single`, exactly one
 * (the overall view shows one file as its context).
 */
import { toRaw } from 'tsm:vue'

const props = defineProps<{
  resources: readonly any[]
  /** The files chosen; empty: all */
  paths: readonly string[]
  /** Exactly one file at a time, no "all" */
  single?: boolean
  testId: string
}>()

const emit = defineEmits<{ change: [paths: string[]] }>()

const pathOf = (r: any): string => String(toRaw(r)?.getURI?.()?.toString?.() ?? '')
const fileName = (r: any): string => pathOf(r).split('/').pop() || pathOf(r)

function toggle(r: any): void {
  const path = pathOf(r)
  if (props.single) {
    emit('change', [path])
    return
  }
  emit('change', props.paths.includes(path) ? props.paths.filter(p => p !== path) : [...props.paths, path])
}
</script>

<template>
  <div class="resource-bar" :data-testid="testId">
    <i class="pi pi-file" title="Ressourcen"></i>
    <button
      v-if="!single"
      type="button"
      class="res-chip"
      :class="{ active: !paths.length }"
      :data-testid="`${testId}.All`"
      @click="emit('change', [])"
    >Alle Ressourcen</button>
    <button
      v-for="r in resources"
      :key="pathOf(r)"
      type="button"
      class="res-chip"
      :class="{ active: paths.includes(pathOf(r)) }"
      :title="pathOf(r)"
      :data-testid="`${testId}.Resource@${fileName(r)}`"
      @click="toggle(r)"
    >{{ fileName(r) }}</button>
    <span v-if="!resources.length" class="muted">Der Workspace hat noch keine Ressourcen.</span>
  </div>
</template>

<style scoped>
.resource-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3rem;
  padding: 0.35rem 0.6rem;
  border-bottom: 1px solid var(--surface-border);
  font-size: 0.8rem;
}

.res-chip {
  padding: 0.1rem 0.55rem;
  border-radius: 999px;
  border: 1px solid var(--surface-border);
  background: var(--surface-card);
  color: var(--text-color-secondary);
  cursor: pointer;
}

.res-chip.active {
  border-color: var(--primary-color);
  color: var(--primary-color);
  background: color-mix(in srgb, var(--primary-color) 10%, transparent);
}

.muted {
  color: var(--text-color-secondary);
}
</style>
