<script setup lang="ts">
/**
 * The loaded workspace in the title bar: a square with its first letter, its
 * name - and, while it has unsaved changes, a dot that saves it when clicked.
 *
 * Changes to a workspace (instance files added, editor choices, layout) live
 * in memory until something writes the .wsp. Only the settings dialog showed
 * that; here it is in sight all the time.
 */
import type { WorkspaceBadge } from '../composables/workspaceBadge'

defineProps<{
  badge: WorkspaceBadge | null
  /** Shown when no workspace is loaded */
  fallbackName: string
  /** The loaded workspace has unsaved changes */
  dirty?: boolean
  /** It is being written right now */
  saving?: boolean
}>()

const emit = defineEmits<{ save: []; open: [] }>()
</script>

<template>
  <template v-if="badge">
    <button
      type="button"
      class="workspace-open"
      :title="`${badge.path} – Workspace anzeigen`"
      data-testid="gene.WorkspaceTitle.Open"
      @click="emit('open')"
    >
      <span class="workspace-initial" :style="{ background: badge.color }" aria-hidden="true">{{ badge.initial }}</span>
      <span class="workspace-name">{{ badge.name }}</span>
      <span
        class="workspace-kind"
        :class="`workspace-kind--${badge.kind}`"
        :title="badge.kind === 'cwm' ? 'CWM-Workspace' : 'EMF-Workspace'"
        data-testid="gene.WorkspaceTitle.Kind"
      >{{ badge.kind === 'cwm' ? 'CWM' : 'EMF' }}</span>
    </button>
    <button
      v-if="dirty || saving"
      type="button"
      class="workspace-dirty"
      :class="{ 'workspace-dirty--saving': saving }"
      :disabled="saving"
      :title="saving ? 'Workspace wird gespeichert …' : 'Ungespeicherte Änderungen – klicken zum Speichern'"
      :aria-label="saving ? 'Workspace wird gespeichert' : 'Workspace speichern'"
      data-testid="gene.WorkspaceTitle.Dirty"
      @click="emit('save')"
    >●</button>
  </template>
  <span v-else class="workspace-name">{{ fallbackName }}</span>
</template>

<style scoped>
.workspace-open {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.1rem 0.35rem;
  margin: 0 -0.35rem;
  border: none;
  border-radius: 5px;
  background: transparent;
  cursor: pointer;
}

.workspace-open:hover {
  background: var(--surface-hover);
}

.workspace-initial {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 5px;
  color: #fff;
  font-size: 0.75rem;
  font-weight: 700;
  line-height: 1;
  flex-shrink: 0;
  user-select: none;
}

.workspace-name {
  font-weight: 600;
  font-size: 0.875rem;
  color: var(--text-color);
}

/* The kind of the workspace, as at its file in the explorer */
.workspace-kind {
  padding: 0.0625rem 0.375rem;
  border-radius: 0.25rem;
  font-size: 0.625rem;
  font-weight: 600;
  line-height: 1.4;
  background: var(--primary-100);
  color: var(--primary-700);
}

.workspace-kind.workspace-kind--cwm {
  background: var(--teal-100, #ccfbf1);
  color: var(--teal-700, #0f766e);
}

/* Like the dot on a changed tab - but a button: clicking it saves */
.workspace-dirty {
  border: none;
  background: transparent;
  padding: 0 2px;
  margin-left: -2px;
  font-size: 0.8rem;
  line-height: 1;
  color: var(--primary-color);
  cursor: pointer;
}

.workspace-dirty:hover:not(:disabled) {
  transform: scale(1.25);
}

.workspace-dirty--saving {
  opacity: 0.5;
  cursor: progress;
}
</style>
