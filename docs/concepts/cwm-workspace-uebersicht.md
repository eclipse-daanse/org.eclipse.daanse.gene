# Konzept: Der Workspace als Übersicht über alle Ressourcen

Stand: `gene-features_cwm`, Branch `feat/cwm-mapping-fokus`. Pfade sind relativ zu `packages/`.

Verwandte Konzepte:
- `modellraum-resourceset.md`: ResourceSet sichtbar machen.
- `multi-resource-management.md`: mehrere Ressourcen in einem Editor.
- `cwm-landkarte-feedback-stefan.md`: Rückmeldung zur Landkarte.

## 1. Fragestellung

Die Anforderung stammt von Stefan, Stand 3.12.2026.

- **Übersicht im Workspace.** Die Übersicht, bisher „Landkarte“, wandert in den Workspace.
  - Dort lege ich fest, welche Ressourcen zum Workspace gehören.
  - Dort sehe ich die groben Oberkategorien über alle Ressourcen: Tabellen, Kataloge, Taxonomie, Handbücher, Verantwortliche und so weiter.
- **Kein Modellname.** Die Übersicht trägt nur den Namen des Workspaces.
  - Das oberste Element eines XMI ist nicht zwingend ein `Model`.
  - Mehrere Elemente können nebeneinander in einem XMI liegen.
- **Sprung in ein Thema.** Will ich in ein Thema springen, wähle ich die Ressource, die ich mir anschauen will.
  - Beispiel: Es gibt drei Ressourcen, zwei davon enthalten Responsible Parties.
  - Trotzdem stehen alle drei zur Auswahl, damit ich in der dritten eine anlegen kann.
  - Angelegt wird dort in der passenden Tiefe des Namespace-Objekts.
- **Referenzieren über alle Ressourcen.** Beim Referenzieren erscheinen die Kandidaten aus allen Ressourcen. Ich kann sie nach Ressourcen filtern.
- **Bearbeiten und Speichern.** Bearbeitet und gespeichert wird genau das jeweilige XMI.
  - Das ResourceSet garantiert, dass sich die Ressourcen immer gegenseitig auflösen.
- **Sicht auf ein XMI.** Dieselbe Sicht gibt es für ein einzelnes XMI, eingeschränkt auf diese Datei.

## 2. Entscheidungen

Mit dem Nutzer am 4.12.2026 abgestimmt:

| # | Frage | Entscheidung |
|---|---|---|
| E1 | Bearbeitet man in der Übersicht? | Nein, sie dient dem Anschauen und Navigieren. Bearbeitet wird in den Editoren. |
| E2 | Wann werden die XMIs geladen? | Mit dem Workspace. Workspace und Übersicht sind eins. |
| E3 | Arbeiten die Editoren mit einer Datei oder mit allen? | Mit allen Ressourcen des Workspaces. Wie nach Namespace, Parent und Owner lässt sich auch nach Ressourcen filtern. |
| E4 | Was schreibt das Speichern? | Alle XMIs des Workspaces |
| E5 | Wofür gilt der Ressourcenfilter? | Für jeden Editor einzeln |
| E6 | Was bilden die Tabs ab? | Die einzelnen Aspekte, nicht mehr die Dateien |
| E7 | Woher kommt der Hänger beim Neuladen? | Wahrscheinlich aus dem Speicherverbrauch |
| E8 | Wohin wird angelegt? | Dorthin, wo der Filterkontext des Editors steht (Stefan) |
| E9 | Wo stehen die Themen des Projekts? | In der `.cws`, in einer eigenen Unterklasse `CwmWorkspaceConfig` von `EditorConfig` |
| E10 | Bleibt die Landkarte eines einzelnen XMI? | Nein, es gibt nur noch die eine Übersicht im Workspace |
| E11 | Fragt das Öffnen einer fremden Datei nach? | Ja. Ist ein Workspace offen und gehört die Datei noch nicht dazu, fragt ein Dialog, ob sie aufgenommen wird. Das gilt für jede Datei, nicht nur für CWM. |
| E12 | Bietet die Ressourcenauswahl eine neue Ressource an? | Ja, „Neue Ressource …“ legt eine Datei aus einer Vorlage an, nimmt sie auf und geht in ihr weiter |

## 3. Was es schon gibt

| Baustein | Ort | Leistet |
|---|---|---|
| Gemeinsames ResourceSet | `ui-instance-tree/src/composables/useInstanceTree.ts`, `getSharedResourceSet()` | Alle Instanzen und Metamodelle liegen in einem Set. Querverweise lösen dort auf. |
| Instanzen aus der Workspace-Datei | `gene-app/src/App.vue`, Laden von `instanceSources` | Gene lädt die im Workspace eingetragenen XMIs. |
| Dokument je Tab | `ui-instance-tree/src/composables/tabDokumente.ts`, `instanzTabDokument(tabId)` | Jeder Tab hält seine Ressourcen. |
| Geteiltes Modell der CWM-Sichten | `tabDokumente.ts`, `geteiltesModellUebernehmen` | Die CWM-Sichten einer Datei teilen sich eine Ressource. |
| Landkarte einer Datei | `cwm-editor/src/map/CwmMapTab.vue`, `map/stations.ts` (`assess(resource)`) | Themen, Stand und Lücken einer Ressource. Kein Modellname mehr, die Wurzeln stehen als Chips (d74d575). |
| Workspace-Ansicht | `gene-app`, `WorkspaceEditor`; Beiträge über `WORKSPACE_SECTIONS` (`gene-contracts/src/contributions.ts`) | Ressourcen des Workspaces als Listen-Sections |
| Metamodelle des Projekts | `gene-contracts/src/projectMetamodels.ts`, `PROJECT_METAMODELS` | Die CWM-Metamodelle werden beim Öffnen geladen. Sie bestimmen, welche Klassen zur Auswahl stehen. |
| Zustand der Dateien | `ui-instance-tree/src/composables/resourceSetState.ts`, Statusleiste | Für jede Datei: offen, mitgeladen oder ohne Tab; dazu nicht gefundene Referenzen |
| Referenzsuche | `App.vue`, `handleReferenceSearch(feature, resource, callback, candidates)` | Wählt Kandidaten für eine Referenz aus. |

## 4. Zielbild

### 4.1 Ein Modell je Workspace

Heute öffnet jeder CWM-Tab eine Datei, zum Beispiel `cwm-taxonomy:a1.xmi`, und hält dazu ein eigenes Dokument. Wechselt man den Editor, übergibt die Landkarte das Modell als Text (`saveToString()`). Nur die Sichten derselben Datei teilen sich das Modell.

Künftig gibt es ein **Workspace-Dokument**:
- Es enthält alle XMIs aus `instanceSources`, geladen in das gemeinsame ResourceSet.
- Jeder CWM-Editor ist eine Sicht auf dieses Dokument und auf dieselben Objekte.
- Die Übergabe als Text und doppelte Objekte zwischen Editoren entfallen.
- Eine Änderung in einem Editor ist sofort in allen anderen und in der Übersicht zu sehen.

Das Workspace-Dokument entsteht beim Öffnen des Workspaces. Das geschieht nach dem Laden der Metamodelle (`projectMetamodels.ensureLoaded()`), sodass alle Querverweise zwischen den XMIs auflösen. Beim Verlassen des Workspaces wird es freigegeben (`leaveWorkspace`).

### 4.2 Die Übersicht im Workspace

Die Workspace-Ansicht hat zwei Teile:
- **Ressourcen:** Welche XMIs gehören zum Workspace? Das ist die heutige Section, mit Hinzufügen und Entfernen.
- **Übersicht:** Die heutige Landkarte, ausgewertet über alle Ressourcen. Die Überschrift ist der Workspace-Name.

Dafür braucht es einen neuen Beitragspunkt in `gene-contracts`. Die heutigen `WORKSPACE_SECTIONS` liefern nur Listeneinträge. Neu wäre eine Komponente, die ein Plugin in die Workspace-Ansicht einhängt, etwa `WORKSPACE_PANELS`. Die Übersicht kommt aus `cwm-editor` und erscheint nur in CWM-Workspaces.

`assess(resource)` wird zu `assess(resources)`. Dabei wird der Index (`buildIndex`) über alle Ressourcen gebildet. Zähler, Bedingungen und Lücken gelten über alle Ressourcen. Jede Lücke weiß, in welcher Ressource ihr Objekt liegt.

Nach E1 bearbeitet man in der Übersicht nichts. Sie zeigt den Stand und führt in die Editoren.

### 4.3 Sprung in ein Thema

Ein Klick auf ein Thema, etwa „Verantwortliche“, öffnet eine **Ressourcenauswahl**:

```
Verantwortliche — in welcher Ressource?
  ○ Alle Ressourcen              5
  ○ a1.xmi                       3
  ○ b2.xmi                       2
  ○ c3.xmi                       0
```

- Alle XMIs des Workspaces stehen zur Wahl, auch die mit 0 Elementen. In ihnen soll man anlegen können.
- „Alle Ressourcen“ öffnet den Editor ohne Filter.
- Eine einzelne Ressource öffnet den Editor mit dem Ressourcenfilter (4.4) auf dieser Datei. Der Editor zeigt dann das Hauptobjekt des Themas in dieser Ressource oder ihre erste Wurzel.

Eine Lücke führt ohne Auswahl direkt zu ihrem Objekt, denn ihre Ressource steht fest.

### 4.4 Ressourcenfilter in jedem Editor

Jeder CWM-Editor bekommt einen Ressourcenfilter. Er steht neben dem vorhandenen Filter nach Namespace, Parent und Owner.

- Der Filter gilt für jeden Editor einzeln (E5). Ein Sprung aus der Übersicht belegt ihn vor.
- Standard ist „alle Ressourcen“.
- Man kann eine oder mehrere Ressourcen wählen.
- Der Filter wirkt auf das, was der Editor zeigt, und auf die Kandidaten beim Referenzieren (4.6).
- Die Sicht auf ein einzelnes XMI (4.7) ist der Filter auf diese eine Datei.

### 4.5 Anlegen: in welche Ressource?

| Fall | Ziel |
|---|---|
| Anlegen unter einem vorhandenen Element | Die Ressource des Parents. Es gibt keine Rückfrage. |
| Anlegen mit gesetztem Filterkontext (Namespace, Parent oder Owner) | Das Element aus dem Filterkontext und seine Ressource |
| Anlegen auf oberster Ebene, Filter auf genau einer Ressource | Diese Ressource |
| Anlegen auf oberster Ebene, Filter auf mehreren oder allen | Gene fragt nach der Ressource. Die Auswahl zeigt alle XMIs des Workspaces wie in 4.3. |

**„Passende Tiefe des Namespace-Objekts“.** Die Tiefe ergibt sich aus dem Filterkontext des Editors (E8). Gene braucht dafür keine eigene Tabelle je Aspekt.
- Steht der Filter auf einem Namespace, einem Parent oder einem Owner, wird das neue Element dort angelegt.
- Die Ressource folgt aus diesem Element. Ein zusätzlicher Ressourcenfilter ist dann nicht nötig.
- Ohne Filterkontext gilt die Tabelle oben: eine gefilterte Ressource, sonst die Rückfrage nach der Ressource. Dort wird angelegt wie heute (Dialog „Element hinzufügen“).
- Beim Sprung aus der Übersicht (4.3) in eine einzelne Ressource kann der Filterkontext zusätzlich auf das Hauptobjekt des Aspekts in dieser Ressource vorbelegt werden.

### 4.6 Referenzieren über alle Ressourcen

Die Referenzsuche bietet Kandidaten aus allen Ressourcen des Workspace-Dokuments an:
- Zu jedem Kandidaten steht seine Ressource.
- Der Ressourcenfilter des Editors ist vorbelegt, lässt sich im Dialog aber ändern.

Eine Referenz in eine andere Datei wird beim Speichern als `href` auf diese Datei geschrieben (4.8).

### 4.7 Sicht auf ein XMI

Die Landkarte eines einzelnen XMI bleibt erhalten. Es ist dieselbe Übersicht mit dem Ressourcenfilter auf dieser Datei.
- Sie öffnet sich, wenn man im Explorer ein XMI mit der Landkarte öffnet.
- Sie öffnet sich auch über die Ressourcenauswahl, wenn man dort eine einzelne Datei wählt.

### 4.8 Bearbeiten und Speichern

- Speichern schreibt alle XMIs des Workspaces, jedes in seine Datei (E4).
- Die Änderungszustände der Ressourcen (`isModified`) zeigen weiterhin an, wo sich etwas geändert hat. Sie entscheiden aber nicht darüber, was geschrieben wird.
- Querverweise zwischen den Dateien werden als relative `href` auf die Zieldatei mit Fragment geschrieben.
- Der bekannte Fehler „nsURI-hrefs statt `#//`-Fragmente“ betrifft nur `.ecore`-Dateien im Metamodeler (Querverweise innerhalb eines Metamodells), nicht Querverweise zwischen Instanz-XMIs. Er ist keine Voraussetzung.

### 4.9 Tabs

Ein Tab bildet einen Aspekt ab, nicht mehr eine Datei (E6):
- aus `cwm-taxonomy:a1.xmi` wird `cwm-taxonomy`;
- der Ressourcenfilter gehört zum Tab;
- es gibt höchstens einen Tab je Thema, ein weiterer Sprung setzt dort den Filter.

### 4.10 Themen des Projekts

Welche Themen zum Projekt gehören, stand als Tagged Value `gene.map.stations` am ersten Root eines XMI (`stations.ts`, `TAG_STATIONS`). Ohne festes oberstes Element und mit mehreren Ressourcen passt das nicht mehr. Die Auswahl steht jetzt in der Workspace-Datei: `CwmWorkspaceConfig.aspects` (E9). Ist dort nichts gewählt, gilt die Auswahl aus den Dateien, sonst die Standard-Themen.

## 5. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Alle XMIs zu laden kostet bei großen Workspaces Zeit und Speicher. Der Hänger beim Neuladen in Chrome und Brave ist wahrscheinlich ein Speicherproblem (E7), und Schritt 1 verschärft es. | Vor Schritt 1 den Speicher messen (Heap-Snapshot vor und nach mehrfachem Neuladen). Verdächtig sind große Objekte in `console.log`, nicht freigegebene Dokumente und doppelte Modelle je Tab. Das Workspace-Dokument selbst spart Speicher, weil jedes XMI nur noch einmal geladen ist. Ladefortschritt in der Workspace-Ansicht anzeigen. |
| Der Umbau von „Dokument je Tab“ auf „ein Workspace-Dokument“ betrifft alle CWM-Editoren und die Problems-Live-Prüfung. | In Schritten umbauen: zuerst das Dokument, dann die Editoren einzeln umstellen. |
| `assess` über alle Ressourcen wird bei vielen Objekten langsam. | Den Index nur bei Änderung neu bilden (`version`) und je Ressource zwischenspeichern. |
| Querverweise zwischen XMIs beim Speichern sind noch nicht im Browser geprüft. | Beim ersten Test zwei XMIs mit Querverweis speichern und die `href` in den Dateien ansehen. |
| Nicht-CWM-Editoren, etwa der generische Instanzbaum, arbeiten weiter je Datei. | Sie sind nicht Teil dieses Konzepts. Sie lesen aber dasselbe ResourceSet. |

## 6. Schritte

0. **Speicher.** Den Hänger beim Neuladen als Speicherproblem untersuchen (Heap-Snapshots) und die Ursachen beheben.
1. **Workspace-Dokument.** Beim Öffnen werden alle XMIs aus `instanceSources` in ein Dokument geladen; beim Verlassen wird es freigegeben. Die Statusleiste zeigt sie als offen.
2. **Übersicht im Workspace.**
   - Beitragspunkt für Workspace-Panels einführen.
   - `assess(resources)` über alle Ressourcen.
   - Überschrift ist der Workspace-Name.
   - Ressourcenauswahl beim Sprung in ein Thema (4.3).
   - Themen des Projekts in die `.cws` verschieben (4.10).
3. **Editoren auf das Workspace-Dokument umstellen.**
   - Ein Tab je Aspekt statt je Datei.
   - Ressourcenfilter einbauen (4.4).
   - Anlegen mit Zielressource (4.5).
   - Die Landkarte eines XMI als gefilterte Übersicht (4.7).
4. **Referenzen über alle Ressourcen** mit Ressourcenfilter (4.6).
5. **Speichern aller XMIs** und Fix der hrefs (4.8).

Jeder Schritt ist für sich nutzbar und wird einzeln committet.

## 7. Bewusst nicht Teil dieses Konzepts

- Bearbeiten in der Übersicht (E1).
- EMF-Workspaces und der generische Instanzbaum.
- Zusammenführen oder Verschieben von Elementen zwischen Ressourcen.

## 8. Offene Fragen

1. ~~**Neue Ressource beim Sprung**~~ – entschieden, siehe E12.
2. **Filterkontext und Ressourcenfilter:** Schränkt ein Ressourcenfilter die Auswahl im Filterkontext ein, also die Namespaces, Parents oder Owner, die zur Wahl stehen? Der Vorschlag ist ja. Noch offen; bis dahin bleibt alles wählbar.

## 9. Stand der Umsetzung (4.12.2026)

| Schritt | Stand |
|---|---|
| 0 Speicher | Gemessen, headless mit dem Testworkspace: etwa 88 MB JS-Heap mit offenem CWM-Workspace; nach jedem Neuladen ist der Speicher wieder vollständig frei. Kein Leck in der Seite. Vermutet wird die DevTools-/Source-Map-Last bei 1830 Modulen unter Vite-Dev. |
| 1 Workspace-Dokument | Umgesetzt. Alle XMIs aus `instanceSources` werden in `workspaceDokument()` geladen (`ui-instance-tree`, `tabDokumente.ts`), unter ihrem Pfad in der Quelle. Jede Sicht einer Datei teilt deren Ressource (`geteiltesModellUebernehmen`, `heldResource`). |
| 2 Übersicht im Workspace | Umgesetzt. `WORKSPACE_PANELS` (gene-contracts). `CwmMapTab` ist nur noch die Übersicht über alle Ressourcen im Workspace-Tab (E10); die Editorart `cwm-map` ist entfernt. `assess` nimmt mehrere Ressourcen und die Themen des Projekts. Die Ressourcenauswahl (`map/ResourceChoice.vue`) bietet alle Ressourcen, „Alle Ressourcen“ und „Neue Ressource …“ (E12, Dienst `WORKSPACE_NEW_RESOURCE`). Die Themen des Projekts stehen in der `.cws` (`CwmWorkspaceConfig.aspects`, E9); das Zahnrad der Übersicht schreibt sie dorthin. Eine ältere `.cws` wird beim Laden umgewandelt. |
| 2a Ressourcenliste | Die Ressourcen des Workspaces tragen Tags der vorkommenden Aspekte (`WORKSPACE_FILE_TAGS`). Ein Klick auf einen Tag öffnet den Aspekt, ein Klick auf die Ressource die Gesamtansicht, jeweils mit Filter auf die Datei. |
| 3 Editoren | Umgesetzt. Ein Tab je Editor über den ganzen Workspace (`<editor>:<Workspace-Datei>`, `isWorkspaceView`); Ressourcenfilter je Tab (`composables/resourceFilter.ts`, `useWorkspaceResources`); ausgefilterte Ressourcen stehen im Baum grau. Aspekt-Editoren, CWM-Dokumentation (Gesamtansicht) und CWM-Modell zeigen ohne Filter alle Ressourcen, je Datei ein Abschnitt. Die Modellierung zeichnet eine Ressource auf einmal; ein Klick im Baum auf eine andere Datei zieht den Filter mit. Angelegt wird in den Filterobjekten der gezeigten Dateien, ohne passenden Ort auf oberster Ebene (`createAtRoot`). Eine Datei des Workspaces, aus dem Explorer geöffnet, öffnet den Workspace-Tab mit Filter auf die Datei. Gehört sie noch nicht dazu, fragt ein Dialog, ob sie aufgenommen wird (E11). |
| 4 Referenzen | Die Kandidaten kamen schon aus dem ganzen ResourceSet (`allObjects`). Neu ist der Dateifilter im Auswahldialog (`RowReferenceFields`), vorbelegt mit dem Filter des Tabs. |
| 5 Speichern | Umgesetzt. In einem CWM-Workspace schreibt die Speichern-Anforderung alle Ressourcen des Workspace-Dokuments in ihre Dateien, ohne Dialog (`gene.instances.saveAll`), und die `.cws`, wenn sie geändert ist. |

**Tests:** `ui-instance-tree/src/__tests__/workspaceDokument.spec.ts` (Workspace-Dokument) und `src/__tests__/cwmWorkspaceConfig.spec.ts` (Klasse, Umwandlung, Aspekte). Beide sind noch nicht gelaufen.
