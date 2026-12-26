# Funktionsmatrix und Teststatus

Legende:
- **A** = implementiert und durch automatisierte Tests abgedeckt (Logik/Format/DOM)
- **B** = implementiert und gebaut (Windows-Installer und/oder APK), aber nur unsichtbarer Starttest
- **H** = auf echter Hardware/Gerät getestet (nicht zutreffend, wo leer)
- **–** = nicht implementiert

> Es wurde kein Android-Gerät/Emulator gestartet und keine Oberfläche visuell durchgeklickt.
> „A/B“ heißt daher: Code vorhanden, Logik getestet, Build vorhanden, Bedienung im Fenster nicht
> von einem Menschen geprüft. „Integrationstest“ meint den automatisierten Launcher-Test
> (`Tests/smoke/run-launcher-suite.mjs`), der die echte IPC des verpackten Launchers nutzt.

## Nero Launcher

| Funktion | Status | Nachweis / Hinweis |
| --- | --- | --- |
| Dashboard, Kacheln, Versionen, Status, Favoriten, Neuigkeiten | A, B | 5 Manifest-Tests, Smoke-Test (gerenderte Oberfläche), Sichtprüfung nicht erfolgt |
| Projektverwaltung (Verlauf aller Apps, öffnen, Favorit, entfernen, löschen) | B | nutzt Shared-Verlauf; Öffnen per `--open/--recent` implementiert; nicht mit echten App-Dateien durchgeklickt |
| Dateisuche im Nero-Ordner | A/B | Integrationstest: findet Testdateien der Endungen `.nerotext`, `.xlsx`, `.neronotizen`, `.pptx`, `.neroedit`, `.stl`, `.nerocut` inkl. Unterordner, ordnet sie den Programmen zu, überspringt `Backups`, keine Treffer bei unbekanntem Begriff |
| Installieren | A/B | Integrationstest: NeroTabelle, NeroNotizen, NeroSlides, NeroPrint, NeroEdit über den Launcher installiert (je ca. 18–31 s), NeroCut als portable Kopie unter `%LOCALAPPDATA%\Programs\NeroCut` plus Desktop-Verknüpfung |
| Starten | A/B | Integrationstest: alle sechs Programme gestartet; Prozess und sichtbares Hauptfenster erkannt (`windowOpen`), bei NeroCut erst nach dem Entpacken (ca. 45–60 s) |
| Schließen | A/B | Integrationstest: alle sechs freundlich geschlossen (`CloseMainWindow`), Prozess danach beendet |
| Reparieren | A/B | früherer End-to-End-Test mit NeroText (Deinstallation + Neuinstallation, 36 s); in der aktuellen Suite nicht enthalten |
| Aktualisieren | A/B | gleicher Mechanismus wie Reparatur, früherer Test mit NeroText (30 s) |
| Deinstallieren | A/B | Integrationstest: alle sechs deinstalliert, danach nicht mehr installiert; bei NeroCut zusätzlich Desktop-Verknüpfung entfernt; NSIS-Ordner/Reste bereinigt |
| Release-Ordner wählen | A/B | Integrationstest: ungültiger Ordner abgelehnt, gültiger Ordner gesetzt und aktiv; Dialog-Variante (Ordnerauswahl) nicht automatisiert |
| Pfad wählen (eigener Programm-Pfad) | A/B | Integrationstest: ungültige Datei abgelehnt, eigener Pfad (portable NeroCut-Release) gesetzt, Start, Fenster, Schließen, zurücksetzen; Dialog-Variante nicht automatisiert |
| „Im Ordner zeigen“ | B | `shell.showItemInFolder`, nicht automatisiert geprüft |
| Backup erstellen/wiederherstellen | A/B | Integrationstest: Backup erstellt und gelistet, Testwert geändert, wiederhergestellt (Wert zurückgesetzt), Pfad-Ausbruch und unbekanntes Backup abgelehnt |
| Spiele & Programme (eigene Spiele/Programme) | A/B | Integrationstest mit einer `mstsc.exe`-Kopie als Testprogramm: Datei fehlt → abgelehnt; hinzufügen mit Argumenten in Anführungszeichen; gelistet; bearbeiten (Name, Art, Favorit, Argumente); Favorit zuerst; starten; läuft; Start gezählt; schließen; entfernen; unbekannte ID abgelehnt. Oberfläche nicht visuell geprüft |
| „Beenden erzwingen“ (Programme und Spiele) | B | Force-Pfad implementiert (taskkill), nicht separat automatisiert geprüft |
| Einstellungen/Theme/Akzent/Favoriten | A/B | Shared-Settings-Logik + Smoke-Test; Speichern nicht separat getestet |
| Android: Apps erkennen/öffnen | B | über `NeroAndroid.isAppInstalled/openApp`; nicht auf Gerät getestet |
| Android: Programmverwaltung/Backup/Spiele & Programme | – | bewusst nicht (manuelle APK-Installation; Desktop-Funktionen) |
| Android: Verlauf anderer Apps im Launcher | – | WebView-Speicher sind je App getrennt |

## NeroText

| Funktion | Status |
| --- | --- |
| Eigenes Format `.nerotext`, Pack/Unpack, Fehlerfälle | A |
| Rich-Text-Editor (Schrift, Größe, Farbe, B/I/U/S, Ausrichtung, Abstand, Vorlagen, Überschriften, Listen, Einzug) | A/B (DOM-/Logiktests, Build, Smoke) |
| Tabellen, Bilder, Linien, Seitenumbruch | A/B |
| Kopf-/Fußzeile, Seitenzahlen, Seitenränder/-format, Vorschau | A/B |
| Inhaltsverzeichnis | A/B (Seitenzahlen bei Vorschau/PDF aktualisiert; Einträge nicht klickbar) |
| Suchen und Ersetzen | A |
| Kommentare | A |
| Änderungsverfolgung (`<ins>/<del>`, annehmen/ablehnen) | A (deckt nicht jede Sonderaktion/IME ab) |
| Rechtschreibprüfung | B (System-/Chromium-Spellcheck, kein eigenes Wörterbuch) |
| PDF-Export | B (Druck-HTML getestet, Ausgabe über Electron printToPDF nicht manuell geöffnet) |
| DOCX-Export/Import | A (Roundtrip-Tests; kein Vergleich mit MS Word) |
| Diagramm-Import `.nerochart.json` | – |
| Autosave/Wiederherstellung, Verlauf, Startargumente | A/B |
| Windows-Installer, Android-APK | B (beide gebaut; auf Gerät nicht installiert) |

## NeroTabelle

| Funktion | Status |
| --- | --- |
| Formel-Engine (Bezüge, Bereiche, Blätter, Operatoren, Zyklus, Fehler, ~45 Funktionen inkl. SUMME/MITTELWERT/WENN/SVERWEIS/XVERWEIS) | A (38 Tests) |
| Raster, Auswahl, Tastatur, Formelleiste, Kopieren/Einfügen, Undo/Redo | B |
| Formatierung, Rahmen, Zahlenformate, Spalten-/Zeilengröße, Verbinden, Einfügen/Löschen | B |
| Sortieren, AutoFilter | A/B (Logiktests) |
| Bedingte Formatierung, Datenvalidierung | A/B |
| Diagramme (Balken/Linie/Kreis), Export `.nerochart.json`/SVG/PNG, Import | A/B |
| Pivot-Tabellen (Zeile/Spalte/Wert, Summe/Anzahl/Mittelwert/Min/Max) | A/B |
| `.nerotabelle`, XLSX-Import/-Export, CSV | A (Roundtrip-Tests; kein Vergleich mit MS Excel) |
| Druckansicht/PDF | B |
| Autosave, Verlauf, Startargumente | B |
| Bekannte Lücken | Formeln werden bei Sortieren/Strukturänderungen nicht angepasst; Außenrahmen pro Zelle; XLSX-Import ohne geteilte Formeln/Diagramme/Pivots/Validierung |

## NeroNotizen

| Funktion | Status |
| --- | --- |
| Notizbücher, Abschnitte/Unterabschnitte, Seiten | A |
| Freie Notizfläche: Text, Bild, Tabelle, Checkliste, Anhang, Link, URL | A/B (Datenmodell getestet) |
| Verschieben/Skalieren (Pointer/Touch), Duplizieren, Ebenen, Undo/Redo | B |
| Zeichnen: Stift, Textmarker, Radierer, Farben, Stärken, glatte Linien | A (Radierer-/Datenlogik), B |
| 7 Vorlagen, Tags, Tag-Filter | A |
| Volltextsuche über alle Notizbücher | A |
| `.neronotizen`-Format, Assets, Import/Export, Fehlerbehandlung | A |
| PDF-/HTML-Export | B |
| Autosave/Wiederherstellung, Verlauf, Startargumente | A/B |
| Lokale Netzwerk-Synchronisation | – (bewusst nicht als Attrappe gebaut) |

## NeroSlides

| Funktion | Status |
| --- | --- |
| Folien: 6 Layouts, Vorlagen/Designs, Miniaturen, Übersicht, Duplizieren/Löschen/Umordnen | A/B |
| Elemente: Text (Formatierung), Bilder, 6 Formen, Tabellen, Diagramme (ChartSpec/chartToSvg) | A/B (PPTX-Roundtrip, Render-Smoke) |
| Verschieben/Skalieren/Drehen, Ebenen, Deckkraft, Undo/Redo | B |
| Animationen und Übergänge | A/B (Logik getestet, Abspielansicht nicht visuell geprüft) |
| Präsentationsmodus (Vollbild, Tastatur/Touch, Fortschritt) | B |
| Referentenansicht (Notizen, nächste Folie, Timer) und Notizen-Ansicht | B |
| PDF-Export | B |
| PPTX-Export/-Import | A (Roundtrip; kein Vergleich mit MS PowerPoint) |
| Import aus `.nerotext` (Gliederung) und `.nerochart.json` | A |
| `.neroslides`-Format, Assets, Fehlerfälle | A |
| Autosave, Verlauf, Startargumente | A/B |

## NeroEdit

| Funktion | Status |
| --- | --- |
| Kernmodule (Farben, Blend-Modi, Zeichnen, Auswahl, Filter, Transformationen, Verlauf, Projektformat) | A (67 Tests in 3 Dateien) |
| Ebenen: hinzufügen, duplizieren, umordnen, löschen, Sichtbarkeit, Deckkraft, 6 Blend-Modi, zusammenführen, reduzieren, umbenennen | A (Logik), B (Ebenenpanel) |
| Werkzeuge: Verschieben, Rechteck-/Ellipsenauswahl, Lasso, Zauberstab, Pinsel (Größe/Härte/Deckkraft, Deckung einmalig je Strich), Bleistift, Radierer, Farbeimer (Toleranz, zusammenhängend), Verlauf, Pipette, Text, Rechteck, Ellipse, Linie, Zuschneiden, Hand | A (Kern-/Editor-Tests; Smoke-Test: Werkzeugwechsel, Pinselstrich, Undo, Dialog öffnen/schließen), B (Oberfläche) |
| Auswahl: alles, aufheben, umkehren, löschen, kopieren, ausschneiden, einfügen (neue Ebene), Verschieben innerhalb/mit Auswahl | A |
| Filter: Helligkeit/Kontrast, Graustufen, Sepia, Invertieren, Schwellenwert, Box-Blur, Schärfen, Verpixeln (mit Auswahlmaske) | A |
| Bildoperationen: horizontal/vertikal spiegeln, 90°/180° drehen, Größe ändern (bilinear), zuschneiden | A |
| Undo/Redo (20 Schritte), Verlauf mit Auswahl und Ebenen | A |
| `.neroedit`-Format (ZIP-Container mit Ebenen-Metadaten und RGBA-Rohdaten), Roundtrip, Fehlerfälle | A |
| Import PNG/JPG/WebP/BMP/GIF als neues Dokument, Export PNG/JPG/PDF | B (Canvas-Kodierung/-Dekodierung und Plattform-Export nicht automatisiert getestet) |
| Textwerkzeug: Canvas-Rasterung, Schrift/Größe/Fett/Kursiv, als Pixel in aktive Ebene | A (mit Test-Rasterizer), B (Canvas-Rasterung) |
| Autosave mit Wiederherstellungsdialog, Verlauf, Einstellungen, Startargumente `--open`/`--recent` | B |
| Oberfläche: Menüleiste, Optionsleiste, Werkzeugleiste, CanvasStage (Zoom/Pan/Vorschau), Ebenenpanel, Statusleiste, Dialoge, Tastenkürzel | B (Smoke-Test: Oberfläche rendert fehlerfrei; keine Sichtprüfung) |
| Windows-Installer, Android-APK | B (beide gebaut; auf Gerät nicht installiert) |
| Bekannte Lücken | keine Frei-Transformation ganzer Ebenen (Verschieben nur pixelweise), kein Magnetisch-Lasso/Klonstempel/Textur; Text nicht nachträglich editierbar; Filter ohne Live-Vorschau; Auswahl nur pixelbasiert (keine Vektorpfade) |

## Bestandsprojekte

| Projekt | Status |
| --- | --- |
| NeroCut 0.3.1 (Windows portabel), Android 0.1.1 | Quellcode unverändert; Releases in `Releases/` kopiert. Über den Launcher automatisiert getestet: portable Installation (Kopie + Desktop-Verknüpfung), Start (Fenster nach ca. 45–60 s Entpacken), Schließen, Deinstallation, Start über eigenen Pfad. Eigenständige Funktion (Videoschnitt) nicht neu getestet |
| NeroPrint 1.1.0 (Windows-Installer), Android 1.1.0 | Quellcode unverändert; Releases in `Releases/` kopiert. Über den Launcher automatisiert getestet: Installation, Start, Schließen, Deinstallation; vorhandene Installation wird erkannt und nach dem Test wiederhergestellt. Inhaltliche Funktion (Foto zu 3D) nicht neu getestet |

## Übergreifende Plattformfunktionen

| Funktion | Status |
| --- | --- |
| Gemeinsames Profil, Theme, Akzentfarbe | A/B |
| Gemeinsamer Verlauf, Favoriten | A/B |
| Autosave-Speicher, Wiederherstellung | A/B |
| Einheitliches Dateiformat (ZIP-Container) | A |
| Gemeinsame Diagramm-Spezifikation + SVG-Renderer | A |
| NeroText → NeroSlides (Gliederung) | A (Unit-Test) |
| NeroTabelle → Diagramm-Import in NeroSlides | A (Unit-Test) |
| Dateiaustausch über gemeinsamen Ordner/Verlauf | B |
| Backup-System des Launchers | A/B (Integrationstest) |
| Benachrichtigungen, Logs | B |
