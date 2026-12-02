<script setup lang="ts">
/**
 * Head of a CWM view (PH-6): the hierarchy breadcrumb to the context object,
 * the flow breadcrumb of visited objects, the jumps up/back/forward and
 * "set as context object". The context view and the modeling view share it;
 * the tab adds its switches through the slot.
 */
import { computed } from 'tsm:vue'
import { contextPath, contextUp, displayName, isResource, siblingOf } from '../composables/contextView'
import { className } from '../composables/documentation'

const props = defineProps<{
  contextObject: any
  selected: any
  visited: any[]
  testId: string
}>()

const emit = defineEmits<{
  'set-context': [object: any]
  select: [object: any]
}>()

const hierarchy = computed(() => (props.contextObject ? [...contextPath(props.contextObject), props.contextObject] : []))
const up = computed(() => contextUp(props.contextObject))
const back = computed(() => (props.contextObject ? siblingOf(props.contextObject, -1) : null))
const forward = computed(() => (props.contextObject ? siblingOf(props.contextObject, 1) : null))
const canSetContext = computed(() => !!props.selected && props.selected !== props.contextObject)

function label(o: any): string {
  return isResource(o) ? `Datei ${displayName(o)}: alle Wurzelelemente` : `${className(o)} ${displayName(o)}`
}
</script>

<template>
  <div class="header" :data-testid="testId">
    <nav class="crumbs" :data-testid="`${testId}.HierarchyBreadcrumb`" data-wire-kind="NAV">
      <template v-for="(o, i) in hierarchy" :key="i">
        <span v-if="i > 0" class="sep">›</span>
        <a class="crumb" :class="{ current: o === contextObject }" :title="label(o)" @click="emit('set-context', o)">{{ displayName(o) }}</a>
      </template>
    </nav>
    <nav class="crumbs flow" :data-testid="`${testId}.FlowBreadcrumb`" data-wire-kind="NAV">
      <span class="muted">zuletzt:</span>
      <template v-for="(o, i) in visited" :key="i">
        <span v-if="i > 0" class="sep">›</span>
        <a class="crumb" :class="{ current: o === selected }" :title="label(o)" @click="emit('select', o)">{{ displayName(o) }}</a>
      </template>
    </nav>
    <div class="jumps" :data-testid="`${testId}.Jumps`" data-wire-kind="CONTROL">
      <button type="button" :disabled="!up" :title="up ? label(up) : ''" @click="emit('set-context', up)">▲ oben</button>
      <button type="button" :disabled="!back" :title="back ? label(back) : ''" @click="emit('set-context', back)">◀ zurück</button>
      <button type="button" :disabled="!forward" :title="forward ? label(forward) : ''" @click="emit('set-context', forward)">▶ vor</button>
    </div>
    <button
      type="button"
      class="set-context"
      :data-testid="`${testId}.SetContext`"
      data-wire-kind="CONTROL"
      :disabled="!canSetContext"
      @click="emit('set-context', selected)"
    >Als Kontextobjekt setzen</button>
    <!-- Switches the tab adds, such as the mode and the glossary -->
    <slot />
  </div>
</template>

<style scoped>
.header {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1rem;
  padding: 0.5rem 0.75rem;
  background: var(--surface-ground);
  border-bottom: 1px solid var(--surface-border);
  font-size: 0.8rem;
}

.crumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.3rem;
  min-width: 0;
}

.crumbs.flow {
  flex: 1 1 auto;
}

.crumb {
  cursor: pointer;
  color: var(--primary-color);
}

.crumb:hover {
  text-decoration: underline;
}

.crumb.current {
  color: var(--text-color);
  font-weight: 600;
}

.sep,
.muted {
  color: var(--text-color-secondary);
}

.jumps {
  display: flex;
  gap: 0.25rem;
}

.header button {
  font: inherit;
  font-size: 0.75rem;
  padding: 0.15rem 0.5rem;
  border: 1px solid var(--surface-border);
  border-radius: 3px;
  background: transparent;
  color: var(--text-color);
  cursor: pointer;
}

.header button:disabled {
  opacity: 0.45;
  cursor: default;
}
</style>
