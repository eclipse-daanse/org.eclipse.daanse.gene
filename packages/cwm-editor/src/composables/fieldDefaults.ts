/**
 * Field rules (FR-1.1, FR-1.2, CON-1.2): suggested values, UI defaults,
 * backend defaults, hidden attributes and the head attribute per class.
 *
 * The rules live in the workspace file: `EditorConfig.fieldRules` of the
 * `.wsp` (see `learn/fennec-generic-ui.ecore`, class `FieldRule`). A rule
 * names its class and attribute by nsURI and name - matching goes by those,
 * not by object identity, as the CWM packages may be loaded more than once.
 *
 * Scope: a rule with `instanceSource` applies only to that resource, one
 * without to the whole workspace. The nearer rule wins: for the same
 * attribute a resource rule beats a workspace rule, and within a scope the
 * most specific class (own class before supertypes).
 *
 * Older workspaces keep `*.fielddefaults.xmi` files (own model
 * `model/fielddefaults.ecore`). Their rules are taken over into the `.wsp`
 * as workspace-wide rules once the workspace is loaded, and the files are
 * deleted; until that works (no writable file system, no workspace file)
 * they are applied as they are.
 */
import { BasicResourceSet, EPackageRegistry, EResourceSetImpl, URI, XMIResource } from '@emfts/core'
import type { EPackage } from '@emfts/core'
import { ref, shallowReactive, toRaw, watch } from 'tsm:vue'
import fieldDefaultsEcore from '../../model/fielddefaults.ecore?raw'
import { many } from './documentation'

export const FIELD_DEFAULTS_NS_URI = 'http://gene/cwm/fielddefaults/1.0'

export interface FieldRuleView {
  suggestions: string[]
  uiDefault: string | null
  backendDefault: string | null
  hidden: boolean
  /** The attribute is the object's head (title) instead of "name" */
  head: boolean
}

interface Rule extends FieldRuleView {
  classNsUri: string
  className: string
  attributeName: string
  /** Also for classes inheriting from the target class */
  includeSubclasses: boolean
  /** Location of the instance source the rule is limited to - null for the whole workspace */
  resource: string | null
}

interface FileEntryLike {
  name: string
  path: string
  sourceId?: string
  isDirectory?: boolean
  children?: FileEntryLike[]
}

interface FileSystemLike {
  sources: { value: { id: string }[] }
  filesBySource: Map<string, FileEntryLike[]>
  readTextFile: (entry: FileEntryLike) => Promise<string>
  writeTextFile?: (entry: FileEntryLike, content: string) => Promise<void>
  deleteFile?: (entry: FileEntryLike) => Promise<void>
}

/** The workspace's EditorConfig service (gene.editor.config) - what the rules are kept in */
export interface EditorConfigLike {
  editorConfig: { value: any }
  dirty: { value: boolean }
  workspaceFilePath: { value: string | null }
  instanceSources: { value: any[] }
  markDirty: () => void
  saveToFileSystem: (write: (entry: any, content: string) => Promise<void>) => Promise<void>
  findInstanceSourceByLocation: (location: string) => any | null
  addInstanceSource: (location: string, name?: string) => any | null
}

/** One legacy *.fielddefaults.xmi, loaded (read-only) */
export interface FieldDefaultsFile {
  path: string
  resource: any
  /** The FieldDefaults root */
  root: any
  /** The workspace entry, to delete the file once its rules are taken over */
  entry?: FileEntryLike
}

/** Loaded legacy files by path, in loading order */
export const fieldDefaultsFiles = shallowReactive(new Map<string, FieldDefaultsFile>())
let rules: Rule[] = []
/** Bumped whenever rules change; read it to re-evaluate */
export const fieldDefaultsVersion = ref(0)

let fileSystem: FileSystemLike | null = null
let editorConfig: EditorConfigLike | null = null
let stopWatching: (() => void) | null = null

export function setFieldDefaultsFileSystem(fs: FileSystemLike | null): void {
  fileSystem = fs
}

/** The workspace the rules are read from and written to; a new workspace re-reads them */
export function setEditorConfigForFieldRules(config: EditorConfigLike | null): void {
  stopWatching?.()
  stopWatching = null
  editorConfig = config
  if (config) {
    stopWatching = watch(() => config.editorConfig.value, () => {
      refreshFieldRules()
      void migrateLegacyFiles()
    }, { immediate: true })
  } else {
    refreshFieldRules()
  }
}

/* ── legacy package ──────────────────────────────────────────────── */

let registration: Promise<EPackage | null> | null = null

/** Loads fielddefaults.ecore and registers it (idempotent) - for the legacy files */
export function registerFieldDefaultsPackage(): Promise<EPackage | null> {
  if (registration) return registration
  registration = (async () => {
    const existing = EPackageRegistry.INSTANCE.getEPackage(FIELD_DEFAULTS_NS_URI)
    if (existing) return existing as EPackage
    const resourceSet = new EResourceSetImpl()
    const resource = resourceSet.createResource(URI.createURI('gene://cwm-editor/fielddefaults.ecore'))
    await (resource as unknown as { loadFromString: (s: string) => Promise<void> }).loadFromString(fieldDefaultsEcore)
    const pkg = resource.getContents().get(0) as EPackage
    if (pkg?.getNsURI?.() !== FIELD_DEFAULTS_NS_URI) {
      console.error('[FieldDefaults] fielddefaults.ecore could not be loaded')
      return null
    }
    EPackageRegistry.INSTANCE.set(FIELD_DEFAULTS_NS_URI, pkg)
    return pkg
  })()
  return registration
}

/* ── reading rules ───────────────────────────────────────────────── */

function get(o: any, name: string): any {
  const f = o?.eClass?.()?.getEStructuralFeature?.(name)
  return f ? toRaw(o.eGet(f)) : undefined
}

function set(o: any, name: string, value: unknown): void {
  const f = o?.eClass?.()?.getEStructuralFeature?.(name)
  if (f) o.eSet(f, value)
}

function unset(o: any, name: string): void {
  const f = o?.eClass?.()?.getEStructuralFeature?.(name)
  if (f) o.eUnset?.(f)
}

/** nsURI and path (class, attribute) of a referenced Ecore element, resolved or not */
export function ecoreTarget(o: any): { nsUri: string; path: string[] } | null {
  if (!o) return null
  if (o.eIsProxy?.()) {
    const uri = String(o.eProxyURI?.() ?? '')
    const [nsUri, fragment = ''] = uri.split('#')
    return { nsUri: nsUri ?? '', path: fragment.replace(/^\/\//, '').split('/').filter(Boolean) }
  }
  const owner = o.getEContainingClass?.() ?? null
  const pkg = (owner ?? o).getEPackage?.()
  const path = owner ? [owner.getName(), o.getName()] : [o.getName()]
  return { nsUri: pkg?.getNsURI?.() ?? '', path }
}

/** Whether the rule object is one of the workspace file (names as strings) rather than a legacy one (references) */
function isConfigRule(fr: any): boolean {
  return !!fr?.eClass?.()?.getEStructuralFeature?.('className')
}

/** The rule's class and attribute as names, for the editor */
export function ruleTargetNames(fr: any): { className: string; attributeName: string; nsUri: string } {
  if (isConfigRule(fr)) {
    return {
      className: String(get(fr, 'className') ?? ''),
      attributeName: String(get(fr, 'attributeName') ?? ''),
      nsUri: String(get(fr, 'classNsUri') ?? '')
    }
  }
  const cls = ecoreTarget(get(fr, 'targetClass'))
  const attr = ecoreTarget(get(fr, 'attribute'))
  return {
    className: cls?.path[cls.path.length - 1] ?? '',
    attributeName: attr?.path[attr.path.length - 1] ?? '',
    nsUri: cls?.nsUri ?? ''
  }
}

/** The location of the instance source a rule is limited to, or null */
export function ruleResource(fr: any): string | null {
  const source = get(fr, 'instanceSource')
  const location = source ? get(source, 'location') : null
  return location ? String(location) : null
}

function toRule(fr: any): Rule | null {
  const { className, attributeName, nsUri } = ruleTargetNames(fr)
  if (!className || !attributeName) return null
  const text = (v: unknown) => (v == null || v === '' ? null : String(v))
  return {
    classNsUri: nsUri,
    className,
    attributeName,
    includeSubclasses: !!get(fr, 'includeSubclasses'),
    suggestions: many(get(fr, 'suggestions')).map(String),
    uiDefault: text(get(fr, 'uiDefault')),
    backendDefault: text(get(fr, 'backendDefault')),
    hidden: !!get(fr, 'hidden'),
    head: !!get(fr, 'head'),
    resource: ruleResource(fr)
  }
}

/** The FieldRule objects of the workspace file */
export function configRules(): any[] {
  const config = toRaw(editorConfig?.editorConfig.value ?? null)
  return config ? many(get(config, 'fieldRules')) : []
}

/** Re-reads the rules from the workspace and the legacy files; call after every change */
export function refreshFieldRules(): void {
  const next: Rule[] = []
  for (const fr of configRules()) {
    const rule = toRule(fr)
    if (rule) next.push(rule)
  }
  for (const file of fieldDefaultsFiles.values()) {
    for (const fr of ruleObjects(file)) {
      const rule = toRule(fr)
      if (rule) next.push(rule)
    }
  }
  rules = next
  answers.clear()
  fieldDefaultsVersion.value++
}

/** The FieldRule objects of a legacy file */
export function ruleObjects(file: FieldDefaultsFile): any[] {
  return many(get(file.root, 'rules'))
}

/** Takes the rules of one legacy *.fielddefaults.xmi; replaces what was loaded from the same path */
export async function addFieldDefaultsFromXmi(content: string, path: string, entry?: FileEntryLike): Promise<number> {
  await registerFieldDefaultsPackage()
  const resourceSet = new BasicResourceSet()
  const resource = new XMIResource(URI.createURI(path))
  resourceSet.getResources().push(resource)
  resource.setResourceSet(resourceSet)
  await resource.loadFromString(content)
  const root = many(resource.getContents()).find(r => r?.eClass?.()?.getName?.() === 'FieldDefaults')
  if (!root) return 0
  fieldDefaultsFiles.set(path, { path, resource, root, entry })
  refreshFieldRules()
  return ruleObjects(fieldDefaultsFiles.get(path)!).length
}

function workspaceEntries(): FileEntryLike[] {
  if (!fileSystem) return []
  const out: FileEntryLike[] = []
  for (const source of fileSystem.sources.value) {
    const walk = (entries: FileEntryLike[]) => {
      for (const e of entries) {
        if (e.isDirectory && e.children) walk(e.children)
        else if (e.name?.endsWith('.fielddefaults.xmi')) out.push(e)
      }
    }
    walk(fileSystem.filesBySource.get(source.id) ?? [])
  }
  return out
}

/** Collects all legacy *.fielddefaults.xmi of the workspace */
export async function reloadWorkspaceFieldDefaults(): Promise<number> {
  if (!fileSystem) return 0
  fieldDefaultsFiles.clear()
  let count = 0
  for (const entry of workspaceEntries()) {
    try {
      count += await addFieldDefaultsFromXmi(await fileSystem.readTextFile(entry), entry.path, entry)
    } catch (e) {
      console.warn('[FieldDefaults] Could not load', entry.path, e)
    }
  }
  refreshFieldRules()
  void migrateLegacyFiles()
  return count
}

/* ── taking legacy files over ────────────────────────────────────── */

let migrating = false

/**
 * Moves the rules of the legacy files into the workspace file - as
 * workspace-wide rules, skipping those the workspace already has for the
 * same class and attribute - writes it and deletes the files. Nothing is
 * deleted unless the workspace file was written.
 */
async function migrateLegacyFiles(): Promise<void> {
  if (migrating || fieldDefaultsFiles.size === 0) return
  if (!editorConfig?.editorConfig.value || !editorConfig.workspaceFilePath.value || !fileSystem?.writeTextFile) return
  migrating = true
  try {
    const files = [...fieldDefaultsFiles.values()]
    let imported = 0
    for (const file of files) {
      for (const legacy of ruleObjects(file)) {
        const t = ruleTargetNames(legacy)
        if (!t.className || !t.attributeName) continue
        const known = configRules().some(c => {
          const n = ruleTargetNames(c)
          return n.className === t.className && n.nsUri === t.nsUri && n.attributeName === t.attributeName && ruleResource(c) === null
        })
        if (known) continue
        const rule = newConfigRule(t.nsUri, t.className, t.attributeName)
        if (!rule) continue
        for (const flag of ['includeSubclasses', 'hidden', 'head'] as const) if (get(legacy, flag)) set(rule, flag, true)
        for (const text of ['uiDefault', 'backendDefault'] as const) {
          const value = get(legacy, text)
          if (value != null && value !== '') set(rule, text, String(value))
        }
        const suggestions = get(rule, 'suggestions')
        for (const s of many(get(legacy, 'suggestions'))) suggestions.add(String(s))
        imported++
      }
    }
    if (imported) editorConfig.markDirty()
    await saveFieldRules()
    for (const file of files) {
      if (file.entry && fileSystem.deleteFile) {
        await fileSystem.deleteFile(file.entry)
      } else {
        console.warn('[FieldDefaults] Taken over but not deleted (no delete here):', file.path)
      }
      fieldDefaultsFiles.delete(file.path)
    }
    refreshFieldRules()
    console.info(`[FieldDefaults] ${imported} rule(s) of ${files.length} older file(s) taken over into the workspace file`)
  } catch (e) {
    console.warn('[FieldDefaults] Older rule files could not be taken over:', e)
  } finally {
    migrating = false
  }
}

/* ── resources ───────────────────────────────────────────────────── */

function normalizePath(p: string): string {
  return p.replace(/^file:\/\//, '').replace(/^\.?\//, '')
}

/** The normalized path of each resource - asked for by every field of every row */
const pathOfResource = new WeakMap<object, string>()

/** The path of the resource an object lives in, as the loader set it - '' without one */
export function resourcePathOf(object: any): string {
  const resource = toRaw(object)?.eResource?.()
  if (!resource) return ''
  let path = pathOfResource.get(resource)
  if (path === undefined) {
    path = normalizePath(String(resource.getURI?.()?.toString?.() ?? ''))
    pathOfResource.set(resource, path)
  }
  return path
}

/** Whether a source location and a resource path name the same file - one may carry a prefix the other lacks */
function samePath(location: string, path: string): boolean {
  const a = normalizePath(location)
  const b = normalizePath(path)
  return !!a && !!b && (a === b || a.endsWith('/' + b) || b.endsWith('/' + a))
}

function appliesTo(rule: Rule, path: string): boolean {
  return rule.resource === null || samePath(rule.resource, path)
}

/** The instance source of the workspace for a resource path, or null */
export function instanceSourceFor(path: string): any | null {
  if (!editorConfig) return null
  return editorConfig.findInstanceSourceByLocation(path)
    ?? editorConfig.instanceSources.value.find(s => samePath(String(get(s, 'location') ?? ''), path))
    ?? null
}

/** The instance sources a rule can be limited to */
export function instanceSourceOptions(): { location: string; name: string }[] {
  return (editorConfig?.instanceSources.value ?? []).map(s => ({
    location: String(get(s, 'location') ?? ''),
    name: String(get(s, 'name') ?? get(s, 'location') ?? '')
  })).filter(s => s.location)
}

/** The workspace file the rules are written to, or null without a workspace */
export function fieldRulesFilePath(): string | null {
  return editorConfig?.workspaceFilePath.value ?? null
}

/* ── editing ─────────────────────────────────────────────────────── */

function fieldRulesList(): any | null {
  const config = toRaw(editorConfig?.editorConfig.value ?? null)
  return config ? get(config, 'fieldRules') ?? null : null
}

/**
 * A new rule for eClass.attribute in the workspace file. With `resource`
 * (a resource path) the rule is limited to that file's instance source -
 * registered in the workspace when the file is not yet one.
 */
export function addRule(
  eClass: any,
  attribute: any,
  options: { includeSubclasses?: boolean; resource?: string | null } = {}
): any | null {
  const cls = toRaw(eClass)
  const rule = newConfigRule(cls.getEPackage?.()?.getNsURI?.() ?? '', cls.getName?.() ?? '', toRaw(attribute).getName?.() ?? '')
  if (!rule) return null
  if (options.includeSubclasses) set(rule, 'includeSubclasses', true)
  if (options.resource) setRuleValue(rule, 'resource', options.resource)
  changed()
  return rule
}

/** A FieldRule for the class and attribute, added to the workspace file - or null without one */
function newConfigRule(classNsUri: string, className: string, attributeName: string): any | null {
  const config = toRaw(editorConfig?.editorConfig.value ?? null)
  const list = fieldRulesList()
  const ruleClass = config?.eClass?.()?.getEStructuralFeature?.('fieldRules')?.getEType?.()
  const factory = ruleClass?.getEPackage?.()?.getEFactoryInstance?.()
  const rule = ruleClass && factory ? factory.create(ruleClass) : null
  if (!rule || !list) return null
  set(rule, 'classNsUri', classNsUri)
  set(rule, 'className', className)
  set(rule, 'attributeName', attributeName)
  list.add(rule)
  return rule
}

export function removeRule(rule: any): void {
  fieldRulesList()?.remove(toRaw(rule))
  changed()
}

type RuleField = 'suggestions' | 'uiDefault' | 'backendDefault' | 'hidden' | 'includeSubclasses' | 'head' | 'resource'

/**
 * Changes one value of a rule; suggestions as a list of strings, resource as
 * a path ('' for the whole workspace). A class has one head per scope:
 * marking a rule as head clears the mark on the other rules for the same
 * class and resource.
 */
export function setRuleValue(rule: any, field: RuleField, value: string | boolean | string[]): void {
  const r = toRaw(rule)
  if (field === 'suggestions') {
    const list = get(r, 'suggestions')
    list.clear()
    for (const s of value as string[]) list.add(s)
  } else if (field === 'resource') {
    const path = String(value)
    if (!path) {
      unset(r, 'instanceSource')
    } else {
      const source = instanceSourceFor(path) ?? editorConfig?.addInstanceSource(path)
      if (source) set(r, 'instanceSource', toRaw(source))
    }
  } else if (field === 'hidden' || field === 'includeSubclasses' || field === 'head') {
    if (field === 'head' && value) {
      const own = ruleTargetNames(r)
      const ownResource = ruleResource(r)
      for (const other of configRules()) {
        const t = ruleTargetNames(other)
        if (toRaw(other) !== r && t.className === own.className && t.nsUri === own.nsUri && ruleResource(other) === ownResource) {
          set(other, 'head', false)
        }
      }
    }
    set(r, field, !!value)
  } else {
    const text = String(value)
    if (text === '') unset(r, field)
    else set(r, field, text)
  }
  changed()
}

function changed(): void {
  editorConfig?.markDirty()
  refreshFieldRules()
}

/** Whether the workspace file has unsaved changes - the rules among them */
export function fieldRulesDirty(): boolean {
  return !!editorConfig?.dirty.value
}

/** Writes the workspace file */
export async function saveFieldRules(): Promise<void> {
  if (!editorConfig) throw new Error('Kein Workspace geöffnet')
  if (!fileSystem?.writeTextFile) throw new Error('Kein beschreibbares Dateisystem')
  const write = fileSystem.writeTextFile
  await editorConfig.saveToFileSystem((entry, content) => write(entry, content))
  fieldDefaultsVersion.value++
}

/* ── applying rules ──────────────────────────────────────────────── */

/** 0 for the class itself, 1 for its direct supertypes …; -1 when the rule does not apply */
function distance(eClass: any, rule: Rule): number {
  const matches = (c: any) => c?.getName?.() === rule.className && c?.getEPackage?.()?.getNsURI?.() === rule.classNsUri
  if (matches(eClass)) return 0
  if (!rule.includeSubclasses) return -1
  let level = [eClass]
  for (let d = 1; d < 30 && level.length; d++) {
    level = level.flatMap(c => many(c.getESuperTypes?.()))
    if (level.some(matches)) return d
  }
  return -1
}

/** How near a rule is to an object: its scope first (resource before workspace), then the class distance */
function nearness(rule: Rule, eClass: any, path: string): number {
  if (!appliesTo(rule, path)) return -1
  const d = distance(eClass, rule)
  if (d < 0) return -1
  return (rule.resource === null ? 1000 : 0) + d
}

/*
 * Answers per resource and class. Every row asks for its head and its
 * fields' rules, and each answer walked all rules and the supertypes -
 * thousands of times for the same few classes. Dropped by refreshFieldRules.
 */
interface Answers {
  head: WeakMap<object, string>
  rules: WeakMap<object, Map<string, Rule | null>>
}
const answers = new Map<string, Answers>()

function answersFor(path: string): Answers {
  let known = answers.get(path)
  if (!known) answers.set(path, known = { head: new WeakMap(), rules: new WeakMap() })
  return known
}

/** The rule for an object's attribute - the nearest one - or null */
export function fieldRule(object: any, attributeName: string): FieldRuleView | null {
  void fieldDefaultsVersion.value
  const eClass = toRaw(object)?.eClass?.()
  if (!eClass) return null
  const path = resourcePathOf(object)
  const cache = answersFor(path).rules
  let known = cache.get(eClass)
  if (!known) cache.set(eClass, known = new Map())
  if (known.has(attributeName)) return known.get(attributeName) ?? null
  let best: Rule | null = null
  let bestNearness = Infinity
  for (const rule of rules) {
    if (rule.attributeName !== attributeName) continue
    const n = nearness(rule, eClass, path)
    if (n >= 0 && n < bestNearness) { best = rule; bestNearness = n }
  }
  known.set(attributeName, best)
  return best
}

/**
 * The attribute an object shows as its head (title): from the nearest head
 * rule, else "name". Only single-valued attributes the class has count.
 */
export function headAttributeName(object: any): string {
  void fieldDefaultsVersion.value
  const eClass = toRaw(object)?.eClass?.()
  if (!eClass) return 'name'
  const path = resourcePathOf(object)
  const cache = answersFor(path).head
  const known = cache.get(eClass)
  if (known !== undefined) return known
  let best = 'name'
  let bestNearness = Infinity
  for (const rule of rules) {
    if (!rule.head) continue
    const n = nearness(rule, eClass, path)
    if (n < 0 || n >= bestNearness) continue
    const feature = eClass.getEStructuralFeature?.(rule.attributeName)
    if (!feature || feature.isMany?.() || typeof feature.isContainment === 'function') continue
    best = rule.attributeName
    bestNearness = n
  }
  cache.set(eClass, best)
  return best
}

/** Rules with a backend default for this object's class, by attribute */
export function backendDefaults(object: any): Map<string, string> {
  const out = new Map<string, string>()
  const o = toRaw(object)
  for (const feature of many(o?.eClass?.()?.getEAllAttributes?.())) {
    const value = fieldRule(o, feature.getName())?.backendDefault
    if (value != null) out.set(feature.getName(), value)
  }
  return out
}

/**
 * The shortcut beside a field: hides it (or shows it again) for the object's
 * class and the classes inheriting from it, workspace-wide - through the
 * class's own rule, made when missing - and saves the workspace file.
 */
export async function setFieldHidden(object: any, featureName: string, hidden: boolean): Promise<void> {
  const t0 = performance.now()
  const eClass = toRaw(object)?.eClass?.()
  const feature = eClass?.getEStructuralFeature?.(featureName)
  if (!eClass || !feature) return
  const nsUri = eClass.getEPackage?.()?.getNsURI?.() ?? ''
  let rule = configRules().find(fr => {
    const t = ruleTargetNames(fr)
    return t.className === eClass.getName() && t.nsUri === nsUri && t.attributeName === featureName && ruleResource(fr) === null
  })
  if (!rule) rule = addRule(eClass, feature, { includeSubclasses: true })
  if (!rule) return
  setRuleValue(rule, 'includeSubclasses', true)
  setRuleValue(rule, 'hidden', hidden)
  const t1 = performance.now()
  await saveFieldRules()
  // Temporary timing, to find what makes the shortcut slow
  requestAnimationFrame(() => console.info(`[cwm-perf] Feld ausblenden: Regel ${(t1 - t0).toFixed(0)} ms, Speichern ${(performance.now() - t1).toFixed(0)} ms (inkl. Zeichnen)`))
}
