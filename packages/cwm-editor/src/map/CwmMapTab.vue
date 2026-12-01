<script setup lang="ts">
/**
 * The map of a CWM model (prototype): the aspects of the model side by
 * side, none first, with their state and the gaps the rules found. The map only orients - a
 * station opens its editor at its main object, a gap the editor of its
 * station at the element it names; "Gesamtansicht" opens the CWM
 * documentation editor.
 *
 * The other editor gets the model as it stands here, unsaved changes
 * included: the document is written to text and loaded there.
 */
import { computed, inject, onBeforeUnmount, provide, ref, shallowRef, toRaw, watch } from 'tsm:vue'
import { assess, OVERVIEW_EDITOR, TAG_STATIONS, type Gap, type StationResult } from './stations'
import StartAssistant from './StartAssistant.vue'
import { registerMapTools } from './mapToolbar'
import { className, many } from '../composables/documentation'
import { displayName } from '../composables/contextView'
import { setTag } from '../composables/taggedValues'
import { setCreatedHook } from '../composables/creation'
import { backendDefaults } from '../composables/fieldDefaults'
import { applyBackendDefaults } from '../composables/rowContent'

const props = defineProps<{ tabId: string }>()

const tsm = inject<any>('tsm')
const trees = tsm?.getService('ui.instance-tree.composables')
const contexts = tsm?.getService('ui.instance-tree.context')

const tabDocument = trees?.instanzTabDokument?.(props.tabId)
const ctx = tabDocument && contexts?.createInstanceContext ? contexts.createInstanceContext(tabDocument.instance) : null
if (ctx && contexts?.EDITOR_CONTEXT_KEY) provide(contexts.EDITOR_CONTEXT_KEY, ctx)


const resource = shallowRef<any>(null)
watch(() => tabDocument?.resources?.value, list => { resource.value = list?.[0] ?? null }, { immediate: true })

// New objects (the assistant's) get their xmi:id and the backend defaults like everywhere else
setCreatedHook(o => {
  trees?.assignXmiId?.(o)
  applyBackendDefaults(o, backendDefaults(o))
})

function change(write: () => void): void {
  write()
  ctx?.markDirty?.()
  ctx?.triggerUpdate?.()
}

const version = computed<number>(() => ctx?.version?.value ?? 0)
const refreshTick = ref(0)

const map = computed(() => {
  void version.value
  void refreshTick.value
  return resource.value ? assess(resource.value) : null
})

/** The model's head: its name, purpose (first description about it) and parties */
const head = computed(() => {
  void version.value
  const root = many(toRaw(resource.value)?.getContents?.())[0] ?? null
  if (!root) return null
  const all: any[] = []
  const walk = (o: any) => { all.push(o); for (const c of many(toRaw(o).eContents?.())) walk(c) }
  walk(root)
  const parties = all.filter(o => className(o) === 'ResponsibleParty').map(displayName).filter(Boolean)
  const purpose = all.find(o => className(o) === 'Description' && many(o.eGet(o.eClass().getEStructuralFeature('modelElement'))).some((t: any) => toRaw(t) === toRaw(root)))
  return { name: displayName(root), kind: className(root), purpose: purpose ? String(purpose.eGet(purpose.eClass().getEStructuralFeature('body')) ?? '').slice(0, 160) : '', parties, root }
})

/** A model that holds nothing yet: the assistant and the import are offered */
const empty = computed(() => {
  void version.value
  const root = head.value?.root
  return !!root && many(toRaw(root).eContents?.()).length === 0
})

/* ── leaving the map: into an editor, at an object ─────────────── */

/** The file the tab shows: its path from the tab id (`cwm-map:<path>`) */
const filePath = props.tabId.replace(/^cwm-map:/, '')
const EDITOR_NAMES: Record<string, string> = { 'cwm': 'CWM-Dokumentation', 'cwm-model': 'CWM-Modell', 'cwm-parties': 'CWM-Verantwortliche', 'cwm-taxonomy': 'CWM-Taxonomie', 'cwm-classes': 'CWM-Klassen', 'cwm-data': 'CWM-Datenbanken', 'cwm-orm': 'CWM-Relationales-Mapping', 'cwm-architecture': 'CWM-Architektur', 'cwm-changes': 'CWM-Change-Requests', 'cwm-measures': 'CWM-Measures', 'cwm-handbook': 'CWM-Handbuch', 'cwm-files': 'CWM-Files', 'cwm-rolap': 'CWM-ROLAP-Mapping', 'cwm-governance': 'CWM-Governance', 'cwm-units': 'CWM-Units', 'cwm-geo': 'CWM-Geodaten', 'cwm-sensinact': 'CWM-sensiNact', 'cwm-transformation': 'CWM-Transformation' }

/**
 * Opens the file in another editor and selects the object there. The CWM
 * views of one file share one model, so the other editor works on the model
 * as it stands here, unsaved changes included. The text is handed over only
 * for an editor outside that sharing, which loads it as a copy; when the map
 * had unsaved changes, that copy is marked unsaved too.
 */
async function openIn(editorId: string, object: any | null): Promise<void> {
  const res = toRaw(resource.value)
  if (!res) return
  const art = tsm?.getService('gene.editor.context')?.alleEditorArten?.().find((a: any) => a.id === editorId)
  if (!art?.open) return
  const fragment = object ? res.getURIFragment?.(toRaw(object)) ?? null : null
  const dirty = !!res.isModified?.()
  const content: string = res.saveToString()
  await art.open({ name: filePath.split('/').pop() ?? filePath, path: filePath }, content)
  const target = trees?.instanzTabDokument?.(`${editorId}:${filePath}`)
  const targetRes = toRaw(target?.resources?.value?.[0] ?? null)
  if (!targetRes) return
  if (dirty) { targetRes.setModified?.(true); target.instance.markResourceDirty?.(targetRes) }
  const obj = fragment ? targetRes.getEObject?.(fragment) : null
  if (obj) {
    // The tree's node cache fills when read; select once the tab has drawn
    setTimeout(() => {
      void target.instance.treeNodes?.value
      target.instance.selectObject?.(obj)
    }, 50)
  }
}

function openStation(s: StationResult): void {
  void openIn(s.editor, s.entry ?? head.value?.root)
}

/** A gap opens the editor of its station, at the element it names */
function openGap(g: Gap): void {
  const station = map.value?.stations.find(s => s.id === g.station)
  void openIn(station?.editor ?? OVERVIEW_EDITOR, g.object)
}

function openOverview(): void {
  void openIn(OVERVIEW_EDITOR, head.value?.root)
}

const STATE_LABEL: Record<string, string> = { empty: 'nicht begonnen', partial: 'in Arbeit', complete: 'vollständig' }

/**
 * The cards: one per aspect of the project, a group's aspects together on
 * one card. Aspects left out of the project do not show; a group shows as
 * long as one of its parts belongs to the project.
 */
interface Card {
  key: string
  title: string
  icon: string
  group: StationResult['group']
  members: StationResult[]
  state: StationResult['state']
}

const cards = computed<Card[]>(() => {
  const out: Card[] = []
  const byGroup = new Map<string, Card>()
  for (const s of map.value?.stations ?? []) {
    if (!s.included) continue
    if (!s.group) {
      out.push({ key: s.id, title: s.title, icon: s.icon, group: null, members: [s], state: s.state })
      continue
    }
    let card = byGroup.get(s.group.id)
    if (!card) {
      card = { key: s.group.id, title: s.group.title, icon: s.group.icon, group: s.group, members: [], state: 'empty' }
      byGroup.set(s.group.id, card)
      out.push(card)
    }
    card.members.push(s)
  }
  for (const card of byGroup.values()) {
    const states = card.members.map(m => m.state)
    card.state = states.every(x => x === 'complete') ? 'complete' : states.every(x => x === 'empty') ? 'empty' : 'partial'
  }
  return out
})

/* Begun aspects as cards; the ones not begun as a compact list below them, so a full project stays readable */
const activeCards = computed(() => cards.value.filter(c => c.state !== 'empty'))
const pendingCards = computed(() => cards.value.filter(c => c.state === 'empty'))

const BUTTON_LABEL: Record<string, string> = { empty: 'Starten', partial: 'Weiter hier', complete: 'Öffnen' }

/* ── the project's stations: chosen in the assistant, changed with the gear ── */

const assistant = ref(false)
const settings = ref(false)

function setIncluded(id: string, on: boolean): void {
  const m = map.value
  const root = head.value?.root
  if (!m || !root) return
  const ids = m.stations.filter(s => (s.id === id ? on : s.included)).map(s => s.id)
  change(() => setTag(root, TAG_STATIONS, ids.join(',')))
}

/** The card's conditions, expanded per station */
const openConditions = ref(new Set<string>())
function toggleConditions(id: string): void {
  const next = new Set(openConditions.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  openConditions.value = next
}

/** The gaps list, limited; "alle" shows everything */
const showAllGaps = ref(false)
const gapsShown = computed(() => (map.value ? (showAllGaps.value ? map.value.gaps : map.value.gaps.slice(0, 12)) : []))

/* The assistant writes through `apply`; this wraps it as one change of the document */
const assistantRef = ref<{ apply: () => void } | null>(null)
function assistantDone(): void {
  change(() => assistantRef.value?.apply())
  assistant.value = false
  refreshTick.value++
}

onBeforeUnmount(registerMapTools(props.tabId, { refresh: () => { refreshTick.value++ } }))
</script>

<template>
  <div v-if="ctx" class="cwm-map-tab" data-testid="cwm.MapEditor">
        <div class="map" data-testid="cwm.Map">
          <template v-if="map && head">
            <header class="head" data-testid="cwm.Map.Head">
              <div class="title-row">
                <i class="pi pi-map"></i>
                <h2>Landkarte: {{ head.kind }} „{{ head.name }}“</h2>
                <span class="spacer"></span>
                <div class="overall" :title="`${map.percent} % der Prüfungen bestanden`">
                  <div class="bar"><div class="fill" :style="{ width: `${map.percent}%` }"></div></div>
                  <span class="pct" data-testid="cwm.Map.Percent">{{ map.percent }} %</span>
                </div>
                <button type="button" class="overview" title="Das ganze Modell in der CWM-Dokumentation" data-testid="cwm.Map.Overview" @click="openOverview"><i class="pi pi-book"></i> Gesamtansicht</button>
                <button type="button" class="gear" :class="{ active: settings }" title="Aspekte dieses Projekts" data-testid="cwm.Map.Settings" @click="settings = !settings"><i class="pi pi-cog"></i></button>
              </div>
              <div class="meta">
                <span v-if="head.purpose"><b>Zweck:</b> {{ head.purpose }}</span>
                <span v-else class="muted">Zweck: noch nicht beschrieben</span>
                <span><b>Verantwortlich:</b> {{ head.parties.length ? head.parties.slice(0, 4).join(', ') : '–' }}</span>
              </div>
              <div v-if="empty" class="entries">
                <button type="button" class="entry" data-testid="cwm.Map.Start" @click="assistant = true"><i class="pi pi-sparkles"></i> Grüne Wiese: Startassistent</button>
                <button type="button" class="entry" disabled title="Import einer Datenbank: kommt noch"><i class="pi pi-download"></i> Bestand: Datenbank importieren</button>
              </div>
            </header>

            <div v-if="settings" class="settings" data-testid="cwm.Map.Settings.Panel">
              <span class="hint">Aspekte dieses Projekts (am Modell gespeichert):</span>
              <label v-for="s in map.stations" :key="s.id" class="choice">
                <input type="checkbox" :checked="s.included" :data-testid="`cwm.Map.Settings.${s.id}`" @change="setIncluded(s.id, ($event.target as HTMLInputElement).checked)" />
                {{ s.group ? `${s.group.title}: ${s.title}` : s.title }}<span v-if="s.optional" class="muted"> (optional)</span>
              </label>
            </div>

            <!-- the aspects, side by side; a group is one card with its parts -->
            <section class="stations" data-testid="cwm.Map.Stations">
              <article
                v-for="card in activeCards"
                :key="card.key"
                class="station"
                :class="[card.state, { group: !!card.group }]"
                :data-testid="`cwm.Map.Card.${card.key}`"
              >
                <header>
                  <i :class="card.icon"></i>
                  <h3>{{ card.title }}</h3>
                  <span class="state" :class="card.state">{{ STATE_LABEL[card.state] }}</span>
                </header>
                <template v-for="s in card.members" :key="s.id">
                <!-- A part not begun: one line, the description as tooltip -->
                <section
                  v-if="card.group && s.state === 'empty'"
                  class="part sub compact empty"
                  :title="s.about"
                  :data-testid="`cwm.Map.Station.${s.id}`"
                >
                  <div class="part-head">
                    <i :class="s.icon"></i>
                    <h4>{{ s.title }}</h4>
                    <button type="button" class="go empty" :title="`öffnet ${EDITOR_NAMES[s.editor] ?? s.editor}`" :data-testid="`cwm.Map.Station.${s.id}.Go`" @click="openStation(s)">{{ BUTTON_LABEL.empty }}</button>
                  </div>
                </section>
                <section
                  v-else
                  class="part"
                  :class="[s.state, { sub: !!card.group }]"
                  :data-testid="`cwm.Map.Station.${s.id}`"
                >
                  <div v-if="card.group" class="part-head">
                    <i :class="s.icon"></i>
                    <h4>{{ s.title }}</h4>
                    <span class="state" :class="s.state">{{ STATE_LABEL[s.state] }}</span>
                  </div>
                  <p class="about">{{ s.about }}</p>
                  <!-- "Fertig, wenn …": the conditions and how they stand -->
                  <div v-if="s.conditions.length" class="conditions" :data-testid="`cwm.Map.Station.${s.id}.Conditions`">
                    <button type="button" class="link" @click="toggleConditions(s.id)">
                      Fertig, wenn … <span v-if="s.state !== 'empty'" class="cond-sum">{{ s.conditions.filter(c => c.ok).length }}/{{ s.conditions.length }}</span>
                      <i :class="openConditions.has(s.id) ? 'pi pi-angle-up' : 'pi pi-angle-down'"></i>
                    </button>
                    <ul v-if="openConditions.has(s.id)">
                      <li v-for="c in s.conditions" :key="c.label" :class="{ ok: c.ok }">
                        <i :class="c.ok ? 'pi pi-check' : 'pi pi-times'"></i>
                        <span>{{ c.label }}</span>
                        <span v-if="!c.ok" class="cond-count">{{ c.failing }} von {{ c.total }} fehlen</span>
                        <span v-else-if="c.total" class="cond-count">{{ c.total }} geprüft</span>
                        <span v-else class="cond-count">noch nichts da</span>
                      </li>
                    </ul>
                  </div>
                  <ul class="counts">
                    <li v-for="c in s.counts" :key="c.label"><b>{{ c.value }}</b> {{ c.label }}</li>
                  </ul>
                  <ul v-if="s.gaps.length" class="gaps">
                    <li v-for="(g, gi) in s.gaps.slice(0, 3)" :key="gi"><a @click="openGap(g)">{{ g.message }}</a></li>
                    <li v-if="s.gaps.length > 3" class="more">+{{ s.gaps.length - 3 }} weitere</li>
                  </ul>
                  <footer>
                    <button type="button" class="go" :class="s.state" :title="`öffnet ${EDITOR_NAMES[s.editor] ?? s.editor}`" :data-testid="`cwm.Map.Station.${s.id}.Go`" @click="openStation(s)">
                      {{ BUTTON_LABEL[s.state] }} <i v-if="s.state === 'partial'" class="pi pi-play"></i>
                    </button>
                  </footer>
                </section>
                </template>
              </article>
            </section>

            <!-- aspects of the project not begun yet: one line per card, a button per part -->
            <section v-if="pendingCards.length" class="pending" data-testid="cwm.Map.Pending">
              <h3>Noch nicht begonnen</h3>
              <div
                v-for="card in pendingCards"
                :key="card.key"
                class="pending-row"
                :data-testid="`cwm.Map.Card.${card.key}`"
              >
                <span class="pending-title"><template v-if="card.group"><i :class="card.icon"></i> {{ card.title }}</template></span>
                <span class="pending-parts">
                  <button
                    v-for="s in card.members"
                    :key="s.id"
                    type="button"
                    class="chip"
                    :title="`${s.about} - öffnet ${EDITOR_NAMES[s.editor] ?? s.editor}`"
                    :data-testid="`cwm.Map.Station.${s.id}.Go`"
                    @click="openStation(s)"
                  ><i :class="s.icon"></i> {{ s.title }}</button>
                </span>
              </div>
            </section>

            <!-- what is missing, across all stations -->
            <section class="missing" data-testid="cwm.Map.Gaps">
              <header>
                <h3>Was fehlt</h3>
                <span class="count">{{ map.gaps.length }}</span>
                <span class="spacer"></span>
                <button v-if="map.gaps.length > 12" type="button" class="link" @click="showAllGaps = !showAllGaps">{{ showAllGaps ? 'weniger' : 'alle anzeigen' }}</button>
              </header>
              <ul v-if="map.gaps.length">
                <li v-for="(g, gi) in gapsShown" :key="gi" :data-testid="`cwm.Map.Gap@${gi}`">
                  <span class="tag">{{ map.stations.find(s => s.id === g.station)?.title }}</span>
                  <a @click="openGap(g)">{{ g.message }}</a>
                  <i class="pi pi-arrow-up-right"></i>
                </li>
              </ul>
              <p v-else class="muted">Nichts offen.</p>
            </section>
          </template>
          <div v-else class="empty-state">Keine Datei geladen.</div>
        </div>
    <StartAssistant
      v-if="assistant && head"
      ref="assistantRef"
      :model="head.root"
      @finish="assistantDone"
      @close="assistant = false"
    />
  </div>
  <div v-else class="missing-tab">CWM-Landkarte nicht verfügbar — Instanzbaum fehlt.</div>
</template>

<style scoped>
.cwm-map-tab {
  height: 100%;
}

.overview {
  font: inherit;
  font-size: 0.78rem;
  padding: 0.25rem 0.6rem;
  border: 1px solid var(--surface-border);
  border-radius: 4px;
  background: transparent;
  color: var(--text-color);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
}

.overview:hover {
  border-color: var(--primary-color);
  color: var(--primary-color);
}

.map {
  height: 100%;
  overflow: auto;
  padding: 1rem 1.25rem 2rem;
  box-sizing: border-box;
  --ok: #16a34a;
  --work: #d97706;
  --none: var(--text-color-secondary);
}

/* ── head ── */
.head {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  margin-bottom: 1rem;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.title-row h2 {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 600;
}

.spacer {
  flex: 1 1 auto;
}

.overall {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.bar {
  width: 10rem;
  height: 6px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--text-color) 10%, transparent);
  overflow: hidden;
}

.fill {
  height: 100%;
  background: var(--primary-color);
}

.pct {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  font-size: 0.85rem;
}

.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem 1.5rem;
  font-size: 0.82rem;
}

.muted {
  color: var(--text-color-secondary);
}

.entries {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.3rem;
}

.entry {
  font: inherit;
  font-size: 0.8rem;
  padding: 0.35rem 0.7rem;
  border: 1px solid var(--surface-border);
  border-radius: 4px;
  background: var(--surface-card, var(--surface-ground));
  color: var(--text-color);
  cursor: pointer;
}

.entry:disabled {
  opacity: 0.6;
  cursor: default;
}

/* ── stations ── */
.stations {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  /* Cards keep their own height instead of the tallest of their row */
  align-items: start;
  grid-auto-flow: row dense;
  gap: 0.75rem;
  margin-bottom: 1.25rem;
}

.station {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding: 0.7rem 0.8rem;
  border: 1px solid var(--surface-border);
  border-left-width: 4px;
  border-radius: 6px;
  background: var(--surface-card, var(--surface-ground));
  font-size: 0.82rem;
}

.station.empty { border-left-color: var(--none); }
.station.partial { border-left-color: var(--work); }
.station.complete { border-left-color: var(--ok); }

.station header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.station header h3 {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 600;
}

.station .state {
  margin-left: auto;
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.station .state.empty { color: var(--none); }
.station .state.partial { color: var(--work); }
.station .state.complete { color: var(--ok); }

.about {
  margin: 0;
  color: var(--text-color-secondary);
  font-size: 0.75rem;
}

.counts,
.gaps {
  list-style: none;
  margin: 0;
  padding: 0;
}

.counts li {
  display: inline-block;
  margin-right: 0.8rem;
}

.gaps li {
  padding-left: 0.8rem;
  text-indent: -0.8rem;
  color: var(--work);
}

.gaps li::before {
  content: '· ';
}

.gaps li.more {
  color: var(--text-color-secondary);
}

.gaps a,
.missing a {
  cursor: pointer;
}

.gaps a:hover,
.missing a:hover {
  text-decoration: underline;
}

.station footer {
  display: flex;
  align-items: center;
  margin-top: auto;
  padding-top: 0.3rem;
}

.go {
  margin-left: auto;
  font: inherit;
  font-size: 0.78rem;
  padding: 0.25rem 0.6rem;
  border: 1px solid var(--surface-border);
  border-radius: 4px;
  background: transparent;
  color: var(--text-color);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
}

.go.partial {
  border-color: var(--primary-color);
  background: var(--primary-color);
  color: #fff;
}

.go:hover {
  filter: brightness(1.05);
}

/* ── what is missing ── */
.missing {
  border: 1px solid var(--surface-border);
  border-radius: 6px;
  background: var(--surface-card, var(--surface-ground));
  padding: 0.6rem 0.8rem;
  font-size: 0.82rem;
}

.missing header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.4rem;
}

.missing h3 {
  margin: 0;
  font-size: 0.95rem;
}

.missing .count {
  font-size: 0.7rem;
  padding: 0.05rem 0.4rem;
  border-radius: 8px;
  background: color-mix(in srgb, var(--work) 20%, transparent);
  color: var(--work);
  font-weight: 600;
}

.missing ul {
  list-style: none;
  margin: 0;
  padding: 0;
  columns: 2;
  column-gap: 1.5rem;
}

.missing li {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.15rem 0;
  break-inside: avoid;
}

.missing li .pi {
  font-size: 0.65rem;
  color: var(--text-color-secondary);
}

.tag {
  font-size: 0.65rem;
  padding: 0.05rem 0.35rem;
  border-radius: 3px;
  background: color-mix(in srgb, var(--text-color) 8%, transparent);
  color: var(--text-color-secondary);
  white-space: nowrap;
}

.link {
  font: inherit;
  font-size: 0.75rem;
  border: 0;
  background: transparent;
  color: var(--primary-color);
  cursor: pointer;
}

.empty-state,
.missing-tab {
  padding: 1rem;
  color: var(--text-color-secondary);
}
.gear {
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-color-secondary);
  cursor: pointer;
  padding: 0.2rem 0.4rem;
  border-radius: 3px;
}

.gear.active,
.gear:hover {
  color: var(--primary-color);
  border-color: var(--surface-border);
}

.settings {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem 1rem;
  padding: 0.5rem 0.8rem;
  border: 1px solid var(--surface-border);
  border-radius: 6px;
  background: var(--surface-card, var(--surface-ground));
  font-size: 0.8rem;
}

.settings .hint {
  color: var(--text-color-secondary);
}

.choice {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  cursor: pointer;
}

.conditions {
  font-size: 0.75rem;
}

.conditions .link {
  padding: 0;
  color: var(--text-color-secondary);
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
}

.cond-sum {
  font-variant-numeric: tabular-nums;
}

.conditions ul {
  list-style: none;
  margin: 0.3rem 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.conditions li {
  display: flex;
  align-items: baseline;
  gap: 0.35rem;
  color: var(--work);
}

.conditions li.ok {
  color: var(--text-color);
}

.conditions li.ok .pi {
  color: var(--ok);
}

.conditions li .pi {
  font-size: 0.65rem;
}

.cond-count {
  color: var(--text-color-secondary);
  margin-left: auto;
  white-space: nowrap;
}
.part {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  flex: 1 1 auto;
}

.part.sub {
  padding-top: 0.5rem;
  border-top: 1px dashed var(--surface-border);
}

.part-head {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.part-head h4 {
  margin: 0;
  font-size: 0.85rem;
  font-weight: 600;
}

.part-head .state {
  margin-left: auto;
  font-size: 0.65rem;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.part-head .state.empty { color: var(--none); }
.part-head .state.partial { color: var(--work); }
.part-head .state.complete { color: var(--ok); }

.station.group {
  grid-column: span 2;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
  column-gap: 1rem;
}

.station.group > header {
  grid-column: 1 / -1;
}

.station.group {
  align-content: start;
  row-gap: 0.6rem;
}

/* A part not begun, inside a group: one line */
.part.compact {
  flex: 0 0 auto;
  color: var(--text-color-secondary);
}

.part.compact .go {
  font-size: 0.72rem;
  padding: 0.1rem 0.5rem;
}

/* ── not begun ── */
.pending {
  margin-bottom: 1.25rem;
  padding: 0.6rem 0.8rem;
  border: 1px dashed var(--surface-border);
  border-radius: 6px;
  font-size: 0.82rem;
}

.pending h3 {
  margin: 0 0 0.5rem;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--text-color-secondary);
}

.pending-row {
  display: flex;
  align-items: baseline;
  gap: 0.6rem;
  padding: 0.25rem 0;
}

.pending-row + .pending-row {
  border-top: 1px solid color-mix(in srgb, var(--surface-border) 50%, transparent);
}

.pending-title {
  flex: 0 0 9rem;
  font-weight: 600;
  white-space: nowrap;
}

.pending-parts {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.chip {
  font: inherit;
  font-size: 0.78rem;
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.2rem 0.6rem;
  border: 1px solid var(--surface-border);
  border-radius: 999px;
  background: transparent;
  color: var(--text-color);
  cursor: pointer;
}

.chip:hover {
  border-color: var(--primary-color);
  color: var(--primary-color);
}

.station.group .part.sub {
  border-top: 0;
  border-left: 1px dashed var(--surface-border);
  padding: 0 0 0 0.8rem;
}
</style>
