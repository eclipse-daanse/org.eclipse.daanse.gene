# CWM-Editor — Plan

Stand: 2026-10-04. Branch `chore/tsm-0.1`, Plugin `packages/cwm-editor`.

## Ziel

Ein Editor für CWM-Modelle (Common Warehouse Metamodel 1.1: core, relational,
olap/rolap, businessinformation …), wie sie z. B. der Workspace `UDP_MIT_ORM`
in `instances/instances.xmi` enthält. Er entsteht in Etappen; jede Etappe ist
eine Ansicht auf dasselbe Dokument, das auch der Instanz-Editor lädt.

## Grundsatz

- **Ein Tab je Datei**, Tab-Id `cwm:<pfad>`. Das Dokument ist ein
  Instanz-Dokument (`instanzTabDokument`), geladen über denselben Weg wie der
  Instanz-Editor (`handleInstanceAdd(…, 'STANDALONE', { tabId, oeffne })`).
  Dadurch gelten Speichern, Validieren, Model Browser und „+“ unverändert —
  die Editor-Art meldet `replacesPerspective: 'model-editor'` und bekommt so
  dasselbe Menü.
- **Links der Instanzbaum** (alle Instanzen), **rechts die Modelle**, **in der
  Mitte die CWM-Ansicht**. Dock-Zonen wie beim Instanz-Editor, Größen unter
  `view-id="cwm"`.
- Erreichbar über **„Öffnen mit → CWM-Dokumentation“** (`priority: -5`); der
  Instanzbaum bleibt für `.xmi` der Standard.
- Alles liest das Modell über die generische EMF-API (`eClass()`, `eGet()`),
  kein generierter CWM-Code.

## Etappe 1 — Dokumentation (umgesetzt)

CWM hält Dokumentation als `businessinformation:Description`: ein `body`,
Kinder als `ownedElement` (eine Description ist ein Namespace), und
`modelElement` zeigt auf das Beschriebene. Ein Handbuch ist ein Baum von
Descriptions; eine Tabelle hat eine Description für sich und eine je Spalte.

- **Description gewählt:** Titel und Text (beides direkt editierbar, schreibt
  per `eSet` ins Modell und markiert das Dokument), darunter alle Kinder und
  Kindeskinder als Absätze, jede Ebene tiefer.
- **Ebenen als Streifen:** jede verschachtelte Sektion setzt links einen
  vertikalen Streifen; die Streifen neben einem Absatz zeigen seine Tiefe.
- **Tabellen:** beschreibt eine Description eine `relational:Table` (oder
  liegt in einer), erscheint die Tabelle als Tabelle: Spalte, Typ, Null,
  Schlüssel (PK, FK → Zieltabelle (Spalten)), Beschreibung der Spalte. Die
  Spalten-Descriptions stehen dann in der Tabelle, nicht noch einmal als
  Absätze.
- **Tabelle gewählt:** ihr eigener Text, die Tabelle, ihre weiteren
  Descriptions.
- **Beschreibungsfelder (Remark):** Die Beschreibung einer Tabelle, ihrer
  Spalten und der Attribute einer Klasse ist eine Description vom Typ
  `remark` – nur Plain Text, geeignet z. B. als Kommentar in der Datenbank.
  „+ Beschreibung“ und die Beschreibungsspalten legen sie so an. Beim Laden
  füllen nur Remarks diese Felder; jede andere Description erscheint als
  eigenes Kind mit eigenem Typ.
- **Paket/Schema/Klasse gewählt:** Überschrift und alles darunter, was
  Dokumentation hat; Leeres fällt weg.

Code: `composables/documentation.ts` (Sektionen bauen, Tabellenansicht),
`components/DocSection.vue` (rekursiv, Streifen), `CwmDocumentation.vue`,
`CwmEditorTab.vue`. Test: `__tests__/documentation.spec.ts`.

## Spaltentabelle nach PH-8 (2026-10-09)

Die Spalten einer Table zeigt `components/ColumnsTable.vue` nach dem
Pflichtenheft (`spec-driven/gene-cwm/cwm-editor.pflichtenheft.xmi`, PH-8):
Kopfspalten Name, Typ, PK, Null, Description; Fremdschlüssel als „→ Ziel“
hinter dem Namen. Spaltenname und FK-Ziel wählen das Objekt im Baum.
Test-IDs nach PH-C1: `cwm.Editor.ContextView.ObjectRow@<Klasse>-<Name>.Row.Body.Columns`,
je Zeile `….Row@<Spaltenname>`. Offen aus PH-8: Inline-Bearbeitung, Spalte
anlegen und duplizieren über das Aktionsmenü der Table.

## Kontextansicht nach Pflichtenheft, Schritt 1 (2026-10-09)

Die Mitte des Tabs ist jetzt die Kontextansicht (`CwmContextView`), nicht mehr
die Dokumentationsansicht:

- **PH-1:** eine `ObjectRow` je Objekt unter dem Kontextobjekt, Tiefensuche
  über `eContents()`. Columns einer Table und Descriptions, die die Table
  schon zeigt (ihre eigene und die ihrer Spalten), bekommen keine eigene Zeile.
  Das Kontextobjekt ist anfangs der Container des gewählten Objekts; liegt eine
  Auswahl außerhalb, wandert der Kontext zu deren Container.
- **PH-2:** links je Vorfahr eine Linie (`Line@<slug>`, `data-level`), außen
  `Line@context` (`data-level -1`), außen kräftiger, innen heller; Hover nennt
  Klasse, Name, Ebene, Eltern. `Toggle` (+/−, `aria-expanded`) klappt den
  Teilbaum.
- **PH-5:** `Row.Body` mit `Fields` (gesetzte Attribute, nur lesend) und
  `TextView` (Text der Description bzw. der eigenen Description der Table),
  bei Tables dazu `Columns` (PH-8).
- **PH-6:** Kopfzeile mit hierarchischem Breadcrumb (setzt den Kontext),
  Ablauf-Breadcrumb der gewählten Objekte, Sprüngen oben/zurück/vor
  (Container bzw. Geschwister, auf oberster Ebene in der Resource) und
  „Als Kontextobjekt setzen“.
- **PH-4:** `Row.RightRail` mit `Validation` und `Actions` nur als Platzhalter.
- Test-IDs nach PH-C1 an allen Boxen, dazu `data-wire-kind` wie im Wireframe.


## Kontextansicht, Schritt 2: Zeileninhalt (2026-10-09)

`Row.Body` enthält jetzt in dieser Reihenfolge: `Diagram`, `Fields`,
`TextView`, `Columns` (nur Table), `References`.

- **PH-10 Diagram:** für Klassen aus der Registry `ui.cwm-editor.diagrams`
  (`composables/diagrams.ts`; Catalog, Schema, Table, View, Column, Index,
  Trigger, SQL-Datentypen, PrimaryKey, ForeignKey, Class, Association,
  Generalization). Erste Stufe nur der Name; `Diagram.Expand` vergrößert auf
  das ganze Fenster mit Werkzeugleiste.
- **PH-7 Fields (Teil 1):** alle einwertigen Attribute inline bearbeitbar –
  Text, Zahl, Ja/Nein, Enum-Literale. Ungesetzte erst nach „alle anzeigen“.
  Noch nicht: Vorschlagswerte, UI-Defaults und Ausblendungen aus einer
  Overlay-Resource.
- **FR-2.5/CON-2.5 TextView:** Text der Description (bzw. der eigenen
  Description einer Table), gerendert nach Typ – Markdown (marked +
  DOMPurify), HTML (DOMPurify), Plain Text als Absätze, Mermaid als Diagramm (siehe unten).
  „Bearbeiten“ schaltet auf den Editor mit Typauswahl. Die Darstellung hängt
  am Attribut `type` der Description (`markdown`, `html`, `mermaid`, `plaintext`);
  andere Werte (ältere Daten: doc/inline) oder keiner heißen: am Text
  erkennen. Beim Speichern wird der Typ in `type` geschrieben.
- **PH-8 Columns:** Name, Typ (SQL-Datentypen des ResourceSets), PK (legt den
  PrimaryKey bei Bedarf an), Null, Description (legt eine Column-Description
  an, wenn keine da ist) inline bearbeitbar.
- **PH-9 References:** letzter Block mit Trennlinie, kleinere Schrift; je
  Description, Document, ResponsibleParty, Measurement, ChangeRequest, die per
  `modelElement` auf das Objekt zeigen, eine Zeile (Name, Pfad, Description,
  Typ), Tooltip mit den Daten, Klick wählt das Objekt. „+ Referenz“ öffnet ein
  Auswahlfenster (Filter, Mehrfachauswahl) und trägt das Objekt in
  `modelElement` ein. Der Rückwärtsindex wird je Modellversion einmal gebaut.
- Die alte Dokumentationsansicht (`CwmDocumentation`, `DocSection`) ist entfernt.


## Kontextansicht, Schritt 3: rechte Spalte (2026-10-09)

`Row.RightRail` hat genau zwei Kinder, `Validation` und `Actions` (PH-4; die
Referenzen stehen seit CR-1 im Body, PH-9).

- **Validation:** Badge „OCL ✓“, „OCL ! n“ (Warnungen) oder „OCL ✗ n“
  (Fehler) aus den Befunden des Dienstes `gene.problems` für dieses Objekt;
  Tooltip mit den Meldungen. Klick validiert das Objekt neu
  (`validateObject`); das Ergebnis ersetzt für dieses Objekt die Befunde.
- **Actions:** Menü aus der Registry `ui.cwm-editor.actions`
  (`composables/actions.ts`), je Aktion `appliesTo`, optional `enabled` und
  `confirm`. Eingebaut: Table – „Spalte hinzufügen“, „Spalte duplizieren“
  (die gewählte Spalte der Table, sonst die letzte; Werte und Typ werden
  kopiert, Name `<name>_kopie`); Description – „Sub-Description anlegen“,
  „Geschwister-Description anlegen“ (direkt dahinter); alle – „Validieren“,
  „Als Kontextobjekt setzen“ (mit Kindern), „Löschen“ (mit Rückfrage im Menü).
  Neue Objekte werden gewählt.
- **Anlegen:** `composables/creation.ts` – Fabrik des definierenden Pakets,
  Einfügen in die Containment-Liste (optional an Position), danach xmi:id
  über `assignXmiId` des Instanzbaums (keine für Klassen mit ID-Attribut).
  Auch PrimaryKey und Column-Description aus Schritt 2 laufen jetzt
  darüber.

Bekannt: Gleichnamige Objekte derselben Klasse (z. B. zwei „Neue
Beschreibung“) bekommen nach PH-C1 dieselbe Test-ID.


## Kontextansicht, Schritt 4: Tree folgt dem Hauptbereich (2026-10-09)

- **PH-3:** Die Kontextansicht meldet beim Scrollen (je Frame höchstens
  einmal) das Objekt der obersten Zeile unterhalb der Kopfzeile
  (`top-object`). Der Tab reicht es an den Instanzbaum weiter.
- `InstanceTree` (ui-instance-tree) hat dafür zwei optionale Props, ohne
  CWM-Wissen: `nodeTestId(object)` setzt `data-testid` und `data-depth`
  (Containment-Tiefe) je Eintrag; `currentObject` markiert einen Eintrag
  ohne ihn zu wählen (`aria-current="true"`), klappt seine Vorfahren auf und
  scrollt ihn in Sicht. Blendet ein Ansichtsfilter das Objekt aus, wird der
  nächste sichtbare Vorfahr markiert.
- Test-IDs `cwm.Editor.Tree.TreeItem@<Klasse>-<Name>`; der Tree hat keine
  `.Line@`-Elemente.

Hinweis: Welche Typen der Tree zeigt, bestimmt weiterhin der Ansichtsfilter
des Workspace; PH-3.b (alle Objekttypen) gilt nur ohne Filter.


## Feldvorgaben als eigenes Modell (CR-2, 2026-10-09)

PH-7 nimmt Vorschlagswerte, UI-Defaults, Backend-Defaults und Ausblendungen
nicht aus einem UIModelOverlay, sondern aus einem eigenen, zum CWM
orthogonalen Metamodell (ChangeRequest CR-2 im Pflichtenheft):

- `packages/cwm-editor/model/fielddefaults.ecore`, nsURI
  `http://gene/cwm/fielddefaults/1.0`: `FieldDefaults` mit `FieldRule`s –
  `targetClass` (EClass), `includeSubclasses` (gilt dann auch für alle
  erbenden Klassen), `attribute` (EAttribute oder EReference – bei Referenzen wirkt nur `hidden`), `suggestions`, `uiDefault`,
  `backendDefault`, `hidden`. Registriert beim
  Aktivieren in der zentralen `EPackageRegistry`.
- Instanzen: alle `*.fielddefaults.xmi` des Workspace, geladen beim Aktivieren
  und bei `gene:workspace-loaded`; zusätzlich über den Service
  `ui.cwm-editor.fielddefaults` (`addFieldDefaultsFromXmi`). Abgleich über
  nsURI und Namen, auch bei nicht aufgelösten Proxys; die spezifischste Klasse
  gewinnt. Beispiel: `packages/cwm-editor/examples/cwm.fielddefaults.xmi`.
- Wirkung: `Fields` blendet `hidden`-Attribute bis „alle anzeigen“ aus (Marke ◌),
  zeigt ungesetzte Attribute mit `uiDefault` als Platzhalter (nie geschrieben)
  und bietet `suggestions` als Auswahlliste bei freier Eingabe. `createIn`
  schreibt die `backendDefault`s in jedes neue Objekt.

### Feldregeln in der Workspace-Datei (2026-10-30)

Die Regeln liegen nicht mehr in eigenen Dateien, sondern in der `.wsp`:
`EditorConfig.fieldRules` mit `FieldRule` (`learn/fennec-generic-ui.ecore`).
Klasse und Attribut stehen als Namen drin (`classNsUri`, `className`,
`attributeName`), nicht als Referenz – die Datei liest sich ohne aufgelöstes
Metamodell.

- **Geltung:** `instanceSource` verweist auf eine `InstanceSource` der `.wsp`;
  gesetzt gilt die Regel nur für diese Resource, ungesetzt im ganzen Workspace.
  Die nähere Regel gewinnt: für dasselbe Attribut schlägt die Resource-Regel
  die Workspace-Regel, innerhalb einer Geltung die speziellste Klasse. Der
  Kopf (`head`) ist je Klasse und Geltung eindeutig.
- **Dialog:** Spalte „Gilt für“ mit Workspace und den Instanzquellen; die
  Resource, aus der der Dialog geöffnet wurde, steht auch dann zur Wahl, wenn
  der Workspace sie noch nicht führt – beim Wählen wird sie als `InstanceSource`
  eingetragen. „Speichern“ schreibt die Workspace-Datei.
- **Ältere Workspaces:** `*.fielddefaults.xmi` werden beim Laden des Workspace
  in die `.wsp` übernommen (als Workspace-Regeln, ohne Dubletten), die `.wsp`
  wird geschrieben und die Dateien werden gelöscht (`deleteFile` im
  Dateisystemdienst, nur lokale Ordner). Klappt das nicht, gelten sie weiter
  so wie sie sind.
- **Codegen:** `src/generated/fennecui` kommt wieder aus `npm run generate`
  (`@emfts/codegen` 0.0.2-next.13). Das Generat spricht `EList` statt Arrays
  und liefert `editorBindings` und `fieldRules` selbst; der Laufzeit-Fixup
  (`editorConfigFixup.ts`) ist damit weg.

## Mermaid-Darstellung (2026-10-09)

- Abhängigkeit `mermaid` (^12.1.0) im Plugin `cwm-editor`; geladen erst beim
  ersten Mermaid-Text (`composables/mermaid.ts`).
- `securityLevel: 'strict'` (keine Skripte, keine Klicks, HTML-Labels
  kodiert), daher darf das SVG direkt in die Seite. Thema folgt dem Dark Mode
  von GenE (`dark-theme` an `<html>`).
- Fehler im Text: Meldung von Mermaid und der Quelltext; Reste eines
  fehlgeschlagenen Renderns werden aus dem DOM entfernt.
- Texttyp beim Bearbeiten (CON-2.5): Er folgt dem Text, solange er nicht
  bewusst gewählt ist – also wenn er nicht gespeichert ist oder dem erkannten
  Typ entspricht. Eine Auswahl im Editor hält ihn fest.

Offen: Daanse-Validierungen im Menü (sobald Daanse sie anbietet), ein Editor
für Feldregeln (bis dahin Instanz-Editor oder XMI).

## Overview (Glossar-Ansicht, 2026-10-15)

Anforderung: `Glossar-Ansicht.md` (Stand 13.10.2026).

- Schalter **Overview** im Kopf der Kontextansicht blendet die Glossar-Ansicht als Splitscreen ein (`GlossaryView.vue`, `composables/glossary.ts`).
- Classifier-Filter: mehrere Classifier als Chips; „mit erbenden Klassen" nimmt die Unterklassen dazu.
- Tabelle: Spalte „Klasse", dann eine Spalte je einwertigem Attribut (je definierender Klasse einmal), allgemeinste Klasse zuerst (`name` vorn). Durch Feldregeln ausgeblendete Attribute erscheinen zunächst nicht; im Menü „Spalten“ stehen sie grau mit ◌ und lassen sich einschalten. `body` bleibt draußen.
- Zellen von Attributen, die das Objekt nicht hat, sind grau hinterlegt; leere Werte bleiben weiß.
- Klick auf den Spaltenkopf öffnet wie in einer Tabellenkalkulation ein Dropdown: Sortierung (auf-/absteigend, leere Zellen immer am Ende, Zahlen numerisch), alle Werte der Spalte (mit Anzahl, „(leer)“ für leere Zellen) zum An-/Abhaken und ein Freitextfeld „enthält …“; ist Freitext gesetzt, filtert er allein (unabhängig von den Haken). Filtert alles weg, bleiben die Spaltenköpfe stehen. Die Werteliste berücksichtigt die Filter der anderen Spalten; gefilterte Spalten sind im Kopf markiert, die Fußzeile zeigt „x von y Einträgen“.
- Spalte „Pfad“ (nach „Klasse“): die Container von der Wurzel bis zum Objekt als Breadcrumbs, jeder springt zu seinem Objekt; sortier-/filterbar, im Spaltenmenü abschaltbar.
- Zellen wie in einer Tabellenkalkulation: Klick wählt (Pfeiltasten bewegen), Doppelklick/Enter/F2 bearbeitet wie die Felder der Kontextansicht (`fieldFor` aus `rowContent.ts`: Text mit Vorschlagswerten, Zahl, Ja/Nein, Enum), Esc bricht ab. Ziehen mit gedrückter Maus, Umschalt+Klick oder Umschalt+Pfeil wählt einen Bereich (ein Rahmen um den ganzen Bereich), Strg+Klick einzelne Zellen dazu, Strg+A die ganze Spalte. Strg+C kopiert die Auswahl tabulatorgetrennt (wie Tabellenkalkulationen), Strg+V schreibt einen Wert in alle gewählten Zellen bzw. legt einen kopierten Block ab der linken oberen gewählten Zelle ab – jeweils nach Prüfung (`checkAttributeText`); passt der Wert nicht (keine Zahl, kein Literal, Klasse/Pfad, Attribut fehlt, nicht änderbar), erscheint eine Warnung.
- Sprung über das Pfeil-Icon am Zeilenanfang (wie Auswahl im Baum); das ausgewählte Objekt ist markiert.
- „CSV“ exportiert die Tabelle wie angezeigt (gefiltert, sortiert, nur eingeschaltete Spalten inkl. Klasse/Pfad) als `overview-<Classifier>.csv`: Semikolon-getrennt, UTF-8 mit BOM, damit Excel Umlaute richtig öffnet.
- Teilung nebeneinander/untereinander umschaltbar, Trenner verschiebbar; offen/Teilung/Anteil im `localStorage`.

## Responsible Party als Visitenkarte (2026-10-16)

- Eine ResponsibleParty zeigt oben im Zeilenkörper eine Visitenkarte (`RowContactCard.vue`, `composables/contactCard.ts`): Initialen, Name, Zuständigkeit (`responsibility`) und je Contact die E-Mails (mailto), Telefonnummern (tel), Adressen (Location) und Web-Links (ResourceLocator), jeweils mit Art.
- Contacts und ihre Teile, die die Party enthält, bekommen keine eigenen Zeilen mehr; untergeordnete Responsible Parties schon.
- Stift auf der Karte: Werte direkt bearbeiten, Teile entfernen (×), „+ E-Mail / Telefon / Adresse / Web“, „+ Kontakt“. Neue Teile liegen in der Party und werden mit dem Contact verknüpft; der Hauptwert ist zugleich ihr Name.
- Rückweg: In „Siehe auch“ eines Elements stehen die Responsible Parties, die es als `modelElement` nennen, mit Personen-Icon; Hover zeigt ihre Visitenkarte (ohne Bearbeiten), Klick wählt die Party.

## Grants (daanse rolap.mapping, 2026-10-19)

- Kein eigenes UI-Element für Grants: Sie erscheinen über die Responsible Party.
  - An der Responsible Party: Rubrik „Zugriffe“ mit den Grants der AccessRoles, die sie enthält (eingerückt: Katalog → Cube/Dimension/Hierarchie, Schema → Tabelle → Spalte), Zugriff (`all`/`none`/`custom` …) per Auswahl änderbar (`RowGrants.vue`).
  - Am Objekt (Schema, Tabelle inkl. Spalten, Cube, Dimension, Hierarchie): die Party steht unter „Siehe auch“ mit „Zugriff“ und farbigem Zugriffswert; Hover zeigt ihre Visitenkarte.
  - AccessRoles außerhalb einer Party (z. B. im ROLAP-Katalog) zeigen ihre Grants ebenso in ihrer Zeile.
- Anlegen wie überall über „+“ in der Struktur: in der Grant-Tabelle je Zeile „+ Schema/Cube/Tabelle/Spalte/Dimension/Hierarchie“ (Ziel aus dem Passenden gewählt) und ×; „+ Katalog-Grant“.
- Assistent „+ Zugriff“ (`GrantDialog.vue`, `grantForParty` in `grants.ts`): an der Party (Objekt wählen) oder unter „Siehe auch“ eines Schemas/einer Tabelle/Spalte/eines Cubes (Party wählen), dazu der Zugriff. **Designentscheidung (Stefan, 19.10.2026, 10:45):** Über den Assistenten angelegte Grants liegen immer unter der gewählten Responsible Party – in deren erster AccessRole (sonst neu angelegt, benannt nach der Party); fehlende Zwischen-Grants (Katalog, Schema, Tabelle) entstehen als `custom`. Über Baum oder „+“ kann der Nutzer Grants auch anders ablegen.
- Testdaten in UDP_MIT_ORM: Rollen Administration, Sachbearbeitung Kataster, Öffentlichkeit (Default-Rolle) im ROLAP-Katalog Liegenschaftskataster.

## Laden der Kontextansicht (2026-10-19)

- Die Zeilen werden in Portionen gezeichnet (erst 12, dann je 10 pro Frame). Die ersten erscheinen sofort, am Ende zeigt eine mitlaufende Fortschrittszeile „Lade Einträge … x von y“ mit Balken.
- Eine Auswahl weiter unten zeichnet sofort bis zu ihrer Zeile und springt dann dorthin; eine Auswahl während der Ladeanimation wird nach dem Laden nachgeholt.

## Privileges nach privilege.ecore (2026-10-19)

Grundlage: daanse `resource.relational.privilege/model/privilege.ecore` (im Workspace unter `model/privilege.ecore`, in der `.wsp` registriert). Träger ist die Responsible Party selbst, das Privileg ist ihr `ownedElement`: `TablePrivilege` (Aktion SELECT/INSERT/UPDATE/DELETE/REFERENCES auf Table/View, optional auf Spalten eingeschränkt), `ProcedurePrivilege` (EXECUTE), `RolePrivilege` (Mitgliedschaft); dazu `grantable` (WITH GRANT OPTION) und `grantor`. Logik in `composables/privileges.ts`.

- Abschnitt „Privileges“ (`RowPrivileges.vue`) an Tabelle, View, Spalte (Privileges der Tabelle, die die Spalte abdecken) und Prozedur: Responsible Party mit Pfad (Hover: Visitenkarte), Aktion (änderbar), Spalten („alle“ = ganze Tabelle), „weitergeben“, × entfernt. An einer Responsible Party: ihre Privileges mit Objekt; als eigene Zeilen erscheinen sie nicht mehr.
- „+ Privileg“ (`PrivilegeDialog.vue`): Spalten (ganze Tabelle oder Auswahl; bei einer Spalte vorbelegt) und „darf weitergeben“ für alle; Tabelle aller Responsible Parties mit Pfad, vorhandene Rechte gestrichelt/grau, zu vergebende Aktionen als Umschalter; Responsible Parties legt der Dialog nicht an – sie werden ausschließlich in ihrer eigenen Sektion gepflegt. Je angehakter Party ein Privileg pro Aktion; gleiche vorhandene Privileges werden nicht doppelt angelegt.
- Modellierung (Entscheidung 2026-10-19): Eine Responsible Party mit Privileges ist eine **Person**, die die Privileges direkt trägt – keine Rollen-Ebene, kein PUBLIC. Organisationseinheiten (TLBG, Datenbankadministration …) sind Responsible Parties, die Personen enthalten.
- Der Assistent zeigt je Zeile die Namen der vorhandenen Privileges (grau) und der anzulegenden („+ SELECT flurstueck (uuid)“, `privilegeName`).
- Die rolap-Zugriffs-Grants (AccessRole …) bleiben für den OLAP-Teil (`RowGrants.vue`), „Siehe auch“ zeigt keine Grants mehr.

## Feldregel-Auge, Kinder eingeklappt, Nummerierung (2026-10-23)

- **Auge** neben jedem Attribut und jeder Referenz (beim Überfahren, neben ⚙): blendet das Feld per Feldregel für die Klasse des Elements und alle erbenden Klassen aus (`includeSubclasses`, `hidden`); bei ausgeblendeten (mit „alle anzeigen“ sichtbaren) Feldern zeigt es wieder an. Die Regel wird angelegt oder angepasst (workspaceweit) und die Workspace-Datei gespeichert (`setFieldHidden` in `fieldDefaults.ts`).
- **Tagged Values** als Einstellungen im Modell (`composables/taggedValues.ts`, CWM `ModelElement.taggedValue`); TaggedValues erscheinen nicht als Zeilen.
  - `gene.children = collapsed`: Kinder zuerst eingeklappt (Standard ausgeklappt, ohne Tag). Gilt beim ersten Anzeigen und bei Änderung des Tags; manuelles Auf-/Zuklappen bleibt.
  - `gene.numbering`: `restart` (Ebene beginnt neu bei 1), `deeper` / `higher` (Element samt Teilbaum eine Ebene tiefer/höher nummeriert), `none` (Element samt Teilbaum ohne Nummer, zählt nicht mit); ohne Tag normal.
- Rechte Spalte schmal: OCL als kleiner Punkt (grün; orange/rot mit Anzahl, Befunde im Tooltip, Klick validiert), „⋮“ öffnet ein Dropdown mit den Aktionen und den Einstellungen „Kinder zuerst: ausgeklappt/eingeklappt“ (bei Elementen mit Kindern) und „Nummerierung: …“ (bei eingeschalteter Nummerierung).
- **Nummerierung** per Schalter „Nr.“ im Kopf der Kontextansicht (im Browser gemerkt): Gliederungsnummern 1, 1.1, 1.1.1 rechts in der Namenszeile vor „alle anzeigen“; die Zählung beginnt beim obersten Element (Kontextobjekt = 1, weitere oberste Elemente 2, 3 …); die Nummern hängen nicht vom Einklappen ab (`outlineNumbers`).

- Heller Modus: Abstufung der Ebenen-Karten auf 0,9 % verringert (vorher 2 %).

## Skeletons beim Laden (2026-10-23)

- Kontextansicht: statt Spinner Platzhalter-Zeilen (`RowSkeleton.vue`) – eingerückt wie ein kleiner Baum, Icon, Titel, Textzeilen, schimmernd. Beim schrittweisen Zeichnen stehen unter den fertigen Zeilen drei Platzhalter mit der Einrückung der nächsten Zeilen (über der Fortschrittsanzeige).
- Diagramm: statt „Diagramm wird gezeichnet …“ schimmernde Kästen an Stelle der Knoten.
- Bei `prefers-reduced-motion` ohne Animation.

## Dialoge im GenE-Stil (2026-10-23)

- „Neues Kind / Neues Element“ (`CreateChildDialog.vue`) und „Feldregeln“ (`FieldRulesDialog.vue`) nutzen die PrimeVue-Komponenten von GenE (`Dialog`, `Dropdown`, `InputText`, `Checkbox`, `Button` aus `tsm:primevue`) und das Layout der Klassenauswahl des Instanzbaums: Suche, Liste mit Icon, Name und Paket, Zähler.
- Feldregeln: Suche über die Regeln, Werte direkt in der Tabelle bearbeitbar, „Neue Regel“ mit filterbaren Dropdowns für Klasse und Attribut.

## Eingeklappte Kinder als Köpfe (2026-10-23)

- Ein eingeklapptes Element zeigt seine direkten Kinder nur als Kopf (Titel und Typ, ohne Inhalt und rechte Spalte); deren Nachfahren sind ausgeblendet (`rowMode` in `contextView.ts`: full / head / hidden).
- Jedes Kind lässt sich einzeln auf- und zuklappen (Chevron vor dem Namen); aufgeklappt zeigt es sich vollständig samt Teilbaum.
- Alle auf einmal: an der ersten Kind-Zeile auf der Linie des Elternelements „−“ (alle zu Köpfen) bzw. „+“ (alle aufklappen).
- `gene.children = collapsed` startet entsprechend mit Köpfen.

## Modellierungsmodus (2026-11-03)

Plan: `cwm-modellierung-plan.md`. Der CWM-Tab hat zwei Modi auf demselben
Dokument, umschaltbar im Kopf („Dokumentation | Modellierung“,
`cwm.Editor.Mode`) und im Menü „cwm-editor“; der Modus bleibt im Browser.

- **Modellierung** (`ModelingView.vue`): links das Diagramm des
  Kontextobjekts (`CwmDiagram`, gewähltes Element als Hauptobjekt; Klick
  wählt, Doppelklick auf einen Knoten mit Kindern macht ihn zum Kontext),
  rechts die Struktur des gewählten Elements (`ModelingStructure.vue`): Kopf
  mit Icon, Name (Stift oder Doppelklick), Klasse, OCL-Punkt und Auge für
  ausgeblendete Felder; dann Felder, Mapping-Tafel, Spalten, Attribute/Enden,
  Kinder (`ChildrenTable.vue`: je Containment-Feature ein Block mit „+“,
  Doppelklick setzt den Kontext) und Referenzen. Teilung neben-/untereinander
  mit Trenner, im Browser gemerkt. Ist die Datei der Kontext, bietet die
  Diagrammfläche die Wurzelelemente zur Wahl an.
- **Gemeinsam** (`tabState.ts`): Kontextobjekt und Ablauf-Breadcrumb gehören
  dem Tab; ein Wechsel behält die Stelle im Modell. Das Glossar steht in
  beiden Modi zur Verfügung.
- **Herausgelöst:** `editingProvider.ts` stellt das `CWM_EDITING` beider
  Ansichten (Ändern, Indizes je Version, Validierung, Anlege-Hook, Löschen);
  `ContextHeader.vue` ist die Kopfzeile beider Ansichten; `splitPane.ts` die
  Teilung (auch die des Glossars). `DiagramRenderer` meldet `open` bei
  Doppelklick; `CwmDiagram` nimmt `highlight` und reicht `open` weiter.
- Menü: „Alle minimieren/maximieren“, „Nur Köpfe“ und „Nummerierung“ sind im
  Modellierungsmodus ausgegraut.

## Offen / nächste Etappen

- **Relational:** Katalog → Schema → Tabelle → Spalte als Domänenbaum und
  Formulare (Spalten anlegen, Schlüssel zuordnen).
- **ROLAP:** Cube, Dimension, Hierarchie, Level, Measure; Quellen auf Tabellen.
- **Standard-Ansicht:** Soll die CWM-Ansicht für CWM-Dateien Standard werden?
  Der Wurzel-nsURI einer `xmi:XMI`-Datei ist `http://www.omg.org/XMI`, daher
  greift `nsURIs` dort nicht — bräuchte eine Erkennung über die genutzten
  Pakete.
- Descriptions **anlegen** (neue Kapitel/Absätze) direkt aus der Mitte heraus.
