<script setup lang="ts">
/**
 * "Add Child" (#104): on the left the fields of the selected object that
 * take a child (ownedElement, taggedValue …), on the right the classes of
 * the chosen field. First what the metamodel intends for the field
 * ("Vorgesehen", from the container's OCL constraints), then one group per
 * model - the models of the hosting view first and open, the others folded.
 * A search covers name, caption and package path.
 *
 * A component of its own: typing re-renders the dialog only, not the tree
 * that opened it.
 *
 * "New Instance" uses it too: one option without a field (`ref` null), the
 * classes of the project's metamodels, grouped the same way.
 */
import { computed, ref, watch } from 'tsm:vue'
import { Dialog, InputText } from 'tsm:primevue'
import type { EClass, EReference } from '@emfts/core'
import type { ChildOption, ClassInfo } from '../composables/childHints'

const props = defineProps<{
  visible: boolean
  options: ChildOption[]
  /** The field shown first; the first option when null */
  start: EReference | null
  /** "Model: Schulwesen" */
  target: string
  /** Default "Element hinzufügen" */
  header?: string
  /** The word before the target - default "unter" */
  targetPrefix?: string
}>()

const emit = defineEmits<{
  'update:visible': [value: boolean]
  choose: [eClass: EClass, ref: EReference | null]
}>()

interface ClassGroup { model: string; title: string; classes: ClassInfo[]; preferred: boolean; intended: boolean }

/** Key of the "Vorgesehen" group - no model name starts with @ */
const INTENDED_GROUP = '@intended'

const field = ref<EReference | null>(null)
const query = ref('')
/** The search as applied - a moment after the last keystroke */
const search = ref('')
const openModels = ref(new Set<string>())

let timer: ReturnType<typeof setTimeout> | null = null
watch(query, value => {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => { search.value = value.trim().toLowerCase() }, 120)
})

// A fresh start on every opening
watch(() => [props.visible, props.options] as const, ([visible]) => {
  if (!visible) return
  query.value = ''
  search.value = ''
  const first = props.start ?? props.options[0]?.ref
  if (first !== undefined) chooseField(first)
}, { immediate: true })

function chooseField(r: EReference | null): void {
  field.value = r
  const option = props.options.find(o => o.ref === r)
  // What the model intends stays open on its own; without it the view's models open
  openModels.value = option?.intended.size
    ? new Set([INTENDED_GROUP])
    : new Set((option?.classes ?? []).filter(i => i.preferred).map(i => i.model))
}

function toggleModel(model: string): void {
  const next = new Set(openModels.value)
  if (next.has(model)) next.delete(model)
  else next.add(model)
  openModels.value = next
}

function matches(info: ClassInfo): boolean {
  return !search.value || info.haystack.includes(search.value)
}

/** Matches per field, for the counts on the left while searching */
const hitsPerField = computed(() => new Map(props.options.map(o => [o.ref, o.classes.filter(matches).length])))

const groups = computed<ClassGroup[]>(() => {
  const option = props.options.find(o => o.ref === field.value)
  if (!option) return []
  const byTitle = (a: ClassInfo, b: ClassInfo) => a.title.localeCompare(b.title, 'de')
  const intended: ClassInfo[] = []
  const models = new Map<string, ClassInfo[]>()
  for (const info of option.classes) {
    if (!matches(info)) continue
    if (option.intended.has(info.eClass)) { intended.push(info); continue }
    const list = models.get(info.model) ?? []
    list.push(info)
    models.set(info.model, list)
  }
  const byModel: ClassGroup[] = [...models.entries()]
    .map(([model, classes]) => ({ model, title: model, classes: classes.sort(byTitle), preferred: classes.some(i => i.preferred), intended: false }))
    .sort((a, b) => Number(b.preferred) - Number(a.preferred) || a.model.localeCompare(b.model, 'de'))
  return intended.length
    ? [{ model: INTENDED_GROUP, title: 'Vorgesehen', classes: intended.sort(byTitle), preferred: false, intended: true }, ...byModel]
    : byModel
})

const total = computed(() => groups.value.reduce((n, g) => n + g.classes.length, 0))
const hasIntended = computed(() => groups.value.some(g => g.intended))

/** A group shows its classes when open - or always while searching */
function isOpen(model: string): boolean {
  return !!search.value || openModels.value.has(model)
}

function choose(info: ClassInfo): void {
  if (props.options.some(o => o.ref === field.value)) emit('choose', info.eClass, field.value)
}
</script>

<template>
  <Dialog
    :visible="visible"
    modal
    :header="header ?? 'Element hinzufügen'"
    :style="{ width: '48rem', maxWidth: '95vw' }"
    @update:visible="emit('update:visible', $event)"
  >
    <div class="klassenauswahl" data-testid="InstanceTree.AddChild">
      <div class="klassenauswahl__ziel">{{ targetPrefix ?? 'unter' }} <b>{{ target }}</b></div>
      <InputText v-model="query" placeholder="Klasse suchen…" class="klassenauswahl__suche" autofocus />
      <div class="klassenauswahl__rumpf">
        <nav v-if="options.length > 1" class="klassenauswahl__felder" aria-label="Feld">
          <button
            v-for="o in options"
            :key="o.name"
            type="button"
            class="klassenauswahl__feld"
            :class="{ aktiv: o.ref === field }"
            :data-testid="`InstanceTree.AddChild.Field@${o.name}`"
            @click="chooseField(o.ref)"
          >
            <span>{{ o.name }}</span>
            <span class="klassenauswahl__anzahl">{{ hitsPerField.get(o.ref) ?? 0 }}</span>
          </button>
        </nav>
        <div class="klassenauswahl__liste">
          <template v-for="g in groups" :key="g.model">
            <button
              type="button"
              class="klassenauswahl__gruppe"
              :class="{ bevorzugt: g.preferred, vorgesehen: g.intended }"
              :data-testid="`InstanceTree.AddChild.Model@${g.intended ? 'Intended' : g.model}`"
              :title="g.intended ? 'Was das Metamodell für dieses Feld vorsieht (OCL-Regeln des Containers)' : undefined"
              @click="toggleModel(g.model)"
            >
              <i :class="isOpen(g.model) ? 'pi pi-chevron-down' : 'pi pi-chevron-right'"></i>
              <span class="klassenauswahl__modell">{{ g.title }}</span>
              <span v-if="g.preferred" class="klassenauswahl__marke">diese Ansicht</span>
              <span class="klassenauswahl__anzahl">{{ g.classes.length }}</span>
            </button>
            <template v-if="isOpen(g.model)">
              <button
                v-for="info in g.classes"
                :key="`${info.path}#${info.name}`"
                type="button"
                class="klassenauswahl__eintrag"
                :class="{ bevorzugt: g.intended || info.preferred }"
                :title="info.doc ?? undefined"
                :data-testid="`InstanceTree.AddChild.Class@${info.name}`"
                @click="choose(info)"
              >
                <img v-if="info.icon?.iconDataUrl" :src="info.icon.iconDataUrl" class="klassenauswahl__icon klassenauswahl__icon--img" alt="" />
                <i v-else :class="info.icon?.iconClass || 'pi pi-file'" class="klassenauswahl__icon"></i>
                <span class="klassenauswahl__name">{{ info.title }}</span>
                <span v-if="info.caption" class="klassenauswahl__klasse">{{ info.name }}</span>
                <span class="klassenauswahl__paket">{{ info.path }}</span>
              </button>
            </template>
          </template>
          <div v-if="groups.length === 0" class="klassenauswahl__leer">Keine Klasse passt zu „{{ search }}"</div>
        </div>
      </div>
      <div class="klassenauswahl__fuss">
        <span class="klassenauswahl__legende">
          <b>Fett</b>: {{ hasIntended ? 'vom Metamodell für dieses Feld vorgesehen, oder ' : '' }}Hauptelement dieser Ansicht
        </span>
        <span class="klassenauswahl__zaehler">{{ total }} Klassen</span>
      </div>
    </div>
  </Dialog>
</template>

<style scoped>
/* "Add Child" dialog (#104) */
.klassenauswahl {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.klassenauswahl__ziel {
  font-size: 0.85rem;
  color: var(--text-color-secondary, #6c757d);
}

.klassenauswahl__suche {
  width: 100%;
}

.klassenauswahl__rumpf {
  display: flex;
  gap: 0.5rem;
  height: 26rem;
  min-height: 0;
}

.klassenauswahl__felder {
  flex: 0 0 11rem;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  border: 1px solid var(--surface-border, #dee2e6);
  border-radius: 6px;
}

.klassenauswahl__feld {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.45rem 0.6rem;
  background: none;
  border: none;
  border-bottom: 1px solid var(--surface-border, #dee2e6);
  text-align: left;
  cursor: pointer;
  font: inherit;
  color: inherit;
}

.klassenauswahl__feld.aktiv {
  background: color-mix(in srgb, var(--primary-color, #6366f1) 12%, transparent);
  font-weight: 600;
}

.klassenauswahl__liste {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  overflow-x: hidden;
  border: 1px solid var(--surface-border, #dee2e6);
  border-radius: 6px;
}

.klassenauswahl__gruppe {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.4rem 0.6rem;
  background: var(--surface-ground, #f8f9fa);
  border: none;
  border-bottom: 1px solid var(--surface-border, #dee2e6);
  text-align: left;
  cursor: pointer;
  font: inherit;
  font-size: 0.85rem;
  color: inherit;
}

.klassenauswahl__gruppe .pi {
  font-size: 0.7rem;
  color: var(--text-color-secondary, #6c757d);
}

.klassenauswahl__modell {
  font-weight: 600;
}

.klassenauswahl__marke {
  font-size: 0.7rem;
  padding: 0 0.4rem;
  border-radius: 999px;
  color: var(--primary-color, #6366f1);
  border: 1px solid color-mix(in srgb, var(--primary-color, #6366f1) 40%, transparent);
}

.klassenauswahl__anzahl {
  margin-left: auto;
  font-size: 0.75rem;
  color: var(--text-color-secondary, #6c757d);
}

.klassenauswahl__eintrag {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  padding: 0.4rem 0.7rem 0.4rem 1.6rem;
  background: none;
  border: none;
  border-bottom: 1px solid var(--surface-border, #dee2e6);
  text-align: left;
  cursor: pointer;
  font: inherit;
  color: inherit;
}

.klassenauswahl__eintrag:hover,
.klassenauswahl__eintrag:focus-visible,
.klassenauswahl__feld:hover,
.klassenauswahl__gruppe:hover {
  background: var(--surface-hover, rgba(0, 0, 0, 0.04));
}

/* The class's icon as in the tree; centered on the line, the name beside it */
.klassenauswahl__icon {
  flex-shrink: 0;
  align-self: center;
  width: 1rem;
  height: 1rem;
  font-size: 0.875rem;
  color: var(--text-color-secondary, #6c757d);
}

.klassenauswahl__icon--img {
  object-fit: contain;
}

:root.p-dark .klassenauswahl__icon--img,
.dark-theme .klassenauswahl__icon--img {
  filter: invert(0.85);
}

.klassenauswahl__name { font-weight: 400; }

/* The class name beside its caption */
.klassenauswahl__klasse {
  font-size: 0.78rem;
  color: var(--text-color-secondary, #6c757d);
}

.klassenauswahl__gruppe.vorgesehen {
  background: color-mix(in srgb, var(--primary-color, #6366f1) 10%, var(--surface-ground, #f8f9fa));
}
.klassenauswahl__eintrag.bevorzugt .klassenauswahl__name { font-weight: 600; }

/* Der Paketpfad steht gedämpft daneben: Er unterscheidet gleichnamige
   Klassen, soll den Namen aber nicht überlagern. */
.klassenauswahl__paket {
  margin-left: auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.8rem;
  color: var(--text-color-secondary, #6c757d);
}

.klassenauswahl__leer,
.klassenauswahl__zaehler {
  padding: 0.5rem 0.7rem;
  font-size: 0.8rem;
  color: var(--text-color-secondary, #6c757d);
}

.klassenauswahl__zaehler { padding: 0; text-align: right; }

.klassenauswahl__fuss {
  display: flex;
  align-items: baseline;
  gap: 1rem;
}

.klassenauswahl__legende {
  font-size: 0.78rem;
  color: var(--text-color-secondary, #6c757d);
}

.klassenauswahl__fuss .klassenauswahl__zaehler {
  margin-left: auto;
}
</style>
