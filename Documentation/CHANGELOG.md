# Änderungsprotokoll – NERO ECOSYSTEM

Format angelehnt an „Keep a Changelog“. Die neuen Anwendungen folgen SemVer und starten mit 1.0.0.

## [Nero Launcher 1.0.0] – 2026-12-26

### Hinzugefügt
- Vollständige Electron-Anwendung (Windows) und Android-APK.
- Übersicht mit Programm-Kacheln, Versionen, Status, Favoriten, zuletzt verwendeten Projekten und Neuigkeiten.
- Einheitliche Projektverwaltung über alle sechs Programme (öffnen mit `--open`/`--recent`, Favoriten, entfernen, Verlauf löschen).
- Programmverwaltung: Starten, Schließen (freundlich/erzwungen), Installieren, Aktualisieren, Reparieren, Deinstallieren, Pfad wählen, im Ordner zeigen, Speicherplatz und Versionen.
- Release-Ordner-Erkennung und Auswahl; fortlaufender Status (4-Sekunden-Cache, 5-Sekunden-Aktualisierung).
- Backup und Wiederherstellung von Einstellungen, Verlauf und Autosavern als ZIP.
- Dateisuche im Nero-Dokumentordner.
- Gemeinsames Profil, Theme (Dunkel/Hell/System), Akzentfarbe, Auto-Save-Intervall, Favoriten.
- Android: Erkennung installierter Nero-Apps und Start über die Android-Bridge.
- Automatisierter Smoke-/Integrationstest (siehe `Tests/smoke`).

### Behoben (während der Tests gefunden)
- NSIS-Installer startete die App nach stiller Installation ungewollt (`runAfterFinish: false`).
- Prozesserkennung in der verpackten App auf PowerShell umgestellt.
- Versionsvergleich normalisiert (`1.0.0.0` = `1.0.0`).
- Interne Testvariablen werden nicht mehr an gestartete Programme vererbt.
- Reparatur/Aktualisierung entfernt bei installierter App zuerst sauber die alte Version und installiert frisch (umgeht NSIS-In-Place-Updateproblem), mit Erfolgskontrolle.

### Bekannte Einschränkungen
- Programmverwaltung und Backup nur unter Windows; auf Android ist die Installation manuell per APK vorgesehen.
- Das Installationsprogramm signiert nicht (SmartScreen-Hinweis möglich).
- Die Installer-Reparatur ist als „deinstallieren + neu installieren“ umgesetzt; Einstellungen/Dokumente bleiben erhalten.

## [NeroText 1.0.0] – 2026-12-26
- Rich-Text-Editor: Schriftart, Größe, Farbe, Fett/Kursiv/Unterstrichen/Durchgestrichen, Ausrichtung, Zeilen-/Absatzabstand, Formatvorlagen, Überschriften, Listen, Einzug, Tabellen (Zeilen/Spalten), Bilder, Linien, Seitenumbruch, Undo/Redo.
- Kopf-/Fußzeile, Seitenzahlen, Seitenformat/-ränder, paginierte Vorschau, PDF-Export, Inhaltsverzeichnis, Suchen/Ersetzen, Kommentare, Änderungsverfolgung (annehmen/ablehnen), Autosave mit Wiederherstellung, Verlauf, Startargumente.
- Eigenes Format `.nerotext`; DOCX-Export und -Import (OOXML); System-Rechtschreibprüfung (Chromium).
- Bekannte Einschränkungen: kein Diagramm-Import aus `.nerochart.json`; DOCX-Import ohne Nummerierungsdefinitionen/Kopf-/Fußzeilen/Kommentare; TOC-Einträge nicht klickbar; Änderungsverfolgung deckt nicht jede Sonderaktion ab.

## [NeroTabelle 1.0.0] – 2026-12-26
- Formel-Engine mit Bezügen, Bereichen, Blattbezügen, Operatoren, Zykluserkennung, Fehlerwerten und ca. 45 deutschen/englischen Funktionen (SUMME, MITTELWERT, WENN, SVERWEIS, XVERWEIS, WVERWEIS, RANG, SUMMEWENN, ZÄHLENWENN, WENNFEHLER, Text-/Mathe-/Datumsfunktionen u. a.).
- Raster mit Bereichsauswahl, Tastatur-/Formelbearbeitung, Kopieren/Einfügen (intern + TSV), Undo/Redo, Formatierung, Rahmen, Zahlenformate, Spalten-/Zeilengröße, Verbinden, Einfügen/Löschen.
- Sortieren, AutoFilter, bedingte Formatierung, Datenvalidierung, Diagramme (Balken/Linie/Kreis, Export `.nerochart.json`/SVG/PNG, Import), Pivot-Tabellen.
- `.nerotabelle`, XLSX-Import/-Export, CSV, Druckansicht/PDF, Autosave, Verlauf, Startargumente.
- Bekannte Einschränkungen: Formeln werden bei Sortieren/Strukturänderungen nicht automatisch angepasst; „Außenrahmen“ wirkt pro Zelle; XLSX-Import ohne geteilte Formeln/Diagramme/Pivots/Validierung.

## [NeroNotizen 1.0.0] – 2026-12-26
- Notizbücher, verschachtelte Abschnitte, unbegrenzt viele Seiten; freie Notizfläche mit Textblöcken (Formatierung), Bildern, editierbaren Tabellen, Checklisten, Anhängen, internen Links und URLs.
- Verschieben/Skalieren per Pointer (Touch), Duplizieren, Ebenen, Undo/Redo.
- Zeichnen mit Stift, Textmarker und Radierer, Farben/Stärken, glatte Linien, Touch-/Stift-fähig.
- 7 Seitenvorlagen, Tags und Tag-Filter, Volltextsuche über alle Notizbücher, PDF-/HTML-Export.
- `.neronotizen` (ZIP mit Assets), Öffnen/Import, Autosave, Verlauf, Startargumente.
- Nicht implementiert: optionale lokale Netzwerk-Synchronisation (bewusst weggelassen, keine Attrappe).

## [NeroSlides 1.0.0] – 2026-12-26
- Folienverwaltung mit 6 Layouts, Miniaturen, Übersicht (Sorter), Duplizieren/Löschen/Umordnen.
- Editor mit Textbearbeitung und Formatierung, 6 Formen, Bildern, Tabellen, Diagrammen (gemeinsamer SVG-Renderer), Verschieben/Skalieren/Drehen, Ebenen, Deckkraft, Undo/Redo.
- 5 Vorlagen/Design-Paletten + eigene Farben, Animationen (Erscheinen/Einblenden/Hereinfliegen) und Übergänge (Fade/Slide/Zoom).
- Präsentationsmodus mit Vollbild und schrittweisem Aufdecken, Referentenansicht (Notizen, nächste Folie, Timer), Notizen-Ansicht.
- PDF-Export, PPTX-Export/-Import, Import aus `.nerotext` (Gliederung) und `.nerochart.json`; Autosave, Verlauf, Startargumente.
- Bekannte Einschränkungen: PPTX-Import ohne Gruppen/SmartArt/OLE/Medien; native PPTX-Diagramme nur über zwischengespeicherte Werte; Prüfung gegen echtes PowerPoint steht aus.

## Bestandsprojekte (unverändert übernommen)
- **NeroCut 0.3.1** (Windows, portable) und Android 0.1.1 – Quellcode und Releases unverändert; Backup in `Backups/`.
- **NeroPrint 1.1.0** (Windows-Installer, Android-APK) – Quellcode und Releases unverändert; Backup in `Backups/`.
- Beide sind im Launcher eingetragen, werden als installiert/portabel erkannt und lassen sich starten.
