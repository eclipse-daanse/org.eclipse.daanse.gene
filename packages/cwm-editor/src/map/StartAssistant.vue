<script setup lang="ts">
/**
 * The start assistant for a new model: three pages - name and purpose, the
 * stations of the project, the scaffolding to begin with (standard data
 * types, a handbook, a first responsible party). "Fertig" writes it all at
 * once; afterwards the map takes over.
 */
import { computed, ref, toRaw } from 'tsm:vue'
import { Dialog, InputText, Textarea, Checkbox, Button } from 'tsm:primevue'
import { STATIONS, TAG_STATIONS } from './stations'
import { setByName } from '../composables/creation'
import { setTag } from '../composables/taggedValues'
import { createDescription, createNamed, createStandardDataTypes, describeDefaults, BUSINESSINFO_NS } from '../model/guide'
import { attr } from '../composables/documentation'

const props = defineProps<{
  /** The model the assistant fills */
  model: any
}>()

/** finish: the host runs `apply` as one change of its document, then closes */
const emit = defineEmits<{ finish: []; close: [] }>()

const visible = ref(true)
const page = ref(0)
const PAGES = ['Modell', 'Aspekte', 'Grundgerüst']

const name = ref(String(attr(props.model, 'name') ?? '') || 'Neues Modell')
const purpose = ref('')
const stations = ref<string[]>(STATIONS.filter(s => !s.optional).map(s => s.id))
const withTypes = ref(true)
const withHandbook = ref(true)
const party = ref('')

const canFinish = computed(() => name.value.trim().length > 0 && stations.value.length > 0)

function toggleStation(id: string, on: boolean): void {
  stations.value = on ? [...new Set([...stations.value, id])] : stations.value.filter(x => x !== id)
}

/** Everything in one go; the caller wraps it in a change */
function apply(): void {
  const m = toRaw(props.model)
  setByName(m, 'name', name.value.trim())
  setTag(m, TAG_STATIONS, stations.value.join(','))
  if (purpose.value.trim()) {
    const d = createDescription(m, 'Zweck')
    if (d) setByName(d, 'body', purpose.value.trim())
  }
  if (withHandbook.value) {
    const h = createNamed(m, 'ownedElement', BUSINESSINFO_NS, 'Description', 'Handbuch')
    if (h) {
      describeDefaults(h)
      setByName(h, 'body', `# ${name.value.trim()}\n\n`)
      for (const chapter of ['Einleitung', 'Fachliches Modell', 'Datenbanken', 'Auswertung']) {
        const c = createNamed(h, 'ownedElement', BUSINESSINFO_NS, 'Description', chapter)
        if (c) describeDefaults(c)
      }
    }
  }
  if (withTypes.value) createStandardDataTypes(m)
  if (party.value.trim()) {
    const p = createNamed(m, 'ownedElement', BUSINESSINFO_NS, 'ResponsibleParty', party.value.trim())
    if (p) {
      setByName(p, 'responsibility', 'Fachliche Verantwortung')
      const me = p.eClass().getEStructuralFeature('modelElement')
      if (me) p.eGet(me).add(m)
    }
  }
}

function finish(): void {
  visible.value = false
  emit('finish')
}

defineExpose({ apply })
</script>

<template>
  <Dialog v-model:visible="visible" header="Neues Modell einrichten" modal :style="{ width: '40rem' }" data-testid="cwm.Map.Assistant" @hide="emit('close')">
    <nav class="steps">
      <span v-for="(p, i) in PAGES" :key="p" class="step" :class="{ active: i === page, done: i < page }">{{ i + 1 }} {{ p }}</span>
    </nav>

    <section v-if="page === 0" class="page" data-testid="cwm.Map.Assistant.Page1">
      <label>Name des Modells
        <InputText v-model="name" class="wide" autofocus data-testid="cwm.Map.Assistant.Name" />
      </label>
      <label>Zweck (wird die erste Beschreibung des Modells)
        <Textarea v-model="purpose" class="wide" rows="4" placeholder="Wofür ist die Landschaft, wer nutzt sie, was soll sie leisten?" data-testid="cwm.Map.Assistant.Purpose" />
      </label>
    </section>

    <section v-else-if="page === 1" class="page" data-testid="cwm.Map.Assistant.Page2">
      <p class="hint">Welche Aspekte gehören zu diesem Projekt? Abgewählte erscheinen nicht auf der Landkarte und lassen sich später über das Zahnrad dazunehmen.</p>
      <ul class="stations">
        <li v-for="s in STATIONS" :key="s.id">
          <Checkbox :model-value="stations.includes(s.id)" binary :input-id="`st-${s.id}`" :data-testid="`cwm.Map.Assistant.Station.${s.id}`" @update:model-value="toggleStation(s.id, $event)" />
          <label :for="`st-${s.id}`"><i :class="s.icon"></i> <b>{{ s.group ? `${s.group.title}: ${s.title}` : s.title }}</b><span v-if="s.optional" class="about">(optional)</span> <span class="about">{{ s.about }}</span></label>
        </li>
      </ul>
    </section>

    <section v-else class="page" data-testid="cwm.Map.Assistant.Page3">
      <p class="hint">Womit das Modell beginnt:</p>
      <label class="row"><Checkbox v-model="withTypes" binary input-id="gs-types" data-testid="cwm.Map.Assistant.Types" /> <span>Paket „datatypes“ mit String, Integer, Boolean, Decimal, Date</span></label>
      <label class="row"><Checkbox v-model="withHandbook" binary input-id="gs-handbook" data-testid="cwm.Map.Assistant.Handbook" /> <span>Handbuch mit den Kapiteln Einleitung, Fachliches Modell, Datenbanken, Auswertung</span></label>
      <label>Erste Verantwortliche Partei (Fachbereich oder Person, optional)
        <InputText v-model="party" class="wide" placeholder="z. B. Fachdienst Bildung" data-testid="cwm.Map.Assistant.Party" />
      </label>
    </section>

    <template #footer>
      <Button label="Abbrechen" severity="secondary" text @click="visible = false" />
      <Button v-if="page > 0" label="Zurück" severity="secondary" @click="page--" />
      <Button v-if="page < PAGES.length - 1" label="Weiter" :disabled="page === 0 && !name.trim()" data-testid="cwm.Map.Assistant.Next" @click="page++" />
      <Button v-else label="Fertig" :disabled="!canFinish" data-testid="cwm.Map.Assistant.Finish" @click="finish" />
    </template>
  </Dialog>
</template>

<style scoped>
.steps {
  display: flex;
  gap: 1rem;
  margin-bottom: 1rem;
  font-size: 0.8rem;
}

.step {
  color: var(--text-color-secondary);
}

.step.active {
  color: var(--primary-color);
  font-weight: 600;
}

.step.done {
  color: var(--text-color);
}

.page {
  display: flex;
  flex-direction: column;
  gap: 0.8rem;
  min-height: 14rem;
}

.page label {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  font-size: 0.85rem;
}

.page label.row {
  flex-direction: row;
  align-items: center;
  gap: 0.5rem;
}

.wide {
  width: 100%;
}

.hint {
  margin: 0;
  color: var(--text-color-secondary);
  font-size: 0.82rem;
}

.stations {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.stations li {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.stations label {
  flex-direction: row;
  align-items: baseline;
  gap: 0.4rem;
}

.about {
  color: var(--text-color-secondary);
  font-size: 0.75rem;
}
</style>
