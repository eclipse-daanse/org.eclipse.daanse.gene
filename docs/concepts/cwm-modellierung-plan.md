# CWM-Modellierung – Plan

Stand: 2026-11-03. Branch `features_cwm`, Plugin `packages/cwm-editor`.

## Richtungswechsel (Nutzer, 2026-11-03, nach Abnahme von Iteration 1)

Der Modus im CWM-Tab war zu wenig zugänglich: das Diagramm hing am
Kontextobjekt, nicht an der Auswahl, und der Einstieg war unklar. Neue
Entscheidungen:

- **Eigene Editor-Art „CWM-Modellierung“** (`cwm-modeling`, „Öffnen mit“),
  nicht ein Modus des Dokumentations-Editors. Links die Zeichenfläche mit
  Palette, rechts das **generische Properties-Panel** von GenE: jedes
  Attribut und jede Referenz, nichts ausgeblendet, alles editierbar.
- **Zuerst CWM Core** (Package, Class, DataType, Attribute, Constraint,
  Dependency; aus `relationships` Association mit Enden und Generalization).
- **Positionen frei verschiebbar**, gespeichert als Tagged Value
  `gene.diagram.pos` am Element (relativ zum Rahmen des Containers).
- **Umfang konfigurierbar**: ein Paket (mit Unterpaketen als Rahmen) oder
  alle Pakete der Datei; im Kopf und im Menü umschaltbar, im Browser gemerkt.
- Tastenkürzel bleiben zurückgestellt; Undo/Redo kommt als eigene Iteration.

### Umgesetzt (2026-11-03)

- `gene-app/src/editors/cwmModelingView.ts`, `openCwmModelingEditor` in
  `WorkspaceActionService`/`App.vue`: Tab `cwm-modeling:<pfad>`, Menü
  „cwm-modeling“ (Speichern, Umfang, Layout neu, Einpassen).
- `cwm-editor/src/modeling/`: `CwmModelingTab.vue` (Baum, Fläche,
  Properties), `ModelingCanvas.vue` (Kopf mit Paket-Breadcrumb, Detailstufe,
  Umfang; Palette; Fläche; Umbenennen im Knoten; Entf löscht; Startseite mit
  den Paketen der Datei und „Neues Paket“), `coreTools.ts` (Werkzeuge und
  Schreibwege: Anlegen in Paket/Klasse, Vererbung, Assoziation mit zwei
  Enden, Abhängigkeit, Constraint; Beziehungen heißen `A_B`, neue Attribute
  bekommen den Datentyp String des Modells), `freeLayout.ts` (gespeicherte
  Positionen, ELK nur für Knoten ohne Position, Rahmen wachsen um ihre
  Kinder), `positions.ts`, `modelingToolbar.ts`.
- `ui-diagram-preview`: `DiagramRenderer` kann editieren (`editable`,
  `tool`): Ziehen (`move`), Klick auf die Fläche oder einen Knoten mit
  Werkzeug (`place`), Verbindungsband (`connect`), Doppelklick (`open`).
  `interpret` und `layoutInWorker` sind exportiert. Die Kanten routet der
  Renderer wie bisher selbst.
- Geprüft im Browser mit `schulwesen.xmi`: Auswahl im Baum führt zum Paket,
  Ziehen speichert die Position, Klasse/Datentyp per Palette, Vererbung,
  Assoziation, Abhängigkeit, Attribut, Umbenennen per Doppelklick,
  Properties folgen der Auswahl.

Der Modus „Modellierung“ im CWM-Dokumentations-Tab (Iteration 1 unten) ist
wieder entfernt (2026-11-03): die CWM-Dokumentation ist die Gesamtansicht.
Geblieben sind die dafür herausgelösten Bausteine `editingProvider.ts`,
`tabState.ts`, `ContextHeader.vue` und `splitPane.ts`.

## Neuanfang: Editor „CWM-Modell“ mit Leitfaden (Nutzer, 2026-11-03)

Der grafische Editor war noch nicht, was gemeint war. Gewünscht: **der Baum
ist das Werkzeug, ein Kontextmenü führt durch die Modellierung, das
Klassendiagramm erscheint nur auf Abruf.** Lernen an einem leeren
Lernprojekt: Modell → Beschreibungen → Pakete → Klassen.

- **Editor-Art `cwm-model` „CWM-Modell“** (`gene-app/src/editors/cwmModelView.ts`,
  Tab `cwm-model:<pfad>`, Menü „cwm-model“: Speichern, Diagramm, Panel).
  Mitte der Modellbaum, rechts das generische Properties-Panel (alles,
  editierbar), unten auf Abruf der Text einer Beschreibung oder das
  Klassendiagramm eines Pakets (lesend, `CwmDiagram`).
- **Modellbaum** (`cwm-editor/src/model/ModelTree.vue`): unter einem
  Namespace stehen die Kinder in festen Rubriken (Beschreibungen, Pakete,
  Klassen & Datentypen, Beziehungen, Attribute, Literale, Constraints,
  Verantwortliche, Sonstiges); Rauschen (TaggedValue, Multiplicity,
  Expression …) bleibt draußen. Klick wählt, Doppelklick/F2 benennt um, „+“
  an der Zeile und rechte Maustaste öffnen den Leitfaden; die Auswahl des
  Kontexts klappt den Weg zum Element auf.
- **Leitfaden** (`guide.ts`): je Elementart die sinnvollen nächsten Schritte
  als Daten (Modell: Beschreibung, Paket, Verantwortliche Partei, Untermodell;
  Paket: Klasse, Datentyp, Enumeration, Unterpaket, Beschreibung, Constraint,
  Diagramm; Klasse: Attribut, Assoziation zu …, Oberklasse …, Beschreibung,
  Constraint; Attribut: Typ setzen …; Beschreibung: Text bearbeiten,
  Unterabschnitt, Geschwister; immer Umbenennen, Löschen, Weitere …). Neue
  Elemente bekommen Namen und Defaults (Beschreibung: markdown, Sprache de,
  leerer Body, zeigt auf das Element; Attribut: Datentyp String des Modells)
  und werden gewählt. Am Modell legt „+ Standard-Datentypen“ ein Paket
  `datatypes` mit String, Integer, Boolean, Decimal, Date an, damit
  Attribute in einem leeren Modell einen Typ bekommen.
  Partner wählt `PickObjectDialog.vue`; „Weitere …“ ist der generische
  Klassendialog.
- **Lernprojekt**: `/home/markus/doc/UDP_MIT_ORM/lernprojekt.wsp` (alle
  CWM-Ecores, Icons und Feldregeln von `data.jena.de.wsp`, Editor-Bindung
  core → `cwm-model`) mit `instances/lernprojekt.xmi` (nur ein `core:Model`
  „Lernprojekt“).
- Geprüft im Browser: Paket, Klasse, Attribut (mit Typ), zweite Klasse,
  Assoziation über den Auswahldialog, Beschreibung mit Textpanel,
  Klassendiagramm des Pakets, Umbenennen aus Menü und per Doppelklick,
  Löschen, „Weitere …“.
- Offen: Editorwechsel in den Dokumentations-Tab (die Dokumente wären zwei
  getrennte Instanzen derselben Datei; vorerst der Text im unteren Panel),
  Tastaturnavigation im Baum, Drag & Drop, Undo/Redo, ein „Nächster
  Schritt“-Hinweis im Leitfaden, Rubriken ein-/ausschaltbar.

## Ziel

Der CWM-Editor bekommt einen zweiten **Modus „Modellierung“** neben der
heutigen Kontextansicht („Dokumentation“). Im Modellierungsmodus steht das
Bauen der Struktur im Vordergrund: Pakete, Klassen, Attribute, Assoziationen,
Tabellen, Spalten, Schlüssel, das ORM-Mapping und die ROLAP-Cubes – als
editierbares Diagramm **und** als Strukturtabellen, beide gleichwertig und
auf dasselbe Dokument schreibend.

Entscheidung (Nutzer, 2026-11-03): **kein eigener Editor**, sondern ein
Umschalter im CWM-Tab. Grund: Fokus auf die Modellierung, aber jederzeit
schneller Wechsel zur Übersicht (Kontextansicht, Glossar), ohne Tabwechsel
und ohne Verlust von Auswahl, Kontextobjekt und Verlauf.

## Grundsätze

- **Ein Tab, ein Dokument, zwei Modi.** `CwmEditorTab` hält den Modus
  (`doc` | `model`), je Tab im `localStorage` gemerkt (`cwm.editor.mode`).
  Instanzbaum links, Modelle rechts, Menü „cwm-editor“ bleiben; das Menü
  zeigt je Modus seine passenden Einträge.
- **Gemeinsamer Zustand:** gewähltes Objekt (`ctx.selectedObject`),
  Kontextobjekt, Ablauf-Breadcrumb und Sprünge sind in beiden Modi dieselben.
  Wer im Diagramm eine Klasse wählt und umschaltet, landet in der
  Kontextansicht auf ihrer Zeile – und umgekehrt.
- **Dieselben Schreibwege.** Alles Anlegen und Ändern läuft über die
  vorhandenen Composables (`creation.ts`, `childCreation.ts`, `columnsEdit.ts`,
  `attributes.ts`, `ormMapping.ts`), damit xmi:id, Backend-Defaults,
  Dirty-Markierung und Validierung gleich bleiben. Kein zweiter Satz
  Schreiblogik für das Diagramm.
- **Diagramme bleiben modellgetrieben** (siehe `cwm-diagram-plan.md`): Was
  gezeichnet wird, sagt die Definition; was sich im Diagramm *anlegen* und
  *verbinden* lässt, sagt künftig ebenfalls die Definition. Der Interpreter
  und der Renderer in `ui-diagram-preview` werden generisch erweitert, nicht
  CWM-spezifisch.
- **Generische EMF-API**, kein generierter CWM-Code.

## Layout des Modellierungsmodus

```
┌ Kopf: Breadcrumb · Modus [Dokumentation | Modellierung] · Diagrammart · Variante · Palette ┐
├────────────────────────────────────┬──────────────────────────────────────┤
│  Diagramm des Kontextobjekts       │  Struktur des gewählten Elements     │
│  (editierbar, Palette am Rand)     │  Kopf: Icon, Name, Klasse, Felder    │
│                                    │  Tabellen: Attribute / Spalten /     │
│                                    │  Schlüssel / Mapping / Measures …    │
│                                    │  Referenzen (Siehe auch)             │
└────────────────────────────────────┴──────────────────────────────────────┘
```

- Teilung nebeneinander oder untereinander, Trenner verschiebbar, Anteil im
  `localStorage` – gleiche Mechanik wie der Glossar-Split in `CwmEditorTab`
  (herausziehen in ein kleines Composable `splitPane.ts`).
- **Diagramm** zeigt immer das **Kontextobjekt** (Paket, Schema, Katalog,
  EntityMappings, ROLAP-Katalog/Cube). Doppelklick auf einen Rahmen oder
  einen Knoten mit Kindern setzt ihn als Kontext (Drill-down), der Breadcrumb
  führt zurück. Klick wählt das Objekt, die Struktur rechts folgt.
- **Struktur** zeigt das gewählte Element; ohne Auswahl das Kontextobjekt
  selbst (seine direkten Kinder als Tabelle mit „+“).
- Test-IDs nach PH-C1 unter `cwm.Editor.Modeling.*`
  (`…Modeling.Diagram`, `…Modeling.Diagram.Palette`, `…Modeling.Structure`,
  `…Modeling.Structure.Attributes.Row@<name>` usw.).

## Was schon da ist und wiederverwendet wird

| Baustein | Stand | Verwendung im Modellierungsmodus |
|---|---|---|
| `DiagramRenderer`, `useElkLayout`, `interpret.ts` | Lesend: Pan/Zoom, Klick auf Knoten, Hover auf Kanten, Zeitscheiben, Fehlermeldung | Zeichenfläche; wird um Bearbeitung erweitert (unten) |
| Definitionen `cwm-class-diagram.xmi`, `cwm-erd-diagram.xmi`, `cwm-nomenclature-diagram.xmi` | Knoten, Zeilen, Kanten, Varianten, Bindungen | Bleiben; bekommen Anlege-/Verbindungsregeln |
| `AttributesTable.vue` / `attributes.ts` | Attribute und Assoziationsenden einer Klasse inline editierbar | Strukturteil für Klassen |
| `ColumnsTable.vue` / `columnsEdit.ts` | Spalten einer Tabelle inline editierbar, PK anlegen | Strukturteil für Tabellen |
| `RowMapping.vue` / `ormMapping.ts` | Mapping-Tafel (Klasse ↔ Tabelle, Attribut ↔ Spalte, Joins, Overrides) | Strukturteil für EntityMappings und Mappings |
| `RowFields.vue` / `rowContent.ts` | Attribute inline, Feldregeln | Kopf des Strukturteils |
| `ReferencesTable.vue`, `RowReferenceFields.vue` | Siehe auch, Referenzfelder | Fuß des Strukturteils |
| `CreateChildDialog.vue`, `childCreation.ts`, `creation.ts` | Klassenauswahl je Containment-Feature, Anlegen mit xmi:id und Defaults | „+“ in Tabellen und Palette |
| `actions.ts` | Aktionsmenü je EClass | Kontextmenü der Knoten |
| Glossar-Split in `CwmEditorTab` | Teilung, Trenner, Persistenz | Diagramm/Struktur-Split |

## Erweiterung des Diagramm-Frameworks (`ui-diagram-preview`)

Generisch, in `diagrammodel.ecore` und `interpret.ts`/`DiagramRenderer.vue`:

### A. Anlegen aus der Palette

- Neue Klasse `Creation` an `NodeMapping`: `containerClass` (wo es liegen
  darf), `feature` (Containment-Feature), `label`, `icon`, optional
  `defaults` (Attribut = Wert). Ein `NodeMapping` ohne `Creation` ist nicht
  anlegbar.
- Die **Palette** des Diagramms ergibt sich aus den `Creation`s der
  Definition, gefiltert auf das, was im aktuellen Kontextobjekt (oder im
  Rahmen, auf den fallen gelassen wird) erlaubt ist.
- Ablegen auf der Fläche: `createIn(container, feature, eClass)`; der neue
  Knoten erscheint nach dem nächsten Layout und ist gewählt, der Name steht
  sofort zur Bearbeitung (inline).

### B. Verbinden

- Neue Klasse `Connection` an `EdgeMapping`: `sourceClass`, `targetClass`,
  und die **Schritte**, die beim Verbinden entstehen – entweder eine
  Referenz setzen (`feature`) oder ein Zwischenobjekt anlegen (`via`:
  Klasse, Container-Feature, dann je Ende ein Feature). Beispiele:
  - Generalisierung: `Generalization` im Paket anlegen, `child`/`parent`.
  - Assoziation: `Association` mit zwei `AssociationEnd`s, `type` je Ende.
  - Fremdschlüssel: `ForeignKey` in der Quelltabelle, `uniqueKey` auf den
    PK der Zieltabelle; Spaltenwahl per Dialog, wenn mehrdeutig.
  - ORM-Mapping (Klasse → Tabelle): kein Zwischenobjekt aus der Definition,
    sondern ein benannter **Handler** (`handler="orm.connect"`), den das
    Plugin registriert – für Fälle, die mehr Logik brauchen als
    Referenz-Setzen (`connectMapping`, `holdColumn`).
- Werkzeug „Verbinden“ in der Palette: Ziehen von Knoten zu Knoten (Gummiband),
  Ziel-Hervorhebung nur bei passendem Typ, bei mehreren möglichen
  `Connection`s ein kleines Auswahlmenü beim Loslassen.

### C. Bearbeiten im Knoten

- Inline-Umbenennen des Titels (Doppelklick/F2) → `eSet(name)`.
- Zeile anlegen im Abschnitt („+ Attribut“, „+ Spalte“ unten im Abschnitt)
  → `createIn`, Name inline; Zeile löschen (Entf) mit Rückfrage.
- Kontextmenü am Knoten: Aktionen aus `ui.cwm-editor.actions`, dazu
  „Als Kontextobjekt“, „Im Baum zeigen“, „Löschen“.
- Mehrfachauswahl (Umschalt+Klick, Rahmen aufziehen) für Löschen und
  Verschieben.

### D. Positionen

- Stufe 1: **automatisches Layout** (ELK) wie heute; neue Knoten werden
  eingeordnet. Ein Knopf „Layout neu“.
- Stufe 2: **Knoten verschieben** mit Maus; Positionen je Diagramm und
  Objekt gespeichert als `TaggedValue` am Objekt
  (`gene.diagram.<definition>.pos = "x,y"`, wie `gene.children`,
  `gene.numbering` in `taggedValues.ts`). Beim Layout werden gesetzte
  Positionen als feste Koordinaten an ELK gegeben
  (`org.eclipse.elk.position` + `fixed`-Strategie), Rest wird eingeordnet.
  Kein eigenes Layoutmodell, keine zweite Datei.
- `DiagramRenderer` lernt dafür Dragging (die Vorlage
  `DiagramViewComposer` hatte es; die Kopie in gene bewusst nicht).

### E. Reaktivität

- `useElkLayout` hängt schon einen `EContentAdapter` am Root; strukturelle
  Änderungen (ADD/REMOVE) lösen ein neues Layout aus, Attributänderungen nur
  ein Neuzeichnen. Das reicht für Anlegen/Umbenennen aus den Strukturtabellen,
  ohne dass das Diagramm Bescheid wissen muss.
- Nach dem Anlegen im Diagramm selbst: Auswahl auf das neue Objekt, Layout
  abwarten, Knoten in Sicht scrollen.

## Strukturteil (`ModelingStructure.vue`)

Je Klasse des gewählten Elements eine Zusammenstellung; die Tabellen sind
die vorhandenen Komponenten:

| Element | Tabellen |
|---|---|
| Package / Schema / Catalog / ROLAP-Katalog | Kinder (Klasse, Name, Anzahl Features) mit „+“ je erlaubter Klasse, Doppelklick → Kontext |
| Class / DataType / Enumeration | `AttributesTable` (Attribute, Assoziationsenden); neu: Generalisierungen (Ober-/Unterklassen, „+“ wählt Klasse) |
| Association | Enden (Typ, Multiplizität, Aggregation, navigierbar) |
| Table / View | `ColumnsTable`; neu: `KeysTable` (PK, Unique, FK mit Zieltabelle und Spaltenpaaren, Index mit Spalten) |
| Column | Felder (Typ, Länge, Null), Schlüssel, in denen sie steckt, Mappings, die sie halten |
| EntityMappings / Entity / Embeddable / MappedSuperclass | `RowMapping` (Mapping-Tafel) |
| Cube / Dimension / Hierarchy / Level | neu: `CubeTable` (Measures mit Spalte und Aggregation, Dimension-Connectors), `HierarchyTable` (Level mit Spalten, Ordnung), Quelle (Tabelle/Query) |

Kopf des Strukturteils: Icon, Name (inline), Klasse, `RowFields` mit
Feldregeln; Fuß: Referenzen. Alles schreibt über die Composables, das
Diagramm folgt über den Adapter.

## Modus-Umschalter

- Im Kopf des Tabs ein zweiteiliger Schalter „Dokumentation | Modellierung“
  (Test-ID `cwm.Editor.Mode`), dazu ein Menüpunkt in „cwm-editor“.
- Beim Wechsel: Modus ins `localStorage`; Auswahl und Kontextobjekt bleiben;
  die Kontextansicht scrollt zur Zeile des gewählten Objekts, das Diagramm
  zeigt den Kontext mit dem gewählten Objekt als Hauptobjekt.
- Das Glossar (Overview) bleibt in beiden Modi verfügbar – im
  Modellierungsmodus als dritte Fläche unter dem Split.
- Menü „cwm-editor“: Einträge „Alle minimieren/maximieren“, „Nur Köpfe“,
  „Nummerierung“ gelten nur im Dokumentationsmodus und werden sonst
  ausgegraut; neu für Modellierung: „Layout neu“, „Palette ein/aus“,
  „Diagrammart“ (wenn mehrere Definitionen auf das Kontextobjekt passen),
  „Als SVG exportieren“.

## Iterationen

1. **Rahmen und Umschalter** (umgesetzt und im Browser geprüft 2026-11-03,
   Abnahme durch den Nutzer offen). Modus in `CwmEditorTab`, `ModelingView.vue` mit Split,
   Diagramm des Kontextobjekts (lesend, Klick wählt, Doppelklick drillt),
   `ModelingStructure.vue` mit den vorhandenen Tabellen (Attribute, Spalten,
   Mapping, Felder, Referenzen) und der Kinder-Tabelle (`ChildrenTable.vue`)
   mit „+“. Dafür herausgelöst: `editingProvider.ts` (das `CWM_EDITING` der
   Kontextansicht, jetzt für beide Ansichten), `tabState.ts` (Kontextobjekt
   und Verlauf je Tab), `ContextHeader.vue` (Kopfzeile beider Ansichten),
   `splitPane.ts` (Teilung mit Trenner, auch für das Glossar). Ergebnis:
   Modellieren über Tabellen geht vollständig, das Diagramm zeigt mit.
2. **Objektmodell im Diagramm.** `Creation`/`Connection` im Diagrammmodell,
   Palette, Verbinden, Inline-Umbenennen, Zeile anlegen, Löschen; Definition
   `cwm-class-diagram.xmi` um Anlegen (Package, Class, DataType, Enumeration)
   und Verbinden (Association, Generalization) ergänzt. Generalisierungen im
   Strukturteil.
3. **Relational.** `cwm-erd-diagram.xmi`: Anlegen (Schema, Table, View,
   Column als Zeile), Verbinden Tabelle → Tabelle = ForeignKey mit
   Spaltenwahl-Dialog (Vorbelegung: gleichnamige Spalten, sonst PK-Spalten).
   `KeysTable` im Strukturteil (PK/Unique/FK/Index anlegen und bearbeiten).
4. **ORM-Mapping.** Neue Definition `cwm-orm-diagram.xmi`: zwei Rahmen
   (Paket links, Schema rechts), Klassen und Tabellen, Mapping-Kanten
   Klasse → Tabelle und als Zeilenverbinder Attribut → Spalte. Verbinden über
   Handler aus `ormMapping.ts` (`connectMapping`, `holdColumn`,
   `addSecondaryTable`). Mapping-Tafel rechts bleibt die Detailansicht.
5. **ROLAP.** Definition `cwm-rolap-diagram.xmi` (Cube mit Measures,
   Dimensionen → Hierarchien → Level, Kanten zu Tabellen und Spalten des
   Schemas), `CubeTable`/`HierarchyTable`, Anlegen und Verbinden
   (DimensionConnector, Measure → Spalte, Level → Spalte).
6. **Undo/Redo.** Befehlsstapel je Tab über den Composables: jeder
   Schreibweg (`createIn`, `eSet`, Löschen, Verbinden, Mapping-Änderungen)
   läuft als Befehl mit Umkehrung; Strg+Z/Strg+Y im Tab, Einträge im Menü
   „cwm-editor“ mit Beschriftung („Rückgängig: Klasse Schüler anlegen“).
   Gilt in beiden Modi, auch für die Kontextansicht und das Glossar. Bis
   dahin Rückfragen beim Löschen.
7. **Positionen und Export.** Knoten verschieben, Positionen als Tagged
   Values, SVG-Export, Drucken.

Jede Iteration: gegen `UDP_MIT_ORM` (`instances/schulwesen.xmi`) im Browser
prüfen, Abnahme durch den Nutzer, dann die nächste. Tests: Unit-Tests für
`Creation`/`Connection`-Auswertung im Interpreter und für die neuen
Composables (`keys.ts`, `rolap.ts`, `commands.ts`); Test-IDs für UI-Tests.

## Offen

- **Diagrammart bei mehreren passenden Definitionen** (Paket mit Klassen
  *und* Mappings): erste passende Bindung wie heute, Auswahl im Kopf.
- **Große Modelle**: Fokusdiagramme (nur gewähltes Element mit Nachbarn) als
  Standard ab einer Knotenzahl (z. B. 60), „alles zeigen“ auf Wunsch.
- **Tastenkürzel** für Moduswechsel und Diagrammwerkzeuge (Palette-Buchstaben
  wie in Zeichenprogrammen): zurückgestellt (Nutzer, 2026-11-03), im
  Hinterkopf behalten; Undo/Redo bekommt Strg+Z/Strg+Y trotzdem.
- Ob die **ORM-Handler** besser als generische „zusammengesetzte Schritte“ im
  Diagrammmodell ausdrückbar sind, zeigt sich in Iteration 4; bis dahin
  Handler.

## Aspekte, Modellierungspfad und Landkarte (Nutzer, 2026-11-03)

Entscheidung aus dem Gespräch: nicht eine Ansicht für alles, sondern
**Aspekte** mit je passendem Paradigma, darunter ein gemeinsamer Unterbau
(ein Dokument, ein Baum je Aspekt gefiltert, ein Properties-Panel, der
Leitfaden, dieselbe Auswahl):

| Aspekt | CWM-Pakete | Paradigma |
|---|---|---|
| Klassenmodell | core, relationships, datatypes, behavioral | MDE: Baum mit Leitfaden, Klassendiagramm |
| Daten | relational, olap/rolap, orm, transformation | Datenkatalog: Objektseite mit Reitern, ERD auf Abruf, Grid |
| Dokumentation & Verantwortung | businessinformation, businessnomenclature | Text zuerst: Handbuch, Visitenkarten, Glossar |
| Systemarchitektur | softwaredeployment | Deployment-Diagramm plus Tabelle |

Die Aspekte sollen **ein Tab** mit Aspektleiste werden, keine getrennten
Editor-Arten: getrennte Tabs laden je ein eigenes Dokument derselben Datei.

**Modellierungspfad** für eine ganze Landschaft (grüne Wiese von 1 nach 7,
Bestand beginnt bei 3 mit Import): 1 Rahmen (Modell, Handbuch,
Verantwortliche, Glossar) → 2 Fachklassen → 3 Datenbestand → 4 Abbildung →
5 Auswertung → 6 Architektur → 7 Fertigstellen. Kein linearer Wizard: eine
**Landkarte** zeigt Stationen, Stand und „Nächster Schritt“; die
Aspekt-Ansichten bleiben offen; kleine Assistenten nur für zusammenhängende
Schritte (Tabelle aus Klasse ableiten, Cube anlegen, Zugriff vergeben); ein
echter Wizard nur beim Anlegen eines neuen Modells.

### Prototyp Landkarte (umgesetzt 2026-11-03)

> **Stand 4.12.2026:** Die Landkarte eines einzelnen XMI (Editorart `cwm-map`)
> ist entfernt. `CwmMapTab` ist nur noch die Übersicht im CWM-Workspace,
> siehe `cwm-workspace-uebersicht.md`.

- Editor-Art `cwm-map` „CWM-Landkarte“ (`gene-app/src/editors/cwmMapView.ts`,
  Tab `cwm-map:<pfad>`, Menü „cwm-map“), `cwm-editor/src/map/`:
  `stations.ts` (Stationen mit Zählungen, Regeln und Einstiegsobjekt als
  Daten; `assess(resource)` liefert Stand, Prozent, Lücken, nächste Station),
  `CwmMapTab.vue` (Kopf mit Zweck und Verantwortlichen, Pfad mit Punkten,
  Stationskarten mit Zahlen, drei Lücken und Knopf, Liste „Was fehlt“ über
  alle Stationen; rechts das Properties-Panel; Klick auf Station oder Lücke
  wählt das Element).
- Regeln (erste Fassung): Modell ohne Beschreibung/Verantwortliche; Klasse
  ohne Attribute/Beschreibung, Attribut ohne Typ; Tabelle ohne
  Primärschlüssel/Beschreibung, relationale Spalte ohne Typ; Klasse nicht
  abgebildet, Entity ohne Tabelle; Cube ohne Quelle/Dimensionen/Beschreibung;
  Maschine ohne Komponenten; beschreibbare Elemente ohne Beschreibung,
  Tabellen/Schemas/Cubes ohne Verantwortlichen.
- Schulwesen: 89 %, Rahmen/Architektur/Fertigstellen vollständig, 93 Lücken.
- „Datenbank importieren“ ist noch eine Attrappe.

### Stationen, Bedingungen, Projektauswahl, Startassistent (2026-11-03, nachmittags)

Entscheidungen des Nutzers: Station 3 heißt **Datenbanken** (relational),
Station 4 **Transformationen** (Quelle → Ziel, ORM, Transformation-Paket),
Auswertung (OLAP) bleibt Station 5; „Datenbestand“ und „Datenbanken“ waren
dasselbe. Die Bedingungen für „fertig“ müssen sichtbar sein, und beim Anlegen
eines Projekts wird gewählt, welche Stationen dazugehören.

- **„Fertig, wenn …“** auf jeder Karte: die Regeln der Station im Klartext
  mit Haken, Zahl der Verstöße und der geprüften Elemente (`Condition` in
  `stations.ts`; jede Regel trägt ein `label`).
- **Projektstationen** als Tagged Value `gene.map.stations` am Modell (Liste
  der Stations-Ids; fehlt der Tag, gelten alle). Abgewählte Stationen stehen
  grau mit „nicht im Projekt“, zählen nicht in Gesamtstand, nächsten Schritt
  und „Was fehlt“. Zahnrad auf der Landkarte schaltet sie um.
- **Startassistent** (`StartAssistant.vue`) bei leerem Modell (Modell ohne
  Inhalt): Seite 1 Name und Zweck (wird Beschreibung „Zweck“ des Modells),
  Seite 2 Stationen des Projekts, Seite 3 Grundgerüst: Paket `datatypes`,
  Handbuch mit vier Kapiteln, erste Verantwortliche Partei (zeigt aufs
  Modell). „Fertig“ schreibt alles als eine Änderung des Dokuments.
- Geprüft am Lernprojekt: Assistent durchlaufen → Modell umbenannt, Zweck,
  Handbuch, Datentypen, Partei, Tag mit sechs Stationen; Landkarte 25 %,
  Rahmen vollständig, Architektur ausgegraut, nächster Schritt Fachklassen.
- Offen: Landkarte als Startseite des gemeinsamen CWM-Tabs mit Aspektleiste;
  Regeln im Workspace an- und abschaltbar mit Schwellen; „Zuletzt
  bearbeitet“; Stationen springen in den passenden Aspekt-Editor statt nur
  zu wählen (Rahmen/Fertigstellen → Dokumentation, Fachklassen → CWM-Modell,
  Datenbanken/Auswertung → Objektseite Daten, Transformationen →
  Mapping-Tafel, Architektur → Deployment); Import einer Datenbank.

### Landkarte ohne Eigenschaften, Absprung in die Editoren (2026-11-03)

Entscheidung des Nutzers: Die Landkarte orientiert nur, sie bearbeitet
nichts; das Properties-Panel ist raus. Jede Station öffnet ihren Editor
(`editor` je Station in `stations.ts`): Fachklassen → CWM-Modell, alle
anderen vorerst → CWM-Dokumentation, bis es Daten- und Deployment-Editoren
gibt. Eine Lücke öffnet den Editor ihrer Station am genannten Element.
„Gesamtansicht“ im Kopf öffnet die CWM-Dokumentation am Modell.

Der Absprung schreibt das Dokument der Landkarte als Text und lädt es im
Ziel-Editor (ersetzt dessen Dokument); ungespeicherte Änderungen gehen so
nicht verloren, das Ziel wird dann ebenfalls als ungespeichert markiert. Das
Element wird über sein URI-Fragment im Ziel gewählt. Regeln anpassbar zu
machen ist zurückgestellt.

## Nächste Iteration: Layout der Aspekt-Ansichten (Nutzer, 2026-11-03)

Gilt für die **Aspekt-Ansichten** (zuerst die Klassenansicht, Editor
„CWM-Modell“), nicht für die Landkarte. Heute ist die Klassenansicht
dreispaltig: links unten der Modellbaum mit Leitfaden, in der Mitte das
Klassendiagramm bzw. der Text einer Beschreibung, rechts die Eigenschaften.

Entscheidung:

- **Zweispaltig, keine Mitte.**
- **Links die Navigation:** der heutige Instanzbaum (Instance View) des
  Instanz-Editors bleibt die grundsätzliche Navigation.
- **Rechts die Eigenschaften.**
- **Das Klassendiagramm** steht nicht mehr fest in der Mitte; es wird wie in
  der Kontextansicht nur auf Abruf gezeigt (eingebettet, Klick zum Anzeigen,
  Vollbild) und bestimmt nicht das Layout.
- **Der Leitfaden** (geführtes Kontextmenü) bleibt unverändert.

## Feature Request: Icons für alle CWM-Klassen vorbelegen (Nutzer, 2026-11-06)

In den CWM-Editoren sollen die Icons je Klasse von Anfang an da sein, ohne
dass sie im Workspace einzeln zugeordnet werden müssen: Schema bekommt das
Schema-Icon, Responsible Party das Responsible-Party-Icon und so weiter.

- Heute: Die Zuordnung EClass → Icon gibt es nur über `iconMappings` in der
  `.wsp` (manuell, `iconRegistry.ts`); `data.jena.de.wsp` führt gut ein
  Dutzend davon.
- Vorhanden: `packages/icons-cwm` bringt 630 SVGs mit, abgelegt nach
  Bereich, Paket und Klasse (`svg/<bereich>/<paket>/<Klasse>.svg`, CSS-Klasse
  `cwm-icon cwm-icon--<bereich>-<paket>-<Klasse>`), Randfarbe nach Paket,
  gestrichelt für abstrakte Klassen.
- Vorschlag: Das Plugin `icons-cwm` (oder der CWM-Editor) legt für jede
  CWM-Klasse eine Standard-Zuordnung über die nsURI ihres Pakets an, mit
  niedriger Priorität. Einträge der `.wsp` gehen weiter vor. Gleichnamige
  Klassen verschiedener Pakete (Schema in relational, olap, xml,
  multidimensional) werden über die nsURI unterschieden. Die daanse-Pakete
  (ROLAP-Mapping, ORM, Privilege) sind über `svg/daanse/…` mit abgedeckt,
  soweit Icons da sind.
- Offen: Zuordnung der Bereichsordner (`foundation`, `resource`, `analysis`,
  `management`, `objectmodel`, `cwmx`, `daanse`) zu den nsURIs; Fallback auf
  die Oberklasse, wenn eine Klasse kein eigenes Icon hat.

### Umgesetzt (2026-11-06)

- `ui-instance-tree/src/services/iconRegistry.ts`: Plugins können einen
  **Auflöser** je EClass registrieren (`registerClassIconResolver` am Dienst
  `gene.icons.classRegistry`, mit Id und Priorität). Er gilt, wenn seine
  Priorität über der besten passenden Zuordnung liegt.
- `icons-cwm`: registriert den Auflöser mit Priorität 10, also über dem
  allgemeinen Kreis (0) und unter den Einträgen der `.wsp` (20), die
  weiterhin vorgehen. Zuordnung: gleicher Klassenname; der Icon-Ordner passt,
  wenn alle seine Segmente in der nsURI vorkommen, der längste gewinnt
  (Schema in relational, olap, xml, multidimensional). Ohne eigenes Icon gilt
  das der nächsten Oberklasse.
- Schulwesen: 117 von 119 Klassen haben ein Icon. Die daanse-ORM-Klassen
  haben eigene Icons; die Klassen des daanse-ROLAP-Mappings haben im
  Icon-Set keinen Ordner und erben meist das Icon von `core:ModelElement`.
  Ohne Icon bleiben `JoinedQueryElement` und `OrderedColumn`.
- Offen: eigene Icons für das ROLAP-Mapping im Icon-Set.

## Aspekt-Ansicht Taxonomie (2026-11-06)

Nach dem Muster der Verantwortlichen. Beide sind jetzt **ein allgemeiner
Aspekt-Tab** (`cwm-editor/src/aspects/CwmAspectTab.vue`) mit einer
Konfiguration je Aspekt in `aspects.ts`: Fokus-Klassen (Zeilen der
Baumtabelle oben, kräftig im Baum, ohne Typ-Tag), Vorauswahl der Übersicht
unten, Test-Id-Präfix. Ein weiterer Aspekt ist ein Eintrag dort plus eine
Editor-Art in `gene-app` (`openCwmAspectEditor(aspect, …)`).

- **Verantwortliche** (`cwm-parties`): Fokus ResponsibleParty, Übersicht
  Contact.
- **Taxonomie** (`cwm-taxonomy`, „Öffnen mit → CWM-Taxonomie“): Fokus
  BusinessDomain, Glossary, Taxonomy, Concept, Term; Übersicht Term. Die
  Landkarte springt von der Karte „Taxonomie“ dorthin.
- Kontextansicht: Ein Sprung aus dem Baum justiert nach, bis die Zeile oben
  steht (die Zeilen der Taxonomie sind viel höher als geschätzt); das
  Nachjustieren endet nach 1,4 s oder sobald der Nutzer scrollt, tippt oder
  klickt.

## Weitere Aspekt-Ansichten (2026-11-07)

Nach dem Muster von Verantwortlichen und Taxonomie (gemeinsamer Aspekt-Tab, Konfiguration in `cwm-editor/src/aspects/aspects.ts`):

| Aspekt | Editor | Fokus (Zeilen) | Übersicht |
|---|---|---|---|
| Datenbanken | `cwm-data` | relationale Catalogs, Schemas, Tabellen (mit Spalten), Views, Schlüssel, Indizes | Table |
| ORM-Mapping | `cwm-orm` | EntityMappings (als Mapping-Tafel) | Class, Table |
| Architektur | `cwm-architecture` | Site, Machine, SoftwareSystem, Component, Deployed…, DataManager/-Provider, ProviderConnection | Machine |
| Change Requests | `cwm-changes` | ChangeRequest | Class, Table |
| Measures | `cwm-measures` | Measurement | Class, Table |
| Dokumente | `cwm-documents` | Document (businessinformation) | Class, Table |

Klassen können jetzt mit Namensraum angegeben werden (`{ name, ns }`), weil Schema, Catalog und Document in mehreren Paketen vorkommen. Hardware und Software der Landkarte führen beide in die Architektur-Ansicht.

Offen gelassen, weil sie nicht gut ins Muster passen: Daanse ROLAP-Mapping (eigene Struktur aus Cubes, Dimensionen und Hierarchien, keine Icons), XML und Records.

## Klassen als Aspekt-Ansicht, Gruppen der Landkarte (2026-11-08)

- Klassen laufen jetzt auch über den Aspekt-Tab (`cwm-classes`): Pakete, Klassen (mit Attributen in der Zeile), Interfaces, Enumerationen, Datentypen und Assoziationen. Pakete und Klassen tragen ihr Klassendiagramm in der Zeile, die Übersicht startet mit Class. Die Landkarte führt dorthin; der geführte Editor „CWM-Modell“ bleibt über „Öffnen mit“.
- `alsoInTree` je Aspekt: Klassen, die keine eigene Zeile haben, aber im Baum kräftig erscheinen (Attribute, Operationen, Literale; Spalten bei Datenbanken).
- Gruppen der Landkarte: Semantik (Handbuch, Taxonomie), Relational (Datenbanken, ORM-Mapping), Architektur, Operation (Change Requests, Measures), Files.
- Diagrammflächen nur noch für Klassen mit Diagrammbindung; die ERD-Wurzel von Tabelle und View ist das nächste Schema statt des äußersten Pakets.

## Neue Daanse-Modelle aus org.eclipse.daanse.cwm (2026-11-08)

Stand nach `git pull` (d4eff4e, dd593fd): `model/daanse/orm` heißt jetzt `mapping.relational` (nsURI `…cwm.model.daanse.mapping.relational`), sensiNact ist in `resource.sensinact` und `mapping.sensinact` geteilt, neu sind `governance/*` (gdpr, transparency, criticality, deidentification, lifecycle, obligations, recording) und `units`.

- Editoren: ORM-Erkennung akzeptiert den alten und den neuen nsURI; die Icons des Ordners `daanse/orm` passen auch auf `mapping.relational`. „ORM-Mapping“ heißt jetzt „Relationales Mapping“, auf der Landkarte „Relational: Mapping“.
- Landkarte nach Stefans Vorschlag: Gruppe **Governance** (GDPR, Transparenz, Kritis, dazu passend zum Repo De-Identifikation, Lifecycle, Pflichten, Recording), **Units** eigenständig, Gruppe **sensiNact** (Provider aus resource.sensinact, Mapping aus mapping.sensinact). Alle optional, ohne Regeln, Sprung vorerst in die Gesamtansicht.
- Schulwesen-Workspace (`UDP_MIT_ORM`): `orm.ecore` aktualisiert, die zehn neuen Metamodelle ergänzt, `schulwesen.xmi` auf den neuen ORM-nsURI umgestellt. Sicherung in `backup-2026-11-08/`.
- Offen: Aspekt-Ansichten für Governance, Units und sensiNact; Icons für die neuen Pakete (fallen auf den Obertyp zurück).

## Jeder Aspekt mit eigener Ansicht (2026-11-08)

Neu über den Aspekt-Tab: Handbuch (`cwm-handbook`, Descriptions), Daanse ROLAP-Mapping (`cwm-rolap`), Files (`cwm-files`, ersetzt `cwm-documents`: Dokumente, XML, Records), Governance (`cwm-governance`, alle sieben Teile), Units (`cwm-units`), sensiNact (`cwm-sensinact`, Provider und Mapping). Gruppen bekommen eine gemeinsame Ansicht wie Architektur, damit „Öffnen mit“ nicht ausufert. `ClassRef` kennt `{ name: '*', ns }` für alle Klassen eines Pakets (im Baum kräftig). Die Gesamtansicht bleibt über den Knopf der Landkarte erreichbar.
