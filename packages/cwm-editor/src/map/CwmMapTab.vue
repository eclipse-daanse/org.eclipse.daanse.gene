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


/** The file the tab shows: its path from the tab id (`cwm-map:<path>`) */
const filePath = props.tabId.replace(/^cwm-map:/, '')

const resource = shallowRef<any>(null)
watch(() => tabDocument?.resources?.value, list => { resource.value = list?.[0] ?? null }, { immediate: true })

// New objects (e.g. the stations' tag) get their xmi:id and the backend defaults like everywhere else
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

/**
 * The file's head. Nothing is assumed about what it holds: the heading is the
 * file, its root elements are listed as they are - none, a `Model`, a
 * `Description`, several side by side (then an XMI element groups them).
 * The purpose is the first description about one of the roots.
 */
const head = computed(() => {
  void version.value
  if (!resource.value) return null
  const roots = many(toRaw(resource.value)?.getContents?.())
  const all: any[] = []
  const walk = (o: any) => { all.push(o); for (const c of many(toRaw(o).eContents?.())) walk(c) }
  roots.forEach(walk)
  const rootSet = new Set(roots.map(r => toRaw(r)))
  const parties = all.filter(o => className(o) === 'ResponsibleParty').map(displayName).filter(Boolean)
  const purpose = all.find(o => className(o) === 'Description' && many(o.eGet(o.eClass().getEStructuralFeature('modelElement'))).some((t: any) => rootSet.has(toRaw(t))))
  return {
    name: filePath.split('/').pop() ?? filePath,
    kind: roots.length === 1 ? className(roots[0]) : 'XMI',
    roots: roots.map(r => ({ kind: className(r), name: displayName(r) })),
    purpose: purpose ? String(purpose.eGet(purpose.eClass().getEStructuralFeature('body')) ?? '').slice(0, 160) : '',
    parties,
    /** Where the project's aspects are stored and an editor opens by default: the first root */
    root: roots[0] ?? null
  }
})

/** A file that holds nothing yet */
const empty = computed(() => (head.value?.roots.length ?? 0) === 0)

/* ── leaving the map: into an editor, at an object ─────────────── */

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

/**
 * The sections of the map: the aspects standing alone together first, then
 * a section per group - each a row of equal tiles, so nothing juts out
 */
interface Section {
  key: string
  title: string
  icon: string
  state: StationResult['state']
  members: StationResult[]
  /** Parts done, for the section's head */
  done: number
}

const sections = computed<Section[]>(() => {
  const out: Section[] = []
  const section = (key: string, title: string, icon: string, members: StationResult[]): Section => {
    const states = members.map(m => m.state)
    const state = states.every(x => x === 'complete') ? 'complete' : states.every(x => x === 'empty') ? 'empty' : 'partial'
    return { key, title, icon, state, members, done: states.filter(x => x === 'complete').length }
  }
  const single = activeCards.value.filter(c => !c.group).flatMap(c => c.members)
  if (single.length) out.push(section('single', 'Aspekte', 'pi pi-th-large', single))
  for (const c of activeCards.value.filter(c => c.group)) out.push(section(c.key, c.title, c.icon, c.members))
  return out
})

/** How the project's aspects stand, for the strip under the head */
const tally = computed(() => {
  const included = (map.value?.stations ?? []).filter(s => s.included)
  return {
    complete: included.filter(s => s.state === 'complete').length,
    partial: included.filter(s => s.state === 'partial').length,
    empty: included.filter(s => s.state === 'empty').length
  }
})

/** The ring around the overall percentage */
const RING_R = 26
const RING_C = 2 * Math.PI * RING_R

/** A station's conditions met, as a share for its bar */
function conditionShare(s: StationResult): number {
  return s.conditions.length ? s.conditions.filter(c => c.ok).length / s.conditions.length : s.state === 'empty' ? 0 : 1
}

const stationTitle = (id: string) => map.value?.stations.find(s => s.id === id)?.title ?? ''

/* ── the project's stations: changed with the gear ── */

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
const GAPS_SHOWN = 20
const gapsShown = computed(() => (map.value ? (showAllGaps.value ? map.value.gaps : map.value.gaps.slice(0, GAPS_SHOWN)) : []))

onBeforeUnmount(registerMapTools(props.tabId, { refresh: () => { refreshTick.value++ } }))
</script>

<template>
  <div v-if="ctx" class="cwm-map-tab" data-testid="cwm.MapEditor">
    <div class="map" data-testid="cwm.Map">
      <template v-if="map && head">
        <!-- head: the model, its purpose and parties, how far it is -->
        <header class="hero" data-testid="cwm.Map.Head">
          <svg class="ring" viewBox="0 0 64 64" width="64" height="64" role="img" :aria-label="`${map.percent} % der Prüfungen bestanden`">
            <circle class="ring-track" cx="32" cy="32" :r="RING_R" />
            <circle
              class="ring-fill"
              cx="32"
              cy="32"
              :r="RING_R"
              :stroke-dasharray="`${(map.percent / 100) * RING_C} ${RING_C}`"
              transform="rotate(-90 32 32)"
            />
            <text x="32" y="37" text-anchor="middle" data-testid="cwm.Map.Percent">{{ map.percent }} %</text>
          </svg>
          <div class="hero-text">
            <div class="hero-kicker"><i class="pi pi-map"></i> Landkarte · {{ head.kind }}</div>
            <h2>{{ head.name }}</h2>
            <div class="roots" data-testid="cwm.Map.Roots">
              <span v-if="!head.roots.length" class="muted">Noch keine Elemente</span>
              <span v-for="(r, ri) in head.roots" :key="ri" class="root-chip">{{ r.kind }}<template v-if="r.name"> · {{ r.name }}</template></span>
            </div>
            <p v-if="head.purpose" class="purpose">{{ head.purpose }}</p>
            <p v-else class="purpose muted">Zweck noch nicht beschrieben</p>
            <div class="parties"><i class="pi pi-users"></i> {{ head.parties.length ? head.parties.slice(0, 4).join(', ') : 'Keine Verantwortlichen' }}</div>
          </div>
          <div class="hero-actions">
            <button type="button" class="btn" title="Das ganze Modell in der CWM-Dokumentation" data-testid="cwm.Map.Overview" @click="openOverview"><i class="pi pi-book"></i> Gesamtansicht</button>
            <button type="button" class="btn icon" :class="{ active: settings }" :disabled="!head.root" :title="head.root ? 'Aspekte dieses Projekts' : 'Aspekte werden am ersten Element gespeichert - die Datei hat noch keins'" data-testid="cwm.Map.Settings" @click="settings = !settings"><i class="pi pi-cog"></i></button>
          </div>
        </header>

        <div class="tally">
          <span class="tally-item complete"><span class="dot"></span>{{ tally.complete }} vollständig</span>
          <span class="tally-item partial"><span class="dot"></span>{{ tally.partial }} in Arbeit</span>
          <span class="tally-item empty"><span class="dot"></span>{{ tally.empty }} nicht begonnen</span>
          <span class="tally-item gaps"><i class="pi pi-flag"></i>{{ map.gaps.length }} offen</span>
        </div>

        <div v-if="empty" class="entries">
          <button type="button" class="entry" disabled title="Import einer Datenbank: kommt noch">
            <i class="pi pi-download"></i>
            <span><b>Bestand</b><small>Datenbank importieren</small></span>
          </button>
        </div>

        <div v-if="settings && head.root" class="settings" data-testid="cwm.Map.Settings.Panel">
          <div class="settings-head">Aspekte dieses Projekts <span class="muted">(am Modell gespeichert)</span></div>
          <div class="settings-grid">
            <label v-for="s in map.stations" :key="s.id" class="choice">
              <input type="checkbox" :checked="s.included" :data-testid="`cwm.Map.Settings.${s.id}`" @change="setIncluded(s.id, ($event.target as HTMLInputElement).checked)" />
              <i :class="s.icon"></i>
              <span>{{ s.group ? `${s.group.title}: ${s.title}` : s.title }}<span v-if="s.optional" class="muted"> · optional</span></span>
            </label>
          </div>
        </div>

        <div class="body">
          <main class="sections" data-testid="cwm.Map.Stations">
            <!-- a section per group (the single aspects together): its parts as equal tiles -->
            <section v-for="sec in sections" :key="sec.key" class="section" :data-testid="`cwm.Map.Card.${sec.key}`">
              <header class="section-head">
                <span class="section-icon" :class="sec.state"><i :class="sec.icon"></i></span>
                <h3>{{ sec.title }}</h3>
                <span v-if="sec.members.length > 1" class="section-sum">{{ sec.done }}/{{ sec.members.length }} vollständig</span>
                <span class="rule"></span>
              </header>
              <div class="tiles">
                <template v-for="s in sec.members" :key="s.id">
                  <!-- not begun: a slim tile to start it -->
                  <article
                    v-if="s.state === 'empty'"
                    class="tile empty"
                    :title="s.about"
                    :data-testid="`cwm.Map.Station.${s.id}`"
                  >
                    <div class="tile-head">
                      <span class="tile-icon"><i :class="s.icon"></i></span>
                      <h4>{{ s.title }}</h4>
                    </div>
                    <p class="about">{{ s.about }}</p>
                    <button type="button" class="go" :title="`öffnet ${EDITOR_NAMES[s.editor] ?? s.editor}`" :data-testid="`cwm.Map.Station.${s.id}.Go`" @click="openStation(s)">
                      <i class="pi pi-plus"></i> {{ BUTTON_LABEL.empty }}
                    </button>
                  </article>
                  <article
                    v-else
                    class="tile"
                    :class="s.state"
                    :data-testid="sec.key === 'single' ? `cwm.Map.Card.${s.id}` : `cwm.Map.Station.${s.id}`"
                  >
                    <div class="tile-head">
                      <span class="tile-icon"><i :class="s.icon"></i></span>
                      <h4>{{ s.title }}</h4>
                      <span class="pill" :class="s.state">{{ STATE_LABEL[s.state] }}</span>
                    </div>
                    <p class="about">{{ s.about }}</p>

                    <ul class="stats">
                      <li v-for="c in s.counts.slice(0, 3)" :key="c.label"><b>{{ c.value }}</b><span>{{ c.label }}</span></li>
                    </ul>

                    <div v-if="s.conditions.length" class="conditions" :data-testid="`cwm.Map.Station.${s.id}.Conditions`">
                      <button type="button" class="cond-toggle" @click="toggleConditions(s.id)">
                        <span class="meter"><span class="meter-fill" :class="s.state" :style="{ width: `${conditionShare(s) * 100}%` }"></span></span>
                        <span class="cond-sum">Fertig, wenn … {{ s.conditions.filter(c => c.ok).length }}/{{ s.conditions.length }}</span>
                        <i :class="openConditions.has(s.id) ? 'pi pi-angle-up' : 'pi pi-angle-down'"></i>
                      </button>
                      <ul v-if="openConditions.has(s.id)" class="cond-list">
                        <li v-for="c in s.conditions" :key="c.label" :class="{ ok: c.ok }">
                          <i :class="c.ok ? 'pi pi-check-circle' : 'pi pi-circle'"></i>
                          <span>{{ c.label }}</span>
                          <span class="cond-count">{{ !c.ok ? `${c.failing}/${c.total} fehlen` : c.total ? `${c.total} geprüft` : 'noch nichts da' }}</span>
                        </li>
                      </ul>
                    </div>

                    <ul class="tile-gaps" :class="{ none: !s.gaps.length }">
                      <li v-for="(g, gi) in s.gaps.slice(0, 2)" :key="gi" :title="g.message"><a @click="openGap(g)">{{ g.message }}</a></li>
                      <li v-if="s.gaps.length > 2" class="more">+{{ s.gaps.length - 2 }} weitere</li>
                      <li v-if="!s.gaps.length" class="clean"><i class="pi pi-check"></i> nichts offen</li>
                    </ul>

                    <button type="button" class="go" :class="s.state" :title="`öffnet ${EDITOR_NAMES[s.editor] ?? s.editor}`" :data-testid="`cwm.Map.Station.${s.id}.Go`" @click="openStation(s)">
                      {{ BUTTON_LABEL[s.state] }} <i class="pi pi-arrow-right"></i>
                    </button>
                  </article>
                </template>
              </div>
            </section>

            <!-- aspects of the project not begun yet: one row per area -->
            <section v-if="pendingCards.length" class="section pending" data-testid="cwm.Map.Pending">
              <header class="section-head">
                <span class="section-icon empty"><i class="pi pi-hourglass"></i></span>
                <h3>Noch nicht begonnen</h3>
                <span class="rule"></span>
              </header>
              <div class="pending-list">
                <div v-for="card in pendingCards" :key="card.key" class="pending-row" :data-testid="`cwm.Map.Card.${card.key}`">
                  <span class="pending-title"><i :class="card.icon"></i> {{ card.title }}</span>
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
              </div>
            </section>
          </main>

          <!-- what is missing, across all aspects -->
          <aside class="missing" data-testid="cwm.Map.Gaps">
            <header>
              <i class="pi pi-flag"></i>
              <h3>Was fehlt</h3>
              <span class="count" :class="{ zero: !map.gaps.length }">{{ map.gaps.length }}</span>
            </header>
            <ul v-if="map.gaps.length">
              <li v-for="(g, gi) in gapsShown" :key="gi" :data-testid="`cwm.Map.Gap@${gi}`">
                <a @click="openGap(g)">
                  <span class="tag">{{ stationTitle(g.station) }}</span>
                  <span class="gap-text">{{ g.message }}</span>
                  <i class="pi pi-arrow-up-right"></i>
                </a>
              </li>
            </ul>
            <p v-else class="clean"><i class="pi pi-check-circle"></i> Nichts offen.</p>
            <button v-if="map.gaps.length > GAPS_SHOWN" type="button" class="link" @click="showAllGaps = !showAllGaps">
              {{ showAllGaps ? 'weniger' : `alle ${map.gaps.length} anzeigen` }}
            </button>
          </aside>
        </div>
      </template>
      <div v-else class="empty-state">Keine Datei geladen.</div>
    </div>
  </div>
  <div v-else class="missing-tab">CWM-Editor nicht verfügbar — Instanzbaum fehlt.</div>
</template>

<style scoped>
.cwm-map-tab {
  height: 100%;
}

.roots {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
  margin: 0.15rem 0 0.35rem;
}

.root-chip {
  font-size: 0.75rem;
  padding: 0.05rem 0.45rem;
  border-radius: 999px;
  border: 1px solid var(--surface-border);
  color: var(--text-color-secondary);
}

.map {
  height: 100%;
  overflow: auto;
  padding: 1.25rem 1.5rem 2.5rem;
  box-sizing: border-box;
  font-size: 0.85rem;
  /* states, readable in light and dark */
  --ok: #16a34a;
  --work: #d97706;
  --none: var(--text-color-secondary);
  --card: var(--surface-card, var(--surface-ground));
  --line: var(--surface-border);
  --soft: color-mix(in srgb, var(--text-color) 6%, transparent);
  --radius: 10px;
  container-type: inline-size;
}

.muted { color: var(--text-color-secondary); }

/* ── head ── */
.hero {
  display: flex;
  align-items: center;
  gap: 1.1rem;
  padding: 1rem 1.2rem;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background:
    linear-gradient(120deg, color-mix(in srgb, var(--primary-color) 10%, transparent), transparent 60%),
    var(--card);
}

.ring { flex: none; }
.ring-track { fill: none; stroke: var(--soft); stroke-width: 6; }
.ring-fill { fill: none; stroke: var(--primary-color); stroke-width: 6; stroke-linecap: round; transition: stroke-dasharray 0.4s ease; }
.ring text { fill: var(--text-color); font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; }

.hero-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 0.2rem; }
.hero-kicker { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-color-secondary); display: flex; align-items: center; gap: 0.35rem; }
.hero h2 { margin: 0; font-size: 1.35rem; font-weight: 650; line-height: 1.2; }
.purpose { margin: 0; color: var(--text-color); max-width: 60rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.parties { font-size: 0.78rem; color: var(--text-color-secondary); display: flex; align-items: center; gap: 0.35rem; }

.hero-actions { display: flex; gap: 0.4rem; align-self: flex-start; }

.btn {
  font: inherit;
  font-size: 0.8rem;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.35rem 0.75rem;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--card);
  color: var(--text-color);
  cursor: pointer;
}
.btn.icon { padding: 0.35rem 0.5rem; }
.btn:hover,
.btn.active { border-color: color-mix(in srgb, var(--primary-color) 45%, transparent); color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 6%, transparent); }

/* ── tally ── */
.tally { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0.75rem 0 1rem; }
.tally-item {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.2rem 0.65rem;
  border-radius: 999px;
  background: var(--soft);
  font-size: 0.78rem;
  font-variant-numeric: tabular-nums;
}
.tally-item .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--none); }
.tally-item.complete .dot { background: var(--ok); }
.tally-item.partial .dot { background: var(--work); }
.tally-item.gaps { color: var(--work); }

/* ── empty model: the ways in ── */
.entries { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-bottom: 1.25rem; }
.entry {
  font: inherit;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-width: 15rem;
  padding: 0.8rem 1rem;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
  color: var(--text-color);
  cursor: pointer;
  text-align: left;
}
.entry > i { font-size: 1.3rem; color: var(--primary-color); }
.entry span { display: flex; flex-direction: column; }
.entry small { color: var(--text-color-secondary); }
.entry:hover:not(:disabled) { border-color: var(--primary-color); }
.entry:disabled { opacity: 0.55; cursor: default; }

/* ── settings ── */
.settings {
  margin-bottom: 1.25rem;
  padding: 0.8rem 1rem;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
}
.settings-head { font-weight: 600; margin-bottom: 0.5rem; }
.settings-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); gap: 0.3rem 1rem; }
.choice { display: flex; align-items: center; gap: 0.45rem; cursor: pointer; font-size: 0.8rem; }
.choice > i { color: var(--text-color-secondary); font-size: 0.8rem; }

/* ── body: sections left, what is missing right ── */
.body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 21rem;
  gap: 1.25rem;
  align-items: start;
}

@container (max-width: 62rem) {
  .body { grid-template-columns: minmax(0, 1fr); }
  .missing { position: static; max-height: none; }
}

.sections { display: flex; flex-direction: column; gap: 1.5rem; min-width: 0; }

.section-head { display: flex; align-items: center; gap: 0.55rem; margin-bottom: 0.65rem; }
.section-head h3 { margin: 0; font-size: 0.95rem; font-weight: 650; white-space: nowrap; }
.section-sum { font-size: 0.75rem; color: var(--text-color-secondary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.rule { flex: 1 1 auto; height: 1px; background: var(--line); }

.section-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 7px;
  font-size: 0.85rem;
  background: var(--soft);
  color: var(--none);
}
.section-icon.partial { background: color-mix(in srgb, var(--work) 15%, transparent); color: var(--work); }
.section-icon.complete { background: color-mix(in srgb, var(--ok) 15%, transparent); color: var(--ok); }

/* equal tiles in a fixed grid: every row aligned, no tile juts out */
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
  grid-auto-rows: 1fr;
  gap: 0.85rem;
}

.tile {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  min-width: 0;
  padding: 0.9rem 1rem;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
  box-shadow: 0 1px 2px color-mix(in srgb, #000 6%, transparent);
  transition: border-color 0.15s, box-shadow 0.15s, transform 0.15s;
  position: relative;
  overflow: hidden;
}
.tile::before {
  content: '';
  position: absolute;
  inset: 0 0 auto 0;
  height: 3px;
  background: var(--none);
}
.tile.partial::before { background: var(--work); }
.tile.complete::before { background: var(--ok); }
.tile:hover { border-color: color-mix(in srgb, var(--primary-color) 50%, var(--line)); box-shadow: 0 4px 14px color-mix(in srgb, #000 10%, transparent); transform: translateY(-1px); }

.tile.empty { background: transparent; border-style: dashed; box-shadow: none; }
.tile.empty::before { display: none; }
.tile.empty:hover { transform: none; }

.tile-head { display: flex; align-items: center; gap: 0.55rem; min-width: 0; }
.tile-head h4 { margin: 0; font-size: 0.92rem; font-weight: 650; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tile-icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border-radius: 8px;
  background: color-mix(in srgb, var(--primary-color) 12%, transparent);
  color: var(--primary-color);
}
.tile.empty .tile-icon { background: var(--soft); color: var(--text-color-secondary); }

.pill {
  margin-left: auto;
  flex: none;
  font-size: 0.66rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 0.12rem 0.5rem;
  border-radius: 999px;
}
.pill.partial { background: color-mix(in srgb, var(--work) 15%, transparent); color: var(--work); }
.pill.complete { background: color-mix(in srgb, var(--ok) 15%, transparent); color: var(--ok); }

.about {
  margin: 0;
  color: var(--text-color-secondary);
  font-size: 0.76rem;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 2.05rem;
}

.stats { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.4rem; }
.stats li { display: flex; flex-direction: column; min-width: 0; padding: 0.35rem 0.5rem; border-radius: 7px; background: var(--soft); }
.stats b { font-size: 1.05rem; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2; }
.stats span { font-size: 0.68rem; color: var(--text-color-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.cond-toggle {
  font: inherit;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-color-secondary);
  font-size: 0.74rem;
  cursor: pointer;
}
.meter { flex: 1 1 auto; height: 5px; border-radius: 3px; background: var(--soft); overflow: hidden; }
.meter-fill { display: block; height: 100%; border-radius: 3px; background: var(--none); }
.meter-fill.partial { background: var(--work); }
.meter-fill.complete { background: var(--ok); }
.cond-sum { white-space: nowrap; font-variant-numeric: tabular-nums; }

.cond-list { list-style: none; margin: 0.45rem 0 0; padding: 0; display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.74rem; }
.cond-list li { display: flex; align-items: baseline; gap: 0.4rem; color: var(--work); }
.cond-list li.ok { color: var(--text-color); }
.cond-list li.ok .pi { color: var(--ok); }
.cond-list .pi { font-size: 0.7rem; }
.cond-count { margin-left: auto; color: var(--text-color-secondary); white-space: nowrap; }

.tile-gaps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.15rem; font-size: 0.76rem; min-height: 2.6rem; }
.tile-gaps li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--work); }
.tile-gaps li::before { content: '•'; margin-right: 0.35rem; }
.tile-gaps li.more,
.tile-gaps li.clean { color: var(--text-color-secondary); }
.tile-gaps li.more::before,
.tile-gaps li.clean::before { content: none; }
.tile-gaps li.clean .pi { color: var(--ok); font-size: 0.7rem; margin-right: 0.25rem; }
.tile-gaps a { cursor: pointer; }
.tile-gaps a:hover { text-decoration: underline; }

.go {
  margin-top: auto;
  align-self: stretch;
  font: inherit;
  font-size: 0.8rem;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  padding: 0.38rem 0.75rem;
  /* like GenE's buttons: no fill, only a light frame in the highlight colour */
  border: 1px solid color-mix(in srgb, var(--primary-color) 45%, transparent);
  border-radius: 7px;
  background: transparent;
  color: var(--primary-color);
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.go .pi { font-size: 0.7rem; }
.go:hover { border-color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 8%, transparent); }
.tile.empty .go { border-color: color-mix(in srgb, var(--primary-color) 30%, transparent); }

/* ── not begun ── */
.pending-list {
  border: 1px dashed var(--line);
  border-radius: var(--radius);
  padding: 0.25rem 0.9rem;
}
.pending-row { display: flex; align-items: center; gap: 0.75rem; padding: 0.5rem 0; }
.pending-row + .pending-row { border-top: 1px solid color-mix(in srgb, var(--line) 60%, transparent); }
.pending-title { flex: 0 0 10rem; font-weight: 600; white-space: nowrap; display: flex; align-items: center; gap: 0.4rem; }
.pending-title .pi { color: var(--text-color-secondary); }
.pending-parts { display: flex; flex-wrap: wrap; gap: 0.35rem; }

.chip {
  font: inherit;
  font-size: 0.78rem;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.22rem 0.7rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--card);
  color: var(--text-color);
  cursor: pointer;
}
.chip:hover { border-color: color-mix(in srgb, var(--primary-color) 45%, transparent); color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 6%, transparent); }

/* ── what is missing ── */
.missing {
  position: sticky;
  top: 0;
  max-height: calc(100vh - 8rem);
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
  overflow: hidden;
}
.missing header { display: flex; align-items: center; gap: 0.5rem; padding: 0.75rem 0.9rem; border-bottom: 1px solid var(--line); }
.missing header > .pi { color: var(--work); }
.missing h3 { margin: 0; font-size: 0.95rem; font-weight: 650; }
.count {
  margin-left: auto;
  font-size: 0.72rem;
  font-weight: 700;
  padding: 0.05rem 0.5rem;
  border-radius: 999px;
  background: color-mix(in srgb, var(--work) 18%, transparent);
  color: var(--work);
  font-variant-numeric: tabular-nums;
}
.count.zero { background: color-mix(in srgb, var(--ok) 18%, transparent); color: var(--ok); }
.missing ul { list-style: none; margin: 0; padding: 0.3rem 0; overflow: auto; }
.missing li a {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.5rem;
  padding: 0.35rem 0.9rem;
  cursor: pointer;
  color: inherit;
  text-decoration: none;
}
.missing li a:hover { background: var(--soft); }
.missing li a:hover .gap-text { color: var(--primary-color); }
.gap-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.78rem; }
.missing li .pi { font-size: 0.65rem; color: var(--text-color-secondary); }
.tag {
  font-size: 0.64rem;
  padding: 0.08rem 0.4rem;
  border-radius: 4px;
  background: var(--soft);
  color: var(--text-color-secondary);
  white-space: nowrap;
  max-width: 6.5rem;
  overflow: hidden;
  text-overflow: ellipsis;
}
.missing .clean { margin: 0; padding: 0.9rem; color: var(--text-color-secondary); display: flex; align-items: center; gap: 0.4rem; }
.missing .clean .pi { color: var(--ok); }

.link {
  font: inherit;
  font-size: 0.78rem;
  margin: 0;
  padding: 0.55rem 0.9rem;
  border: 0;
  border-top: 1px solid var(--line);
  background: transparent;
  color: var(--primary-color);
  cursor: pointer;
  text-align: left;
}

.empty-state,
.missing-tab {
  padding: 1rem;
  color: var(--text-color-secondary);
}
</style>
