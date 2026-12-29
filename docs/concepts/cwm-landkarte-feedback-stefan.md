# Feedback Stefan zur CWM-Landkarte

Stand: 2026-11-03. Bezieht sich auf den Prototyp der Landkarte
(`packages/cwm-editor/src/map/`, Plan in `cwm-modellierung-plan.md`,
Abschnitte „Aspekte, Modellierungspfad und Landkarte“ ff.).

Das Feedback kam mündlich und wurde diktiert. Wo das Diktat unklar war, steht
die Lesart dabei; sie ist vor der Umsetzung zu bestätigen.

## 1. Keine Reihenfolge, alle Aspekte gleichwertig

Die Reihenfolge der Stationen ist im Grunde irrelevant und kann wegfallen.
Jeder Aspekt wird gleichwertig betrachtet.

Folgen für die Landkarte:

- Kein Pfad mit nummerierten Stationen und keine Verbindungslinie.
- Kein „Nächster Schritt“, der eine Reihenfolge unterstellt.
- Die Karten stehen nebeneinander als gleichrangige Aspekte, jede mit Stand,
  Bedingungen und Absprung in ihren Editor.

*Lesart:* diktiert war „Die Seite [ist im] Grunde genommen irrelevant. Wir
können weglassen …“. Gemeint ist vermutlich die Reihenfolge, nicht die Seite
als Ganzes, weil die Aspekte selbst im Weiteren verfeinert werden.

## 2. Aspekte neu geschnitten

| Bisher | Neu | Inhalt |
|---|---|---|
| Rahmen | **Handbuch** | Beschreibungen als Handbuch (Kapitel, Abschnitte) |
| Rahmen | **Taxonomie** | Business Nomenclature: Glossare, Taxonomien, Begriffe, Konzepte |
| Fachklassen | **Klassen** | Klassen, Attribute, Beziehungen |
| Datenbanken | Datenbanken | relationale Schemas, Tabellen, Spalten, Schlüssel (unverändert) |
| Transformationen | **ORM-Mapping** | ORM-Abbildung, einschließlich des Daanse-ORM-Mappings |
| Auswertung | **Daanse ROLAP-Mapping** | Kataloge, Cubes, Dimensionen, Hierarchien des Daanse-ROLAP-Mappings |
| — | **Verantwortliche** (neu) | Responsible Parties mit ihren Karteikarten für die Kontaktansicht |
| Architektur | Architektur | mit den Unterpunkten **Hardware** und **Software** |
| Fertigstellen | **entfällt** | Prüfungen verteilt, siehe unten (Entscheidung 2026-11-03) |

*Lesarten:* „Dance“ ist Daanse; „Detektor“ ist Architektur; „Karteikarten“
sind die Visitenkarten der Responsible Parties (`RowContactCard.vue`).

Die Prüfungen von „Fertigstellen“ wandern in die Aspekte, zu denen sie
gehören (Entscheidung 2026-11-03):

- **Beschriebene Elemente → Handbuch:** Pakete, Klassen, Schemas, Tabellen
  und Cubes haben eine Beschreibung.
- **Elemente mit Verantwortlichem → Verantwortliche:** Schemas, Tabellen und
  Cubes haben eine Responsible Party.

## 3. Optionale Aspekte

Zusätzlich wählbar, nicht in jedem Projekt nötig:

- **Change Requests** (`warehouseoperation:ChangeRequest`)
- **Measures** (`warehouseoperation:Measurement`)
- **Dokumente** (`businessinformation:Document`)

Diese gehören zur Auswahl „Was gehört zum Projekt“ im Startassistenten und am
Zahnrad der Landkarte; abgewählt erscheinen sie nicht.

## 4. Architektur: Hardware und Software

Der Aspekt Architektur bekommt zwei Unterpunkte:

- **Hardware:** Standorte, Maschinen (`Site`, `Machine`)
- **Software:** Softwaresysteme, Komponenten, Datenmanager und -anbieter
  (`SoftwareSystem`, `DeployedComponent`, `DeployedSoftwareSystem`,
  `DataManager`, `DataProvider`)

Offen ist, ob das zwei Karten werden oder eine Karte mit zwei Abschnitten.

## 5. Aspekte gruppiert (Nutzer, 2026-11-03)

Die Landkarte gruppiert Aspekte; eine Gruppe ist eine Karte mit
Unterpunkten:

- **Architektur:** Hardware, Software (siehe 4).
- **Files:** Dokumente (`businessinformation:Document`), XML (`xml`-Paket:
  Schema, ElementType …), Records (`record`-Paket: RecordDef, Field …).

Damit wandert „Dokumente“ aus den optionalen Aspekten (3) in die Gruppe
Files.

## Offene Fragen

- Gibt es weiterhin einen Gesamtstand in Prozent, oder nur den Stand je
  Aspekt?
- Welche Aspekte sind Pflicht, welche optional? Vorschlag: Pflicht ist keiner,
  vorausgewählt sind Handbuch, Klassen, Datenbanken; optional sind Change
  Requests, Measures, Dokumente.
- Welcher Editor gehört zu Taxonomie, Verantwortliche und den optionalen
  Aspekten? Bis eigene Editoren da sind, wäre es die CWM-Dokumentation.

## Umsetzung (2026-11-06)

Umgesetzt in `packages/cwm-editor/src/map/` (`stations.ts`, `CwmMapTab.vue`,
`StartAssistant.vue`):

- **Keine Reihenfolge:** Pfad mit Nummern, Verbindungslinie und „Nächster
  Schritt“ sind entfernt. Die Karten stehen gleichrangig nebeneinander.
- **Aspekte:** Handbuch, Taxonomie, Klassen, Datenbanken, ORM-Mapping,
  Daanse ROLAP-Mapping, Verantwortliche, Architektur (Hardware, Software);
  optional Change Requests, Measures und Files (Dokumente, XML, Records).
- **Gruppen:** Architektur und Files sind je eine Karte mit ihren Unterpunkten
  nebeneinander; jeder Unterpunkt hat Stand, „Fertig, wenn …“, Zahlen,
  Lücken und seinen Absprung.
- **Fertigstellen entfällt:** „beschrieben“ prüft das Handbuch, „hat einen
  Verantwortlichen“ der Aspekt Verantwortliche.
- **Projektauswahl:** Ohne Tag gelten alle nicht-optionalen Aspekte;
  optionale werden im Startassistenten oder am Zahnrad dazugenommen.
  Abgewählte Aspekte erscheinen nicht auf der Landkarte; eine Gruppe
  erscheint, solange einer ihrer Unterpunkte dazugehört.
- **Absprung:** Klassen → CWM-Modell, Verantwortliche → CWM-Verantwortliche,
  alle übrigen vorerst → CWM-Dokumentation.
- **Gesamtstand in Prozent** bleibt vorerst (offene Frage oben).
- Regeln, die neu sind: Begriff und Konzept haben eine Definition;
  Komponente läuft auf einer Maschine (Containment in der Maschine zählt);
  Change Request nennt ein Element; Messwert hat einen Wert; Dokument hat
  eine Fundstelle; Satzart hat Felder.
