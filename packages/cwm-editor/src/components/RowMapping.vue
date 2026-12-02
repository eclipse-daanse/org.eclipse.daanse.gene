<script setup lang="ts">
/**
 * The O/R mapping set (orm EntityMappings, e.g. "library") as a board in
 * three columns: the classes of its object package, the managed types
 * (Entity, MappedSuperclass, Embeddable) with all their attribute mappings,
 * and the tables and views of its schema. Lines lead from a class to its
 * entity and from the entity's table rows to the tables;
 * from an attribute or association end to its mapping and from the mapping to
 * its columns - coloured by the kind of mapping (Id, Basic, Version, n:1 ...).
 *
 * Editing - every drag works both ways:
 * - class onto table or view: its entity (made if missing) is stored there,
 *   a second one becomes a secondary table; class onto entity: the entity maps it;
 *   entity onto table or view: stored there.
 * - attribute onto column: the entity (made if missing) maps it there - an Id
 *   for a primary key column, n:1 / 1:n with a join column for an association end;
 *   attribute onto mapping: the mapping maps that attribute; mapping onto
 *   column: the mapping holds the column. A column belongs to one mapping.
 * - In a mapping row: its kind (Id, Basic, Version, Transient or n:1, 1:1,
 *   1:n, n:m), open it in the context view, remove it.
 * - A click on a line picks it; Entf (or ×) removes that link only.
 * - "+ Tabelle", "+ Klasse", "+ Spalte", "+ Attribut" make the other side,
 *   named and typed after it, and connect it.
 * - "Automatisch zuordnen" links classes and tables, attributes and columns of the same name.
 *
 * A large set (from FOCUS_FROM managed types on) starts focused: a strip
 * above lists every managed type with its mappings counted by kind; the board
 * shows the picked one with its class, the classes it specializes, embeds or
 * leads to, the types of the superclasses and embeddables, and the tables its
 * columns lie in. "Alle" shows everything, "Ohne Mapping" the classes and
 * tables not linked yet - the place to map new ones.
 *
 * Overrides stay folded: a type's own (of inherited attributes) under one
 * "Overrides" row, an embedding's below its mapping row; their lines show
 * once unfolded.
 *
 * What the set holds besides its types - queries, result set mappings, entity
 * graphs, converters, generators, listeners - has a tab of its own next to
 * the board.
 *
 * Test ids: `<testId>`, `.Auto`, `.Pane@board`, `.Pane@<group>`, `.Extra@<name>`,
 * `.Strip`, `.Strip.All`, `.Strip.Unmapped`, `.Strip.Type@<name>`, `.Class@<name>.Focus`,
 * `.Type@<name>.Overrides`, `.Type@<name>.Mapping@<name>.Overrides`, `.Class@<name>`, `.Class@<name>.AddTable`,
 * `.Class@<name>.Member@<name>`, `.Class@<name>.Member@<name>.AddColumn`,
 * `.Type@<name>`, `.Type@<name>.Table@<name>`, `.Type@<name>.Mapping@<name>`,
 * `.Type@<name>.Mapping@<name>.Kind`, `.Type@<name>.Mapping@<name>.Remove`,
 * `.Set@<name>`, `.Set@<name>.AddClass`, `.Set@<name>.Column@<name>`,
 * `.Set@<name>.Column@<name>.AddAttribute`, `.Line@<key>`, `.Popover`.
 */
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, toRaw, watch } from 'tsm:vue'
import { attr, slug } from '../composables/documentation'
import { CWM_EDITING } from '../composables/editing'
import {
  bindMember,
  boardMatches,
  boardModel,
  changeKind,
  connect,
  connectMapping,
  connectOnBoard,
  createAttributeFor,
  createClassFor,
  objectPackageOf,
  schemaOf,
  createColumnFor,
  createTableFor,
  disconnect,
  isOverrideColumn,
  KIND_COLORS,
  KIND_LABELS,
  kindChoices,
  linkClass,
  linkType,
  mappingExtras,
  OVERRIDE_KINDS,
  removeMapping,
  removeType,
  setTypeClass,
  unlinkClass,
  type ClassCard,
  type ClassMember,
  type ColumnEntry,
  type ColumnSetEntry,
  type ExtraGroup,
  type MappedColumn,
  type MappingEntry,
  type MappingKind,
  type TypeCard,
  type TypeLink
} from '../composables/ormMapping'
import { focusOf, setFocusOf, type MappingFocus } from '../composables/mappingFocus'

const props = defineProps<{
  object: any
  testId: string
  version?: number
}>()

const editing = inject(CWM_EDITING)!

const board = computed(() => {
  void props.version
  return boardModel(props.object, editing.objects.value)
})

function change(write: () => void): void {
  editing.change(write)
  editing.validate(props.object)
}

function nameOf(o: any): string {
  return String(attr(o, 'name') ?? '?')
}

/* ── focus: one managed type and what it touches ─────────────────── */

/** From this many managed types on, the board starts focused on the first */
const FOCUS_FROM = 7

/** The managed type a choice stands for: the type itself, or the class it maps */
function typeCardFor(choice: any): TypeCard | null {
  if (!choice || choice === 'all' || choice === 'unmapped') return null
  return board.value.types.find(t => t.type === choice || t.card?.cls === choice) ?? null
}

/** What the board shows: everything, the unmapped, or one managed type (its card) */
const focus = computed<MappingFocus>(() => {
  const chosen = focusOf(props.object)
  if (chosen === 'all' || chosen === 'unmapped') return chosen
  const t = typeCardFor(chosen) ?? (board.value.types.length >= FOCUS_FROM ? board.value.types[0] : null)
  return t ? t.type : 'all'
})

function focusOn(choice: MappingFocus): void {
  setFocusOf(props.object, choice)
}

const focused = computed(() => typeCardFor(focus.value))

const isKind = (k: MappingKind, kinds: readonly string[]) => kinds.includes(k)

/** The part of the board in view */
const view = computed<{ classes: ClassCard[]; types: TypeCard[]; sets: ColumnSetEntry[] }>(() => {
  const b = board.value
  if (focus.value === 'all') return { classes: b.classes, types: b.types, sets: b.sets }
  if (focus.value === 'unmapped') {
    const linked = new Set(b.links.map(l => l.set))
    return { classes: b.classes.filter(c => !c.type), types: [], sets: b.sets.filter(s => !linked.has(s.set)) }
  }
  const t = focused.value
  if (!t) return { classes: b.classes, types: b.types, sets: b.sets }
  // The class and the classes it specializes; then those their members embed or lead to
  const classes = new Set<ClassCard>()
  const ancestors = new Set<ClassCard>()
  for (let c = t.card; c && !ancestors.has(c); c = c.parent) ancestors.add(c)
  for (const c of ancestors) classes.add(c)
  const byCls = new Map(b.classes.map(c => [c.cls, c]))
  for (const c of ancestors) {
    for (const m of c.members) {
      const target = byCls.get(m.typeObject)
      if (target) classes.add(target)
    }
  }
  // The type, those of its superclasses, and the embeddables and mapped superclasses on view - not the neighbouring entities
  const types = b.types.filter(x => x === t || (x.card && (ancestors.has(x.card) || (classes.has(x.card) && x.kind !== 'Entity'))))
  // The tables they are stored in and those their columns lie in
  const setObjects = new Set<any>()
  for (const x of types) {
    for (const s of x.model.sets) setObjects.add(s.set)
    for (const e of x.model.mappings) for (const c of e.columns) setObjects.add(c.column.eContainer?.())
  }
  return {
    classes: b.classes.filter(c => classes.has(c)),
    types,
    sets: b.sets.filter(s => setObjects.has(s.set))
  }
})

/** One entry of the strip: the type, its mappings counted by kind, its overrides and its table */
interface StripEntry {
  tcard: TypeCard
  counts: { kind: MappingKind; n: number }[]
  overrides: number
  table: string
}

const strip = computed<StripEntry[]>(() => board.value.types.map(t => {
  const counts = new Map<MappingKind, number>()
  let overrides = 0
  for (const e of t.model.mappings) {
    if (isKind(e.kind, OVERRIDE_KINDS)) { overrides++; continue }
    counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1)
    overrides += e.columns.filter(isOverrideColumn).length
  }
  const table = t.model.sets[0]?.name ?? ''
  return { tcard: t, counts: [...counts].map(([kind, n]) => ({ kind, n })), overrides, table }
}))

const stripQuery = ref('')
const shownStrip = computed(() => {
  const q = stripQuery.value.trim().toLowerCase()
  return q ? strip.value.filter(e => e.tcard.name.toLowerCase().includes(q) || e.table.toLowerCase().includes(q)) : strip.value
})

/** Classes without a managed type and tables no type is stored in */
const unmappedCount = computed(() => {
  const linked = new Set(board.value.links.map(l => l.set))
  return board.value.classes.filter(c => !c.type).length + board.value.sets.filter(s => !linked.has(s.set)).length
})

const STRIP_BADGE: Record<string, string> = { MappedSuperclass: 'MS', Embeddable: 'Emb' }

/* ── folded overrides ────────────────────────────────────────────── */

/** Types whose overrides and embeddings whose overrides are unfolded */
const unfolded = shallowRef(new Set<any>())

function isOpen(o: any): boolean {
  return unfolded.value.has(toRaw(o))
}

function toggleOpen(o: any): void {
  const next = new Set(unfolded.value)
  const raw = toRaw(o)
  if (next.has(raw)) next.delete(raw)
  else next.add(raw)
  unfolded.value = next
}

/** The columns an embedding's overrides name - folded below its row */
function overrideColumnsOf(e: MappingEntry): MappedColumn[] {
  return isKind(e.kind, OVERRIDE_KINDS) ? [] : e.columns.filter(isOverrideColumn)
}

/* ── what the set holds besides its types ────────────────────────── */

const extras = computed<ExtraGroup[]>(() => {
  void props.version
  return mappingExtras(props.object)
})

const pane = ref<'board' | ExtraGroup['id']>('board')
const currentExtras = computed(() => extras.value.find(g => g.id === pane.value) ?? null)

/** The heads of an extras table; an empty one leaves its column out */
const EXTRA_HEADS: Record<ExtraGroup['id'], { kind: string; detail: string; refs: string }> = {
  queries: { kind: 'Art', detail: 'Abfrage', refs: 'Ergebnis' },
  results: { kind: '', detail: '', refs: 'Ergebnisse' },
  graphs: { kind: 'Entity', detail: 'Umfang', refs: 'Attribute' },
  converters: { kind: 'Anwendung', detail: 'Klasse', refs: '' },
  generators: { kind: 'Art', detail: 'Sequenz / Wert', refs: '' },
  listeners: { kind: '', detail: 'Klasse', refs: '' }
}

/* ── lookups ─────────────────────────────────────────────────────── */

/** member feature -> its mapping (and the type holding it) */
const entryByMember = computed(() => {
  const map = new Map<any, { entry: MappingEntry; tcard: TypeCard }>()
  for (const tcard of board.value.types) for (const e of tcard.model.mappings) if (e.feature) map.set(e.feature, { entry: e, tcard })
  return map
})

/** column -> the mapping holding it */
const entryByColumn = computed(() => {
  const map = new Map<any, MappingEntry>()
  for (const tcard of board.value.types) for (const e of tcard.model.mappings) for (const c of e.columns) map.set(c.column, e)
  return map
})

const linksBySet = computed(() => {
  const map = new Map<any, TypeLink[]>()
  for (const l of board.value.links) map.set(l.set, [...(map.get(l.set) ?? []), l])
  return map
})

const linksByType = computed(() => {
  const map = new Map<any, TypeLink[]>()
  for (const l of board.value.links) map.set(l.tcard.type, [...(map.get(l.tcard.type) ?? []), l])
  return map
})

const shownColumns = computed(() => new Set(view.value.sets.flatMap(s => s.columns.map(c => c.column))))

/** Columns of a mapping outside every column set shown here (e.g. the target's FK of a 1:n) */
function elsewhere(entry: MappingEntry): string[] {
  return entry.columns.filter(c => !shownColumns.value.has(c.column)).map(c => `${nameOf(c.column.eContainer?.())}.${nameOf(c.column)}`)
}

function colorOf(kind: MappingKind | undefined): string {
  return kind ? KIND_COLORS[kind] : 'var(--text-color-secondary)'
}

const presentKinds = computed(() => [...new Set(board.value.types.flatMap(t => t.model.mappings.map(e => e.kind)))])

const matches = computed(() => boardMatches(board.value))
const matchCount = computed(() => matches.value.classes.length + matches.value.members.length)
const matchTitle = computed(() => [
  ...matches.value.classes.map(m => `${m.card.name} → ${m.set.name}`),
  ...matches.value.members.map(m => `${m.card.name}.${m.member.name} → ${m.column.name}`)
].join('\n'))

/* The mapping set stores neither schema nor package: both follow from the mapped tables and classes */
const hasSchema = computed(() => !!schemaOf(board.value.em))
const hasPackage = computed(() => !!objectPackageOf(board.value.em))

interface MappingGroup {
  /** The table the mappings' columns lie in; null for those in none of its tables */
  link: TypeLink | null
  mappings: MappingEntry[]
  /** The type's own overrides, folded under one row */
  overrides?: boolean
}

/** A type's tables, each with the mappings whose (first) column lies there - then the mappings in none of them, last its overrides */
function groupsOf(tcard: TypeCard): MappingGroup[] {
  const links = linksByType.value.get(tcard.type) ?? []
  const groups: MappingGroup[] = links.map(link => ({ link, mappings: [] }))
  const rest: MappingGroup = { link: null, mappings: [] }
  const overrides: MappingGroup = { link: null, mappings: [], overrides: true }
  for (const e of tcard.model.mappings) {
    if (isKind(e.kind, OVERRIDE_KINDS)) { overrides.mappings.push(e); continue }
    const home = e.columns.map(c => c.column.eContainer?.()).find(set => links.some(l => l.set === set))
    ;(groups.find(g => g.link!.set === home) ?? rest).mappings.push(e)
  }
  return [...groups, ...(rest.mappings.length ? [rest] : []), ...(overrides.mappings.length ? [overrides] : [])]
}

/** The member a mapping maps, on the board: of the type's class, or - an override - of a class it specializes */
function memberOfEntry(tcard: TypeCard, entry: MappingEntry): ClassMember | null {
  for (let card = tcard.card; card; card = card.parent) {
    const hit = card.members.find(m => m.feature === entry.feature)
    if (hit) return hit
  }
  return null
}

/* ── the rows and heads the lines and drags attach to ────────────── */

type Part = 'class' | 'member' | 'type' | 'link' | 'mapping' | 'override' | 'set' | 'column'

interface Target {
  part: Part
  /** ClassCard, ClassMember, TypeCard, TypeLink, MappingEntry, MappedColumn (an unfolded override), ColumnSetEntry, ColumnEntry */
  item: any
  /** For a member: its class card; for a mapping: its type card */
  owner?: any
}

/** part -> model object -> element */
const els: Record<Part, Map<any, Element>> = {
  class: new Map(), member: new Map(), type: new Map(), link: new Map(), mapping: new Map(), override: new Map(), set: new Map(), column: new Map()
}
const targets = new Map<Element, Target>()

/** The model object a part is known by */
function keyOf(t: Target): any {
  switch (t.part) {
    case 'class': return t.item.cls
    case 'member': return t.item.feature
    case 'type': return t.item.type
    case 'link': return t.item.holder ?? t.item.tcard.type
    case 'mapping': return t.item.mapping
    case 'override': return t.item
    case 'set': return t.item.set
    case 'column': return t.item.column
  }
}

function reg(part: Part, item: any, owner?: any) {
  const target: Target = { part, item, owner }
  const key = keyOf(target)
  let mine: Element | null = null
  return (el: any) => {
    if (el) {
      mine = el
      els[part].set(key, el)
      targets.set(el, target)
    } else if (mine) {
      targets.delete(mine)
      // A newer element of the same object may have taken the place already
      if (els[part].get(key) === mine) els[part].delete(key)
      mine = null
    }
  }
}

/* ── geometry of the lines ───────────────────────────────────────── */

const boardEl = ref<HTMLElement | null>(null)

interface Line {
  key: string
  d: string
  mid: { x: number; y: number }
  color: string
  /** Thick: class - type - table */
  heavy: boolean
  /** Objects whose hover lights the line */
  touches: any[]
  /** The mapping it belongs to, if any - picking a mapping lights all its lines */
  mapping: any | null
  /** What removing the line does, and how the popover names it */
  remove: (() => void) | null
  label: string
  /** Ends drawn on the line: the inheritance triangle, the embedding diamond */
  shapes?: { points: string; filled: boolean }[]
  /** Dashed: a reference (association end) to another class */
  dashed?: boolean
}

const lines = shallowRef<Line[]>([])
const boardSize = ref({ w: 0, h: 0 })

function anchor(el: Element | null | undefined, side: 'l' | 'r'): { x: number; y: number } | null {
  const b = boardEl.value
  const dot = el?.querySelector(`:scope > .dot.${side}`)
  if (!dot || !b) return null
  const r = dot.getBoundingClientRect()
  const o = b.getBoundingClientRect()
  return { x: r.left + r.width / 2 - o.left, y: r.top + r.height / 2 - o.top }
}

function curve(a: { x: number; y: number }, z: { x: number; y: number }): string {
  const dx = Math.max(30, (z.x - a.x) / 2)
  return `M${a.x},${a.y} C${a.x + dx},${a.y} ${z.x - dx},${z.y} ${z.x},${z.y}`
}

const ENTITY_COLOR = '#475569'

function layout(): void {
  const b = boardEl.value
  if (!b) return
  boardSize.value = { w: b.scrollWidth, h: b.scrollHeight }
  const out: Line[] = []
  const add = (key: string, from: Element | undefined, to: Element | undefined, line: Omit<Line, 'key' | 'd' | 'mid'>) => {
    const a = anchor(from, 'r')
    const z = anchor(to, 'l')
    if (a && z) out.push({ key, d: curve(a, z), mid: { x: (a.x + z.x) / 2, y: (a.y + z.y) / 2 }, ...line })
  }
  for (const t of view.value.types) {
    const tk = slug(t.name)
    // A line lights for the class, the entity and its tables - hovering any of them shows the whole chain
    const own = [t.card?.cls, t.type, ...(linksByType.value.get(t.type) ?? []).map(l => l.set)].filter(Boolean)
    if (t.card) {
      add(`${tk}.class`, els.class.get(t.card.cls), els.type.get(t.type), {
        color: ENTITY_COLOR, heavy: true, touches: own, mapping: null,
        remove: () => setTypeClass(t.type, null), label: `${t.card.name} → ${t.name}`
      })
    }
    for (const l of linksByType.value.get(t.type) ?? []) {
      add(`${tk}.table.${slug(nameOf(l.set))}`, els.link.get(l.holder ?? t.type), els.set.get(l.set), {
        color: ENTITY_COLOR, heavy: true, touches: [t.card?.cls, t.type, l.set].filter(Boolean), mapping: null,
        remove: () => unlinkClass(l), label: `${t.name} → ${nameOf(l.set)}${l.role === 'secondary' ? ' (sekundär)' : ''}`
      })
    }
    for (const e of t.model.mappings) {
      const color = colorOf(e.kind)
      const mk = `${tk}.${slug(nameOf(e.mapping))}`
      // The chain member - mapping - columns lights as one, also for the class, the entity and the columns' tables
      const chain = [
        t.card?.cls, t.type, e.feature, e.mapping,
        ...e.columns.flatMap(c => [c.column, c.column.eContainer?.()])
      ].filter(Boolean)
      if (e.feature) {
        add(`${mk}.member`, els.member.get(e.feature), els.mapping.get(e.mapping), {
          color, heavy: false, touches: chain, mapping: e.mapping, remove: null, label: ''
        })
      }
      for (const c of e.columns) {
        // An embedding's override starts at its own row below the mapping - while unfolded
        const sub = isOverrideColumn(c) && !isKind(e.kind, OVERRIDE_KINDS)
        if (sub && !isOpen(e.mapping)) continue
        add(`${mk}.${slug(nameOf(c.column))}`, sub ? els.override.get(c) : els.mapping.get(e.mapping), els.column.get(c.column), {
          color, heavy: false, touches: [t.card?.cls, t.type, e.feature, e.mapping, c.column, c.column.eContainer?.()].filter(Boolean), mapping: e.mapping,
          remove: () => disconnect(c as MappedColumn), label: `${nameOf(e.mapping)} → ${nameOf(c.column)}`
        })
      }
    }
  }
  layoutClassSide(out)
  lines.value = out
}

const EMBED_KINDS = new Set(['Embedded', 'EmbeddedId', 'ElementCollection'])

/** Lanes left of the class column, 5px apart; beyond them lines share one */
const LANES = 6

/**
 * Lines within the class column, in lanes left of it: a subclass's head to its
 * superclass's head (the hollow triangle there); an attribute typed with a
 * class on the board to that class (a diamond at the owner) - green when it is
 * mapped as an embedding; an association end to the class it leads to
 * (dashed) - in the colour of its mapping.
 */
function layoutClassSide(out: Line[]): void {
  const b = boardEl.value
  if (!b) return
  const o = b.getBoundingClientRect()
  const box = (el: Element | undefined) => {
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { left: r.left - o.left, right: r.right - o.left, top: r.top - o.top, bottom: r.bottom - o.top, mid: r.top + r.height / 2 - o.top }
  }
  const cards = view.value.classes
  let lane = 0
  /** The next lane: a few px apart, from the column's edge outwards */
  const nextLane = (left: number) => left - 14 - (lane++ % LANES) * 5
  for (const card of cards) {
    if (!card.parent) continue
    const parent = box(els.class.get(card.parent.cls))
    const head = box(els.class.get(card.cls))
    if (!parent || !head) continue
    const x = nextLane(Math.min(parent.left, head.left))
    const tip = parent.left
    out.push({
      key: `${slug(card.name)}.extends`,
      d: `M${head.left},${head.mid} H${x} V${parent.mid} H${tip - 9}`,
      mid: { x, y: (parent.mid + head.mid) / 2 },
      color: 'var(--text-color-secondary)',
      heavy: false,
      touches: [card.cls, card.parent.cls, card.type, card.parent.type].filter(Boolean),
      mapping: null,
      remove: null,
      label: '',
      shapes: [{ points: `${tip},${parent.mid} ${tip - 9},${parent.mid - 6} ${tip - 9},${parent.mid + 6}`, filled: false }]
    })
  }
  const byCls = new Map(cards.map(c => [c.cls, c]))
  for (const card of cards) {
    for (const m of card.members) {
      const target = byCls.get(m.typeObject)
      if (!target) continue
      const from = box(els.member.get(m.feature))
      const to = box(els.class.get(target.cls))
      if (!from || !to) continue
      const kind = entryByMember.value.get(m.feature)?.entry.kind
      const x = nextLane(Math.min(from.left, to.left))
      const y = from.mid
      if (m.isEnd) {
        out.push({
          key: `${slug(card.name)}.${slug(m.name)}.leads`,
          d: `M${from.left},${y} H${x} V${to.mid} H${to.left}`,
          mid: { x, y: (y + to.mid) / 2 },
          color: kind ? KIND_COLORS[kind] : ENTITY_COLOR,
          heavy: false,
          touches: [m.feature, card.cls, card.type, target.cls, target.type].filter(Boolean),
          mapping: null,
          remove: null,
          label: '',
          dashed: true
        })
        continue
      }
      out.push({
        key: `${slug(card.name)}.${slug(m.name)}.embeds`,
        d: `M${from.left - 10},${y} H${x} V${to.mid} H${to.left - 1}`,
        mid: { x, y: (y + to.mid) / 2 },
        color: kind && EMBED_KINDS.has(kind) ? KIND_COLORS[kind] : ENTITY_COLOR,
        heavy: false,
        touches: [m.feature, card.cls, card.type, target.cls, target.type].filter(Boolean),
        mapping: null,
        remove: null,
        label: '',
        shapes: [{ points: `${from.left},${y} ${from.left - 5},${y - 3.5} ${from.left - 10},${y} ${from.left - 5},${y + 3.5}`, filled: true }]
      })
    }
  }
}

let observer: ResizeObserver | null = null
onMounted(() => {
  nextTick(layout)
  if (typeof ResizeObserver !== 'undefined') observer = new ResizeObserver(() => layout())
  if (boardEl.value) observer?.observe(boardEl.value)
})
// The board is drawn anew when its tab comes back
watch(boardEl, (el, old) => {
  if (old) observer?.unobserve(old)
  if (el) observer?.observe(el)
})
onBeforeUnmount(() => observer?.disconnect())
watch([board, view, unfolded, pane], () => nextTick(layout))

/* ── picking ─────────────────────────────────────────────────────── */

/** The picked line (key) or mapping */
const pickedLine = shallowRef<string | null>(null)
const pickedMapping = shallowRef<any>(null)
const hovered = shallowRef<any>(null)

const picked = computed(() => lines.value.find(l => l.key === pickedLine.value) ?? null)

function pickLine(line: Line): void {
  pickedMapping.value = null
  pickedLine.value = pickedLine.value === line.key || !line.remove ? null : line.key
  if (!line.remove && line.mapping) pickedMapping.value = line.mapping
  boardEl.value?.focus()
}

function pickMapping(entry: MappingEntry): void {
  pickedLine.value = null
  pickedMapping.value = pickedMapping.value === entry.mapping ? null : entry.mapping
  boardEl.value?.focus()
}

function clearPick(): void {
  pickedLine.value = null
  pickedMapping.value = null
}

/** Whether a line stays bright: the picked one's, or those touching what is under the pointer */
function lit(line: Line): boolean {
  if (pickedLine.value) return line.key === pickedLine.value
  if (pickedMapping.value) return line.mapping === pickedMapping.value
  const h = hovered.value
  return !h || line.touches.includes(h)
}

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') { clearPick(); return }
  if (event.key !== 'Delete' && event.key !== 'Backspace') return
  const line = picked.value
  if (line?.remove) {
    event.preventDefault()
    unlinkLine(line)
    return
  }
  const entry = pickedMapping.value ? board.value.types.flatMap(t => t.model.mappings).find(e => e.mapping === pickedMapping.value) : null
  if (entry) {
    event.preventDefault()
    dropMapping(entry)
  }
}

function unlinkLine(line: Line): void {
  const remove = line.remove
  clearPick()
  if (remove) change(remove)
}

function dropMapping(entry: MappingEntry): void {
  clearPick()
  change(() => removeMapping(entry))
}

function setKind(tcard: TypeCard, entry: MappingEntry, event: Event): void {
  const kind = (event.target as HTMLSelectElement).value as MappingKind
  change(() => {
    const created = changeKind(tcard.model, entry, kind)
    if (created && pickedMapping.value === entry.mapping) pickedMapping.value = created
  })
}

/* ── dragging onto another column of the board ───────────────────── */

/** What each part can be dropped on */
const DROPS: Record<Part, Part[]> = {
  class: ['set', 'type'],
  set: ['class', 'type'],
  type: ['set', 'class'],
  link: [],
  member: ['column', 'mapping'],
  column: ['member', 'mapping'],
  mapping: ['column', 'member'],
  override: []
}

/** Which side its line leaves on: right for the left columns, left for the tables */
function sideOf(t: Target, towards: Part | null): 'l' | 'r' {
  if (t.part === 'class' || t.part === 'member') return 'r'
  if (t.part === 'set' || t.part === 'column') return 'l'
  // Middle column: towards the classes left, towards the tables right
  return towards === 'class' || towards === 'member' ? 'l' : 'r'
}

interface Drag {
  grip: Target
  start: { x: number; y: number }
  at: { x: number; y: number }
  moved: boolean
}

const drag = shallowRef<Drag | null>(null)
const dropTarget = shallowRef<Target | null>(null)

function begin(event: PointerEvent, part: Part, item: any, owner?: any): void {
  if (event.button !== 0 || (event.target as HTMLElement).closest('button, select, input')) return
  event.stopPropagation()
  const grip: Target = { part, item, owner }
  const el = els[part].get(keyOf(grip))
  const start = anchor(el, sideOf(grip, null)) ?? anchor(el, 'r') ?? anchor(el, 'l')
  if (!start) return
  drag.value = { grip, start, at: start, moved: false }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('keydown', onDragKey)
}

function hitAt(x: number, y: number): Target | null {
  const d = drag.value
  if (!d) return null
  let el: Element | null = document.elementFromPoint(x, y)
  for (; el && el !== boardEl.value; el = el.parentElement) {
    const t = targets.get(el)
    if (t && DROPS[d.grip.part].includes(t.part)) return t
  }
  return null
}

function onMove(event: PointerEvent): void {
  const d = drag.value
  const b = boardEl.value
  if (!d || !b) return
  const o = b.getBoundingClientRect()
  const at = { x: event.clientX - o.left, y: event.clientY - o.top }
  const target = hitAt(event.clientX, event.clientY)
  dropTarget.value = target
  // From the middle column the line leaves towards where it goes
  const el = els[d.grip.part].get(keyOf(d.grip))
  const start = d.grip.part === 'type' || d.grip.part === 'mapping'
    ? anchor(el, at.x < d.start.x ? 'l' : 'r') ?? d.start
    : d.start
  drag.value = { ...d, start, at, moved: d.moved || Math.hypot(at.x - d.start.x, at.y - d.start.y) > 4 }
}

function endDrag(): void {
  drag.value = null
  dropTarget.value = null
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerup', onUp)
  window.removeEventListener('keydown', onDragKey)
}

function onUp(event: PointerEvent): void {
  const d = drag.value
  const target = d?.moved ? hitAt(event.clientX, event.clientY) : null
  endDrag()
  if (!d || !target) return
  const pair = new Map<Part, Target>([[d.grip.part, d.grip], [target.part, target]])
  const get = (p: Part) => pair.get(p)
  const objects = editing.objects.value
  const cls = get('class'), set = get('set'), type = get('type')
  const member = get('member'), column = get('column'), mapping = get('mapping')
  if (cls && set) {
    change(() => linkClass(board.value, cls.item as ClassCard, (set.item as ColumnSetEntry).set))
    followNew((cls.item as ClassCard).cls)
  }
  else if (cls && type) change(() => setTypeClass((type.item as TypeCard).type, (cls.item as ClassCard).cls))
  else if (type && set) change(() => linkType((type.item as TypeCard).type, (set.item as ColumnSetEntry).set))
  else if (member && column) {
    const card = member.owner as ClassCard
    change(() => connectOnBoard(board.value, card, member.item as ClassMember, (column.item as ColumnEntry).column, objects))
  } else if (member && mapping) change(() => bindMember(mapping.item as MappingEntry, member.item as ClassMember))
  else if (mapping && column) {
    const tcard = mapping.owner as TypeCard
    change(() => connectMapping(tcard.model, mapping.item as MappingEntry, (column.item as ColumnEntry).column))
  }
}

function onDragKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') endDrag()
}

onBeforeUnmount(endDrag)

const dragPath = computed(() => {
  const d = drag.value
  if (!d?.moved) return ''
  return d.at.x >= d.start.x ? curve(d.start, d.at) : curve(d.at, d.start)
})

const dragColor = computed(() => {
  const d = drag.value
  if (!d) return ''
  const g = d.grip
  if (g.part === 'class' || g.part === 'set' || g.part === 'type') return ENTITY_COLOR
  const kind = g.part === 'mapping' ? (g.item as MappingEntry).kind
    : g.part === 'member' ? entryByMember.value.get((g.item as ClassMember).feature)?.entry.kind
    : entryByColumn.value.get((g.item as ColumnEntry).column)?.kind
  return kind && kind !== 'Transient' ? KIND_COLORS[kind] : 'var(--primary-color)'
})

function isTarget(part: Part, key: any): boolean {
  const t = dropTarget.value
  return !!t && t.part === part && keyOf(t) === key
}

/* ── creating the other side ─────────────────────────────────────── */

/** Mapped from the unmapped view: the board follows the class to its new entity */
function followNew(cls: any): void {
  if (focus.value === 'unmapped' && cls) focusOn(toRaw(cls))
}

function addTable(card: ClassCard): void {
  change(() => { createTableFor(board.value, card, editing.dataTypes.value, editing.objects.value) })
  followNew(card.cls)
}

function addClass(set: ColumnSetEntry): void {
  let cls: any = null
  change(() => { cls = createClassFor(board.value, set, editing.objects.value) })
  followNew(cls)
}

function addColumn(card: ClassCard, member: ClassMember): void {
  const model = card.model
  const set = model?.sets[0]?.set
  if (set && model) change(() => { createColumnFor(model, member, set, editing.dataTypes.value) })
}

/** The type an unmapped column of the set would get its attribute through: the one stored there, with a class */
function typeForSet(set: ColumnSetEntry): TypeCard | null {
  return linksBySet.value.get(set.set)?.find(l => l.tcard.card)?.tcard ?? null
}

function addAttribute(set: ColumnSetEntry, column: ColumnEntry): void {
  const t = typeForSet(set)
  if (t?.card) change(() => { createAttributeFor(t.model, t.card!.cls, column, editing.objects.value) })
}

function autoMap(): void {
  const m = matches.value
  change(() => {
    for (const x of m.classes) linkClass(board.value, x.card, x.set.set)
    for (const x of m.members) if (x.card.model) connect(x.card.model, x.member, x.column.column)
  })
}

function setLabel(kind: string): string {
  return kind === 'View' ? 'View' : kind === 'Table' ? 'Tabelle' : kind
}

const KIND_OF_TYPE: Record<string, string> = { Entity: 'Entity', MappedSuperclass: 'Mapped Superclass', Embeddable: 'Embeddable' }

const popoverStyle = computed(() => {
  const p = picked.value
  return p ? { left: `${p.mid.x}px`, top: `${p.mid.y}px` } : {}
})
</script>

<template>
  <section class="mapping" :data-testid="testId">
    <header class="bar">
      <span class="heading">Mapping</span>
      <!-- the board, and a tab per kind of what the set holds besides its types -->
      <nav v-if="extras.length" class="panes" role="tablist">
        <button
          type="button"
          role="tab"
          :aria-selected="pane === 'board'"
          :class="{ on: pane === 'board' }"
          :data-testid="`${testId}.Pane@board`"
          @click="pane = 'board'"
        >Tafel</button>
        <button
          v-for="g in extras"
          :key="g.id"
          type="button"
          role="tab"
          :aria-selected="pane === g.id"
          :class="{ on: pane === g.id }"
          :data-testid="`${testId}.Pane@${g.id}`"
          @click="pane = g.id"
        >{{ g.label }}<span class="n">{{ g.items.length }}</span></button>
      </nav>
      <template v-if="pane === 'board'">
        <span class="legend">
          <span v-for="k in presentKinds" :key="k" class="chip" :style="{ '--c': KIND_COLORS[k] }">{{ KIND_LABELS[k] }}</span>
        </span>
        <button v-if="matchCount" class="auto" type="button" :data-testid="`${testId}.Auto`" :title="matchTitle" @click="autoMap">
          <i class="pi pi-bolt"></i> Automatisch zuordnen ({{ matchCount }})
        </button>
      </template>
    </header>

    <!-- queries, result set mappings, entity graphs … -->
    <div v-if="currentExtras" class="extras">
      <table class="extra-table">
        <thead>
          <tr>
            <th>Name</th>
            <th v-if="EXTRA_HEADS[currentExtras.id].kind">{{ EXTRA_HEADS[currentExtras.id].kind }}</th>
            <th v-if="EXTRA_HEADS[currentExtras.id].detail">{{ EXTRA_HEADS[currentExtras.id].detail }}</th>
            <th v-if="EXTRA_HEADS[currentExtras.id].refs">{{ EXTRA_HEADS[currentExtras.id].refs }}</th>
            <th class="actions"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(it, n) in currentExtras.items" :key="n" :data-testid="`${testId}.Extra@${slug(it.name)}`">
            <td class="mono extra-name">{{ it.name }}</td>
            <td v-if="EXTRA_HEADS[currentExtras.id].kind"><span v-if="it.kind" class="extra-kind">{{ it.kind }}</span></td>
            <td v-if="EXTRA_HEADS[currentExtras.id].detail" class="extra-detail">
              <code v-if="it.detail" class="mono">{{ it.detail }}</code>
            </td>
            <td v-if="EXTRA_HEADS[currentExtras.id].refs">
              <span class="extra-refs">
                <span v-for="(r, i) in it.refs" :key="i" class="extra-ref" :title="r.title">{{ r.label }}</span>
                <span v-if="!it.refs.length" class="type">–</span>
              </span>
            </td>
            <td class="actions">
              <button class="icon" type="button" title="In der Kontextansicht öffnen" @click="editing.setContext(it.object)"><i class="pi pi-external-link"></i></button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <template v-else>
    <!-- every managed type, the picked one on the board -->
    <div v-if="board.types.length > 1" class="strip" :data-testid="`${testId}.Strip`">
      <div class="strip-bar">
        <button
          type="button"
          class="strip-mode"
          :class="{ on: focus === 'all' }"
          :data-testid="`${testId}.Strip.All`"
          title="Die ganze Tafel zeigen"
          @click="focusOn('all')"
        >Alle</button>
        <button
          v-if="unmappedCount"
          type="button"
          class="strip-mode"
          :class="{ on: focus === 'unmapped' }"
          :data-testid="`${testId}.Strip.Unmapped`"
          title="Klassen ohne Entity und Tabellen ohne Klasse - zum Verbinden"
          @click="focusOn('unmapped')"
        >Ohne Mapping<span class="n">{{ unmappedCount }}</span></button>
        <input v-if="strip.length > 12" v-model="stripQuery" class="strip-search" placeholder="Entity suchen …" aria-label="Entity suchen" />
      </div>
      <div class="strip-list">
        <button
          v-for="e in shownStrip"
          :key="e.tcard.name + '@' + strip.indexOf(e)"
          type="button"
          class="strip-item"
          :class="[e.tcard.kind, { on: focus === e.tcard.type }]"
          :title="e.table ? `${e.tcard.name} → ${e.table}` : e.tcard.name"
          :data-testid="`${testId}.Strip.Type@${slug(e.tcard.name)}`"
          @click="focusOn(e.tcard.type)"
        >
          <span v-if="STRIP_BADGE[e.tcard.kind]" class="strip-badge">{{ STRIP_BADGE[e.tcard.kind] }}</span>
          <span class="strip-name">{{ e.tcard.name }}</span>
          <span class="strip-counts">
            <span v-for="c in e.counts" :key="c.kind" class="count" :style="{ '--c': KIND_COLORS[c.kind] }" :title="`${c.n} × ${KIND_LABELS[c.kind]}`">{{ c.n }}</span>
            <span v-if="e.overrides" class="count override" :title="`${e.overrides} Overrides`">{{ e.overrides }}</span>
          </span>
        </button>
      </div>
    </div>
    <div v-if="!hasPackage || !hasSchema" class="hint">
      <i class="pi pi-info-circle"></i>
      <template v-if="!hasPackage">Solange keine Klasse gemappt ist, zeigt die Tafel alle Klassen und kann keine neuen anlegen – das Paket ergibt sich aus den gemappten Klassen. </template>
      <template v-if="!hasSchema">Solange keine Entity eine Tabelle hat, zeigt sie alle Tabellen und kann keine neuen anlegen – das Schema ergibt sich aus den Tabellen.</template>
    </div>

    <div
      ref="boardEl"
      class="board"
      tabindex="0"
      :class="{ dragging: drag?.moved }"
      @keydown="onKey"
      @click.self="clearPick"
    >
      <!-- the classes -->
      <div class="side">
        <div class="column-title">Klassen</div>
        <div v-if="!view.classes.length" class="card"><div class="empty">{{ focus === 'unmapped' ? 'Jede Klasse hat eine Entity.' : 'Keine Klassen.' }}</div></div>
        <div
          v-for="card in view.classes"
          :key="card.name + '@' + view.classes.indexOf(card)"
          class="card class-card"
          :class="{ unmapped: !card.type }"
          :data-testid="`${testId}.Class@${slug(card.name)}`"
        >
          <div
            :ref="reg('class', card)"
            class="card-head grip"
            :class="{ target: isTarget('class', card.cls) }"
            @pointerdown="begin($event, 'class', card)"
            @pointerenter="hovered = card.cls"
            @pointerleave="hovered = null"
          >
            <span class="badge">{{ card.kind === 'Embeddable' || card.kind === 'MappedSuperclass' ? KIND_OF_TYPE[card.kind] : 'Klasse' }}</span>
            <span class="head-name">{{ card.name }}</span>
            <span v-if="card.parent" class="extends" :title="`Spezialisiert ${card.parent.name}`">▷ {{ card.parent.name }}</span>
            <button
              v-if="!card.model?.sets.length && card.kind !== 'Embeddable' && card.kind !== 'MappedSuperclass' && hasSchema"
              class="add"
              type="button"
              :data-testid="`${testId}.Class@${slug(card.name)}.AddTable`"
              title="Neue Tabelle mit einer Spalte je Attribut anlegen und verbinden"
              @click="addTable(card)"
            >+ Tabelle</button>
            <button
              v-if="focus !== 'all' && card.type && card.kind === 'Entity' && card.type !== focus"
              class="icon focus-to"
              type="button"
              :data-testid="`${testId}.Class@${slug(card.name)}.Focus`"
              :title="`${card.name} in den Fokus`"
              @click="focusOn(card.type)"
            ><i class="pi pi-arrow-circle-right"></i></button>
            <span class="dot r"></span>
          </div>
          <div v-if="!card.members.length" class="empty">Keine Attribute.</div>
          <div
            v-for="m in card.members"
            :key="m.name + (m.isEnd ? '#end' : '')"
            :ref="reg('member', m, card)"
            class="item member"
            :class="{
              mapped: entryByMember.get(m.feature) && entryByMember.get(m.feature)!.entry.kind !== 'Transient',
              transient: entryByMember.get(m.feature)?.entry.kind === 'Transient',
              target: isTarget('member', m.feature)
            }"
            :style="{ '--c': colorOf(entryByMember.get(m.feature)?.entry.kind) }"
            :data-testid="`${testId}.Class@${slug(card.name)}.Member@${slug(m.name)}`"
            @pointerdown="begin($event, 'member', m, card)"
            @pointerenter="hovered = m.feature"
            @pointerleave="hovered = null"
          >
            <i v-if="m.isEnd" class="pi pi-arrow-right-arrow-left end-icon" title="Assoziationsende"></i>
            <span class="name">{{ m.name }}</span>
            <span class="type">{{ m.typeName }}{{ m.toMany ? '[*]' : '' }}</span>
            <button
              v-if="!entryByMember.get(m.feature) && card.model?.sets.length"
              class="add"
              type="button"
              :data-testid="`${testId}.Class@${slug(card.name)}.Member@${slug(m.name)}.AddColumn`"
              :title="`Neue Spalte in ${card.model.sets[0].name} anlegen und verbinden`"
              @click="addColumn(card, m)"
            >+ Spalte</button>
            <span class="dot r"></span>
          </div>
        </div>
      </div>

      <div class="gutter"></div>

      <!-- the managed types with their mappings -->
      <div class="side">
        <div class="column-title">Mapping</div>
        <div v-if="!view.types.length" class="card"><div class="empty">{{ focus === 'unmapped' ? 'Eine Klasse auf eine Tabelle ziehen – daraus wird eine Entity.' : 'Noch keine Entity – eine Klasse auf eine Tabelle ziehen.' }}</div></div>
        <div
          v-for="t in view.types"
          :key="t.name + '@' + view.types.indexOf(t)"
          class="card type-card"
          :class="t.kind"
          :data-testid="`${testId}.Type@${slug(t.name)}`"
        >
          <div
            :ref="reg('type', t)"
            class="card-head grip"
            :class="{ target: isTarget('type', t.type) }"
            @pointerdown="begin($event, 'type', t)"
            @pointerenter="hovered = t.type"
            @pointerleave="hovered = null"
          >
            <span class="dot l"></span>
            <span class="badge">{{ KIND_OF_TYPE[t.kind] ?? t.kind }}</span>
            <span class="head-name">{{ t.name }}</span>
            <button class="icon" type="button" title="In der Kontextansicht öffnen" @click="editing.setContext(t.type)"><i class="pi pi-external-link"></i></button>
            <button class="icon danger" type="button" :title="`${KIND_OF_TYPE[t.kind] ?? t.kind} mit allen Mappings entfernen`" @click="change(() => removeType(t.type))"><i class="pi pi-trash"></i></button>
            <span v-if="!linksByType.get(t.type)" class="dot r"></span>
          </div>
          <!-- each table it is stored in, with the mappings whose columns lie there; then those without -->
          <div v-if="!t.model.mappings.length && !linksByType.get(t.type)" class="empty">Keine Mappings – ein Attribut auf eine Spalte ziehen.</div>
          <template v-for="g in groupsOf(t)" :key="g.overrides ? '#overrides' : g.link ? nameOf(g.link.set) + g.link.role : '-'">
            <div
              v-if="g.link"
              :ref="reg('link', g.link)"
              class="item link-row"
              :class="g.link.role"
              :data-testid="`${testId}.Type@${slug(t.name)}.Table@${slug(nameOf(g.link.set))}`"
              @pointerenter="hovered = g.link.set"
              @pointerleave="hovered = null"
            >
              <i class="pi pi-table link-icon"></i>
              <span class="name mono">{{ nameOf(g.link.set) }}</span>
              <span class="type">{{ g.link.role === 'secondary' ? 'sekundär' : 'primär' }}</span>
              <button class="icon danger row-action" type="button" title="Tabelle lösen" @click="change(() => unlinkClass(g.link!))"><i class="pi pi-times"></i></button>
              <span class="dot r"></span>
            </div>
            <button
              v-else-if="g.overrides"
              type="button"
              class="item fold-row"
              :aria-expanded="isOpen(t.type)"
              :data-testid="`${testId}.Type@${slug(t.name)}.Overrides`"
              title="Überschriebene Attribute und Assoziationen der Oberklassen"
              @click="toggleOpen(t.type)"
            >
              <i class="pi fold-icon" :class="isOpen(t.type) ? 'pi-chevron-down' : 'pi-chevron-right'"></i>
              <span class="name">Overrides</span>
              <span class="n">{{ g.mappings.length }}</span>
            </button>
            <div v-else-if="g.mappings.length && linksByType.get(t.type)" class="item link-row none">
              <span class="type">ohne Tabelle</span>
            </div>
            <template v-for="e in g.overrides && !isOpen(t.type) ? [] : g.mappings" :key="nameOf(e.mapping) + e.kind">
            <div
              :ref="reg('mapping', e, t)"
              class="item mapping-row"
              :class="{ picked: pickedMapping === e.mapping, target: isTarget('mapping', e.mapping), orphan: !memberOfEntry(t, e) }"
              :style="{ '--c': colorOf(e.kind) }"
              :data-testid="`${testId}.Type@${slug(t.name)}.Mapping@${slug(nameOf(e.mapping))}`"
              @pointerdown="begin($event, 'mapping', e, t)"
              @click="pickMapping(e)"
              @pointerenter="hovered = e.mapping"
              @pointerleave="hovered = null"
            >
              <span class="dot l"></span>
              <select
                class="kind"
                :value="e.kind"
                :disabled="kindChoices(e).length < 2"
                :data-testid="`${testId}.Type@${slug(t.name)}.Mapping@${slug(nameOf(e.mapping))}.Kind`"
                title="Art des Mappings"
                @click.stop
                @change="setKind(t, e, $event)"
              >
                <option v-for="k in kindChoices(e)" :key="k" :value="k">{{ KIND_LABELS[k] }}</option>
              </select>
              <span class="name">{{ nameOf(e.mapping) }}</span>
              <span v-for="x in elsewhere(e)" :key="x" class="elsewhere" title="Spalte in einer anderen Tabelle">→ {{ x }}</span>
              <button
                v-if="overrideColumnsOf(e).length"
                type="button"
                class="fold-chip"
                :aria-expanded="isOpen(e.mapping)"
                :data-testid="`${testId}.Type@${slug(t.name)}.Mapping@${slug(nameOf(e.mapping))}.Overrides`"
                title="Die Spalten der eingebetteten Attribute"
                @click.stop="toggleOpen(e.mapping)"
              ><i class="pi" :class="isOpen(e.mapping) ? 'pi-chevron-down' : 'pi-chevron-right'"></i> {{ overrideColumnsOf(e).length }} Overrides</button>
              <span class="row-actions">
                <button class="icon" type="button" title="In der Kontextansicht öffnen" @click.stop="editing.setContext(e.mapping)"><i class="pi pi-external-link"></i></button>
                <button
                  class="icon danger"
                  type="button"
                  title="Mapping entfernen"
                  :data-testid="`${testId}.Type@${slug(t.name)}.Mapping@${slug(nameOf(e.mapping))}.Remove`"
                  @click.stop="dropMapping(e)"
                ><i class="pi pi-times"></i></button>
              </span>
              <span class="dot r"></span>
            </div>
            <!-- an embedding's overrides, each with its own line -->
            <template v-if="isOpen(e.mapping)">
              <div
                v-for="c in overrideColumnsOf(e)"
                :key="(c.path ?? '') + '|' + nameOf(c.column)"
                :ref="reg('override', c, t)"
                class="item override-row"
                :style="{ '--c': colorOf(e.kind) }"
                @pointerenter="hovered = c.column"
                @pointerleave="hovered = null"
              >
                <span class="name">{{ c.path }}</span>
                <span class="type mono">{{ nameOf(c.column) }}</span>
                <span class="dot r"></span>
              </div>
            </template>
            </template>
          </template>
        </div>
      </div>

      <div class="gutter"></div>

      <!-- the tables and views -->
      <div class="side">
        <div class="column-title">Tabellen und Views</div>
        <div v-if="!view.sets.length" class="card"><div class="empty">{{ focus === 'unmapped' ? 'Jede Tabelle hat eine Entity.' : 'Keine Tabellen oder Views.' }}</div></div>
        <div
          v-for="s in view.sets"
          :key="s.name + '@' + view.sets.indexOf(s)"
          class="card set-card"
          :class="[s.kind === 'View' ? 'view' : 'table', { unmapped: !linksBySet.get(s.set) }]"
          :data-testid="`${testId}.Set@${slug(s.name)}`"
        >
          <div
            :ref="reg('set', s)"
            class="card-head grip"
            :class="{ target: isTarget('set', s.set) }"
            @pointerdown="begin($event, 'set', s)"
            @pointerenter="hovered = s.set"
            @pointerleave="hovered = null"
          >
            <span class="dot l"></span>
            <span class="badge">{{ setLabel(s.kind) }}</span>
            <span class="head-name mono">{{ s.name }}</span>
            <button
              v-if="!linksBySet.get(s.set) && hasPackage"
              class="add"
              type="button"
              :data-testid="`${testId}.Set@${slug(s.name)}.AddClass`"
              title="Neue Klasse mit einem Attribut je Spalte anlegen und verbinden"
              @click="addClass(s)"
            >+ Klasse</button>
          </div>
          <div v-if="!s.columns.length" class="empty">Keine Spalten.</div>
          <div
            v-for="c in s.columns"
            :key="c.name"
            :ref="reg('column', c)"
            class="item column"
            :class="{ mapped: entryByColumn.has(c.column), target: isTarget('column', c.column) }"
            :style="{ '--c': colorOf(entryByColumn.get(c.column)?.kind) }"
            :data-testid="`${testId}.Set@${slug(s.name)}.Column@${slug(c.name)}`"
            @pointerdown="begin($event, 'column', c)"
            @pointerenter="hovered = c.column"
            @pointerleave="hovered = null"
          >
            <span class="dot l"></span>
            <i v-if="c.primaryKey" class="pi pi-key key" title="Primärschlüssel"></i>
            <i v-else-if="c.foreignKey" class="pi pi-link fk" title="Fremdschlüssel"></i>
            <span class="name mono">{{ c.name }}</span>
            <span class="type mono">{{ c.typeName }}</span>
            <button
              v-if="!entryByColumn.has(c.column) && typeForSet(s)"
              class="add"
              type="button"
              :data-testid="`${testId}.Set@${slug(s.name)}.Column@${slug(c.name)}.AddAttribute`"
              :title="`Neues Attribut in ${typeForSet(s)!.card!.name} anlegen und verbinden`"
              @click="addAttribute(s, c)"
            >+ Attribut</button>
          </div>
        </div>
      </div>

      <!-- the lines -->
      <svg class="lines" :width="boardSize.w" :height="boardSize.h">
        <g v-for="l in lines" :key="l.key" :class="{ dim: !lit(l), picked: pickedLine === l.key, heavy: l.heavy, dashed: l.dashed }">
          <path class="hit" :d="l.d" :data-testid="`${testId}.Line@${l.key}`" @click.stop="pickLine(l)" />
          <path class="line" :d="l.d" :stroke="l.color" />
          <polygon v-for="(sh, i) in l.shapes ?? []" :key="i" class="shape" :points="sh.points" :stroke="l.color" :fill="sh.filled ? l.color : 'var(--surface-card)'" />
        </g>
        <path v-if="dragPath" class="line drag" :d="dragPath" :stroke="dragColor" />
      </svg>

      <!-- the picked line -->
      <div v-if="picked?.remove" class="popover" :style="popoverStyle" :data-testid="`${testId}.Popover`" @click.stop>
        <span class="popover-label">{{ picked.label }}</span>
        <span class="sep"></span>
        <button type="button" class="icon danger" title="Verbindung lösen (Entf)" @click="unlinkLine(picked)"><i class="pi pi-times"></i></button>
      </div>
    </div>
    </template>
  </section>
</template>

<style scoped>
.mapping {
  margin: 0.4rem 0 0.6rem;
}

.bar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.35rem;
}

.heading {
  font-size: var(--cwm-fs-small, 0.72rem);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-color-secondary);
}

.legend {
  display: flex;
  gap: 0.25rem;
  flex-wrap: wrap;
}

.chip {
  font: inherit;
  font-size: var(--cwm-fs-small, 0.72rem);
  line-height: 1.2;
  padding: 0.05rem 0.4rem;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--c) 45%, transparent);
  background: color-mix(in srgb, var(--c) 14%, transparent);
  color: var(--c);
  font-weight: 600;
}

button.chip {
  cursor: pointer;
}

button.chip.on {
  background: var(--c);
  color: #fff;
}

.auto {
  margin-left: auto;
  font: inherit;
  font-size: var(--cwm-fs-text, 0.85rem);
  cursor: pointer;
  border: 1px solid var(--surface-border);
  border-radius: 4px;
  background: var(--surface-card);
  color: var(--primary-color);
  padding: 0.15rem 0.5rem;
}

.auto:hover {
  background: var(--surface-hover);
}

/* ── the tabs: the board, then queries and the like ── */
.panes {
  display: flex;
  gap: 0.15rem;
  flex-wrap: wrap;
}

.panes button,
.strip-mode {
  font: inherit;
  font-size: var(--cwm-fs-text, 0.85rem);
  cursor: pointer;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--text-color-secondary);
  padding: 0.1rem 0.5rem;
}

.panes button:hover,
.strip-mode:hover {
  background: var(--surface-hover);
  color: var(--text-color);
}

.panes button.on,
.strip-mode.on {
  border-color: var(--surface-border);
  background: var(--surface-card);
  color: var(--text-color);
  font-weight: 600;
}

.n {
  margin-left: 0.3rem;
  font-size: var(--cwm-fs-small, 0.72rem);
  color: var(--text-color-secondary);
  font-weight: 400;
}

/* ── the strip of managed types ── */
.strip {
  margin-bottom: 0.6rem;
  padding: 0.4rem;
  border: 1px solid var(--surface-border);
  border-radius: 6px;
  background: var(--surface-ground);
}

.strip-bar {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  margin-bottom: 0.35rem;
}

.strip-search {
  margin-left: auto;
  font: inherit;
  font-size: var(--cwm-fs-text, 0.85rem);
  padding: 0.1rem 0.4rem;
  border: 1px solid var(--surface-border);
  border-radius: 4px;
  background: var(--surface-card);
  color: var(--text-color);
  width: 12rem;
}

.strip-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
  gap: 0.25rem;
  max-height: 9.5rem;
  overflow-y: auto;
}

.strip-item {
  --head: #4f46e5;
  font: inherit;
  font-size: var(--cwm-fs-text, 0.85rem);
  display: flex;
  align-items: center;
  gap: 0.35rem;
  min-width: 0;
  cursor: pointer;
  padding: 0.15rem 0.4rem;
  border: 1px solid var(--surface-border);
  border-left: 3px solid var(--head);
  border-radius: 4px;
  background: var(--surface-card);
  color: var(--text-color);
  text-align: left;
}

.strip-item.MappedSuperclass {
  --head: #9333ea;
}

.strip-item.Embeddable {
  --head: #16a34a;
}

.strip-item:hover {
  background: var(--surface-hover);
}

.strip-item.on {
  background: color-mix(in srgb, var(--head) 14%, var(--surface-card));
  border-color: var(--head);
  font-weight: 600;
}

.strip-badge {
  font-size: var(--cwm-fs-small, 0.72rem);
  font-weight: 700;
  color: var(--head);
}

.strip-name {
  flex: 1 1 auto;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.strip-counts {
  display: flex;
  gap: 0.15rem;
  flex: none;
}

.count {
  font-size: var(--cwm-fs-small, 0.72rem);
  font-weight: 600;
  line-height: 1.3;
  min-width: 1.1rem;
  text-align: center;
  padding: 0 0.2rem;
  border-radius: 999px;
  background: color-mix(in srgb, var(--c) 16%, transparent);
  color: var(--c);
}

.count.override {
  --c: #b45309;
  background: transparent;
  border: 1px dashed color-mix(in srgb, var(--c) 50%, transparent);
}

/* ── queries, result set mappings … ── */
.extras {
  overflow-x: auto;
}

.extra-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--cwm-fs-text, 0.85rem);
}

.extra-table th {
  text-align: left;
  font-size: var(--cwm-fs-small, 0.72rem);
  font-weight: 600;
  color: var(--text-color-secondary);
  padding: 0.2rem 0.5rem;
  border-bottom: 1px solid var(--surface-border);
}

.extra-table td {
  padding: 0.3rem 0.5rem;
  vertical-align: top;
  border-bottom: 1px solid color-mix(in srgb, var(--surface-border) 60%, transparent);
}

.extra-table tr:hover td {
  background: var(--surface-hover);
}

.extra-name {
  white-space: nowrap;
  font-weight: 500;
}

.extra-kind {
  font-size: var(--cwm-fs-small, 0.72rem);
  font-weight: 600;
  padding: 0.05rem 0.4rem;
  border-radius: 999px;
  border: 1px solid var(--surface-border);
  white-space: nowrap;
}

.extra-detail code {
  display: block;
  max-height: 8.5em;
  overflow: auto;
  white-space: pre-wrap;
  font-size: var(--cwm-fs-small, 0.72rem);
  color: var(--text-color);
}

.extra-refs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem;
}

.extra-ref {
  font-size: var(--cwm-fs-small, 0.72rem);
  padding: 0 0.4rem;
  border: 1px solid var(--surface-border);
  border-radius: 999px;
  background: var(--surface-ground);
  white-space: nowrap;
}

.extra-table .actions {
  width: 1%;
  white-space: nowrap;
}

.board {
  position: relative;
  display: grid;
  grid-template-columns: minmax(12rem, 1fr) minmax(2.5rem, 5rem) minmax(13rem, 1fr) minmax(2.5rem, 5rem) minmax(12rem, 1fr);
  align-items: start;
  outline: none;
  user-select: none;
  /* Lanes for the lines from a subclass to its superclass and from an attribute to the class it embeds */
  padding-left: 3rem;
}

.extends {
  font-size: var(--cwm-fs-small, 0.72rem);
  color: var(--text-color-secondary);
  white-space: nowrap;
}

.shape {
  stroke-width: 1.5;
}

.dim .shape {
  opacity: 0.1;
}

.board.dragging {
  cursor: grabbing;
}

.side {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  min-width: 0;
  position: relative;
  z-index: 1;
}

.card {
  border: 1px solid var(--surface-border);
  border-radius: 6px;
  background: var(--surface-card);
  --head: #1e40af;
}

.class-card {
  --head: #b45309;
}

.type-card {
  --head: #4f46e5;
}

.type-card.Embeddable {
  --head: #16a34a;
}

.type-card.MappedSuperclass {
  --head: #9333ea;
}

.column-title {
  font-size: var(--cwm-fs-small, 0.72rem);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-color-secondary);
  text-align: center;
}

.set-card.table {
  --head: #334155;
}

.set-card.view {
  --head: #0f766e;
}

.card-head {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.5rem;
  background: color-mix(in srgb, var(--head) 12%, var(--surface-card));
  border-bottom: 2px solid var(--head);
  border-radius: 5px 5px 0 0;
}

/* A head is grabbed to link the class with a table or view */
.card-head.grip {
  position: relative;
  cursor: grab;
}

.card-head.target {
  outline: 2px dashed var(--primary-color);
  outline-offset: -2px;
}

.card-head .dot {
  --c: #475569;
  width: 11px;
  height: 11px;
  margin-top: -6px;
}

.head-name {
  font-weight: 600;
  flex: 1 1 auto;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.card-head .add {
  margin-left: 0;
}

.card-head:hover .add {
  opacity: 1;
}

/* Neither stored nor storing: dimmed until linked */
.card.unmapped {
  border-style: dashed;
}

.card.unmapped .card-head {
  --head: #94a3b8;
}

.hint {
  font-size: var(--cwm-fs-text, 0.85rem);
  color: var(--text-color-secondary);
  margin-bottom: 0.35rem;
}

.badge {
  font-size: var(--cwm-fs-small, 0.72rem);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  font-weight: 700;
  color: var(--head);
  white-space: nowrap;
}

.empty {
  padding: 0.5rem;
  font-size: var(--cwm-fs-text, 0.85rem);
  color: var(--text-color-secondary);
}

.item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.22rem 0.6rem;
  min-height: 1.7rem;
  border-left: 3px solid transparent;
  cursor: grab;
  font-size: var(--cwm-fs-text, 0.85rem);
}

.item + .item {
  border-top: 1px solid color-mix(in srgb, var(--surface-border) 60%, transparent);
}

.item:hover {
  background: var(--surface-hover);
}

.item.mapped {
  border-left-color: var(--c);
}

.column.mapped {
  border-left-color: transparent;
  border-right: 3px solid var(--c);
}

.item.target {
  background: color-mix(in srgb, var(--primary-color) 16%, transparent);
  outline: 2px dashed var(--primary-color);
  outline-offset: -2px;
}

.item.transient .name {
  text-decoration: line-through;
  color: var(--text-color-secondary);
}

.name {
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.type {
  color: var(--text-color-secondary);
  font-size: var(--cwm-fs-small, 0.72rem);
  white-space: nowrap;
}

.mono {
  font-family: 'JetBrains Mono', 'Fira Code', Consolas, monospace;
}

.kind {
  font: inherit;
  font-size: var(--cwm-fs-small, 0.72rem);
  font-weight: 700;
  min-width: 2.6rem;
  text-align: center;
  padding: 0.05rem 0.3rem;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--c) 45%, transparent);
  background: color-mix(in srgb, var(--c) 14%, transparent);
  color: var(--c);
  cursor: pointer;
}

.end-icon {
  font-size: 0.7rem;
  color: var(--text-color-secondary);
}

.key {
  font-size: var(--cwm-fs-small, 0.72rem);
  color: #d97706;
}

.fk {
  font-size: var(--cwm-fs-small, 0.72rem);
  color: #7c3aed;
}

.elsewhere {
  font-size: var(--cwm-fs-small, 0.72rem);
  color: var(--text-color-secondary);
  white-space: nowrap;
}

.add {
  margin-left: auto;
  font: inherit;
  font-size: var(--cwm-fs-small, 0.72rem);
  cursor: pointer;
  border: 1px dashed var(--surface-border);
  border-radius: 4px;
  background: transparent;
  color: var(--primary-color);
  padding: 0 0.35rem;
  opacity: 0;
}

.item:hover .add {
  opacity: 1;
}

/* The ends of the lines: right on a member, left on a column */
.dot {
  position: absolute;
  top: 50%;
  width: 9px;
  height: 9px;
  margin-top: -5px;
  border-radius: 50%;
  border: 2px solid var(--c);
  background: var(--surface-card);
}

.dot.r {
  right: -6px;
}

.dot.l {
  left: -6px;
}

.mapped .dot,
.mapping-row .dot,
.card:not(.unmapped) > .card-head .dot,
.link-row .dot {
  background: var(--c);
}

/* The rows of a managed type: its tables, then its mappings */
.link-row {
  --c: #475569;
  cursor: default;
  font-size: var(--cwm-fs-text, 0.85rem);
  background: color-mix(in srgb, var(--head) 5%, transparent);
}

.link-row.none {
  padding-top: 0.1rem;
  padding-bottom: 0.1rem;
  min-height: 0;
}

.link-row.secondary .name {
  font-style: italic;
}

.link-icon {
  font-size: 0.75rem;
  color: var(--text-color-secondary);
}

.mapping-row {
  border-left-color: var(--c);
  /* Below its table's row */
  padding-left: 1.2rem;
}

/* Folded overrides: the row that unfolds them, and each one below */
.fold-row {
  font: inherit;
  font-size: var(--cwm-fs-text, 0.85rem);
  width: 100%;
  cursor: pointer;
  border: none;
  border-top: 1px solid color-mix(in srgb, var(--surface-border) 60%, transparent);
  border-left: 3px solid #b45309;
  background: transparent;
  color: var(--text-color-secondary);
  text-align: left;
}

.fold-icon {
  font-size: 0.65rem;
}

.fold-chip {
  font: inherit;
  font-size: var(--cwm-fs-small, 0.72rem);
  cursor: pointer;
  white-space: nowrap;
  padding: 0 0.35rem;
  border: 1px dashed color-mix(in srgb, var(--c) 50%, transparent);
  border-radius: 999px;
  background: transparent;
  color: var(--c);
}

.fold-chip .pi {
  font-size: 0.6rem;
}

.override-row {
  cursor: default;
  padding-left: 2.2rem;
  border-left-color: color-mix(in srgb, var(--c) 45%, transparent);
  background: color-mix(in srgb, var(--c) 4%, transparent);
}

.override-row .dot {
  background: var(--c);
  width: 7px;
  height: 7px;
  margin-top: -4px;
}

.override-row .type {
  margin-left: auto;
}

.focus-to {
  margin-left: auto;
  color: var(--head);
}

.mapping-row.picked {
  background: color-mix(in srgb, var(--c) 14%, transparent);
}

.mapping-row.orphan .name {
  color: var(--red-500, #dc2626);
}

.row-actions,
.row-action {
  margin-left: auto;
  display: flex;
  opacity: 0;
}

.item:hover .row-actions,
.item:hover .row-action,
.mapping-row.picked .row-actions {
  opacity: 1;
}

select.kind {
  appearance: none;
  -webkit-appearance: none;
}

select.kind:disabled {
  opacity: 1;
  cursor: default;
}

.item:not(.mapped) .dot {
  border-color: var(--surface-border);
}

.item:hover .dot {
  border-color: var(--primary-color);
}

.icon {
  font: inherit;
  cursor: pointer;
  border: none;
  background: transparent;
  color: var(--text-color-secondary);
  padding: 0.1rem 0.25rem;
  border-radius: 3px;
}

.icon:hover {
  background: var(--surface-hover);
  color: var(--text-color);
}

.icon.danger:hover {
  color: var(--red-500, #dc2626);
}

.lines {
  position: absolute;
  left: 0;
  top: 0;
  pointer-events: none;
  overflow: visible;
  z-index: 2;
}

.line {
  fill: none;
  stroke-width: 2;
  transition: opacity 0.12s;
}

.hit {
  fill: none;
  stroke: transparent;
  stroke-width: 12;
  pointer-events: stroke;
  cursor: pointer;
}

.dim .line {
  opacity: 0.1;
}

.picked .line {
  stroke-width: 3.5;
}

/* Class - type - table: thick */
.heavy .line {
  stroke-width: 3;
  stroke-linecap: round;
}

.dashed .line {
  stroke-dasharray: 4 3;
  stroke-width: 1.2;
}

.heavy.picked .line {
  stroke-width: 5;
}


.popover-label {
  font-size: var(--cwm-fs-text, 0.85rem);
  font-weight: 600;
  padding: 0 0.25rem;
}

.line.drag {
  stroke-dasharray: 6 4;
  stroke-width: 2.5;
}

.popover {
  position: absolute;
  z-index: 3;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem 0.35rem;
  border: 1px solid var(--surface-border);
  border-radius: 6px;
  background: var(--surface-overlay, var(--surface-card));
  box-shadow: 0 4px 14px rgb(0 0 0 / 0.15);
  white-space: nowrap;
}

.sep {
  width: 1px;
  align-self: stretch;
  background: var(--surface-border);
}
</style>
