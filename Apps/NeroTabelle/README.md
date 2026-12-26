# NeroTabelle 1.0.0

Tabellenkalkulation für das NERO ECOSYSTEM – lokal, offline, ohne Cloud und ohne API-Schlüssel.
Läuft als Windows-App (Electron, NSIS-Installer) und als Android-App (APK, WebView mit nativer Brücke).

## Funktionen (implementiert)

- **Arbeitsmappen und Blätter:** mehrere Blätter, Hinzufügen, Umbenennen, Löschen, Wechseln; eigenes Format
  `.nerotabelle` (ZIP-Container mit `nero.json` via `packNeroFile`).
- **Formel-Engine** (`src/core/parser.ts`, `src/core/engine.ts`): Zellbezüge `A1`, absolute `$A$1`, Bereiche `A1:B5`,
  Blattbezüge `Blatt2!A1` und `'Mein Blatt'!A1`. Operatoren `+ - * / ^ & = <> < > <= >=`, Prozent, Klammern,
  Strings, Wahrheitswerte. Deutsche **und** englische Funktionsnamen:
  SUMME/SUM, MITTELWERT/AVERAGE, MIN, MAX, WENN/IF, UND/AND, ODER/OR, NICHT/NOT, WENNFEHLER/IFERROR,
  ANZAHL/COUNT, ANZAHLLEEREZELLEN/COUNTA, SVERWEIS/VLOOKUP, XVERWEIS/XLOOKUP, WVERWEIS/HLOOKUP, RANG/RANK,
  SUMMEWENN/SUMIF, ZÄHLENWENN/COUNTIF, RUNDEN/ROUND, AUFRUNDEN/ROUNDUP, ABRUNDEN/ROUNDDOWN, GANZZAHL/INT,
  ABS, WURZEL/SQRT, POTENZ/POWER, PRODUKT/PRODUCT, HEUTE/TODAY, JETZT/NOW, LÄNGE/LEN, LINKS/LEFT, RECHTS/RIGHT,
  TEIL/MID, VERKETTEN/CONCATENATE/CONCAT, GROSS/UPPER, KLEIN/LOWER, GLÄTTEN/TRIM,
  ISTFEHLER/ISERROR, ISTZAHL/ISNUMBER, ISTTEXT/ISTEXT, ISTLEER/ISBLANK.
  Fehlerwerte: `#DIV/0!`, `#WERT!`, `#BEZUG!`, `#NAME?`, `#NV!`, `#ZAHL!`, `#ZYKLUS!` (Zykluserkennung).
  Automatische Neuberechnung bei jeder Änderung. Platzhalter `*` und `?` in Kriterien und SVERWEIS/XVERWEIS.
- **Raster:** Zellauswahl (Klick, Ziehen mit Maus, Shift-Klick), Tastaturnavigation (Pfeile, Tab, Enter, Pos1, F2),
  direkte Bearbeitung und Formelleiste, Kopieren/Ausschneiden/Einfügen (intern mit Formeln/Formaten, extern als TSV),
  Rückgängig/Wiederholen (50 Schritte), Spaltenbreiten und Zeilenhöhen per Ziehen, verbundene Zellen,
  Zeilen/Spalten einfügen und löschen.
- **Formatierung:** Fett, Kursiv, Unterstrichen, Schriftfarbe, Füllfarbe, Ausrichtung, Zeilenumbruch, Rahmen,
  Zahlenformate (Allgemein, Zahl, Tausender, Währung €, Prozent, Datum). Datumseingabe `TT.MM.JJJJ` und
  Prozent-Eingabe `50%` werden erkannt und passend formatiert.
- **Sortieren und Filtern:** Sortierdialog (Bereich, Kopfzeile, Spalte, auf-/absteigend; leere Zellen ans Ende);
  AutoFilter mit Bedingungen (=, <>, enthält, >, >=, <, <=, leer, nicht leer); Ausgeblendete Zeilen bleiben erhalten,
  Filter entfernen stellt alles wieder her.
- **Bedingte Formatierung:** größer, kleiner, gleich, zwischen, enthält Text, Duplikate – mit Hintergrund- und Textfarbe;
  Regeln werden pro Blatt gespeichert, letzte passende Regel gewinnt.
- **Datenvalidierung:** Liste, ganze Zahl, Dezimalzahl, Textlänge; optionale eigene Meldung und „leere Zellen erlauben“;
  ungültige Eingaben und Einfügungen werden abgelehnt (Toast) und nicht übernommen. Regeln pro Blatt verwaltbar.
- **Diagramme:** Balken, Linien, Kreis aus markiertem Bereich (Kopfzeile/erste Spalte konfigurierbar), Vorschau im Dialog,
  Overlay auf dem Blatt (verschieben, Größe ändern, löschen, bearbeiten). Rendering über `chartToSvg`/`ChartSpec`
  der Nero-Plattform. Export als `.nerochart.json` (ChartSpec, von NeroText/NeroSlides nutzbar), SVG und PNG.
  Import von `.nerochart.json`. Diagramm-Daten werden beim Bearbeiten neu aus dem Quellbereich gelesen.
- **Pivot-Tabellen:** Bereich mit Kopfzeile, Zeilenfeld, optionales Spaltenfeld, Wertfeld, Berechnung
  Summe/Anzahl/Mittelwert/Minimum/Maximum; Ergebnis wird als neues Blatt „Pivot“ mit Gesamtzeile/-spalte erzeugt.
- **XLSX-Import/-Export** (`src/core/xlsx.ts`, eigenes OOXML über fflate): mehrere Blätter, Werte, Formeln
  (deutsche Namen werden beim Export auf englische Excel-Namen übersetzt, z. B. `SUMME` → `SUM`, `XVERWEIS` → `_xlfn.XLOOKUP`),
  zwischengespeicherte Ergebnisse, Strings (sharedStrings), Wahrheitswerte, Fehler, Zahlenformate, Fett/Kursiv/Unterstrichen,
  Schrift-/Füllfarbe, Rahmen, Ausrichtung, verbundene Zellen, Spaltenbreiten, ausgeblendete Zeilen. Import zusätzlich
  mit `inlineStr`. Fehlerhafte Dateien werden mit klarer Meldung abgelehnt.
- **CSV-Import/-Export:** Trennzeichen-Erkennung (`;`, `,`, Tab), Anführungszeichen/mehrzeilige Felder,
  deutsche Dezimalkommas, UTF-8-BOM, Formeln in CSV werden als Formeln übernommen.
- **Druckansicht und PDF-Export:** A4 quer, Gitter optional, Kopfzeile mit Blattname, Seitenumbruch pro Blatt;
  auf dem Desktop echtes PDF über `printToPDF`, auf Android System-Druckdialog („Als PDF speichern“), im Web Druckdialog.
- **Dateien und Persistenz:** Öffnen/Speichern (`.nerotabelle`, `.xlsx`, `.csv`), Verlaufseinträge im Nero-Verlauf
  (`recordRecent`), Start über Launcher-Argumente (`--recent=`, `--open=`), Autosave im lokalen Speicher mit
  Wiederherstellungsdialog, Einstellungen (Theme dunkel/hell/System, Akzentfarbe, Benutzername, Autosave-Intervall)
  über die gemeinsame Plattform.
- **Design:** gemeinsames Nero-Design-System (`Shared/src/theme.css`), dunkles Standard-Design, Neon-Grün `#00FF00`,
  helles Theme, deutschsprachige Oberfläche, Toasts, Tastenkürzel (Strg+N/O/S/Z/Y/B/I/U/A/P, F2, Entf).
  Touch-freundliche Werkzeugleiste und größere Schaltflächen auf schmalen Bildschirmen.

## Automatisierte Tests

`npm test` (Vitest) – **38 Tests, alle grün** in `src/core/core.test.ts`:
Adressen/Parser, Literale/Datum/Prozent, Arithmetik/Vergleiche/Verkettung, absolute und Blattbezüge,
Fehlerwerte/Zyklen, alle Funktionen (inkl. XVERWEIS-Modi, WVERWEIS, SUMMEWENN/ZÄHLENWENN),
Validierung (Liste, ganze Zahl, Textlänge, allowBlank), Datums-/Prozentnormalisierung, Einfügen/Löschen von Zeilen/Spalten,
Verbinden, natives Speichern/Laden, Tabellenverwaltung, bedingte Formatierung, Sortieren/Filtern,
CSV-Parser/-Roundtrip, XLSX-Formelübersetzung, XLSX-Export→Import-Roundtrip, XLSX-Fehlerfälle,
Pivot-Berechnung (alle Aggregationen) und Pivot-Blatt, Diagramm-Spezifikation, Druck-HTML.

Zusätzlich geprüft: `npm run typecheck` (tsc, 0 Fehler), `npm run build` (Vite), `npm run build:mobile`
(eigenständige 327-KB-`index.html`), `npm run dist:win` (NSIS-Installer, Exit 0),
APK-Build (apksigner verify ok, `aapt2 dump badging`: `app.nero.tabelle`, versionCode 100, versionName 1.0.0, minSdk 26, targetSdk 34).

## Builds

- Windows: `Apps/NeroTabelle/release/NeroTabelle-Setup-1.0.0.exe` → kopiert nach `Releases/Windows/NeroTabelle-Setup-1.0.0.exe`
  (NSIS, x64, Ein-Klick-Installation pro Benutzer, Desktop-/Startmenü-Verknüpfung, Dateizuordnungen `.nerotabelle`, `.xlsx`, `.csv`;
  nicht codesigniert – Windows SmartScreen kann warnen).
- Android: `Releases/Android/NeroTabelle-1.0.0-android.apk` (Debug-Schlüssel signiert, 141 KB, Paket `app.nero.tabelle`).
  Bauen mit `node scripts/build-apk.mjs --app nerotabelle` (lokale Kopie des Build-Skripts, siehe Hinweis unten).

## Bekannte Einschränkungen / nicht umgesetzt

- **Nicht auf realer Hardware / GUI getestet:** Es wurde kein Electron-Fenster und kein Android-Gerät/Emulator gestartet.
  Geprüft sind Typen, Build, Installer-/APK-Erzeugung und die Logik-Tests; die Bedienung der Oberfläche wurde nicht
  visuell geprüft. Bitte Fenster, Dialoge, Diagramm-Ziehen und Touch-Bedienung auf echten Geräten prüfen.
- Formeln werden beim Einfügen/Löschen von Zeilen/Spalten, Sortieren und Verbinden **nicht** automatisch angepasst
  (relative Bezüge werden nicht umgeschrieben).
- „Außenrahmen“ wird als durchgehender Rahmen pro Zelle umgesetzt (kein echter Rahmen nur um den äußeren Bereich).
- Datenvalidierung unterstützt die Typen Liste, ganze Zahl, Dezimal, Textlänge – keine freie Formelregel; bei Formeleingaben
  wird die Validierung nicht geprüft.
- XLSX-Import unterstützt keine geteilten Formeln (`t="shared"` ohne Formeltext), keine Diagramme, Pivot-Tabellen,
  bedingten Formatierungen oder Datenvalidierungen aus fremden Dateien; Formeln bleiben als Text erhalten (deutsche und
  englische Namen werden von der eigenen Engine verstanden). XLSX-Export enthält keine Diagramme/Pivots.
- CSV-Export exportiert das aktive Blatt mit sichtbaren Zeilen; Zahlen werden maschinenlesbar (Punkt bei `,`-Trennzeichen,
  Komma bei `;`-Trennzeichen) geschrieben, Datumsformate als `TT.MM.JJJJ`.
- Druck/PDF: Seitenumbrüche zwischen Blättern; innerhalb großer Blätter nur die eingebauten @page-Regeln des Browsers,
  keine manuell setzbaren Umbruchmarken. Auf Android ist der PDF-Weg der System-Druckdialog.
- Auf Android ist Drag-Auswahl per Finger nicht möglich (Tippen wählt Zelle, Shift+Klick/Ziehen mit Maus geht);
  Dateien werden in den Downloads-Ordner (Unterordner `NeroTabelle`) gespeichert, max. 64 MB pro Datei über die Brücke.
- Diagrammpositionen werden in Pixeln gespeichert; beim Ausblenden von Zeilen durch Filter können sie optisch verrutschen.
- Keine Einstellung für Sprache (Oberfläche fest deutsch) und keine manuellen Seitenumbruchmarken.

## Technischer Hinweis zum APK-Build

Die gemeinsame Vorlage `Tools/android/MainActivity.java` rief `PrintManager.print(...)` mit zwei Argumenten auf und ließ sich
mit Android SDK 35 nicht kompilieren. In `android-src/MainActivity.java` (Kopie in diesem App-Ordner) ist das mit
`new PrintAttributes.Builder().build()` als drittem Argument behoben. `scripts/build-apk.mjs` ist eine lokale Kopie von
`Tools/build-apk.mjs`, die diese korrigierte Java-Datei verwendet. Sobald die gemeinsame Vorlage korrigiert ist, kann wieder
`node ../../Tools/build-apk.mjs --app nerotabelle` genutzt werden.

Die gemeinsame Funktion `Tools/inline-html.mjs` meldet bei React-Bundles einen Fehlalarm (`href="${x}"` innerhalb des
JavaScripts). `scripts/mobile-build.mjs` inlinet daher selbst und prüft nur echtes HTML-Markup; das Ergebnis ist dieselbe
eigenständige `dist-mobile/index.html`.
