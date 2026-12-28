# NeroSwitch – Prüfbericht Word/Excel/PowerPoint (28.12.2026)

## Kurzfassung

**Der verlangte Test in echtem Microsoft Word, Excel und PowerPoint wurde nicht durchgeführt.**
Diese Programme sind auf dem Entwicklungsrechner nicht installiert (siehe „Prüfumgebung“).
Eine legale kostenlose Desktop-Version von Word/Excel/PowerPoint gibt es nicht; die kostenlosen
Microsoft-365-Apps sind Web-Apps mit Microsoft-Konto.

Stattdessen wurden die von NeroSwitch erzeugten Dateien geprüft mit:

1. **Microsoft Open XML SDK 3.1.1** (`OpenXmlValidator`, Zielversion Office 2019) – dem
   Microsoft-Werkzeug für OOXML-Schema- und Paketfehler – und einer Strukturanalyse,
2. eigener XML-/Paketinspektion der ZIP-Inhalte,
3. Sichtung der Exporter (`NeroText/src/core/docx.ts`, `NeroTabelle/src/core/xlsx.ts`,
   `NeroSlides/src/pptx.ts`),
4. OpenOffice 4.1.17 (Ersatz, kein vollwertiger Ersatz für Office; siehe unten).

**Ergebnis:** Im ersten Lauf war XLSX schema-gültig (0 Fehler); DOCX hatte Schemafehler in der
Reihenfolge der Zeichenformatierung bei kombinierten Formaten; PPTX hatte einen Paketfehler,
sobald Folien Notizen haben. **Beide Fehler wurden am 28.12.2026 behoben** (siehe „Nachtrag“
unten); die Nachprüfung mit demselben Validator meldet für alle 8 Proben **0 Fehler**. Dazu
fehlen weiterhin mehrere Funktionen (Details unten). Ob Word, Excel oder PowerPoint bei den
früheren Fehlern einen Reparaturdialog gezeigt hätten und wie die Dateien real dargestellt
werden, ist **nicht geprüft** – die Aussagen dazu stammen aus dem Validator bzw. der
Spezifikation, nicht aus Office.

## Nachtrag 2 – Release 2.0.3 (28.12.2026)

Mit Release 2.0.3 (Launcher, NeroText, NeroTabelle, NeroSlides) wurden weitere Lücken geschlossen
und erneut mit dem Open XML SDK 3.1.1 (`OpenXmlValidator`, Office 2019) geprüft. **Echtes
Word/Excel/PowerPoint bleibt ungeprüft** (nicht installiert).

- **DOCX (NeroText 2.0.3):** externe Hyperlinks als `w:hyperlink` mit Beziehung
  (`TargetMode="External"`), Seitenumbrüche als `w:br w:type="page"`, echte Word-Listen über
  `word/numbering.xml` (`w:numPr`, bullet/decimal, verschachtelt, je Liste eigene `w:num`),
  Tabellenkopfzellen (`th`) fett, `docProps/core.xml` (Titel, Autor). Der Import erkennt
  Hyperlinks, echte Listen (bullet/decimal) und Seitenumbrüche.
- **XLSX (NeroTabelle 2.0.3):** korrekte Präfixe `_xlfn._xlws.FILTER` und `_xlfn._xlws.SORT`;
  dynamische Formeln mit `cm="1"`, `<f t="array" ref="…">` (Spill-Bereich aus der Engine) und
  `xl/metadata.xml` (XLDAPR, Content Type, Beziehung); gecachte Spill-Werte als Zellen;
  definierte Namen (`definedNames`, inkl. `_xlnm._FilterDatabase`); fixierte Zeilen/Spalten
  (`pane`); AutoFilter mit Kriterium; Datenüberprüfung (Liste, ganze Zahl, Dezimal, Textlänge);
  bedingte Formatierung (`cellIs`/`between`/`containsText`/`duplicateValues` mit `dxfs`);
  Blattfarbe (`sheetPr/tabColor`). Der Import liest diese Angaben (Filter nur mit Kriterium) und
  überspringt gecachte Spill-Zellen, damit dynamische Arrays nicht als blockiert gelten.
- **PPTX (NeroSlides 2.0.3):** `a:latin typeface` aus `fontFamily`; echte Aufzählungen
  (`a:buFont`/`a:buChar`) statt `• `-Präfix; Import erkennt Schriftart und `bullets`.
- **Nachprüfung:** fünf neue Proben mit den Exportern erzeugt und validiert:
  `docx-features.docx`, `docx-simple.docx`, `xlsx-features.xlsx`, `xlsx-simple.xlsx`,
  `pptx-features.pptx` → **alle 0 Fehler**. Die Proben enthielten
  u. a. Hyperlinks (https/mailto), Seitenumbruch, verschachtelte Listen, Kopf-/Fußzeile, Fußnote,
  Bild, Tabellenkopf, kombinierte Formate; XLSX mit zwei Blättern, SORTIEREN/FILTER/EINDEUTIG/
  SEQUENZ, Namen, Fixierung, Filter, 5 Validierungen, 6 bedingten Formaten, Blattfarbe, Verbund;
  PPTX mit zwei Folien, Notizen, Schriftarten, Bullets, 8 Formen, Bild, Tabelle, Diagramm (als
  Tabelle), Übergang.
- **Tests:** NeroText 65, NeroTabelle 78, NeroSlides 86, NeroLauncher 57 (NeroSwitch) u. a. grün;
  Typprüfung für die vier geänderten Programme grün. Die HTML-Oberfläche wurde nicht visuell
  geprüft.
- **Weiterhin offen:** DOCX-Tabellenbreiten/-verbünde/-hintergründe, Wasserzeichen,
  Seitenhintergrund/-rahmen, Abschnitts-/Spaltenlayout, Kommentare, Inhaltsverzeichnis als Feld,
  erste Seite anders; XLSX-Diagramme, Sparklines, Blattschutz, Pivot-Tabellen, Hyperlinks,
  `docProps`; PPTX-Animationen, Freihand, Video/Audio, echte Diagramme, Folienlayouts,
  Notizformatierung.

## Nachtrag 28.12.2026: behobene Schemafehler und Nachprüfung

- **DOCX:** `runXml` in `NeroText/src/core/docx.ts` schreibt die Kinder von `w:rPr` jetzt in der
  OOXML-Reihenfolge: `w:rFonts`, `w:b`/`w:bCs`, `w:i`/`w:iCs`, `w:strike`, `w:color`,
  `w:sz`/`w:szCs`, `w:u`, `w:vertAlign`. Regressionstest in
  `NeroText/src/core/__tests__/docx.test.ts` (fett + Georgia, unterstrichen + Farbe, Codeblock).
- **PPTX:** `NeroSlides/src/pptx.ts` legt keine Beziehung mehr vom Präsentationsteil auf
  `notesSlide` an; die Notizenfolie hängt nur an der jeweiligen Folie (und am Notizenmaster).
  Regressionstest in `NeroSlides/src/pptx.test.ts` (`presentation.xml.rels` ohne `notesSlide`,
  Folien-Relation vorhanden).
- **Nachprüfung mit Open XML SDK 3.1.1 (`OpenXmlValidator`, Office 2019):** Testdateien mit der
  echten `convertFile`-Funktion neu erzeugt (`office-test.docx` 18.814 B, `format-kombi.docx`
  2.242 B, `vortrag.pptx` 26.687 B; übrige Größen unverändert). Ergebnis: **alle 8 Dateien
  0 Fehler.** `vortrag.pptx` hat weiterhin 3 Folien und 1 Notizenfolie; der Präsentationsteil
  hat 0 direkte Notizen-Teile.
- **Tests/Typprüfung:** NeroText `docx.test.ts` + `v2.test.ts` 33/33, NeroSlides
  `pptx.test.ts` 7/7, NeroLauncher `convert.test.ts` 11/11; Typprüfung NeroText und NeroSlides
  grün.
- **Offen bleibt:** der Test in echtem Word/Excel/PowerPoint (weiterhin nicht installiert). Die
  Installer/Pakete wurden für 2.0.2 nicht neu gebaut; die veröffentlichte und die installierte
  2.0.2 enthielten daher weiterhin die alten Exporter. Mit Release 2.0.3 sind die neuen Exporter
  in Launcher, NeroText, NeroTabelle und NeroSlides gebaut und veröffentlicht (siehe Nachtrag 2).

## Prüfumgebung

Geprüft am 28.12.2026 auf dem Entwicklungsrechner (Windows, Git Bash):

- **Nicht gefunden:** `WINWORD.EXE`, `EXCEL.EXE`, `POWERPNT.EXE`; keine App-Paths-Einträge (HKLM,
  HKCU, WOW6432Node), keine Office-Installation unter `Program Files`, kein ClickToRun, keine
  COM-Registrierung (`Word.Application`, `Excel.Application`, `PowerPoint.Application`), keine
  Word-/Excel-/PowerPoint-Pakete in Uninstall-Einträgen oder WindowsApps, `where.exe` ohne
  Treffer.
- **Vorhanden:** OpenOffice 4.1.17 (Writer, Calc, Impress) und die Microsoft-365-Hub-App
  (`Microsoft.MicrosoftOfficeHub` 159.0.4402.78 – kein Word/Excel/PowerPoint).
- Werkzeuge der Ersatzprüfung: .NET SDK 10.0.403 mit DocumentFormat.OpenXml 3.1.1 (NuGet),
  Node.js mit fflate zum Entpacken.

## Testdateien

Alle Dateien wurden mit der echten NeroSwitch-Funktion `convertFile` erzeugt (temporärer
Generator, nach der Prüfung entfernt; Quellen und Ergebnisse lagen im System-Temp-Ordner und
wurden gelöscht). Die Tabelle beschreibt den Inhalt der Proben; die Dateien selbst liegen nicht
im Projekt.

| Datei | Quelle → Ziel | Größe | Inhalt der Quelle |
| --- | --- | --- | --- |
| `office-test.docx` | `.nerotext` → `.docx` | 18.814 B | Überschriften 1–3, Absätze, fett/kursiv/unterstrichen/durchgestrichen, Farbe, Schriftgröße, Georgia, zentriert/rechtsbündig, Sub-/Superscript, Link, Fußnote, Listen (auch verschachtelt), Zitat, Codeblock, Trennlinie, Seitenumbruch, Tabelle, PNG-Bild, Kopf-/Fußzeile, Umlaute, Emoji, XML-Sonderzeichen |
| `format-kombi.docx` | `.nerotext` → `.docx` | 2.242 B | Kombinationen: unterstrichen + Farbe, fett + Georgia, durchgestrichen + Farbe, `code`, fett + große Schrift |
| `notizen.docx` | `.neronotizen` → `.docx` | 2.239 B | Notizbuchseite mit Überschrift, Absatz, fett/kursiv, Aufzählung |
| `markdown.docx` | `.md` → `.docx` | 2.173 B | Überschrift, fett/kursiv, Aufzählung |
| `tabelle.xlsx` | `.nerotabelle` → `.xlsx` | 4.979 B | 4 Blätter (`Übersicht`, `Daten`, `Leer`, `Bestellungen/2026`); 14 Formeln (SUMME, WENN, WENNS, XVERWEIS, TEXTVERKETTEN, MITTELWERT, SUMMENPRODUKT, SORTIEREN, Blattbezug `Daten!`), Fehlerzelle `=1/0`, Währungs-/Prozent-/Datums-/Tausenderformat, fett/kursiv/unterstrichen/Farbe/Hintergrund/Rahmen/Ausrichtung/Umbruch, Verbund, Spaltenbreiten, Zeilenhöhen, ausgeblendete Zeile, fixierte Zeilen, Blattfarbe, Datenüberprüfung, bedingte Formatierung, Filter, Wahrheitswert, Datum `01.12.2026`, Emoji, Sonderzeichen |
| `umsatz-csv.xlsx` | `.csv` → `.xlsx` | 2.533 B | Kleine Tabelle mit Semikolon-CSV |
| `vortrag.pptx` | `.neroslides` → `.pptx` | 26.687 B | 3 Folien; Hintergrundfarbe, Text mit Sonderzeichen/Zeilenumbruch, Aufzählung, kursiv/unterstrichen (Schriftart `Courier New` gesetzt), 8 Formen, PNG-Bild, Tabelle, Diagramm (Säulen), Freihand, Video-Element, Notizen auf Folie 1, Übergang Überblenden, 2 Animationen, gedrehter Text |
| `vortrag-ohne-notizen.pptx` | gleiche Präsentation ohne Notizen | 24.557 B | Gegenprobe zum Notizen-Fehler |

## Open-XML-Validator (Microsoft Open XML SDK, Office 2019)

| Datei | Fehler erster Lauf | Fehler Nachprüfung | Befund (erster Lauf, gekürzt) |
| --- | --- | --- | --- |
| `office-test.docx` | 1 (Schema) | 0 | `/word/document.xml` `w:p[15]/w:r[1]/w:rPr[1]`: unerwartetes Kind `w:rFonts` (Codeblock: `w:sz` stand vor `w:rFonts`) |
| `format-kombi.docx` | 2 (Schema) | 0 | `w:p[2]`: `w:rFonts` nach `w:b`; `w:p[1]`: `w:color` nach `w:u` |
| `notizen.docx`, `markdown.docx` | 0 | 0 | – |
| `tabelle.xlsx`, `umsatz-csv.xlsx` | 0 | 0 | – |
| `vortrag.pptx` | 1 (Paket) | 0 | `/ppt/presentation.xml`: `PresentationPart` durfte keine Beziehung zu `NotesSlidePart` (`/ppt/notesSlides/notesSlide1.xml`) haben |
| `vortrag-ohne-notizen.pptx` | 0 | 0 | Gegenprobe ohne Notizen |

## DOCX (Word)

### Behobener Fehler: Reihenfolge der Zeichenformatierung (`w:rPr`)

`runXml` in `NeroText/src/core/docx.ts` schrieb die Kinder von `w:rPr` in der Reihenfolge
`w:b`, `w:bCs`, `w:i`, `w:iCs`, `w:u`, `w:strike`, `w:color`, `w:sz`, `w:szCs`, `w:rFonts`,
`w:vertAlign`. Das OOXML-Schema verlangt `w:rFonts` zuerst und `w:u` erst nach `w:color`,
`w:sz` und `w:strike`. Folgen des alten Stands:

- Läufe mit **einer** Eigenschaft waren gültig (z. B. nur fett, nur Farbe, nur unterstrichen,
  nur Georgia).
- **Schriftart + andere Eigenschaft** (Codeblock mit Größe, fett + Georgia) erzeugte einen
  Schemafehler (`w:rFonts` zu spät).
- **Unterstreichung + Farbe/Größe/Durchstreichen** erzeugte einen Schemafehler (`w:u` zu früh).

Behoben: `runXml` schreibt `w:rPr` jetzt in der Schema-Reihenfolge (siehe Nachtrag); die
Nachprüfung meldet 0 Fehler. Word-Verhalten ist weiterhin nicht geprüft.

### Was fehlt oder vereinfacht ist (Stand 2.0.2; in 2.0.3 behoben: Hyperlinks, Seitenumbrüche, Listen, Tabellenkopf fett, `docProps`)

- **Hyperlinks:** `<a href>` wird nur unterstrichener Text. Es gibt kein `w:hyperlink`, keine
  Beziehung und kein Link-Ziel; der Link ist in Word nicht klickbar.
- **Seitenumbrüche:** `<div class="nero-page-break">` wird verworfen. Der Text danach bleibt
  erhalten, aber es entsteht kein `w:br w:type="page"` und kein `w:pageBreakBefore` – der
  Umbruch fehlt.
- **Listen:** Aufzählungen werden als Text mit Präfix `• ` bzw. `1. ` und Einzug geschrieben,
  nicht als Word-Liste (`w:numPr` fehlt). Verschachtelung und Nummerierung sind nur Text.
- **Tabellen:** Kopfzellen (`th`) werden nicht fett gesetzt; Spaltenbreiten sind fest
  (`w:gridCol w:w="2400"`), Zellverbünde, Ausrichtung, Hintergründe und eigene Breiten fehlen.
- **Nicht exportiert:** Wasserzeichen, Seitenhintergrund, Seitenrahmen, Kommentare,
  Abschnitts-/Spaltenlayout, Inhaltsverzeichnis als Word-Feld (nur Textzeilen), erste Seite
  anders, Dokumenteigenschaften (kein `docProps/core.xml` im DOCX-Paket).

### Was erhalten bleibt (validiert bzw. im XML vorhanden)

Überschriften 1–3 (`Heading1`–`Heading3`), Absätze, fett/kursiv/unterstrichen/durchgestrichen,
Farbe, Schriftgröße, Schriftart, Ausrichtung, Sub-/Superscript, echte Fußnote (eigener
`footnotes.xml`-Teil mit Referenz), Kopf- und Fußzeile, Zitat, Codeblock, Trennlinie, Tabelle
mit Rahmen, eingebettetes PNG-Bild, Umlaute, Emoji, XML-Sonderzeichen; A4/Seitenränder.

## XLSX (Excel)

### Bestanden

Beide Arbeitsmappen sind laut Validator **schema-gültig (0 Fehler)**. Struktur: 4 Blätter,
Blattname `Bestellungen/2026` wird zu `Bestellungen_2026` bereinigt; `Leer` ist ein leeres
Blatt; Blatt 1 hat 37 Zellen, 14 Formeln und 1 Verbund; Blatt 2 hat 17 Zellen und 1 Formel.

Formeln werden als Excel-Englisch gespeichert, mit zwischengespeichertem Wert. Geprüft:
`SUM`, `AVERAGE`, `IF`, `SUMPRODUCT`, Blattbezug `Daten!A2:A5`, `_xlfn.TEXTJOIN`, `_xlfn.IFS`,
`_xlfn.XLOOKUP` (Präfixe korrekt); `=1/0` als Fehlerzelle (`t="e"`, `#DIV/0!`).

### Fehler / Risiko bei Formeln (Stand 2.0.2; in 2.0.3 behoben)

- **`SORTIEREN` wird als `_xlfn.SORT` gespeichert** (Testzelle F6). Nach [MS-XLSX] muss die
  gespeicherte Form `_xlfn._xlws.SORT` lauten. `FILTER` ist im Exporter ebenso `_xlfn.FILTER`
  statt `_xlfn._xlws.FILTER` (Code geprüft). Excel kennt diese Schreibweise nicht; nach einer
  Neuberechnung droht `#NAME?`. **Nicht in Excel geprüft.**
- **Dynamische Formeln spillen nicht:** `SORTIEREN`, `FILTER`, `EINDEUTIG`, `SEQUENZ` werden
  ohne `cm`-Attribut und ohne `xl/metadata.xml` geschrieben. Laut Spezifikation behandelt Excel
  sie wie alte Formeln (implizite Schnittmenge, nur erster Wert); das Ergebnisarray erscheint
  nicht. **Nicht in Excel geprüft.**

### Was fehlt (Stand 2.0.2; in 2.0.3 behoben: Fixierung, Filter, Validierung, bedingte Formatierung, Blattfarbe, Namen, Dynamik-Metadaten; weiterhin offen: Diagramme, Sparklines, Blattschutz, Hyperlinks, `docProps`)

- Fixierte Bereiche (`freezeRows`/`freezeCols`), Autofilter, Datenüberprüfung, bedingte
  Formatierung, Blattfarbe (`tabColor`), Blattschutz.
- Benannte Bereiche/Namen (`definedNames` fehlt in `workbook.xml`). Formeln mit Namen (z. B.
  `=SUMME(Umsatz)`) würden in Excel `#NAME?` ergeben, weil der Name nicht definiert ist.
- Diagramme, Sparklines, Hyperlinks.

### Was erhalten bleibt (validiert/XML)

Texte (Shared Strings inkl. Umlaute, Emoji, Sonderzeichen), Zahlen, Wahrheitswert, Fehlerwert,
Formeln mit zwischengespeicherten Werten, Datum als Excel-Serienwert (`46357` = 01.12.2026,
Format `DD.MM.YYYY`), Währung (`#,##0.00 "€"`), Prozent, Tausender, fett/kursiv/unterstrichen,
Schriftfarbe, Hintergrund, Rahmen, horizontale/vertikale Ausrichtung, Zeilenumbruch,
Spaltenbreiten, Zeilenhöhen, ausgeblendete Zeile, Verbund, mehrere Blätter, leeres Blatt.
`docProps` (Titel/Autor) fehlen im XLSX-Paket.

## PPTX (PowerPoint)

### Behobener Fehler: Notizen hingen an der falschen Stelle

Sobald mindestens eine Folie Notizen hatte, enthielt `ppt/_rels/presentation.xml.rels` eine
Beziehung vom Präsentationsteil auf `notesSlides/notesSlide1.xml`. Das OOXML-Schema erlaubt
diese Beziehung nicht; Notizenfolien hängen an der jeweiligen Folie (dort ist die Beziehung
vorhanden, `notesSlide1.xml.rels` verweist auf Notizenmaster und Folie). Der Validator meldete:

> The package/part 'PresentationPart{/ppt/presentation.xml}' cannot have a relationship that
> targets part 'NotesSlidePart{/ppt/notesSlides/notesSlide1.xml}'.

Ohne Notizen (`vortrag-ohne-notizen.pptx`) gab es keine Notizen-Teile und **0 Fehler** – der
Fehler trat also nur bei Folien mit Notizen auf. Behoben: `exportPptx` legt diese Beziehung
nicht mehr an; die Notizenfolie ist nur noch von der Folie aus verknüpft (plus Notizenmaster).
Nachprüfung mit Notizen: 0 Fehler; `vortrag.pptx` enthält weiterhin 3 Folien und 1 Notizenfolie,
keine direkten Notizen-Teile am Präsentationsteil. Ob PowerPoint vorher einen Reparaturhinweis
zeigte, ist **nicht in PowerPoint geprüft**.

### Was fehlt oder vereinfacht ist (Stand 2.0.2; in 2.0.3 behoben: Schriftart, echte Aufzählungen; weiterhin offen: Animationen, Freihand, Medien, echte Diagramme, Folienlayouts)

- **Animationen:** kein `p:timing` (Test: 2 Animationen gesetzt).
- **Freihand (`ink`) und Video/Audio (`media`):** Elemente werden nicht exportiert.
- **Diagramme:** werden als Tabelle exportiert (Folie 1 enthält 2 Tabellen: echte Tabelle +
  Diagrammdaten). Echte PowerPoint-Diagramme gäbe es nur mit vorgerenderten Bildern; NeroSwitch
  übergibt keine.
- **Schriftart:** `fontFamily` der Textfelder wird ignoriert (Test: `Courier New` fehlt im XML,
  kein `<a:latin>`; es gilt die Theme-Schrift Segoe UI).
- **Aufzählungen:** nur Textpräfix `• ` statt echter Bullet-Absätze.
- **Folienlayouts:** alle Folien nutzen dasselbe leere Layout (`slideLayout1.xml`); Layouts wie
  „Titel und Inhalt“ werden nicht als PowerPoint-Layouts abgebildet.

### Was erhalten bleibt (validiert; mit und ohne Notizen fehlerfrei)

3 Folien im 16:9-Format, Hintergrundfarbe je Folie, Text mit Größe/fett/kursiv/unterstrichen/
Farbe/Ausrichtung/Zeilenumbruch, 8 Formen (Rechteck, Ellipse, Dreieck, Raute, Stern,
Sprechblase, Pfeil, Linie), eingebettetes PNG-Bild, Tabelle, Folienübergang (Überblenden),
Drehung, Notizeninhalt in `notesSlide1.xml`, Dokumenttitel und Ersteller `NeroSlides` in
`docProps/core.xml`.

## OpenOffice 4.1.17 (Ersatzprüfung, kein Office-Ersatz)

- `office-test.docx` und `markdown.docx` öffneten sich in einem Writer-Fenster (Titelleiste mit
  Dateinamen, Prozess reagierte); Fehlerdialoge wurden nicht beobachtet, der Inhalt nicht
  gesichtet.
- Eine Headless-Konvertierung nach PDF war nicht möglich: trotz `-headless`/`--headless` und
  isoliertem Profil öffnete OpenOffice ein Fenster (Writer bzw. Willkommensdialog) und erzeugte
  kein PDF (mehrere Varianten, Prozesse nach Timeout beendet). Daher gibt es keine
  Öffnungs-/Inhaltsprüfung mit OpenOffice; zu Calc und Impress gibt es keine Aussage.
- OpenOffice ist ausdrücklich kein Ersatz für den Test in Word/Excel/PowerPoint.

## Nicht geprüft / offen

- Öffnen der Dateien in echtem Word, Excel und PowerPoint; Reparaturdialoge; Darstellung,
  Druck, Neuberechnung, Bearbeiten und Speichern; Öffnen von Word-/Excel-/PowerPoint-Fremddateien
  durch NeroSwitch. Das gilt auch nach den Fixes: Geprüft ist nur der Open-XML-Validator, nicht
  das Verhalten von Word, Excel oder PowerPoint.
- Prüfung in LibreOffice oder weiteren Suiten.
- Visuelle Prüfung der Dateien und der NeroSwitch-Oberfläche.

## Nächster Schritt

1. Auf einem PC mit installiertem Microsoft Office (Microsoft 365 oder Office 2021/2024) die
   Testdateien entsprechend der Tabelle neu erzeugen (NeroSwitch `convertFile`) und öffnen;
   Reparaturdialoge sowie Darstellung prüfen. Der Test wurde hier nicht ausgeführt.
2. Danach lohnende Korrekturen: XLSX-Diagramme, Sparklines, Blattschutz, Pivot-Tabellen und
   `docProps`; DOCX-Tabellenbreiten/-verbünde/-hintergründe, Wasserzeichen, Abschnitts-/Spaltenlayout,
   Kommentare, Inhaltsverzeichnis als Feld; PPTX-Animationen, Freihand, Medien, echte Diagramme,
   Folienlayouts. Die 2.0.3 umgesetzten Punkte (DOCX-Hyperlinks/-Seitenumbrüche/-Listen,
   `_xlfn._xlws.`-Präfixe, Dynamik-Metadaten, Fixierung, Filter, Validierung, bedingte Formatierung,
   Blattfarbe, Namen, PPTX-Schriftarten und Bullets) sind erledigt.
