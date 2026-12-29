<script setup lang="ts">
/**
 * Help in the status bar of a CWM workspace: a menu with the CWM 1.1
 * specification of the OMG - the reference the CWM views are built on.
 * Elsewhere it is not shown.
 */
import { ref } from 'tsm:vue'
import { Menu } from 'tsm:primevue'

defineProps<{ visible: () => boolean }>()

/** A page of the OMG, opened in a new tab - a plain link */
const link = (label: string, icon: string, url: string) => ({ label, icon, url, target: '_blank' })

const items = [
  {
    label: 'CWM 1.1 (OMG)',
    items: [
      link('Spezifikation (PDF)', 'pi pi-file-pdf', 'https://www.omg.org/spec/CWM/1.1/PDF'),
      link('Übersicht der Spezifikation', 'pi pi-external-link', 'https://www.omg.org/spec/CWM/1.1/About-CWM'),
    ],
  },
]

const menu = ref<{ toggle(event: Event): void } | null>(null)
</script>

<template>
  <span
    v-if="visible()"
    class="cwm-help"
    role="button"
    tabindex="0"
    aria-haspopup="true"
    data-testid="gene.StatusBar.CwmHelp"
    @click="menu?.toggle($event)"
    @keydown.enter="menu?.toggle($event)"
  ><i class="pi pi-question-circle"></i> Hilfe</span>
  <Menu ref="menu" :model="items" :popup="true" data-testid="gene.StatusBar.CwmHelp.Menu" />
</template>

<style scoped>
.cwm-help {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}
</style>
