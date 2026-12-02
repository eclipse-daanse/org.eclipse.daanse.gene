# Anforderungen: Workspace-Auswahl und Explorer

## Ausgangslage

- Der Explorer zeigt alle Workspaces an.
- Jeder Workspace lässt sich öffnen, auch der Workspace, der bereits geöffnet ist.
- Das verwirrt den Nutzer.

## Ziel

Die Workspace-Auswahl wird von der Arbeit im geöffneten Workspace getrennt.

## Anforderungen

### A. Startansicht ohne geöffneten Workspace

- **A1** Eine eigene Ansicht zeigt die Workspaces zur Auswahl.
- **A2** Die Ansicht zeigt die oft genutzten Workspaces.
- **A3** Die Ansicht zeigt die Workspaces des ausgewählten Repos. Sie filtert den Inhalt des Repos nach Workspaces.
- **A4** Aus dieser Ansicht lädt der Nutzer einen Workspace.
- **A5** Die Plus-Schaltfläche oben im Explorer gehört in diese Ansicht. Nur hier hat sie einen Sinn.

### B. Geöffneter Workspace

- **B1** Im geladenen Workspace bleibt die bestehende Explorer-Struktur erhalten.
- **B2** Der Explorer zeigt auch die Workspace-Datei an.
- **B3** Das Kontextmenü zeigt „Workspace öffnen“ nicht mehr an, weil der Nutzer bereits in einem Workspace ist.
- **B4** Im geöffneten Workspace zeigt der Explorer die Plus-Schaltfläche oben nicht mehr an.

### C. Kontextmenü

- **C1** Der Explorer zeigt alle weiteren Plus-Schaltflächen nicht mehr an.
- **C2** Das Kontextmenü öffnet der Nutzer grundsätzlich über die Schaltfläche mit den drei Punkten (⋮).
- **C3** Die Aktionen der entfernten Schaltflächen stehen im Kontextmenü.

### D. Art des Workspaces

- **D1** Jeder Workspace legt fest, ob er ein CWM-Workspace oder ein EMF-Workspace ist.
- **D2** Gene passt sein Verhalten an diese Festlegung an.
- **D3** Die Art des Workspaces bestimmt, welche Dateiendung welche Ansicht öffnet. Dieselbe Endung kann in einem CWM-Workspace eine andere Ansicht öffnen als in einem EMF-Workspace.

- **D4** Im CWM-Modus liefert die UI die CWM-Modelle automatisch mit. Der Nutzer muss sie nicht selbst laden.
- **D5** Die CWM-Modelle liegen eingecheckt im Repository der UI.
- **D6** Die eingecheckten CWM-Modelle werden aktuell gehalten. Eine Änderung an der Quelle der Modelle kommt in die UI.

### E. Kontextmenü einer XMI-Datei im CWM-Workspace

- **E1** Ausgangslage: Das Kontextmenü einer XMI-Datei im CWM-Workspace ist zu umfangreich.
- **E2** Die „CWM-Landkarte“ heißt künftig „CWM-Editor“.
- **E3** Der CWM-Editor steht im Kontextmenü einer XMI-Datei an erster Stelle.
- **E4** Die untergeordneten Aspekte stehen gesammelt in einem Untermenü.

## Entscheidungen

| # | Frage | Entscheidung |
|---|---|---|
| F4 | Was wird aus der Dashboard-Ansicht übernommen? | Nichts, das Dashboard ist kein Vorbild. Die vorhandene Liste der zuletzt geöffneten Workspaces und die Speicherorte reichen. |
| F1 | Was ist ein „oft genutzter“ Workspace? | Die zuletzt geöffneten. Die Liste gibt es schon: Gene zeigt sie, wenn kein Workspace geladen ist (`WorkspacePreview.vue`, `useRecentWorkspaces`). |
| F2 | Wie kommt man zurück in die Startansicht? | Über „Workspace schließen“. |
| F3 | Wie wählt man das Repo? | Die Ansicht der Speicherorte bleibt auch ohne geöffneten Workspace: Dateisystem, Git oder Browser-Datenbank (IndexedDB). |
| F5 | Was legt das Plus an? | Einen Speicherort (Ordner, IndexedDB oder Git-Repository, „Add Source“). Es gehört deshalb in die Startansicht (A5). |
| F6 | Rechtsklick als zweiter Weg? | Nein. Das Kontextmenü öffnet nur noch die Schaltfläche ⋮. |
| F7 | Nur Plus oder alle Schaltflächen? | Gestrichen. |
| F11 | Endungen mit derselben Ansicht in beiden Arten? | Ja: Allgemeine Ansichten wie für `.ecore`, `.md` oder `.pdf` öffnen sich in beiden Arten gleich. |
| F12 | Was kommt ins Untermenü? | Alle CWM-spezifischen Einträge außer dem CWM-Editor. |
| F13 | Doppelklick öffnet CWM-Editor? | Entfällt, im Browser gibt es keinen Doppelklick. |
| F8 | Was ändert sich je nach Art? | Im CWM-Workspace öffnen sich CWM-Ansichten, im EMF-Workspace EMF-Ansichten. Alles mit „CWM“ im Namen ist im EMF-Workspace nicht zu sehen. |
| F9 | Wann wird die Art festgelegt? | Beim Anlegen des Workspaces. Danach lässt sie sich nicht mehr ändern. |
| F10 | Art anzeigen und filtern? | Ja, beides. CWM-Workspaces bekommen die eigene Dateiendung `.cws`, EMF-Workspaces bleiben `.wsp`. |
| F14 | Quelle der CWM-Modelle, wie aktuell halten? | Heute liegen sie im Public Folder, z. B. im Schulprojekt als Model-Folder. Dieser Ordner wird ins Repository der UI aufgenommen. Aktuell gehalten werden sie über die CI bzw. den npm-Build. |
| F15 | Gleiches ResourceSet, bearbeitbar? | Die Modelle liegen im internen ResourceSet (siehe `docs/concepts/modellraum-resourceset.md`, O3). Deshalb sind sie nicht bearbeitbar. |

Alle Fragen sind entschieden.
