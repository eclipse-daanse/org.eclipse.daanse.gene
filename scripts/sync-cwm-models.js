#!/usr/bin/env node
/**
 * The CWM metamodels the UI brings along for CWM workspaces.
 *
 * Copies the Ecore files of org.eclipse.daanse.cwm (model/cwm, model/cwmx,
 * model/daanse) and of org.eclipse.daanse.rolap.mapping to public/cwm-models
 * and writes public/cwm-models/index.json: name, nsURI (and those of its
 * subpackages), file and the metamodels each one needs, in an order where
 * every metamodel comes after those it needs.
 *
 *   node scripts/sync-cwm-models.js [--source <dir>] [--rolap-source <dir>]          update the copy
 *   node scripts/sync-cwm-models.js [--source <dir>] [--rolap-source <dir>] --check  fail when it differs
 *
 * The sources default to $CWM_MODELS_SOURCE and $ROLAP_MAPPING_SOURCE, else
 * ../org.eclipse.daanse.cwm and ../org.eclipse.daanse.rolap.mapping.
 */
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TARGET = join(ROOT, 'public', 'cwm-models')
const GROUPS = ['cwm', 'cwmx', 'daanse']

const args = process.argv.slice(2)
const check = args.includes('--check')
function sourceDir(flag, env, fallback) {
  const at = args.indexOf(flag)
  return resolve(at >= 0 ? args[at + 1] : process.env[env] || join(ROOT, '..', fallback))
}
const source = sourceDir('--source', 'CWM_MODELS_SOURCE', 'org.eclipse.daanse.cwm')
const rolapSource = sourceDir('--rolap-source', 'ROLAP_MAPPING_SOURCE', 'org.eclipse.daanse.rolap.mapping')
const ROLAP_FILE = join('model', 'model', 'rolap.mapping.ecore')

function ecoreFiles(dir) {
  if (!existsSync(dir)) return []
  const out = []
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...ecoreFiles(path))
    else if (name.endsWith('.ecore')) out.push(path)
  }
  return out
}

/** The attribute of the root EPackage element */
function rootAttribute(text, name) {
  const root = text.match(/<ecore:EPackage\b[^>]*>/)?.[0] ?? ''
  return root.match(new RegExp(`\\b${name}="([^"]+)"`))?.[1]
}

const modelDir = join(source, 'model')
if (!existsSync(modelDir)) {
  console.error(`[cwm-models] No model folder in ${source} - pass --source or set CWM_MODELS_SOURCE`)
  process.exit(2)
}
if (!existsSync(join(rolapSource, ROLAP_FILE))) {
  console.error(`[cwm-models] No ${ROLAP_FILE} in ${rolapSource} - pass --rolap-source or set ROLAP_MAPPING_SOURCE`)
  process.exit(2)
}

/** The nsURIs of the subpackages (eSubpackages), at any depth */
function subpackageNsURIs(text) {
  return [...text.matchAll(/<eSubpackages\b[^>]*?\bnsURI="([^"]+)"/g)].map((m) => m[1])
}

function modelOf(text, file) {
  const nsURI = rootAttribute(text, 'nsURI')
  if (!nsURI) return null
  const subNsURIs = subpackageNsURIs(text)
  return { name: rootAttribute(text, 'name') ?? file.split('/').at(-1), nsURI, ...(subNsURIs.length ? { subNsURIs } : {}), file, text }
}

// Collect: target file (relative to public/cwm-models) -> content
const models = []
for (const group of GROUPS) {
  for (const path of ecoreFiles(join(modelDir, group))) {
    // model/cwm/objectmodel.core/model/core.ecore -> cwm/objectmodel.core/core.ecore
    const parts = relative(modelDir, path).split(sep).filter((p) => p !== 'model')
    const model = modelOf(readFileSync(path, 'utf8'), parts.join('/'))
    if (model) models.push(model)
  }
}
{
  const model = modelOf(readFileSync(join(rolapSource, ROLAP_FILE), 'utf8'), 'daanse/rolap.mapping/rolap.mapping.ecore')
  if (model) models.push(model)
}

// What each one needs: the other metamodels it refers to by nsURI - their own or a subpackage's
const byNs = new Map(models.map((m) => [m.nsURI, m]))
for (const m of models) {
  m.dependsOn = models
    .filter((o) => o !== m && [o.nsURI, ...(o.subNsURIs ?? [])].some((ns) => m.text.includes(`${ns}#`)))
    .map((o) => o.nsURI)
    .sort()
}

// Every metamodel after those it needs; cycles keep the alphabetical order
const ordered = []
const state = new Map()
function visit(m) {
  if (state.get(m.nsURI)) return
  state.set(m.nsURI, 'visiting')
  for (const ns of m.dependsOn) visit(byNs.get(ns))
  ordered.push(m)
}
for (const m of [...models].sort((a, b) => a.file.localeCompare(b.file))) visit(m)

function commitOf(dir) {
  try {
    return execSync('git rev-parse HEAD', { cwd: dir, encoding: 'utf8' }).trim()
  } catch {
    return null // not a git checkout
  }
}

const index = {
  sources: [
    { repository: 'https://github.com/eclipse-daanse/org.eclipse.daanse.cwm', commit: commitOf(source) },
    { repository: 'https://github.com/eclipse-daanse/org.eclipse.daanse.rolap.mapping', commit: commitOf(rolapSource) },
  ],
  models: ordered.map(({ name, nsURI, subNsURIs, file, dependsOn }) => ({ name, nsURI, ...(subNsURIs ? { subNsURIs } : {}), file, dependsOn })),
}
const commit = index.sources[0].commit
const wanted = new Map(ordered.map((m) => [m.file, m.text]))
wanted.set('index.json', `${JSON.stringify(index, null, 2)}\n`)

if (check) {
  const differs = []
  for (const [file, text] of wanted) {
    const path = join(TARGET, file)
    if (file === 'index.json') {
      // The commits may differ while the files are the same
      const current = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
      if (JSON.stringify(current?.models) !== JSON.stringify(index.models)) differs.push(file)
    } else if (!existsSync(path) || readFileSync(path, 'utf8') !== text) differs.push(file)
  }
  const kept = new Set(wanted.keys())
  for (const path of ecoreFiles(TARGET)) {
    const file = relative(TARGET, path).split(sep).join('/')
    if (!kept.has(file)) differs.push(`${file} (no longer in the source)`)
  }
  if (differs.length > 0) {
    console.error(`[cwm-models] public/cwm-models differs from ${source}:`)
    for (const file of differs) console.error(`  ${file}`)
    console.error('[cwm-models] Run: npm run cwm-models:sync')
    process.exit(1)
  }
  console.log(`[cwm-models] ${ordered.length} metamodels up to date`)
} else {
  rmSync(TARGET, { recursive: true, force: true })
  for (const [file, text] of wanted) {
    const path = join(TARGET, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }
  console.log(`[cwm-models] ${ordered.length} metamodels copied from ${source}${commit ? ` (${commit.slice(0, 7)})` : ''}`)
}
