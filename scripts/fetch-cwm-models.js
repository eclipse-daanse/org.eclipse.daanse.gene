#!/usr/bin/env node
/**
 * Downloads the CWM metamodels and bundles them with the UI - no local
 * checkout needed.
 *
 * Clones org.eclipse.daanse.cwm and org.eclipse.daanse.rolap.mapping (shallow)
 * into a temporary folder, copies their Ecore files to public/cwm-models with
 * scripts/sync-cwm-models.js and removes the clones again.
 *
 *   node scripts/fetch-cwm-models.js [--cwm-ref <branch|tag>] [--rolap-ref <branch|tag>] [--check]
 *
 * Without a ref the default branch is taken; --check only compares.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const REPOS = {
  cwm: 'https://github.com/eclipse-daanse/org.eclipse.daanse.cwm.git',
  rolap: 'https://github.com/eclipse-daanse/org.eclipse.daanse.rolap.mapping.git',
}

const args = process.argv.slice(2)
const option = (flag) => {
  const at = args.indexOf(flag)
  return at >= 0 ? args[at + 1] : undefined
}

function clone(url, ref, into) {
  const branch = ref ? ['--branch', ref] : []
  console.log(`[cwm-models] Downloading ${url}${ref ? ` (${ref})` : ''}`)
  execFileSync('git', ['clone', '--quiet', '--depth', '1', ...branch, url, into], { stdio: 'inherit' })
}

const work = mkdtempSync(join(tmpdir(), 'cwm-models-'))
let status = 0
try {
  const cwm = join(work, 'cwm')
  const rolap = join(work, 'rolap')
  clone(REPOS.cwm, option('--cwm-ref'), cwm)
  clone(REPOS.rolap, option('--rolap-ref'), rolap)
  execFileSync(
    process.execPath,
    [join(ROOT, 'scripts', 'sync-cwm-models.js'), '--source', cwm, '--rolap-source', rolap, ...(args.includes('--check') ? ['--check'] : [])],
    { stdio: 'inherit' },
  )
} catch (e) {
  status = typeof e?.status === 'number' ? e.status : 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
process.exit(status)
