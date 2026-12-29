<script setup lang="ts">
/**
 * The view filter of the CWM tabs, in the toolbar's popover: the instance
 * editor's filter menu, but for the scope "cwm" - choosing a view here does
 * not filter the instance editor's tree, and the other way round.
 */
import { inject } from 'tsm:vue'
import { CWM_VIEW_SCOPE } from '../composables/toolbar'

const tsm = inject<any>('tsm')
const ViewFilterPopover = tsm?.getService('ui.instance-tree.components')?.ViewFilterPopover ?? null
</script>

<template>
  <component :is="ViewFilterPopover" v-if="ViewFilterPopover" :scope="CWM_VIEW_SCOPE" />
</template>
