import { describe, it, expect } from 'vitest'
import { csvField, csvFileName, issuesToCsv, CSV_COLUMNS } from '../composables/exportCsv'
import type { OclValidationIssue } from '../types'

function issue(overrides: Partial<OclValidationIssue> = {}): OclValidationIssue {
  return {
    id: 'i1',
    severity: 'error',
    message: 'Fehlt',
    objectLabel: 'Kurs A',
    eClassName: 'Kurs',
    timestamp: new Date(2026, 9, 30, 14, 15, 0),
    ...overrides
  }
}

describe('CSV-Export der Probleme', () => {
  it('setzt Separator, Anführungszeichen und Zeilenumbrüche in Anführungszeichen', () => {
    expect(csvField('a;b')).toBe('"a;b"')
    expect(csvField('sag "hallo"')).toBe('"sag ""hallo"""')
    expect(csvField('zwei\nZeilen')).toBe('"zwei\nZeilen"')
    expect(csvField('schlicht')).toBe('schlicht')
    expect(csvField(undefined)).toBe('')
  })

  it('schreibt Kopfzeile, BOM und eine Zeile je Problem', () => {
    const csv = issuesToCsv([
      issue(),
      issue({ id: 'i2', severity: 'warning', message: 'Zu viele; Werte', constraintName: 'maxKurse', featureName: 'kurse', filePath: 'instances/a.xmi', line: 12, column: 3, source: 'ocl' })
    ])
    const lines = csv.split('\r\n')
    expect(lines[0]).toBe('﻿' + CSV_COLUMNS.join(';'))
    expect(lines[1]).toContain('error;Fehlt;;Kurs A;Kurs;;;;;;')
    expect(lines[2]).toContain('warning;"Zu viele; Werte";maxKurse;Kurs A;Kurs;kurse;instances/a.xmi;12;3;ocl;')
    expect(lines.length).toBe(4)
  })

  it('nimmt die Resource des Objekts als Datei, wenn das Problem keine nennt', () => {
    const object = { eResource: () => ({ getURI: () => ({ toString: () => 'instances/b.xmi' }) }) } as any
    const csv = issuesToCsv([issue({ object })])
    expect(csv).toContain(';instances/b.xmi;')
  })

  it('benennt die Datei nach dem Zeitpunkt', () => {
    expect(csvFileName(new Date(2026, 9, 30, 9, 5))).toBe('probleme-2026-10-30-0905.csv')
  })
})
