/**
 * The problems as CSV: one line per issue, the columns of the panel plus
 * the object's resource. Semicolon-separated with a BOM, so a German Excel
 * opens it as a table without an import dialog.
 */
import { toRaw } from 'tsm:vue'
import type { OclValidationIssue } from '../types'

const SEPARATOR = ';'
const BOM = '﻿'

export const CSV_COLUMNS = ['Schweregrad', 'Meldung', 'Constraint', 'Objekt', 'Klasse', 'Feature', 'Datei', 'Zeile', 'Spalte', 'Quelle', 'Zeit'] as const

/** A field as CSV writes it: quoted when it holds the separator, quotes or line breaks */
export function csvField(value: unknown): string {
  const text = value == null ? '' : String(value)
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** The resource an issue's object lives in - its path - or the issue's file */
function fileOf(issue: OclValidationIssue): string {
  if (issue.filePath) return issue.filePath
  const resource = (toRaw(issue.object) as any)?.eResource?.()
  return String(resource?.getURI?.()?.toString?.() ?? '')
}

export function issuesToCsv(issues: OclValidationIssue[]): string {
  const time = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'medium' })
  const lines = [CSV_COLUMNS.join(SEPARATOR)]
  for (const issue of issues) {
    lines.push([
      issue.severity,
      issue.message,
      issue.constraintName ?? '',
      issue.objectLabel,
      issue.eClassName,
      issue.featureName ?? '',
      fileOf(issue),
      issue.line ?? '',
      issue.column ?? '',
      issue.source ?? '',
      issue.timestamp ? time.format(issue.timestamp) : ''
    ].map(csvField).join(SEPARATOR))
  }
  return BOM + lines.join('\r\n') + '\r\n'
}

/** Hands the browser the CSV as a download */
export function downloadCsv(csv: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  // The revoke must wait for the click to have started the download
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** probleme-2026-10-30-1415.csv */
export function csvFileName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `probleme-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.csv`
}
