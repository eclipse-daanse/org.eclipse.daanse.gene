<script setup lang="ts">
/**
 * The Transformation view of a CWM model: three views from the schedule
 * down to the column, drawn as a flow (after the ddsr-flow editor).
 *
 * 1 TransformationActivity - the warehouse activities with their events,
 *   the steps by StepPrecedence (drag a step's port onto another step for a
 *   new one), each step's task with where it reads from and writes to
 * 2 TransformationTask - the steps using it above, Dependency kind=reads on
 *   the left, kind=writes on the right, the transformations below
 * 3 Transformation - its DataObjectSets source → target, its classifier
 *   maps: source features → target features with their functions (drag a
 *   field onto a column for a FeatureMap)
 *
 * Dashed slots mark what can be added; they create with GenE's means
 * (createIn, the class picker CreateChildDialog) and select the new object,
 * which is completed in the detail row below. "Offen auf dieser Ebene" lists
 * what is still missing.
 *
 * A click on a step, task, map or classifier map selects it; where an object
 * belongs decides the view, so the tree and jumps from other views land in
 * the right one too. Above the canvas, the navigation path shows the chosen
 * objects as deep as the view in front.
 *
 * Test ids: `<testId>`, `.Tab@<view>`, `.Path`, `.Activity@<name>`,
 * `.Step@<name>`, `.Task@<name>`, `.Dependency@<name>`, `.Map@<name>`,
 * `.ClassifierMap@<name>`, `.Field@<name>`.
 */
import { computed, onBeforeUnmount, shallowRef, toRaw, watch } from 'tsm:vue'
import { provideCwmEditing } from '../composables/editingProvider'
import { displayName } from '../composables/contextView'
import { attr, many, slug } from '../composables/documentation'
import FlowMarks from './FlowMarks.vue'
import CreateChildDialog from '../components/CreateChildDialog.vue'
import {
  attachToTask,
  createDependency,
  createFeatureMap,
  createStep,
  createStepPrecedence,
  connectSameNamed,
  detachFromTask,
  featuresOf,
  transformationPlaces,
  waitsFor
} from '../composables/transformationCreate'
import {
  activityStages,
  classifierCard,
  classifierMapsOf,
  dependenciesOf,
  isActivity,
  functionOf,
  isQvt,
  isTransformation,
  remarkOf,
  schedulesOf,
  stepsUsing,
  targetOf,
  transformationsOf,
  type Dependency,
  type FlowView,
  type ScheduleCard
} from '../composables/transformationView'

const props = defineProps<{
  context: any
  resource: any
  testId: string
}>()

const emit = defineEmits<{ 'top-object': [object: any] }>()

const contextObject = shallowRef<any>(null)
watch(() => props.resource, r => { contextObject.value = r ?? null }, { immediate: true })

const { editing, everything } = provideCwmEditing(props.context, {
  contextObject,
  setContext: () => {},
  select: (o: any) => props.context?.selectObject?.(toRaw(o)),
  openFieldRules: () => {}
})

const version = computed<number>(() => props.context?.version?.value ?? 0)

/** The objects of this tab's file - other files share the resource set */
const objects = computed<any[]>(() => {
  void version.value
  const file = toRaw(props.resource)
  return file ? everything.value.map(o => toRaw(o)).filter(o => o?.eResource?.() === file) : []
})

const name = (o: any) => displayName(o) || '–'
const key = (o: any) => slug(name(o))

/* ── what is chosen ────────────────────────────────────────────── */

const view = shallowRef<FlowView>('ablauf')
const chosenActivity = shallowRef<any>(null)
const chosenStep = shallowRef<any>(null)
const chosenTask = shallowRef<any>(null)
const chosenMap = shallowRef<any>(null)
const chosenCm = shallowRef<any>(null)
const cmQuery = shallowRef('')

const activities = computed(() => objects.value.filter(isActivity))
const activity = computed(() => (activities.value.includes(chosenActivity.value) ? chosenActivity.value : activities.value[0] ?? null))

const stages = computed(() => {
  void version.value
  return activity.value ? activityStages(activity.value) : []
})
const stepsOfActivity = computed(() => stages.value.flat())
const step = computed(() => stepsOfActivity.value.find(c => c.step === chosenStep.value) ?? stepsOfActivity.value[0] ?? null)

const task = computed(() => {
  if (chosenTask.value && objects.value.includes(chosenTask.value)) return chosenTask.value
  return step.value?.task ? toRaw(step.value.task) : null
})

const allMaps = computed(() => objects.value.filter(isTransformation))
const mapsOfTask = computed(() => (task.value ? transformationsOf(task.value) : []))
const map = computed(() => {
  if (chosenMap.value && allMaps.value.includes(chosenMap.value)) return chosenMap.value
  return mapsOfTask.value[0] ?? allMaps.value[0] ?? null
})

const cms = computed(() => {
  void version.value
  return map.value ? classifierMapsOf(map.value).map(toRaw) : []
})
const cm = computed(() => (cms.value.includes(chosenCm.value) ? chosenCm.value : cms.value[0] ?? null))
/** A list entry per classifier map: source → target, and what its feature maps do */
const cmItems = computed(() => cms.value.map(c => {
  const card = classifierCard(c)
  const fns = [...new Set(card.fields.map(f => f.fn.match(/^([A-Za-z_]+)\s*\(/)?.[1]?.toUpperCase()).filter(Boolean))]
  const parts = [`${card.fields.length} FeatureMap${card.fields.length === 1 ? '' : 's'}`]
  if (fns.length) parts.push(fns.join(', '))
  if (card.whole.length) parts.push(`${card.whole.length} ClassifierFeatureMap${card.whole.length === 1 ? '' : 's'}`)
  return {
    map: c,
    from: card.source ? name(card.source) : '?',
    to: card.target ? name(card.target) : '?',
    detail: parts.join(' · ')
  }
}))
const shownCms = computed(() => {
  const q = cmQuery.value.trim().toLowerCase()
  return q ? cmItems.value.filter(i => `${name(i.map)} ${i.from} ${i.to}`.toLowerCase().includes(q)) : cmItems.value
})

/* ── selection: a click selects, where the object belongs decides the view ── */

function apply(o: any): void {
  const target = targetOf(o, objects.value)
  if (!target) return
  if (target.activity) chosenActivity.value = target.activity
  if (target.step) chosenStep.value = target.step
  if (target.task) chosenTask.value = target.task
  else if (target.step) chosenTask.value = null
  if (target.transformation) chosenMap.value = target.transformation
  else if (target.task || target.step) chosenMap.value = null
  if (target.classifierMap) chosenCm.value = target.classifierMap
  else if (target.transformation) chosenCm.value = null
  view.value = target.view
}

watch(() => props.context?.selectedObject?.value, o => { if (o) apply(o) }, { immediate: true })

function pick(o: any): void {
  apply(o)
  editing.select(o)
}

function show(v: FlowView): void {
  view.value = v
}

/* ── tabs and path ─────────────────────────────────────────────── */

const TABS: { id: FlowView; no: number; label: string }[] = [
  { id: 'ablauf', no: 1, label: 'TransformationActivity' },
  { id: 'ausfuehrung', no: 2, label: 'TransformationTask' },
  { id: 'abbildung', no: 3, label: 'Transformation' }
]
const tabWhat = computed<Record<FlowView, string>>(() => ({
  ablauf: activity.value ? name(activity.value) : '–',
  ausfuehrung: task.value ? name(task.value) : '–',
  abbildung: map.value ? name(map.value) : '–'
}))

const path = computed(() => {
  const depth = TABS.findIndex(t => t.id === view.value)
  const parts: { depth: number; cls: string; object: any }[] = [
    { depth: 0, cls: '', object: activity.value },
    { depth: 0, cls: '', object: step.value?.step },
    { depth: 1, cls: '', object: task.value },
    { depth: 2, cls: '', object: map.value },
    { depth: 2, cls: '', object: cm.value }
  ]
  // the CWM class of each object, as the model names it
  return parts
    .filter(p => p.depth <= depth && p.object)
    .map(p => ({ ...p, cls: String(toRaw(p.object).eClass?.()?.getName?.() ?? '') }))
})

/** The deepest object of the path, for the instance tree to follow */
watch(() => path.value.at(-1)?.object ?? null, o => emit('top-object', o), { immediate: true })

/* ── geometry helpers ──────────────────────────────────────────── */

/** A curve leaving downwards and arriving from above */
const curveDown = (x1: number, y1: number, x2: number, y2: number) => {
  const dy = Math.max(20, Math.abs(y2 - y1) / 2)
  return `M${x1} ${y1} C${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`
}
const curve = (x1: number, y1: number, x2: number, y2: number) => {
  const dx = Math.max(30, Math.abs(x2 - x1) / 2)
  return `M${x1} ${y1} C${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
}
const pillWidth = (text: string) => Math.max(34, text.length * 6.6 + 14)
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

interface Box { x: number; y: number; w: number; h: number }
interface Wire { d: string; t: string; ref?: boolean }
interface Pill { x: number; y: number; text: string; t: string; map?: any }

/* ── 1 · ablauf ────────────────────────────────────────────────── */

const STEP_W = 170, STEP_H = 50, STAGE_GAP = 110
/** A step and its task below it */
const TASK_GAP = 22, TASK_H = 44, ROW = STEP_H + TASK_GAP + TASK_H + 34
const EVENT_W = 180, EVENT_H = 46
/** The row of the frame holding the slot for a new step */
const SLOT_ROW = 50

/** Where a task reads from and writes to: the data managers behind its dependencies */
function flowOf(task: any): string {
  const end = (d: Dependency) => (d.target ? name(attr(d.target, 'dataManager') ?? d.target) : '?')
  const deps = dependenciesOf(task)
  const from = deps.filter(d => d.kind === 'reads').map(end)
  const to = deps.filter(d => d.kind === 'writes').map(end)
  return `${from.join(', ') || '?'} → ${to.join(', ') || '?'}`
}
/** The boxes of the data managers read and written */
const DEP_W = 220

const ablauf = computed(() => {
  const a = activity.value
  if (!a) return null
  const schedules = schedulesOf(a, objects.value)
  const wires: Wire[] = []
  const pills: Pill[] = []

  // schedules on the left: a frame per warehouse activity, its events inside
  let y = 20
  const scheduleBoxes = schedules.map(s => {
    const frame = { x: 10, y, w: EVENT_W + 20, h: 30 + s.events.length * (EVENT_H + 10) + 4 + 40 }
    const events = s.events.map((e, i) => ({ ...e, box: { x: 20, y: y + 30 + i * (EVENT_H + 10), w: EVENT_W, h: EVENT_H } }))
    y += frame.h + 14
    return { ...s, frame, events }
  })
  const left = schedules.length ? EVENT_W + 70 : 10

  // the activity: stages side by side, steps centred in their column
  const rows = Math.max(1, ...stages.value.map(s => s.length))
  const OX = left
  const frame = { x: OX, y: 20, w: Math.max(STEP_W + 60, 40 + stages.value.length * (STEP_W + STAGE_GAP) - STAGE_GAP + 20), h: 50 + rows * ROW + SLOT_ROW }
  const pos = new Map<any, Box>()
  stages.value.forEach((stage, k) => {
    const offset = ((rows - stage.length) * ROW) / 2
    stage.forEach((c, i) => pos.set(c.step, { x: OX + 30 + k * (STEP_W + STAGE_GAP), y: 70 + offset + i * ROW, w: STEP_W, h: STEP_H }))
  })
  for (const c of stepsOfActivity.value) {
    const to = pos.get(c.step)!
    c.after.forEach((before, k) => {
      const from = pos.get(before)
      if (!from) return
      const x1 = from.x + from.w, y1 = from.y + from.h / 2, x2 = to.x, y2 = to.y + to.h / 2
      wires.push({ d: curve(x1, y1, x2, y2), t: 'edge' })
      pills.push({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, text: 'StepPrecedence', t: 'edge', map: c.via[k] ?? undefined })
    })
  }
  for (const s of scheduleBoxes) {
    const x1 = s.frame.x + s.frame.w, y1 = s.frame.y + s.frame.h / 2
    wires.push({ d: curve(x1, y1, OX, frame.y + frame.h / 2), t: 'edge' })
  }
  if (scheduleBoxes.length) pills.push({ x: OX - 20, y: frame.y + frame.h / 2 - 14, text: 'warehouseStep', t: 'edge' })

  // every step's task right below it, with where it reads from and writes to; a slot where a step has none
  const taskBoxes = stepsOfActivity.value.filter(c => c.task).map(c => {
    const at = pos.get(c.step)!
    const t = toRaw(c.task)
    const box = { x: at.x, y: at.y + STEP_H + TASK_GAP, w: STEP_W, h: TASK_H }
    wires.push({ d: `M${at.x + STEP_W / 2} ${at.y + STEP_H} L${at.x + STEP_W / 2} ${box.y}`, t: 'object', ref: true })
    return { step: c.step, task: t, maps: transformationsOf(t), flow: flowOf(t), box }
  })
  const taskSlots = stepsOfActivity.value.filter(c => !c.task).map(c => {
    const at = pos.get(c.step)!
    return { step: c.step, box: { x: at.x, y: at.y + STEP_H + TASK_GAP, w: STEP_W, h: 34 } }
  })
  const stepSlot = { x: OX + 30, y: frame.y + frame.h - SLOT_ROW + 4, w: STEP_W, h: 34 }
  const width = frame.x + frame.w + 20
  const height = Math.max(frame.y + frame.h, y) + 20
  const sequential = schedules.some(s => s.sequential)
  const deviations = schedules.flatMap(s => s.deviations.map(d => `${name(s.schedule)}: ${d}`))
  return { schedules: scheduleBoxes, frame, pos, wires, pills, taskBoxes, taskSlots, stepSlot, width, height, sequential, deviations }
})

/* ── 2 · ausführung ─────────────────────────────────────────── */

const ausfuehrung = computed(() => {
  void version.value
  const t = task.value
  if (!t) return null
  const users = stepsUsing(t, objects.value)
  const deps = dependenciesOf(t)
  const maps = transformationsOf(t)
  const wires: Wire[] = []
  const pills: Pill[] = []

  // how often and when again: the schedules of the activities the task's steps are in
  const scheduleOf = new Map<any, any[]>()
  const schedules: ScheduleCard[] = []
  for (const st of users) {
    const act = toRaw(st.eContainer?.())
    const own = act ? schedulesOf(act, objects.value) : []
    for (const sc of own) if (!schedules.some(x => x.schedule === sc.schedule)) schedules.push(sc)
    scheduleOf.set(st, own.map(sc => sc.schedule))
  }
  // top: the warehouse activities side by side, below them the steps using the task
  let sx = 10
  const scheduleBoxes = schedules.map(sc => {
    const frame = { x: sx, y: 20, w: EVENT_W + 20, h: 30 + sc.events.length * (EVENT_H + 10) + 4 }
    const events = sc.events.map((e, i) => ({ ...e, box: { x: sx + 10, y: 50 + i * (EVENT_H + 10), w: EVENT_W, h: EVENT_H } }))
    sx += frame.w + 20
    return { ...sc, frame, events }
  })
  const schedulesBottom = scheduleBoxes.length ? Math.max(...scheduleBoxes.map(sc => sc.frame.y + sc.frame.h)) : 0

  // middle: reads on the left, the task, writes (and any other kind) on the right - where from, where to
  const reads = deps.filter(d => d.kind === 'reads')
  const outs = [...deps.filter(d => d.kind === 'writes'), ...deps.filter(d => d.kind !== 'reads' && d.kind !== 'writes')]
  const LX = 20, TX = LX + DEP_W + 130, RX = TX + 240 + 130

  const stepsY = schedulesBottom ? schedulesBottom + 50 : 20
  const stepsW = users.length * 210 - 20
  const stepsX = Math.max(10, TX + 120 - stepsW / 2)
  const userBoxes = users.map((st, i) => ({ step: st, box: { x: stepsX + i * 210, y: stepsY, w: 190, h: 50 } }))
  const middleY = users.length ? stepsY + 50 + 60 : stepsY
  const column = Math.max(reads.length, outs.length, 1)
  const columnH = column * 70 + 40
  const taskBox = { x: TX, y: middleY + (columnH - 40) / 2 - 28 + 10, w: 240, h: 56 }

  for (const sc of scheduleBoxes) {
    for (const u of userBoxes) {
      if (!scheduleOf.get(u.step)?.includes(sc.schedule)) continue
      wires.push({ d: curveDown(sc.frame.x + sc.frame.w / 2, sc.frame.y + sc.frame.h, u.box.x + u.box.w / 2, u.box.y), t: 'edge' })
    }
  }
  if (scheduleBoxes.length && userBoxes.length) pills.push({ x: stepsX + stepsW / 2, y: stepsY - 25, text: 'warehouseStep', t: 'edge' })
  for (const u of userBoxes) wires.push({ d: curveDown(u.box.x + u.box.w / 2, u.box.y + u.box.h, taskBox.x + taskBox.w / 2, taskBox.y), t: 'object', ref: true })
  if (userBoxes.length) pills.push({ x: taskBox.x + taskBox.w / 2, y: (stepsY + 50 + taskBox.y) / 2, text: 'task', t: 'object' })

  const depBox = (d: Dependency, x: number, i: number) => {
    const manager = d.target ? attr(d.target, 'dataManager') : null
    return { ...d, manager: manager ? toRaw(manager) : null, box: { x, y: middleY + 10 + i * 70, w: DEP_W, h: 50 } }
  }
  const depBoxes = [...reads.map((d, i) => depBox(d, LX, i)), ...outs.map((d, i) => depBox(d, RX, i))]
  for (const d of depBoxes) {
    const midY = taskBox.y + taskBox.h / 2
    if (d.kind === 'reads') {
      wires.push({ d: curve(d.box.x + d.box.w, d.box.y + 25, taskBox.x, midY), t: 'instances', ref: true })
      pills.push({ x: (d.box.x + d.box.w + taskBox.x) / 2, y: (d.box.y + 25 + midY) / 2, text: d.kind, t: 'instances' })
    } else {
      wires.push({ d: curve(taskBox.x + taskBox.w, midY, d.box.x, d.box.y + 25), t: 'instances', ref: true })
      pills.push({ x: (taskBox.x + taskBox.w + d.box.x) / 2, y: (midY + d.box.y + 25) / 2, text: d.kind, t: 'instances' })
    }
  }
  // the slots for a new dependency, below each side
  const slots = [
    { kind: 'reads', box: { x: LX, y: middleY + 10 + reads.length * 70, w: DEP_W, h: 34 } },
    { kind: 'writes', box: { x: RX, y: middleY + 10 + outs.length * 70, w: DEP_W, h: 34 } }
  ]

  // bottom: the transformations the task runs
  const mapsY = middleY + columnH + 50
  const mapsW = maps.length * 260 - 20
  const mapsX = Math.max(10, TX + 120 - mapsW / 2)
  const mapBoxes = maps.map((m, i) => ({ map: m, count: classifierMapsOf(m).length, box: { x: mapsX + i * 260, y: mapsY, w: 240, h: 54 } }))
  for (const m of mapBoxes) {
    wires.push({ d: curveDown(taskBox.x + taskBox.w / 2, taskBox.y + taskBox.h, m.box.x + m.box.w / 2, m.box.y), t: 'object', ref: true })
  }
  if (mapBoxes.length) pills.push({ x: taskBox.x + taskBox.w / 2, y: (taskBox.y + taskBox.h + mapsY) / 2, text: 'transformation', t: 'object' })
  const width = Math.max(RX + DEP_W + 20, sx, stepsX + stepsW + 20, ...mapBoxes.map(m => m.box.x + m.box.w + 20))
  const height = Math.max(mapsY + (mapBoxes.length ? 54 : 0) + 20, ...slots.map(sl => sl.box.y + sl.box.h + 20))

  // in words, above the canvas: "jede-nacht: täglich 02:00 · bei Fehler: 3× nach 15 min · nacheinander"
  const timing = schedules.map(sc => ({
    schedule: sc.schedule,
    runs: sc.events.filter(e => !e.catches).map(e => e.text),
    retries: sc.events.filter(e => e.catches).map(e => e.text),
    sequential: sc.sequential
  }))
  return { scheduleBoxes, timing, taskBox, userBoxes, depBoxes, slots, mapBoxes, wires, pills, width, height }
})

/* ── 3 · abbildung ───────────────────────────────────────────────────── */

const ROW_H = 28, HEAD = 46, TOP = 60, BOX_W = 260, SX = 30, TXM = 640

/** What a classifier is, in words */
/** The head of a classifier box: icon, CWM class, where it lies (file, schema), its remark */
function classifierHead(o: any) {
  if (!o) return null
  const kind = String(o.eClass?.()?.getName?.() ?? '')
  const file = attr(o, 'file')
  const container = o.eContainer?.()
  const where = file ? `Datei ${name(file)}` : container ? name(container) : ''
  return {
    icon: editing.iconFor?.(o) ?? null,
    kind,
    where,
    remark: remarkOf(o)
  }
}

/** A field's or column's remark, empty without one */
const rowRemark = (o: any) => (o ? remarkOf(o) : '')

/** A field's or column's type, by name */
const typeName = (f: any) => {
  const t = attr(f, 'type')
  return t ? name(t) : ''
}

const abbildung = computed(() => {
  void version.value
  if (!cm.value) return null
  const c = classifierCard(cm.value)
  // every field of the source and every column of the target: the mapped ones wired, the others ready to be dragged
  const srcList: any[] = c.source ? featuresOf(c.source) : []
  for (const f of c.fields) if (f.source && !srcList.includes(toRaw(f.source))) srcList.push(toRaw(f.source))
  const tgtList: any[] = c.target ? featuresOf(c.target) : []
  for (const f of c.fields) if (f.target && !tgtList.includes(toRaw(f.target))) tgtList.push(toRaw(f.target))
  for (const w of c.whole) for (const t of w.targets) if (!tgtList.includes(toRaw(t))) tgtList.push(toRaw(t))

  const fieldTarget = new Set(c.fields.map(f => toRaw(f.target)))
  const wholeTarget = new Set(c.whole.flatMap(w => w.targets.map(toRaw)))
  const sources = srcList.map(o => ({ object: o, mapped: c.fields.some(f => toRaw(f.source) === o) }))
  const columns = tgtList.map(o => ({ object: o, t: fieldTarget.has(o) ? 'instances' : wholeTarget.has(o) ? 'string' : 'none' }))

  const wholeRow = c.whole.length > 0
  const srcH = HEAD + Math.max(1, sources.length + (wholeRow ? 1 : 0)) * ROW_H + (wholeRow ? 6 : 0)
  const tgtH = HEAD + Math.max(1, columns.length) * ROW_H
  const rowY = (i: number) => TOP + HEAD + i * ROW_H + 14
  const wholeY = wholeRow ? TOP + HEAD + sources.length * ROW_H + 6 + 14 : 0
  const wires: Wire[] = []
  const pills: (Pill & { map?: any })[] = []
  wires.push({ d: curve(SX + BOX_W, TOP + HEAD / 2, TXM, TOP + HEAD / 2), t: 'object' })
  pills.push({ x: (SX + BOX_W + TXM) / 2, y: TOP + HEAD / 2, text: 'ClassifierMap', t: 'object', map: cm.value })
  for (const f of c.fields) {
    const i = srcList.indexOf(toRaw(f.source))
    const j = tgtList.indexOf(toRaw(f.target))
    if (i < 0 || j < 0) continue
    const y1 = rowY(i), y2 = rowY(j)
    wires.push({ d: i === j ? `M${SX + BOX_W} ${y1} L${TXM} ${y2}` : curve(SX + BOX_W, y1, TXM, y2), t: 'instances' })
    pills.push({ x: (SX + BOX_W + TXM) / 2, y: (y1 + y2) / 2, text: f.fn ? clip(f.fn, 32) : '1:1', t: 'instances', map: f.map })
  }
  for (const w of c.whole) {
    for (const target of w.targets) {
      const j = tgtList.indexOf(toRaw(target))
      wires.push({ d: curve(SX + BOX_W, wholeY, TXM, rowY(j)), t: 'string' })
      pills.push({ x: TXM - 75, y: rowY(j), text: clip(w.fn, 22), t: 'string', map: w.map })
    }
  }
  const height = TOP + Math.max(srcH, tgtH) + 40
  return { card: c, sources, srcH, tgtH, rowY, wholeY, columns, wires, pills, height, srcHead: classifierHead(c.source), tgtHead: classifierHead(c.target) }
})

/* ── creating: GenE's class picker, task ↔ transformation, dragging a field onto a column ── */

/**
 * A new object goes through the class picker of the context view
 * (CreateChildDialog): the container and its feature fixed, the class chosen
 * there; the new object is selected and edited in the detail row.
 */
const creating = shallowRef<null | { parent: any; feature: any; forTask?: any }>(null)

/** Where a new transformation goes: the package already holding the most transformations */
const transformationPlace = computed(() => transformationPlaces(objects.value)[0] ?? null)

function newTransformation(forTask?: any): void {
  const p = transformationPlace.value
  if (p) creating.value = { parent: p.container, feature: p.feature, forTask }
}

function newEvent(warehouseActivity: any): void {
  const w = toRaw(warehouseActivity)
  const feature = w?.eClass?.()?.getEStructuralFeature?.('warehouseEvent')
  if (feature) creating.value = { parent: w, feature }
}

function newClassifierMap(): void {
  const t = toRaw(map.value)
  const feature = t?.eClass?.()?.getEStructuralFeature?.('ownedElement')
  if (feature) creating.value = { parent: t, feature }
}

/** A new TransformationStep in the activity, selected for its task to be chosen in the detail row */
function newStep(): void {
  const a = activity.value
  if (!a) return
  let created: any = null
  editing.change(() => { created = createStep(a) })
  if (created) pick(created)
}

/** A drag from a step's port onto another step: the other step waits for this one (StepPrecedence) */
const ablSvg = shallowRef<SVGSVGElement | null>(null)
const stepDrag = shallowRef<{ step: any; x1: number; y1: number; x2: number; y2: number } | null>(null)
const dropStep = shallowRef<any>(null)
const stepNotice = shallowRef('')

function stepAt(e: PointerEvent): any {
  const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop-step]')
  if (!el) return null
  return stepsOfActivity.value[Number(el.getAttribute('data-drop-step'))]?.step ?? null
}

function startStepDrag(st: any, e: PointerEvent): void {
  const at = ablauf.value?.pos.get(st)
  if (!at || e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  stepNotice.value = ''
  stepDrag.value = { step: st, x1: at.x + at.w, y1: at.y + at.h / 2, x2: at.x + at.w, y2: at.y + at.h / 2 }
  window.addEventListener('pointermove', moveStepDrag)
  window.addEventListener('pointerup', endStepDrag, { once: true })
}

function moveStepDrag(e: PointerEvent): void {
  if (!stepDrag.value || !ablSvg.value) return
  const r = ablSvg.value.getBoundingClientRect()
  const over = stepAt(e)
  dropStep.value = over && over !== stepDrag.value.step ? over : null
  stepDrag.value = { ...stepDrag.value, x2: e.clientX - r.left, y2: e.clientY - r.top }
}

function endStepDrag(e: PointerEvent): void {
  window.removeEventListener('pointermove', moveStepDrag)
  const d = stepDrag.value
  const later = stepAt(e)
  stepDrag.value = null
  dropStep.value = null
  const a = activity.value
  if (!d || !later || later === d.step || !a) return
  const afterOf = (s: any) => stepsOfActivity.value.find(c => c.step === s)?.after ?? []
  if (afterOf(later).includes(d.step)) {
    stepNotice.value = `${name(later)} wartet schon auf ${name(d.step)}.`
    return
  }
  if (waitsFor(d.step, later, afterOf)) {
    stepNotice.value = `Keine StepPrecedence: ${name(d.step)} wartet schon auf ${name(later)} – das wäre ein Kreis.`
    return
  }
  let created: any = null
  editing.change(() => { created = createStepPrecedence(a, d.step, later) })
  if (created) editing.select(created)
}

onBeforeUnmount(() => window.removeEventListener('pointermove', moveStepDrag))

/** The transformation's DataObjectSets: source on the left, target on the right */
const dataSets = computed(() => {
  void version.value
  const listOf = (f: string) => (map.value ? many(attr(map.value, f)).map(toRaw) : [])
  return { source: listOf('source'), target: listOf('target') }
})

function sameNamed(): void {
  const c = cm.value
  if (c) editing.change(() => connectSameNamed(c))
}

/** What is still missing on the level in front - the prototype's "Offen auf dieser Ebene" */
const open = computed<{ text: string; object: any }[]>(() => {
  void version.value
  const out: { text: string; object: any }[] = []
  if (view.value === 'ablauf') {
    if (activity.value && !schedulesOf(activity.value, objects.value).length) {
      out.push({ text: `Keine WarehouseActivity mit transformationActivity = ${name(activity.value)}`, object: activity.value })
    }
    for (const c of stepsOfActivity.value) {
      if (!c.task) out.push({ text: `TransformationStep ${name(c.step)} ohne task`, object: c.step })
      else if (!transformationsOf(c.task).length) out.push({ text: `TransformationTask ${name(c.task)} ohne transformation`, object: c.task })
    }
  } else if (view.value === 'ausfuehrung' && task.value) {
    const deps = dependenciesOf(task.value)
    if (!deps.some(d => d.kind === 'reads')) out.push({ text: 'Keine Dependency kind=reads', object: task.value })
    if (!deps.some(d => d.kind === 'writes')) out.push({ text: 'Keine Dependency kind=writes', object: task.value })
    for (const d of deps) if (!d.target) out.push({ text: `Dependency ${name(d.dependency)} ohne supplier`, object: d.dependency })
    if (!transformationsOf(task.value).length) out.push({ text: 'transformation fehlt', object: task.value })
  } else if (view.value === 'abbildung') {
    if (map.value && !cms.value.length) out.push({ text: `${name(map.value)} ohne ClassifierMap`, object: map.value })
    const a = abbildung.value
    if (a && !a.card.source) out.push({ text: `ClassifierMap ${name(cm.value)} ohne source`, object: cm.value })
    if (a && !a.card.target) out.push({ text: `ClassifierMap ${name(cm.value)} ohne target`, object: cm.value })
    const free = a ? a.columns.filter(col => col.t === 'none') : []
    if (free.length) out.push({ text: `${free.length} Features des target ohne FeatureMap: ${free.map(col => name(col.object)).join(', ')}`, object: cm.value })
  }
  return out
})

/** A new Dependency of the task (kind reads or writes), selected for its supplier to be chosen in the detail row */
function newDependency(kind: string): void {
  const t = task.value
  if (!t) return
  let created: any = null
  editing.change(() => { created = createDependency(t, kind) })
  if (created) editing.select(created)
}

function onCreated(o: any): void {
  const forTask = creating.value?.forTask
  if (forTask) editing.change(() => attachToTask(forTask, o))
  apply(o)
}

/** The transformations the task does not run yet, to add */
const addable = computed(() => allMaps.value.filter(m => !mapsOfTask.value.includes(m)))

function attach(m: any): void {
  const t = task.value
  if (t && m) editing.change(() => attachToTask(t, m))
}

function detach(m: any): void {
  const t = task.value
  if (t && m) editing.change(() => detachFromTask(t, m))
}

/** A drag from a field's port: a line follows the pointer, dropped on a column's port it becomes a feature map */
const abbSvg = shallowRef<SVGSVGElement | null>(null)
const drag = shallowRef<{ field: any; x1: number; y1: number; x2: number; y2: number } | null>(null)
const dropColumn = shallowRef<number>(-1)

function svgPoint(e: PointerEvent): { x: number; y: number } {
  const r = abbSvg.value!.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

function columnAt(e: PointerEvent): number {
  const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop-column]')
  return el ? Number(el.getAttribute('data-drop-column')) : -1
}

function startDrag(field: any, i: number, e: PointerEvent): void {
  if (!abbildung.value || e.button !== 0) return
  e.preventDefault()
  const y = abbildung.value.rowY(i)
  drag.value = { field, x1: SX + BOX_W, y1: y, x2: SX + BOX_W, y2: y }
  window.addEventListener('pointermove', moveDrag)
  window.addEventListener('pointerup', endDrag, { once: true })
}

function moveDrag(e: PointerEvent): void {
  if (!drag.value || !abbSvg.value) return
  const p = svgPoint(e)
  dropColumn.value = columnAt(e)
  drag.value = { ...drag.value, x2: p.x, y2: p.y }
}

function endDrag(e: PointerEvent): void {
  window.removeEventListener('pointermove', moveDrag)
  const d = drag.value
  const j = columnAt(e)
  drag.value = null
  dropColumn.value = -1
  const column = abbildung.value?.columns[j]?.object
  const c = cm.value
  if (!d || !column || !c) return
  let created: any = null
  editing.change(() => { created = createFeatureMap(c, d.field, column) })
  if (created) editing.select(created)
}

onBeforeUnmount(() => window.removeEventListener('pointermove', moveDrag))

const markers = ['edge', 'object', 'instances', 'string']
/** Marker ids from the test id - only letters, digits and dashes inside url(#…) */
const mid = computed(() => props.testId.replace(/[^A-Za-z0-9-]/g, '-'))

const mapText = computed(() => {
  void version.value
  return map.value ? String(attr(map.value, 'functionDescription') ?? '') : ''
})

/** The functions of the chosen transformation and classifier map: language, text, a QVT file */
const functions = computed(() => {
  void version.value
  const levels = [
    { level: 'Transformation', object: map.value },
    { level: 'ClassifierMap', object: cm.value }
  ].filter(l => l.object)
  return levels.map(l => ({ ...l, card: functionOf(l.object, objects.value) }))
})

/** Daanse convention: QVT text on one level only - the transformation or its maps */
const qvtLevels = computed(() => {
  const levels = functions.value.filter(f => isQvt(f.card) && (f.card.body || f.card.document)).map(f => f.level)
  const fieldQvt = abbildung.value?.card.fields.some(f => /^qvt/i.test(String(attr(attr(f.map, 'function'), 'language') ?? '')))
  return fieldQvt ? [...levels, 'FeatureMap'] : levels
})
</script>

<template>
  <div class="flows" :data-testid="testId">
    <nav class="tab-bar" role="tablist" :data-testid="`${testId}.Tabs`">
      <button
        v-for="t in TABS"
        :key="t.id"
        type="button"
        role="tab"
        :aria-selected="view === t.id"
        :class="{ active: view === t.id }"
        :data-testid="`${testId}.Tab@${t.id}`"
        @click="show(t.id)"
      ><span class="no">{{ t.no }}</span>{{ t.label }}<span class="what">{{ tabWhat[t.id] }}</span></button>
    </nav>
    <div v-if="open.length" class="open" :data-testid="`${testId}.Open`">
      <span class="open-title">Offen auf dieser Ebene:</span>
      <button v-for="(o, i) in open" :key="i" type="button" @click="editing.select(o.object)">{{ o.text }}</button>
    </div>
    <div class="path" :data-testid="`${testId}.Path`">
      <span class="path-title">Navigationspfad:</span>
      <template v-for="(p, i) in path" :key="i">
        <span v-if="i" class="sep">›</span>
        <span class="cls">{{ p.cls }}</span>
        <button type="button" @click="pick(p.object)">{{ name(p.object) }}</button>
      </template>
    </div>

    <!-- 1 · ablauf -->
    <template v-if="view === 'ablauf'">
      <div v-if="activities.length > 1" class="chooser">
        <span class="chooser-label">TransformationActivity</span>
        <button
          v-for="a in activities"
          :key="key(a)"
          type="button"
          :class="{ on: a === activity }"
          :data-testid="`${testId}.Activity@${key(a)}`"
          @click="pick(a)"
        >{{ name(a) }}</button>
      </div>
      <div v-if="stepNotice" class="deviations" role="status">
        <i class="pi pi-info-circle"></i><span>{{ stepNotice }}</span>
      </div>
      <div v-if="ablauf?.deviations.length" class="deviations">
        <i class="pi pi-exclamation-triangle"></i>
        <span v-for="(d, i) in ablauf.deviations" :key="i">{{ d }}</span>
      </div>
      <div class="canvas">
        <svg v-if="ablauf" ref="ablSvg" :class="{ dragging: !!stepDrag }" :viewBox="`0 0 ${ablauf.width} ${ablauf.height}`" :width="ablauf.width" :height="ablauf.height" role="img" :aria-label="`TransformationActivity ${name(activity)}`">
          <defs>
            <marker v-for="m in markers" :id="`${mid}-a-${m}`" :key="m" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" :class="`fill-${m}`" /></marker>
          </defs>
          <g v-for="s in ablauf.schedules" :key="key(s.schedule)" class="frame">
            <rect :x="s.frame.x" :y="s.frame.y" :width="s.frame.w" :height="s.frame.h" rx="10" />
            <text class="frame-label" :x="s.frame.x + 10" :y="s.frame.y + 18">{{ name(s.schedule) }}</text>
            <g :transform="`translate(${s.frame.x},${s.frame.y})`"><FlowMarks :object="s.schedule" :w="s.frame.w" :version="version" /></g>
          </g>
          <g class="frame">
            <rect :x="ablauf.frame.x" :y="ablauf.frame.y" :width="ablauf.frame.w" :height="ablauf.frame.h" rx="10" />
            <text class="frame-label" :x="ablauf.frame.x + 10" :y="ablauf.frame.y + 18">TransformationActivity · {{ name(activity) }}</text>
            <g :transform="`translate(${ablauf.frame.x},${ablauf.frame.y})`"><FlowMarks :object="activity" :w="ablauf.frame.w" :version="version" /></g>
            <text class="frame-sub" :x="ablauf.frame.x + 10" :y="ablauf.frame.y + 32">TransformationActivity{{ ablauf.sequential ? ' · im Betrieb nacheinander' : '' }}</text>
          </g>
          <path v-for="(w, i) in ablauf.wires" :key="`w${i}`" class="edge" :class="[`t-${w.t}`, { ref: w.ref }]" :d="w.d" :marker-end="`url(#${mid}-a-${w.t})`" />
          <g v-for="(p, i) in ablauf.pills" :key="`p${i}`" class="pill" :class="[`t-${p.t}`, { go: !!p.map }]" @click="p.map && editing.select(p.map)">
            <rect :x="p.x - pillWidth(p.text) / 2" :y="p.y - 9" :width="pillWidth(p.text)" height="18" rx="9" />
            <text :x="p.x" :y="p.y + 4">{{ p.text }}</text>
          </g>
          <g
            v-for="s in ablauf.schedules"
            :key="`es${key(s.schedule)}`"
            class="slot go"
            :transform="`translate(${s.frame.x + 10},${s.frame.y + s.frame.h - 40})`"
            role="button"
            tabindex="0"
            :data-testid="`${testId}.Schedule@${key(s.schedule)}.NewEvent`"
            @click="newEvent(s.schedule)"
            @keydown.enter="newEvent(s.schedule)"
          >
            <title>Neues warehouseEvent für {{ name(s.schedule) }} – Klasse wählen</title>
            <rect :width="EVENT_W" height="30" rx="15" />
            <text :x="EVENT_W / 2" y="19" text-anchor="middle">+ warehouseEvent</text>
          </g>
          <g v-for="s in ablauf.schedules" :key="`e${key(s.schedule)}`">
            <g
              v-for="e in s.events"
              :key="key(e.event)"
              class="node go"
              :class="e.catches ? 'catch' : 'event'"
              :transform="`translate(${e.box.x},${e.box.y})`"
              @click="pick(e.event)"
            >
              <rect class="body" :width="e.box.w" :height="e.box.h" :rx="e.box.h / 2" />
              <FlowMarks :object="e.event" :w="e.box.w" :version="version" />
              <text class="name" x="18" :y="e.box.h / 2 - 3">{{ clip(e.name, 24) }}</text>
              <text class="sub" x="18" :y="e.box.h / 2 + 12">{{ clip(e.text, 28) }}</text>
            </g>
          </g>
          <g
            v-for="c in stepsOfActivity"
            :key="key(c.step)"
            class="node go"
            :class="{ selected: c.step === step?.step }"
            :transform="`translate(${ablauf.pos.get(c.step)!.x},${ablauf.pos.get(c.step)!.y})`"
            :data-testid="`${testId}.Step@${key(c.step)}`"
            :data-drop-step="stepsOfActivity.indexOf(c)"
            tabindex="0"
            role="button"
            @click="pick(c.step)"
            @keydown.enter="pick(c.step)"
          >
            <rect class="body" :class="{ over: dropStep === c.step }" :width="STEP_W" :height="STEP_H" rx="8" />
            <FlowMarks :object="c.step" :w="STEP_W" :version="version" :test-id="`${testId}.Step@${key(c.step)}`" />
            <text class="name" x="10" y="22">{{ clip(name(c.step), 22) }}</text>
            <text class="sub" x="10" y="37">TransformationStep</text>
            <g
              class="step-port"
              :data-testid="`${testId}.Step@${key(c.step)}.Port`"
              @pointerdown="startStepDrag(c.step, $event)"
              @click.stop
            >
              <title>Auf einen anderen TransformationStep ziehen: der wartet dann auf diesen (StepPrecedence)</title>
              <circle :cx="STEP_W" :cy="STEP_H / 2" r="12" class="port-hit" />
              <circle :cx="STEP_W" :cy="STEP_H / 2" r="5" class="port t-edge" />
            </g>
          </g>
          <g
            v-for="sl in ablauf.taskSlots"
            :key="`ts-${key(sl.step)}`"
            class="slot go"
            :transform="`translate(${sl.box.x},${sl.box.y})`"
            role="button"
            tabindex="0"
            :data-testid="`${testId}.Step@${key(sl.step)}.Task`"
            @click="pick(sl.step)"
            @keydown.enter="pick(sl.step)"
          >
            <title>TransformationStep {{ name(sl.step) }} hat keinen task – in der Detailzeile wählen</title>
            <rect :width="sl.box.w" :height="sl.box.h" rx="8" />
            <text :x="sl.box.w / 2" :y="sl.box.h / 2 + 4" text-anchor="middle">+ task</text>
          </g>
          <g
            class="slot go"
            :transform="`translate(${ablauf.stepSlot.x},${ablauf.stepSlot.y})`"
            role="button"
            tabindex="0"
            :data-testid="`${testId}.NewStep`"
            @click="newStep()"
            @keydown.enter="newStep()"
          >
            <title>Neuer TransformationStep in {{ name(activity) }} (ownedElement)</title>
            <rect :width="ablauf.stepSlot.w" :height="ablauf.stepSlot.h" rx="8" />
            <text :x="ablauf.stepSlot.w / 2" :y="ablauf.stepSlot.h / 2 + 4" text-anchor="middle">+ TransformationStep</text>
          </g>
          <path v-if="stepDrag" class="edge t-edge drag-line" :d="curve(stepDrag.x1, stepDrag.y1, stepDrag.x2, stepDrag.y2)" />
          <g
            v-for="b in ablauf.taskBoxes"
            :key="`${key(b.step)}-${key(b.task)}`"
            class="node go"
            :class="{ selected: b.task === task }"
            :transform="`translate(${b.box.x},${b.box.y})`"
            :data-testid="`${testId}.Task@${key(b.task)}`"
            tabindex="0"
            role="button"
            @click="pick(b.task)"
            @keydown.enter="pick(b.task)"
          >
            <rect class="body" :width="b.box.w" :height="b.box.h" rx="8" />
            <FlowMarks :object="b.task" :w="b.box.w" :version="version" :test-id="`${testId}.Task@${key(b.task)}`" />
            <text class="name" x="10" y="18">{{ clip(name(b.task), 20) }}</text>
            <text class="sub" x="10" y="33"><title>reads → writes</title>{{ clip(b.flow, 26) }}</text>
            <text class="jump" :x="b.box.w - 8" y="18" text-anchor="end">2 →</text>
          </g>
        </svg>
        <div v-else class="hint">Die Datei enthält keine TransformationActivity.</div>
      </div>
    </template>

    <!-- 2 · ausführung -->
    <template v-else-if="view === 'ausfuehrung'">
      <div v-if="task" class="chooser" :data-testid="`${testId}.TaskMaps`">
        <span class="chooser-label">transformation</span>
        <span v-for="m in mapsOfTask" :key="key(m)" class="chip">
          <button type="button" class="chip-name" @click="pick(m)">{{ name(m) }}</button>
          <button
            type="button"
            class="chip-x"
            title="Vom Task lösen (die Transformation bleibt erhalten)"
            :aria-label="`${name(m)} vom Task lösen`"
            :data-testid="`${testId}.TaskMaps.Remove@${key(m)}`"
            @click="detach(m)"
          ><i class="pi pi-times"></i></button>
        </span>
        <select
          v-if="addable.length"
          :value="''"
          aria-label="Vorhandene Transformation hinzufügen"
          :data-testid="`${testId}.TaskMaps.Add`"
          @change="attach(addable[Number(($event.target as HTMLSelectElement).value)]); ($event.target as HTMLSelectElement).value = ''"
        >
          <option value="" disabled>Vorhandene hinzufügen …</option>
          <option v-for="(m, i) in addable" :key="i" :value="i">{{ name(m) }}</option>
        </select>
        <button v-if="transformationPlace" type="button" class="add" :title="`Neu in ${name(transformationPlace.container)}.${transformationPlace.feature.getName()}`" :data-testid="`${testId}.TaskMaps.New`" @click="newTransformation(task)"><i class="pi pi-plus"></i> transformation</button>
      </div>
      <div v-if="ausfuehrung" class="timing" :data-testid="`${testId}.Timing`">
        <template v-if="ausfuehrung.timing.length">
          <div v-for="tm in ausfuehrung.timing" :key="key(tm.schedule)" class="timing-line">
            <span class="timing-name">{{ name(tm.schedule) }}</span>
            <span><span class="label">läuft</span> {{ tm.runs.join(', ') || '–' }}</span>
            <span><span class="label">wiederholt</span> {{ tm.retries.join(', ') || 'nicht' }}</span>
            <span v-if="tm.sequential" class="label">TransformationSteps nacheinander</span>
          </div>
        </template>
        <span v-else class="label">Keine WarehouseActivity hat einen warehouseStep auf einen TransformationStep dieses TransformationTasks.</span>
      </div>
      <div class="canvas">
        <svg v-if="ausfuehrung" :viewBox="`0 0 ${ausfuehrung.width} ${ausfuehrung.height}`" :width="ausfuehrung.width" :height="ausfuehrung.height" role="img" :aria-label="`Task ${name(task)}`">
          <defs>
            <marker v-for="m in markers" :id="`${mid}-b-${m}`" :key="m" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" :class="`fill-${m}`" /></marker>
          </defs>
          <path v-for="(w, i) in ausfuehrung.wires" :key="`w${i}`" class="edge" :class="[`t-${w.t}`, { ref: w.ref }]" :d="w.d" :marker-end="`url(#${mid}-b-${w.t})`" />
          <g v-for="(p, i) in ausfuehrung.pills" :key="`p${i}`" class="pill" :class="`t-${p.t}`">
            <rect :x="p.x - pillWidth(p.text) / 2" :y="p.y - 9" :width="pillWidth(p.text)" height="18" rx="9" />
            <text :x="p.x" :y="p.y + 4">{{ p.text }}</text>
          </g>
          <g v-for="sc in ausfuehrung.scheduleBoxes" :key="`s${key(sc.schedule)}`">
            <g class="frame">
              <rect :x="sc.frame.x" :y="sc.frame.y" :width="sc.frame.w" :height="sc.frame.h" rx="10" />
              <text class="frame-label" :x="sc.frame.x + 10" :y="sc.frame.y + 18">{{ name(sc.schedule) }}</text>
              <g :transform="`translate(${sc.frame.x},${sc.frame.y})`"><FlowMarks :object="sc.schedule" :w="sc.frame.w" :version="version" /></g>
            </g>
            <g
              v-for="e in sc.events"
              :key="key(e.event)"
              class="node go"
              :class="e.catches ? 'catch' : 'event'"
              :transform="`translate(${e.box.x},${e.box.y})`"
              @click="pick(e.event)"
            >
              <rect class="body" :width="e.box.w" :height="e.box.h" :rx="e.box.h / 2" />
              <FlowMarks :object="e.event" :w="e.box.w" :version="version" />
              <text class="name" x="18" :y="e.box.h / 2 - 3">{{ clip(e.name, 24) }}</text>
              <text class="sub" x="18" :y="e.box.h / 2 + 12">{{ clip(e.text, 28) }}</text>
            </g>
          </g>
          <g v-for="u in ausfuehrung.userBoxes" :key="key(u.step)" class="node go" :transform="`translate(${u.box.x},${u.box.y})`" :data-testid="`${testId}.Step@${key(u.step)}`" @click="pick(u.step)">
            <rect class="body" :width="u.box.w" :height="u.box.h" rx="8" />
            <FlowMarks :object="u.step" :w="u.box.w" :version="version" />
            <text class="name" x="10" y="21">{{ clip(name(u.step), 24) }}</text>
            <text class="sub" x="10" y="37">TransformationStep in {{ clip(name(u.step.eContainer?.()), 12) }}</text>
          </g>
          <g class="node selected" :transform="`translate(${ausfuehrung.taskBox.x},${ausfuehrung.taskBox.y})`" :data-testid="`${testId}.Task@${key(task)}`">
            <rect class="body" :width="ausfuehrung.taskBox.w" :height="ausfuehrung.taskBox.h" rx="8" />
            <FlowMarks :object="task" :w="ausfuehrung.taskBox.w" :version="version" :test-id="`${testId}.Task@${key(task)}`" />
            <text class="name" x="10" y="23">{{ clip(name(task), 28) }}</text>
            <text class="sub" x="10" y="40">TransformationTask</text>
          </g>
          <g
            v-for="d in ausfuehrung.depBoxes"
            :key="key(d.dependency)"
            class="node go"
            :transform="`translate(${d.box.x},${d.box.y})`"
            :data-testid="`${testId}.Dependency@${key(d.dependency)}`"
            @click="pick(d.dependency)"
          >
            <title>Dependency {{ name(d.dependency) }} (kind={{ d.kind }}): supplier {{ name(d.target) }}</title>
            <rect class="body" :width="d.box.w" :height="d.box.h" rx="8" />
            <FlowMarks :object="d.dependency" :w="d.box.w" :version="version" />
            <text class="name" x="10" y="21">{{ clip(name(d.manager ?? d.target), 28) }}</text>
            <text class="sub" x="10" y="37">{{ d.manager ? `über ${clip(name(d.target), 26)}` : d.target ? d.target.eClass?.()?.getName?.() : 'supplier fehlt' }}</text>
          </g>
          <g
            v-for="sl in ausfuehrung.slots"
            :key="`slot-${sl.kind}`"
            class="slot go"
            :transform="`translate(${sl.box.x},${sl.box.y})`"
            role="button"
            tabindex="0"
            :data-testid="`${testId}.NewDependency@${sl.kind}`"
            @click="newDependency(sl.kind)"
            @keydown.enter="newDependency(sl.kind)"
          >
            <title>Neue Dependency kind={{ sl.kind }} (client = {{ name(task) }}); supplier in der Detailzeile wählen</title>
            <rect :width="sl.box.w" :height="sl.box.h" rx="8" />
            <text :x="sl.box.w / 2" :y="sl.box.h / 2 + 4" text-anchor="middle">+ {{ sl.kind }}</text>
          </g>
          <g v-for="m in ausfuehrung.mapBoxes" :key="key(m.map)" class="node map go" :transform="`translate(${m.box.x},${m.box.y})`" :data-testid="`${testId}.Map@${key(m.map)}`" tabindex="0" role="button" @click="pick(m.map)" @keydown.enter="pick(m.map)">
            <rect class="body" :width="m.box.w" :height="m.box.h" rx="8" />
            <FlowMarks :object="m.map" :w="m.box.w" :version="version" :test-id="`${testId}.Map@${key(m.map)}`" />
            <text class="name" x="10" y="23">{{ clip(name(m.map), 28) }}</text>
            <text class="sub" x="10" y="40">{{ m.map.eClass?.()?.getName?.() }} · {{ m.count }} ClassifierMaps</text>
            <text class="jump" :x="m.box.w - 10" y="23" text-anchor="end">3 →</text>
          </g>
        </svg>
        <div v-else class="hint">Einen TransformationTask auf der Ebene TransformationActivity wählen.</div>
      </div>
    </template>

    <!-- 3 · abbildung -->
    <template v-else>
      <div class="chooser">
        <span class="chooser-label">Transformation</span>
        <select v-if="allMaps.length > 1" :value="allMaps.indexOf(map)" aria-label="Transformation wählen" @change="pick(allMaps[Number(($event.target as HTMLSelectElement).value)])">
          <option v-for="(m, i) in allMaps" :key="i" :value="i">{{ name(m) }}{{ mapsOfTask.includes(m) ? ' (dieser Task)' : '' }}</option>
        </select>
        <span v-else-if="map" class="chooser-name">{{ name(map) }}</span>
        <span v-if="mapText" class="chooser-text">{{ mapText }}</span>
        <span v-if="map" class="sets" :data-testid="`${testId}.DataObjectSets`">
          <span class="label">source</span>
          <button v-for="d in dataSets.source" :key="key(d)" type="button" class="chip-name" @click="editing.select(d)">{{ name(d) }}</button>
          <button v-if="!dataSets.source.length" type="button" class="chip-name empty" title="In der Detailzeile wählen" @click="editing.select(map)">+</button>
          <i class="pi pi-arrow-right" aria-hidden="true"></i>
          <span class="label">target</span>
          <button v-for="d in dataSets.target" :key="key(d)" type="button" class="chip-name" @click="editing.select(d)">{{ name(d) }}</button>
          <button v-if="!dataSets.target.length" type="button" class="chip-name empty" title="In der Detailzeile wählen" @click="editing.select(map)">+</button>
        </span>
        <button v-if="transformationPlace" type="button" class="add push" :title="`Neu in ${name(transformationPlace.container)}.${transformationPlace.feature.getName()}`" :data-testid="`${testId}.NewTransformation`" @click="newTransformation()"><i class="pi pi-plus"></i> Transformation</button>
      </div>
      <div v-if="functions.length" class="functions" :data-testid="`${testId}.Functions`">
        <button
          v-for="f in functions"
          :key="f.level"
          type="button"
          class="fn"
          :title="f.card.document ? `QVT-Datei: ${f.card.reference}` : f.card.body || 'keine Funktion hinterlegt'"
          :data-testid="`${testId}.Function@${f.level}`"
          @click="editing.select(f.card.document ?? f.card.function ?? f.object)"
        >
          <span class="fn-level">{{ f.level }}</span>
          <span class="fn-lang" :class="{ qvt: isQvt(f.card) }">{{ f.card.document ? 'QVTo-Datei' : f.card.language || '–' }}</span>
          <span class="fn-body">{{ f.card.document ? f.card.reference : f.card.body ? clip(f.card.body.replace(/\s+/g, ' '), 70) : 'keine Funktion' }}</span>
        </button>
        <span v-if="qvtLevels.length > 1" class="fn-warn" :title="`QVT-Text steht auf: ${qvtLevels.join(', ')}`">
          <i class="pi pi-exclamation-triangle"></i> QVT auf mehreren Ebenen
        </span>
      </div>
      <div class="was">
        <div class="cms">
          <input v-if="cms.length > 6" v-model="cmQuery" type="search" placeholder="Suchen …" aria-label="ClassifierMap suchen" />
          <button
            v-for="i in shownCms"
            :key="key(i.map)"
            type="button"
            :class="{ on: i.map === cm }"
            :title="name(i.map)"
            :data-testid="`${testId}.ClassifierMap@${key(i.map)}`"
            @click="pick(i.map)"
          >
            <span class="cm-name"><span class="cm-end">{{ i.from }}</span><i class="pi pi-arrow-right" aria-hidden="true"></i><span class="cm-end">{{ i.to }}</span></span>
            <span class="cm-sub">{{ i.detail }}</span>
          </button>
          <div v-if="!cms.length" class="hint">Keine ClassifierMaps.</div>
          <button
            v-if="cm && abbildung?.card.source && abbildung?.card.target"
            type="button"
            class="add"
            title="Eine FeatureMap für jedes Feature-Paar gleichen Namens, das noch keine hat"
            :data-testid="`${testId}.ConnectSameNamed`"
            @click="sameNamed()"
          ><i class="pi pi-link"></i> Gleichnamige Features verbinden</button>
          <button v-if="map" type="button" class="add" :data-testid="`${testId}.NewClassifierMap`" @click="newClassifierMap()"><i class="pi pi-plus"></i> ownedElement</button>
        </div>
        <div class="canvas">
          <svg v-if="abbildung" ref="abbSvg" :class="{ dragging: !!drag }" :viewBox="`0 0 ${TXM + BOX_W + 30} ${abbildung.height}`" :width="TXM + BOX_W + 30" :height="abbildung.height" role="img" :aria-label="`ClassifierMap ${name(cm)}`">
            <defs>
              <marker v-for="m in markers" :id="`${mid}-c-${m}`" :key="m" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" :class="`fill-${m}`" /></marker>
            </defs>
            <text class="frame-sub" :x="SX" y="30">{{ clip(abbildung.card.text, 110) }}</text>
            <path v-for="(w, i) in abbildung.wires" :key="`w${i}`" class="edge flow" :class="`t-${w.t}`" :d="w.d" :marker-end="`url(#${mid}-c-${w.t})`" />
            <!-- source -->
            <g
              v-if="!abbildung.card.source"
              class="slot go"
              :transform="`translate(${SX},${TOP})`"
              role="button"
              tabindex="0"
              :data-testid="`${testId}.Source.Slot`"
              @click="editing.select(cm)"
              @keydown.enter="editing.select(cm)"
            >
              <title>ClassifierMap {{ name(cm) }} hat keine source – in der Detailzeile wählen</title>
              <rect :width="BOX_W" height="46" rx="8" />
              <text :x="BOX_W / 2" y="27" text-anchor="middle">+ source</text>
            </g>
            <g v-else class="node go classifier" :transform="`translate(${SX},${TOP})`" @click="pick(abbildung.card.source)">
              <title>{{ abbildung.srcHead?.remark || name(abbildung.card.source) }}</title>
              <rect class="body" :width="BOX_W" :height="abbildung.srcH" rx="8" />
              <path class="head-band" :d="`M0 8 Q0 0 8 0 L${BOX_W - 8} 0 Q${BOX_W} 0 ${BOX_W} 8 L${BOX_W} ${HEAD} L0 ${HEAD} Z`" />
              <foreignObject x="0" y="0" :width="BOX_W" :height="HEAD">
                <div class="cls-head" xmlns="http://www.w3.org/1999/xhtml">
                  <span class="cls-icon">
                    <img v-if="abbildung.srcHead?.icon?.iconDataUrl" :src="abbildung.srcHead!.icon!.iconDataUrl" alt="" />
                    <i v-else-if="abbildung.srcHead?.icon?.iconClass" :class="abbildung.srcHead!.icon!.iconClass"></i>
                  </span>
                  <span class="cls-text">
                    <span class="cls-name">{{ name(abbildung.card.source) }}</span>
                    <span class="cls-kind">{{ abbildung.srcHead?.kind }}<template v-if="abbildung.srcHead?.where"> · {{ abbildung.srcHead?.where }}</template></span>
                  </span>
                </div>
              </foreignObject>
              <line class="row-line" x1="0" :y1="HEAD" :x2="BOX_W" :y2="HEAD" />
              <FlowMarks :object="abbildung.card.source" :w="BOX_W" :version="version" :test-id="`${testId}.Source`" />
              <template v-for="(f, i) in abbildung.sources" :key="i">
                <rect v-if="i % 2" class="row-band" x="1" :y="HEAD + i * ROW_H" :width="BOX_W - 2" :height="ROW_H" />
                <text class="field" :class="{ unmapped: !f.mapped }" x="12" :y="HEAD + i * ROW_H + 18" :data-testid="`${testId}.Field@${key(f.object)}`">{{ clip(name(f.object), 22) }}</text>
                <circle v-if="rowRemark(f.object)" class="row-note" cx="5" :cy="HEAD + i * ROW_H + 14" r="3"><title>{{ rowRemark(f.object) }}</title></circle>
                <text class="field-type" :x="BOX_W - 14" :y="HEAD + i * ROW_H + 18" text-anchor="end">{{ clip(typeName(f.object), 14) }}</text>
              </template>
              <template v-if="abbildung.card.whole.length">
                <line class="row-line" x1="0" :y1="HEAD + abbildung.sources.length * ROW_H + 3" :x2="BOX_W" :y2="HEAD + abbildung.sources.length * ROW_H + 3" />
                <text class="field whole" x="12" :y="HEAD + abbildung.sources.length * ROW_H + 24">(classifierToFeature)</text>
              </template>
            </g>
            <!-- target -->
            <g
              v-if="!abbildung.card.target"
              class="slot go"
              :transform="`translate(${TXM},${TOP})`"
              role="button"
              tabindex="0"
              :data-testid="`${testId}.Target.Slot`"
              @click="editing.select(cm)"
              @keydown.enter="editing.select(cm)"
            >
              <title>ClassifierMap {{ name(cm) }} hat kein target – in der Detailzeile wählen</title>
              <rect :width="BOX_W" height="46" rx="8" />
              <text :x="BOX_W / 2" y="27" text-anchor="middle">+ target</text>
            </g>
            <g v-else class="node go classifier" :transform="`translate(${TXM},${TOP})`" @click="pick(abbildung.card.target)">
              <title>{{ abbildung.tgtHead?.remark || name(abbildung.card.target) }}</title>
              <rect class="body" :width="BOX_W" :height="abbildung.tgtH" rx="8" />
              <path class="head-band" :d="`M0 8 Q0 0 8 0 L${BOX_W - 8} 0 Q${BOX_W} 0 ${BOX_W} 8 L${BOX_W} ${HEAD} L0 ${HEAD} Z`" />
              <foreignObject x="0" y="0" :width="BOX_W" :height="HEAD">
                <div class="cls-head" xmlns="http://www.w3.org/1999/xhtml">
                  <span class="cls-icon">
                    <img v-if="abbildung.tgtHead?.icon?.iconDataUrl" :src="abbildung.tgtHead!.icon!.iconDataUrl" alt="" />
                    <i v-else-if="abbildung.tgtHead?.icon?.iconClass" :class="abbildung.tgtHead!.icon!.iconClass"></i>
                  </span>
                  <span class="cls-text">
                    <span class="cls-name">{{ name(abbildung.card.target) }}</span>
                    <span class="cls-kind">{{ abbildung.tgtHead?.kind }}<template v-if="abbildung.tgtHead?.where"> · {{ abbildung.tgtHead?.where }}</template></span>
                  </span>
                </div>
              </foreignObject>
              <line class="row-line" x1="0" :y1="HEAD" :x2="BOX_W" :y2="HEAD" />
              <FlowMarks :object="abbildung.card.target" :w="BOX_W" :version="version" :test-id="`${testId}.Target`" />
              <template v-for="(col, i) in abbildung.columns" :key="i">
                <rect v-if="i % 2" class="row-band" x="1" :y="HEAD + i * ROW_H" :width="BOX_W - 2" :height="ROW_H" />
                <text class="field" :class="{ unmapped: col.t === 'none' }" x="14" :y="HEAD + i * ROW_H + 18">{{ clip(name(col.object), 22) }}</text>
                <circle v-if="rowRemark(col.object)" class="row-note" cx="7" :cy="HEAD + i * ROW_H + 14" r="3"><title>{{ rowRemark(col.object) }}</title></circle>
                <text class="field-type" :x="BOX_W - 12" :y="HEAD + i * ROW_H + 18" text-anchor="end">{{ clip(typeName(col.object), 14) }}</text>
              </template>
            </g>
            <!-- a field's port: drag it onto a column to map the two -->
            <g
              v-for="(f, i) in abbildung.sources"
              :key="`sp${i}`"
              class="port-src"
              :data-testid="`${testId}.Port@${key(f.object)}`"
              @pointerdown="startDrag(f.object, i, $event)"
            >
              <title>Auf ein Feature des target ziehen: neue FeatureMap von {{ name(f.object) }}</title>
              <circle class="port-hit" :cx="SX + BOX_W" :cy="abbildung.rowY(i)" r="10" />
              <circle class="port" :class="f.mapped ? 't-instances' : 't-none'" :cx="SX + BOX_W" :cy="abbildung.rowY(i)" r="4" />
            </g>
            <g
              v-for="(col, i) in abbildung.columns"
              :key="`tp${i}`"
              class="port-tgt"
              :class="{ over: drag && dropColumn === i }"
              :data-drop-column="i"
              :data-testid="`${testId}.Column@${key(col.object)}`"
            >
              <rect class="drop-row" :x="TXM" :y="abbildung.rowY(i) - ROW_H / 2" :width="BOX_W" :height="ROW_H" />
              <circle class="port-hit" :cx="TXM" :cy="abbildung.rowY(i)" r="10" />
              <circle class="port" :class="`t-${col.t}`" :cx="TXM" :cy="abbildung.rowY(i)" r="4" />
            </g>
            <circle v-if="abbildung.card.whole.length" class="port t-string" :cx="SX + BOX_W" :cy="abbildung.wholeY" r="4" />
            <path v-if="drag" class="edge flow t-instances drag-line" :d="curve(drag.x1, drag.y1, drag.x2, drag.y2)" />
            <g v-for="(p, i) in abbildung.pills" :key="`p${i}`" class="pill go" :class="`t-${p.t}`" @click="p.map && editing.select(p.map)">
              <rect :x="p.x - pillWidth(p.text) / 2" :y="p.y - 9" :width="pillWidth(p.text)" height="18" rx="9" />
              <text :x="p.x" :y="p.y + 4">{{ p.text }}</text>
            </g>
          </svg>
          <div v-else class="hint">{{ map ? 'Eine ClassifierMap wählen.' : 'Die Datei enthält keine Transformation.' }}</div>
        </div>
      </div>
    </template>

    <CreateChildDialog
      v-if="creating"
      :parent="creating.parent"
      :feature="creating.feature"
      @created="onCreated"
      @close="creating = null"
    />
  </div>
</template>

<style scoped>
.flows {
  position: relative;
  /* the flow canvas, after the ddsr-flow editor; type colours read in both themes */
  /* GenE: surfaces and text from the theme, line colours those of the mapping board (KIND_COLORS) */
  --flow-canvas: var(--surface-ground);
  --flow-node: var(--surface-card);
  --flow-node-line: var(--surface-border);
  --flow-frame: color-mix(in srgb, var(--text-color-secondary) 4%, transparent);
  --flow-frame-line: color-mix(in srgb, var(--text-color-secondary) 35%, transparent);
  --flow-edge: color-mix(in srgb, var(--text-color-secondary) 70%, transparent);
  --flow-start: #16a34a;
  --flow-event: color-mix(in srgb, #16a34a 8%, var(--surface-card));
  --t-object: #7c3aed;
  --t-instances: #0d9488;
  --t-string: #d97706;
  font-size: var(--cwm-fs-text, 0.85rem);
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.tab-bar {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 0.15rem;
  padding: 0.3rem 0.5rem 0;
  border-bottom: 1px solid var(--surface-border);
}

.tab-bar button {
  font: inherit;
  font-size: 0.8rem;
  display: inline-flex;
  align-items: baseline;
  gap: 0.4rem;
  padding: 0.3rem 0.7rem;
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: 4px 4px 0 0;
  background: none;
  color: var(--text-color-secondary);
  cursor: pointer;
  margin-bottom: -1px;
}

.tab-bar button:hover { color: var(--text-color); }

.tab-bar button.active {
  color: var(--text-color);
  background: var(--surface-card, var(--surface-ground));
  border-color: var(--surface-border);
}

.tab-bar .no { font-weight: 600; color: var(--primary-color); }
.tab-bar .what { font-family: var(--font-mono, ui-monospace, monospace); font-size: 0.75rem; }

.path {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.2rem;
  padding: 0.3rem 0.75rem;
  font-size: 0.75rem;
  color: var(--text-color-secondary);
  border-bottom: 1px solid var(--surface-border);
}

.path-title { font-weight: 600; margin-right: 0.2rem; }
.path .cls { font-size: 0.7rem; margin-left: 0.15rem; }
.path .sep { margin: 0 0.1rem; }

.path button {
  font: inherit;
  font-family: var(--font-mono, ui-monospace, monospace);
  background: none;
  border: none;
  padding: 0.05rem 0.25rem;
  border-radius: 3px;
  color: var(--primary-color);
  cursor: pointer;
}

.path button:hover { background: var(--surface-hover); }

.chooser {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3rem;
  padding: 0.35rem 0.75rem;
  font-size: 0.78rem;
}

.chooser-label { color: var(--text-color-secondary); margin-right: 0.2rem; }
.chooser-text { color: var(--text-color-secondary); min-width: 0; }

/* The functions of the transformation and the classifier map, one line */
.functions {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.6rem;
  border-bottom: 1px solid var(--surface-border);
  font-size: 0.78rem;
}

.fn {
  font: inherit;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
  max-width: 100%;
  padding: 0.15rem 0.5rem;
  border: 1px solid var(--surface-border);
  border-radius: 6px;
  background: var(--surface-card);
  color: var(--text-color);
  cursor: pointer;
}

.fn:hover { border-color: var(--primary-color); }
.fn-level { color: var(--text-color-secondary); }
.fn-lang {
  font-weight: 600;
  padding: 0 0.35rem;
  border-radius: 4px;
  background: color-mix(in srgb, var(--t-instances) 14%, transparent);
  color: var(--t-instances);
}
.fn-lang.qvt {
  background: color-mix(in srgb, var(--t-object) 14%, transparent);
  color: var(--t-object);
}
.fn-body {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 0.74rem;
  color: var(--text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fn-warn { color: #d97706; }

.chooser button {
  font: inherit;
  padding: 0.1rem 0.55rem;
  border: 1px solid var(--surface-border);
  border-radius: 999px;
  background: var(--surface-card);
  color: var(--text-color);
  cursor: pointer;
}

.chooser-name { font-weight: 600; }

.chooser button.add,
.cms button.add {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  border-style: dashed;
  color: var(--text-color-secondary);
}

.chooser button.add:hover,
.cms button.add:hover {
  border-color: var(--primary-color);
  color: var(--primary-color);
}

.cms button.add {
  flex-direction: row;
  justify-content: center;
  margin-top: 0.3rem;
  border: 1px dashed var(--surface-border);
  border-radius: 4px;
}

.chooser .push { margin-left: auto; }

.chip {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--surface-border);
  border-radius: 999px;
  background: var(--surface-card);
  overflow: hidden;
}

.chooser .chip button {
  border: none;
  border-radius: 0;
  background: none;
}

.chooser .chip .chip-x {
  padding: 0.1rem 0.4rem;
  color: var(--text-color-secondary);
  font-size: 0.7rem;
}

.chooser .chip .chip-x:hover { color: #dc2626; }

.chooser button.on {
  border-color: var(--primary-color);
  background: color-mix(in srgb, var(--primary-color) 14%, transparent);
}

.chooser select {
  font: inherit;
  padding: 0.1rem 0.3rem;
  border: 1px solid var(--surface-border);
  border-radius: 4px;
  background: var(--surface-card);
  color: var(--text-color);
}

.timing {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  padding: 0.35rem 0.75rem;
  font-size: var(--cwm-fs-text, 0.85rem);
  border-bottom: 1px solid var(--surface-border);
}

.timing-line {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
  align-items: baseline;
}

.timing-name { font-weight: 600; }
.timing .label { color: var(--text-color-secondary); font-size: var(--cwm-fs-small, 0.72rem); margin-right: 0.2rem; }

.deviations {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem 0.8rem;
  align-items: center;
  padding: 0.3rem 0.75rem;
  font-size: 0.78rem;
  background: color-mix(in srgb, #d29922 12%, transparent);
}

.deviations i { color: #b7791f; }

.canvas {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  overflow: auto;
  background: var(--flow-canvas);
  padding: 0.5rem 0.75rem;
}

/* drawn at its own size - never stretched to the pane; wider or taller than the pane, it scrolls */
.canvas svg { display: block; flex: none; }

.was {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
}

.cms {
  flex: none;
  width: 16rem;
  overflow: auto;
  border-right: 1px solid var(--surface-border);
  padding: 0.35rem;
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
}

.cms input {
  font: inherit;
  font-size: 0.8rem;
  padding: 0.25rem 0.4rem;
  margin-bottom: 0.25rem;
  border: 1px solid var(--surface-border);
  border-radius: 4px;
  background: var(--surface-card);
  color: var(--text-color);
}

.cms button {
  font: inherit;
  font-size: var(--cwm-fs-text, 0.85rem);
  text-align: left;
  padding: 0.3rem 0.5rem;
  border: none;
  border-radius: 4px;
  background: none;
  color: var(--text-color);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 0.05rem;
  min-width: 0;
}

.cms button:hover { background: var(--surface-hover); }
.cms button.on { background: color-mix(in srgb, var(--t-object) 14%, transparent); }
.cm-name {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  min-width: 0;
}

/* long names shorten with "…"; the full name is the button's title */
.cm-end {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.cm-name i {
  flex: none;
  font-size: 0.65rem;
  color: var(--text-color-secondary);
}

.cm-sub {
  font-size: var(--cwm-fs-small, 0.72rem);
  color: var(--text-color-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hint {
  color: var(--text-color-secondary);
  font-size: 0.85rem;
  padding: 1rem;
}

/* ── canvas shapes ── */
.frame rect { fill: var(--flow-frame); stroke: var(--flow-frame-line); stroke-dasharray: 5 4; stroke-width: 1; }
.frame-label { font: 600 12px var(--font-family, system-ui, sans-serif); fill: var(--text-color-secondary); }
.frame-sub { font: 11px var(--font-family, system-ui, sans-serif); fill: var(--text-color-secondary); }
.node .body { fill: var(--flow-node); stroke: var(--flow-node-line); stroke-width: 1; }
.node.event .body { fill: var(--flow-event); stroke: var(--flow-start); stroke-width: 1.5; }
.node.catch .body { fill: var(--flow-event); stroke: var(--flow-start); stroke-width: 1; stroke-dasharray: 3 2; }
.node.map .body { stroke: var(--t-object); stroke-width: 1.5; }
.node.selected .body { stroke: var(--primary-color); stroke-width: 2; }
.node.go { cursor: pointer; }
.slot { cursor: pointer; }
.open { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem; padding: 0.25rem 0.75rem; font-size: 0.8rem; }
.open-title { color: var(--text-color-secondary); }
.open button { border: 1px dashed #f59e0b; border-radius: 6px; background: none; color: inherit; padding: 0.05rem 0.4rem; cursor: pointer; font: inherit; }
.open button:hover { background: color-mix(in srgb, #f59e0b 12%, transparent); }
.sets { display: inline-flex; align-items: center; gap: 0.3rem; margin-left: 0.6rem; }
.sets .chip-name.empty { color: var(--text-color-secondary); border: 1px dashed var(--surface-border); border-radius: 6px; }
.step-port { cursor: crosshair; }
.step-port:hover .port { stroke-width: 3; }
svg.dragging .node .body.over { stroke: var(--primary-color); stroke-width: 2.5; }
.pill.go { cursor: pointer; }
.slot rect { fill: none; stroke: var(--flow-node-line); stroke-width: 1.5; stroke-dasharray: 5 4; }
.slot text { fill: var(--text-color-secondary); font-size: 12px; }
.slot:hover rect,
.slot:focus-visible rect { stroke: var(--primary-color); }
.slot:hover text { fill: var(--primary-color); }
.slot:focus { outline: none; }
.node.go:hover .body,
.node.go:focus-visible .body { stroke: var(--primary-color); }
.node.go:focus { outline: none; }
.name { font: 600 12px var(--font-family, system-ui, sans-serif); fill: var(--text-color); }
.sub { font: 11px var(--font-family, system-ui, sans-serif); fill: var(--text-color-secondary); }
.jump { font: 600 11px var(--font-family, system-ui, sans-serif); fill: var(--primary-color); }
.row-line { stroke: var(--surface-border); stroke-width: 1; }
.head-band { fill: color-mix(in srgb, var(--text-color-secondary) 7%, var(--surface-card)); }
.row-band { fill: color-mix(in srgb, var(--text-color-secondary) 4%, transparent); }
.row-note { fill: #f59e0b; cursor: help; }
.field-type { font: 10.5px var(--font-mono, ui-monospace, monospace); fill: var(--text-color-secondary); }
.cls-head {
  height: 100%;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0 0.6rem;
  font-family: var(--font-family, system-ui, sans-serif);
  cursor: pointer;
}
.cls-icon { flex: none; display: inline-flex; }
.cls-icon img { width: 16px; height: 16px; }
.cls-icon i { font-size: 0.9rem; color: var(--text-color-secondary); }
.cls-text { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
.cls-name {
  font-weight: 600;
  font-size: 12.5px;
  color: var(--text-color);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cls-kind {
  font-size: 11px;
  color: var(--text-color-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.field { font: 11.5px var(--font-mono, ui-monospace, monospace); fill: var(--text-color); }
.field.whole { font-style: italic; font-family: var(--font-family, system-ui, sans-serif); fill: var(--text-color-secondary); }
.port { stroke-width: 1.8; fill: var(--t); stroke: var(--t); }
.edge { fill: none; stroke: var(--t, var(--flow-edge)); stroke-width: 1.4; }
.edge.flow { stroke-width: 1.6; }
.edge.ref { stroke-dasharray: 6 4; }
.t-edge { --t: var(--flow-edge); }
.t-object { --t: var(--t-object); }
.t-instances { --t: var(--t-instances); }
.t-string { --t: var(--t-string); }
.t-none { --t: color-mix(in srgb, var(--text-color-secondary) 45%, transparent); }
.port.t-none { fill: var(--surface-card); }
.field.unmapped { fill: var(--text-color-secondary); }

/* creating: drag a field's port onto a column */
.port-src { cursor: crosshair; }
.port-hit { fill: transparent; }
.port-src:hover .port { stroke-width: 3; }
.drop-row { fill: transparent; pointer-events: none; }
svg.dragging .drop-row { pointer-events: all; }
svg.dragging { cursor: crosshair; }
.port-tgt.over .drop-row { fill: color-mix(in srgb, var(--t-instances) 16%, transparent); }
.port-tgt.over .port { stroke-width: 3; }
.drag-line { stroke-dasharray: 5 4; pointer-events: none; }
.pill.go { cursor: pointer; }
.pill.go:hover rect { stroke-width: 2; }
.fill-edge { fill: var(--flow-edge); }
.fill-object { fill: var(--t-object); }
.fill-instances { fill: var(--t-instances); }
.fill-string { fill: var(--t-string); }
.pill rect { fill: var(--surface-card); stroke: var(--t, var(--surface-border)); stroke-width: 1; }
.pill text { font: 600 10px var(--font-mono, ui-monospace, monospace); fill: var(--t, var(--text-color)); text-anchor: middle; }
</style>
