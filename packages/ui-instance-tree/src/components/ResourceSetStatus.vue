<script setup lang="ts">
/**
 * The status bar summary of the ResourceSet (concept 4.1a), e.g.
 * „ResourceSet: 2 offen · 3 mitgeladen · 1 ohne Tab“; references not found
 * are added in yellow. Hidden while the set holds no file.
 */
import { computed } from 'tsm:vue'
import { fileStates, summaryOf } from '../composables/resourceSetState'

const summary = computed(() => (fileStates.value.size > 0 ? summaryOf(fileStates.value) : null))
</script>

<template>
  <span v-if="summary" class="rs-status" data-testid="gene.StatusBar.ResourceSet">
    {{ summary.text }}<span v-if="summary.notFound > 0" class="rs-status__missing"> · {{ summary.notFound }} nicht gefunden</span>
  </span>
</template>

<style scoped>
.rs-status__missing {
  color: var(--p-yellow-500, #eab308);
}
</style>
