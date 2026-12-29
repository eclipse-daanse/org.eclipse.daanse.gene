<script setup lang="ts">
/**
 * "In which resource?" - asked when the workspace overview leads into an
 * aspect. Every resource of the workspace is offered, those without anything
 * of the aspect too: that is where something new is to be created. Or a new
 * resource, from one of the workspace's templates - created, then gone on in.
 */
import { ref, watch } from 'tsm:vue'
import { Dialog } from 'tsm:primevue'

export interface ResourceOption {
  /** The file, as the resource's URI names it; empty: all resources */
  path: string
  /** How many of the aspect's elements it holds */
  count: number
  resource: any
}

const props = defineProps<{
  visible: boolean
  /** e.g. "Verantwortliche" */
  title: string
  options: readonly ResourceOption[]
  /** The templates a new resource may come from; none: no new resource offered */
  templates?: ReadonlyArray<{ id: string; label: string; icon?: string }>
  /** Why creating the new resource failed */
  error?: string | null
  /** The new resource is being created */
  busy?: boolean
}>()

const emit = defineEmits<{
  'update:visible': [visible: boolean]
  choose: [option: ResourceOption]
  create: [templateId: string, name: string]
}>()

const fileName = (path: string) => (path ? path.split('/').pop() || path : 'Alle Ressourcen')

function choose(option: ResourceOption): void {
  emit('choose', option)
  emit('update:visible', false)
}

/* The new resource: a name and, when there are several, the template */
const creating = ref(false)
const newName = ref('')
const templateId = ref<string | null>(null)

// Each time the dialog opens it starts with the list
watch(() => props.visible, on => { if (on) { creating.value = false; newName.value = ''; templateId.value = null } })

function create(): void {
  const name = newName.value.trim()
  const id = templateId.value ?? props.templates?.[0]?.id
  if (!name || !id || props.busy) return
  emit('create', id, name)
}
</script>

<template>
  <Dialog
    :visible="visible"
    modal
    :header="`${title} — in welcher Ressource?`"
    :style="{ width: '28rem' }"
    data-testid="cwm.Map.ResourceChoice"
    @update:visible="emit('update:visible', $event)"
  >
    <p v-if="!options.length" class="none">Der Workspace hat noch keine Ressourcen.</p>
    <ul v-else class="choices">
      <li v-for="o in options" :key="o.path">
        <button type="button" class="choice" :class="{ all: !o.path }" :title="o.path || 'Alle Ressourcen des Workspaces'" :data-testid="`cwm.Map.ResourceChoice.${o.path ? fileName(o.path) : 'All'}`" @click="choose(o)">
          <i :class="o.path ? 'pi pi-file' : 'pi pi-clone'"></i>
          <span class="name">{{ fileName(o.path) }}</span>
          <span class="path">{{ o.path }}</span>
          <span class="count" :class="{ zero: !o.count }">{{ o.count }}</span>
        </button>
      </li>
    </ul>

    <template v-if="templates?.length">
      <button v-if="!creating" type="button" class="choice new" data-testid="cwm.Map.ResourceChoice.New" @click="creating = true">
        <i class="pi pi-plus"></i>
        <span class="name">Neue Ressource …</span>
      </button>
      <form v-else class="new-form" data-testid="cwm.Map.ResourceChoice.NewForm" @submit.prevent="create">
        <div v-if="templates.length > 1" class="templates">
          <button
            v-for="t in templates"
            :key="t.id"
            type="button"
            class="tpl"
            :class="{ active: (templateId ?? templates[0]?.id) === t.id }"
            :data-testid="`cwm.Map.ResourceChoice.Template@${t.id}`"
            @click="templateId = t.id"
          ><i v-if="t.icon" :class="t.icon"></i> {{ t.label }}</button>
        </div>
        <div class="row">
          <input
            v-model="newName"
            class="p-inputtext p-component name-input"
            placeholder="Name der neuen Ressource"
            autofocus
            data-testid="cwm.Map.ResourceChoice.NewName"
          />
          <button type="submit" class="p-button p-component" :disabled="!newName.trim() || busy" data-testid="cwm.Map.ResourceChoice.Create">
            <i :class="busy ? 'pi pi-spin pi-spinner' : 'pi pi-check'"></i>&nbsp;Anlegen
          </button>
          <button type="button" class="p-button p-component p-button-text p-button-secondary" @click="creating = false">Abbrechen</button>
        </div>
        <p v-if="error" class="error">{{ error }}</p>
      </form>
    </template>
  </Dialog>
</template>

<style scoped>
.choices {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.choice {
  display: grid;
  grid-template-columns: 1rem auto 1fr auto;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.45rem 0.6rem;
  border: 1px solid var(--surface-border);
  border-radius: 6px;
  background: var(--surface-card);
  color: var(--text-color);
  cursor: pointer;
  text-align: left;
}

.choice:hover {
  background: var(--surface-hover);
}

.name {
  font-weight: 600;
}

.choice.all,
.choice.new {
  border-style: dashed;
}

.choice.new {
  margin-top: 0.5rem;
  color: var(--primary-color);
}

.path {
  color: var(--text-color-secondary);
  font-size: 0.8rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.count {
  font-variant-numeric: tabular-nums;
  padding: 0 0.45rem;
  border-radius: 999px;
  background: var(--surface-ground);
}

.count.zero {
  color: var(--text-color-secondary);
}

.none {
  color: var(--text-color-secondary);
}

.new-form {
  margin-top: 0.5rem;
  padding: 0.5rem;
  border: 1px dashed var(--surface-border);
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.templates {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
}

.tpl {
  padding: 0.1rem 0.55rem;
  border-radius: 999px;
  border: 1px solid var(--surface-border);
  background: var(--surface-card);
  color: var(--text-color-secondary);
  cursor: pointer;
  font-size: 0.8rem;
}

.tpl.active {
  border-color: var(--primary-color);
  color: var(--primary-color);
}

.row {
  display: flex;
  gap: 0.4rem;
  align-items: center;
}

.name-input {
  flex: 1 1 auto;
  min-width: 0;
}

.error {
  margin: 0;
  color: var(--red-500, #dc2626);
  font-size: 0.85rem;
}
</style>
