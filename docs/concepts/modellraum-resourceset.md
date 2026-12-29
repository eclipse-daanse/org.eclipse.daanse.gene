# Konzept: Geladene Dateien und ResourceSet sichtbar machen

Stand: `gene-features_cwm`, Branch `feat/cwm-mapping-fokus`. Pfade sind relativ zu `packages/`.

## 1. Fragestellung

- Die aktiven Dateien, zum Beispiel offene XMIs, und die Ressourcen im ResourceSet weichen voneinander ab.
- Der Nutzer erkennt diesen Unterschied nicht.
- Referenzen zwischen XMIs lösen nur auf, wenn beide Dateien im selben ResourceSet liegen.

**Ziel:** Der Unterschied wird sichtbar. Gene baut dafür auf dem auf, was schon da ist. Das Laden, das Speichern und die Tab-Struktur bleiben, wie sie sind.

## 2. Was es schon gibt

| Baustein | Ort | Leistet |
|---|---|---|
| Ein gemeinsames ResourceSet | `ui-instance-tree/src/composables/useInstanceTree.ts`, `getSharedResourceSet()` | Alle Instanzen und Metamodelle liegen in einem Set. Querverweise lösen dort auf. |
| Eine Ressourcen-Liste je Tab | `ui-instance-tree/src/composables/tabDokumente.ts` | Jeder Tab weiß, welche Ressourcen er zeigt. |
| Zähler je Ressource | `tabDokumente.ts`, `hold` und `release` | Wie viele Tabs eine Ressource halten. Problems nutzt das für die Live-Prüfung. |
| Schutz beim Entfernen | `setResourceHeldElsewhere` | Gene entfernt eine Ressource nicht aus dem Set, solange ein anderer Tab sie hält. |
| Auto-Loader | `useInstanceTree.ts`, `loadResourceStandalone` | Lädt beim Öffnen die referenzierten XMIs in denselben Tab nach. |
| Geteiltes Modell der CWM-Ansichten | `tabDokumente.ts`, `geteiltesModellUebernehmen` | Mehrere CWM-Ansichten derselben Datei arbeiten auf einer Ressource. |
| Prüfung unaufgelöster Proxies | `ui-problems-panel/src/composables/useProblemsService.ts`, `checkUnresolvedProxies` | Meldet nicht aufgelöste Referenzen als Problem. |
| Einträge in der Statusleiste | `ui-layout`, `registerStatusBarItem` | Plugins legen eigene Einträge in die Statusleiste. |

Damit ist fast alles vorhanden, was zu wissen wäre. Es fehlt nur die Stelle, die es dem Nutzer zeigt.

## 3. Woher die Abweichung heute kommt

| # | Fall | Ursache im Code |
|---|---|---|
| 1 | Nach dem Schließen eines Tabs bleiben seine Ressourcen im Set. | `instanzTabGeschlossen` löst nur die Problems-Verfolgung (`unfollow`). Die Ressourcen werden nicht aus dem Set genommen. |
| 2 | Eine mitgeladene Datei steht gleichrangig neben der geöffneten. | `loadResourceStandalone` merkt sich nicht, welche Ressource die geöffnete Datei ist und welche nur über eine Referenz kam. |
| 3 | Dieselbe Datei liegt zweimal im Set, wenn sie in einer Instanz-Ansicht und in einer CWM-Ansicht offen ist. | `addResource` prüft doppelte URIs nur in der eigenen Tab-Liste. `geteiltesModellUebernehmen` gilt nur zwischen CWM-Ansichten. |
| 4 | Ein Verweis auf eine fehlende XMI erscheint nicht in Problems. | `isUnresolvedExternalProxy` überspringt jede URI mit `.xmi#/` und hält sie für einen internen Verweis. |

## 4. Darstellung

### 4.1 Explorer: Zustand an jeder Datei

Der Explorer zeigt an jeder Modelldatei (`.xmi`, `.ecore` und die anderen Endungen, die Gene als Modell lädt), wie sie zum ResourceSet steht. Eine eigene Liste gibt es nicht.

| Symbol | Bedeutung | Tooltip |
|---|---|---|
| grüner Punkt | im ResourceSet, in einem Tab offen | „Offen in: CWM-Editor, Instanz“ |
| Link-Symbol | im ResourceSet, nur mitgeladen | „Mitgeladen, weil `sales.xmi` darauf verweist“ |
| oranger Punkt | im ResourceSet, aber kein Tab hält sie mehr | „Liegt noch im ResourceSet, ohne Tab“ |
| Datei grau dargestellt, ohne Symbol | nicht im ResourceSet | „Nicht geladen“ |
| Warnsymbol zusätzlich | die Datei verweist auf etwas, das nicht gefunden wurde | „2 Verweise nicht aufgelöst, siehe Problems“ |

- Eine Datei, auf die verwiesen wird, die es aber nicht gibt, kann der Explorer nicht zeigen. Sie erscheint in Problems (4.3). Das Warnsymbol steht an der Datei, die auf sie verweist.
- Das Kontextmenü (⋮) einer Datei mit orangem Punkt bekommt „Aus ResourceSet entfernen“. Das nutzt die vorhandene Entfernen-Logik (`rsRemove`).
- **Umsetzung:**
  - Der Explorer bekommt eine Schnittstelle für Markierungen an Dateien. `ui-instance-tree` stellt sie über TSM bereit, damit der Explorer nicht vom Instanzbaum abhängt. Heute kennt der Explorer nur das Kennzeichen „WS“ an Workspaces.
  - Die Daten liefert eine neue Lesefunktion in `tabDokumente.ts`. Sie geht das gemeinsame Set und die Tab-Listen durch.

### 4.1a Statusleiste: Zusammenfassung

- Ein Eintrag über `registerStatusBarItem` zeigt die Summe, zum Beispiel `ResourceSet: 2 offen · 3 mitgeladen · 1 ohne Tab`. Die mitgelieferten CWM-Modelle zählt der Eintrag nicht mit, siehe 4.4.
- Gibt es nicht aufgelöste Verweise, kommt `· 1 nicht gefunden` in Gelb dazu. Ein Klick öffnet Problems.

### 4.2 Instanzbaum: Herkunft an der Ressource

- Die Ressourcen eines Tabs bleiben Knoten im Baum, wie heute.
- Eine mitgeladene Ressource bekommt ein Kettenglied-Symbol und einen blassen Namen.
- Der Tooltip nennt die Herkunft, zum Beispiel: „Mitgeladen, weil `sales.xmi` darauf verweist“.
- Dafür merkt sich `loadResourceStandalone` je mitgeladener URI die verweisende Datei, als Map im Tab-Dokument.

### 4.3 Problems: fehlende Dateien melden

- Ein `.xmi#/…`-Verweis gilt nur noch als intern, wenn er auf die eigene Ressource zeigt oder auf eine Ressource, die im Set liegt.
- Alle anderen Verweise werden gemeldet, mit dem Text „Datei nicht gefunden: …“ und der verweisenden Datei.
- Die Änderung bleibt in `isUnresolvedExternalProxy`. Die übrige Prüfung bleibt, wie sie ist.

### 4.4 Mitgelieferte CWM-Modelle in den Einstellungen

- Die CWM-Modelle, die die UI im CWM-Modus mitliefert (D4 bis D6), liegen im internen ResourceSet. Das ist so beschlossen.
- Im Explorer erscheinen sie nicht, weil sie nicht im Workspace liegen.
- In den Einstellungen gibt es dafür eine eigene Ansicht. Sie ist nur zum Lesen da: eine Tabelle mit Name, nsURI und Version je Modell.
- Grund: Die Modelle werden nach D6 aktuell gehalten. Die Ansicht zeigt, mit welchem Stand man arbeitet, zum Beispiel wenn eine Referenz nicht auflöst. Entschieden (O3).

## 5. Kleine Korrekturen, die die Abweichung verringern

Alle Korrekturen nutzen vorhandene Funktionen. Keine verändert, wie geladen oder gespeichert wird.

| Korrektur | Umsetzung | Behebt |
|---|---|---|
| **K1 Tab schließen räumt auf.** | `instanzTabGeschlossen` ruft vor dem Löschen `instance.clearResources()` auf. Dank `resourceHeldElsewhere` bleibt eine Ressource, die ein anderer Tab hält. | Fall 1 |
| **K2 Gleiche Datei, gleiche Ressource.** | Der Abgleich aus `geteiltesModellUebernehmen` gilt für alle Tabs derselben Datei, nicht nur für CWM-Ansichten. Liegt die URI schon im Set, übernimmt der neue Tab diese Ressource, statt sie neu zu parsen. | Fall 3 |
| **K3 Herkunft merken.** | siehe 4.2 | Fall 2 |
| **K4 Verweis auf eine fehlende XMI melden.** | siehe 4.3 | Fall 4 |
| **K5 Rückfrage beim Schließen.** | Hat der Tab ungespeicherte Änderungen und verweist eine andere offene Datei noch auf eine seiner Ressourcen, fragt Gene: „Speichern“, „Verwerfen“ oder „Abbrechen“. Heute gehen die Änderungen still verloren. Entschieden (O1). | Fall 1 |

## 6. Bewusst nicht Teil dieses Konzepts

- Ein neuer Dienst oder ein neues Modell über dem ResourceSet
- Schreibschutz für mitgeladene Dateien und Regeln für den Speicherort
- Entladen nach Referenzzählung und automatisches Leeren beim Wechsel des Workspaces
- Eine eigene Liste oder Ansicht in der Seitenleiste. Der Explorer zeigt den Zustand (4.1).
- Die getrennten Sets von Metamodeler, c-OCL, Wizards und Atlas

Diese Punkte kann man später einzeln entscheiden, wenn die Anzeige zeigt, dass sie nötig sind.

## 7. Schritte

1. **K1, K5 und K4:** Tab schließen räumt auf und fragt bei ungespeicherten Änderungen nach. Verweise auf fehlende XMIs werden gemeldet. Tests: Ein geschlossener Tab hinterlässt nichts im Set. Beim Schließen mit Änderungen kommt die Rückfrage. Ein Verweis auf eine fehlende XMI wird gemeldet.
2. **K3 und 4.2:** Herkunft merken und im Baum zeigen.
3. **4.1 und 4.1a:** Markierungen im Explorer, Zusammenfassung in der Statusleiste.
4. **4.4:** Ansicht der mitgelieferten CWM-Modelle in den Einstellungen, sobald die Modelle mitgeliefert werden (D4 bis D6).
5. **K2:** dieselbe Datei in der Instanz- und der CWM-Ansicht. Test: Beide Tabs zeigen dieselbe Ressource, und eine Änderung in einem Tab erscheint im anderen.

## 8. Offene Fragen

- **O1** Entschieden: Ja, Gene fragt nach (K5).
- **O2** Entfällt: Es gibt keine eigene Liste, der Explorer zeigt den Zustand (4.1).
- **O3** Entschieden: Die mitgelieferten CWM-Modelle landen im internen ResourceSet. Die Einstellungen zeigen sie in einer Tabelle nur zum Lesen (4.4).
- **O4** Entschieden: Eine nicht geladene Datei wird grau dargestellt, ohne roten Punkt.
