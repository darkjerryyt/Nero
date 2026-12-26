# Funktionsmatrix und Teststatus

Legende:
- **A** = implementiert und durch automatisierte Tests abgedeckt (Logik/Format/DOM)
- **B** = implementiert und gebaut (Windows-Installer und/oder APK), aber nur unsichtbarer Starttest
- **H** = auf echter Hardware/Gerät getestet (nicht zutreffend, wo leer)
- **–** = nicht implementiert

> Es wurde kein Android-Gerät/Emulator gestartet und keine Oberfläche visuell durchgeklickt.
> „A/B“ heißt daher: Code vorhanden, Logik getestet, Build vorhanden, Bedienung im Fenster nicht
> von einem Menschen geprüft.

## Nero Launcher

| Funktion | Status | Nachweis / Hinweis |
| --- | --- | --- |
| Dashboard, Kacheln, Versionen, Status, Favoriten, Neuigkeiten | A, B | 5 Manifest-Tests, Smoke-Test (gerenderte Oberfläche), Sichtprüfung nicht erfolgt |
| Projektverwaltung (Verlauf aller Apps, öffnen, Favorit, entfernen, löschen) | B | nutzt Shared-Verlauf; Öffnen per `--open/--recent` implementiert; nicht mit echten App-Dateien durchgeklickt |
| Dateisuche im Nero-Ordner | B | IPC-Scan implementiert; nicht visuell geprüft |
| Installieren | A/B | End-to-End über Launcher gegen NeroText-Setup ausgeführt (24 s, erfolgreich, Registry+EXE erkannt) |
| Starten | A/B | Start von installiertem NeroText über Launcher; Prozess erkannt (`running=true`) |
| Schließen | A/B | CloseMainWindow + Warten; Prozess danach beendet |
| Reparieren | A/B | End-to-End: Deinstallation + Neuinstallation, 36 s, erfolgreich |
| Aktualisieren | A/B | gleicher Mechanismus wie Reparatur, 30 s, erfolgreich (gleiche Version) |
| Deinstallieren | A/B | End-to-End: 9 s, danach `installed=false` |
| Release-Ordner wählen / Pfad wählen / im Ordner zeigen | – | implementiert, nicht automatisiert getestet |
| Backup erstellen/wiederherstellen | – | implementiert (PowerShell Compress-/Expand-Archive), nicht automatisiert getestet |
| Einstellungen/Theme/Akzent/Favoriten | A/B | Shared-Settings-Logik + Smoke-Test; Speichern nicht separat getestet |
| Android: Apps erkennen/öffnen | B | über `NeroAndroid.isAppInstalled/openApp`; nicht auf Gerät getestet |
| Android: Programmverwaltung/Backup | – | bewusst nicht (manuelle APK-Installation) |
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

## Bestandsprojekte

| Projekt | Status |
| --- | --- |
| NeroCut 0.3.1 (Windows portabel), Android 0.1.1 | Quellcode unverändert; Releases in `Releases/` kopiert; im Launcher erkannt/startbar; nicht neu getestet |
| NeroPrint 1.1.0 (Windows-Installer), Android 1.1.0 | Quellcode unverändert; Releases in `Releases/` kopiert; vorhandene Installation wird vom Launcher erkannt; nicht neu getestet |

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
| Backup-System | B (nicht automatisiert getestet) |
| Benachrichtigungen, Logs | B |
