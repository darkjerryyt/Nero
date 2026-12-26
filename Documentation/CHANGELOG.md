# Änderungsprotokoll – NERO ECOSYSTEM

Format angelehnt an „Keep a Changelog“. Die neuen Anwendungen folgen SemVer und starten mit 1.0.0.

## [NeroEdit 1.0.0] – 2026-12-26

### Hinzugefügt
- Neues Bildbearbeitungsprogramm (Photoshop-Klon) als Windows-Installer und Android-APK, dunkles Design mit Neon-Grün, offline.
- Ebenen: hinzufügen, duplizieren, umordnen, löschen, Sichtbarkeit, Deckkraft, 6 Blend-Modi (Normal, Multiplizieren, Negativ multiplizieren, Überlagern, Abdunkeln, Aufhellen), zusammenführen, reduzieren, umbenennen, Miniaturen.
- Werkzeuge: Verschieben, Rechteck-/Ellipsenauswahl, Lasso, Zauberstab, Pinsel (Größe/Härte/Deckkraft), Bleistift, Radierer, Farbeimer (Toleranz, zusammenhängend), Verlauf, Pipette, Text, Rechteck, Ellipse, Linie, Zuschneiden, Hand.
- Auswahloperationen (alles, aufheben, umkehren, löschen, kopieren, ausschneiden, einfügen als neue Ebene); Verschieben mit Auswahl verschiebt Inhalt und Auswahl gemeinsam.
- Filter: Helligkeit/Kontrast, Graustufen, Sepia, Invertieren, Schwellenwert, Box-Blur, Schärfen, Verpixeln – auf Wunsch nur im ausgewählten Bereich.
- Bildoperationen: horizontal/vertikal spiegeln, 90°/180° drehen, Größe ändern (bilinear), zuschneiden.
- Undo/Redo (20 Schritte), Verlaufsverwaltung, Autosave mit Wiederherstellungsdialog, Verlauf, Einstellungen, Startargumente `--open`/`--recent`.
- Eigenes Projektformat `.neroedit` (ZIP-Container mit Ebenen-Metadaten und RGBA-Rohdaten); Import PNG/JPG/WebP/BMP/GIF, Export PNG/JPG/PDF.
- 67 automatisierte Tests (Kern, Projektformat, Editor), Smoke-Test der Oberfläche, Installer und APK.

### Behoben (während der Tests gefunden)
- Schärfen-Filter hatte das Vorzeichen der Unscharfmaskierung vertauscht (Abdunkeln statt Kantenbetonung).
- Pinsel mit Härte 100 % erzeugte trotzdem einen weichen Rand; jetzt knallharte Kante.
- Verschieben mit aktiver Auswahl ließ Inhalte nur innerhalb der Auswahl zu und löschte die Quelle nicht sauber; jetzt wird die Auswahl mitverschoben.
- „Auswahl umkehren“ bei komplett ausgewählter Fläche hinterließ eine leere Maske statt „keine Auswahl“.
- Pinsel, Radierer und Linien summierten ihre Deckkraft über die vielen Einzelstempel eines Strichs (50 % Deckkraft ergab fast volle Deckung); jetzt wird die Deckung je Geste in einem Puffer gesammelt und einmalig geblendet – die Deckkraft bleibt über den ganzen Strich konstant.
- Nach „Autosave wiederherstellen“ blieb die Sicherung liegen und der Dialog erschien bei jedem Start erneut; der Eintrag wird jetzt nach dem Wiederherstellen entfernt.

### Bekannte Einschränkungen
- Keine Frei-Transformation ganzer Ebenen (nur Pixelverschieben), kein Magnetisch-Lasso/Klonstempel/Textur; Text wird als Pixel gerastert und ist nicht nachträglich editierbar; Filter ohne Live-Vorschau; Oberfläche nicht visuell geprüft, Android-APK nicht auf Gerät gestartet.

## [Nero Launcher 1.0.0] – Erweiterung 2026-12-26

### Hinzugefügt
- **Spiele & Programme:** eigener Tab, um Spiele und Anwendungen (`.exe`, `.lnk`, `.bat`, `.cmd`) mit optionalen Startargumenten hinzuzufügen, zu bearbeiten, als Favorit zu markieren, zu starten, zu schließen, im Ordner zu zeigen und zu entfernen; eigene Datei `extras.json`, Icon über die Windows-Shell, Startzähler und zuletzt verwendet.
- **NeroEdit** im Launcher-Manifest (7 Programme), in der Übersicht, Projektzuordnung (`.neroedit`) und Dateisuche.
- **Pfadwahl** akzeptiert für Automatisierung einen Pfad ohne Dialog; ungültige Pfade werden abgelehnt.
- **Backup** mit eindeutigem Zeitstempel und Erfolgsprüfung; Wiederherstellung nur gültiger Namen im Backups-Ordner.
- **Automatisierter Integrationstest** (`Tests/smoke/run-launcher-suite.mjs`): Installation, Start, Fenster, Schließen und Deinstallation von NeroTabelle, NeroNotizen, NeroSlides, NeroPrint, NeroCut und NeroEdit; Pfadwahl, Backup/Wiederherstellung, Dateisuche, portable NeroCut-Installation und Spiele-&-Programme-Verwaltung; vollständiges Aufräumen und Abschlussprüfung auf Reste.
- Statusfeld `windowOpen` (sichtbares Hauptfenster erkannt) neben `running`.

### Behoben (während der Tests gefunden)
- **NeroCut ließ sich über den Launcher nicht schließen:** Bei portablen Apps heißt der Entpack-Stub anders als der App-Prozess und hat zunächst kein Fenster. „Schließen“ spricht jetzt alle zugehörigen Prozessnamen an, sendet `CloseMainWindow` nur an Prozesse mit Fenster, wartet, versucht es erneut, wenn das Fenster erst während des Wartens erscheint, und beendet nur ohne Fenster (z. B. einen noch entpackenden Stub) zwangsweise.
- **Deinstallation der portablen NeroCut-Kopie schlug fehl** (`app.getPath is not a function`): lokale Variable überdeckte das Electron-`app`-Modul; Desktop-Verknüpfung wird jetzt korrekt entfernt.
- Test-Orchestrator blieb nach dem Testlauf hängen, weil gestartete Programme die geerbten Ausgabe-Pipes offen hielten (`stdio: 'ignore'`).
- Test-Orchestrator entfernt Desktop-Verknüpfungen und Reste von Testprogrammen jetzt unabhängig davon, ob der Programmordner noch existiert; vor dem Test vorhandene Verknüpfungen (z. B. eine eigene portable NeroCut-Verknüpfung) werden gesichert und danach wiederhergestellt.
- **Backup-Wiederherstellung war additiv statt ersetzend:** Nach dem Backup erstellte Einträge (KV-Werte, `extras.json`) blieben erhalten. Jetzt wird das Backup in einen Temp-Ordner entpackt, geprüft und der AppData-Ordner vollständig ersetzt; der Test prüft das mit einem nach dem Backup gesetzten Wert.
- **Pfadwahl akzeptierte beliebige Dateien als Programm:** `select-exe` prüft jetzt die Endung `.exe`; der Test versucht eine `.txt`-Datei.
- **Startfehler** gestarteter Programme (Launcher und Spiele & Programme) werden abgefangen (`child.on('error')`), statt den Hauptprozess zu beenden.
- **Schließen in Spiele & Programme** nutzt jetzt denselben Ablauf wie das Schließen installierter Programme (nur Fenster ansprechen, warten, bei Bedarf erneut versuchen, nur ohne Fenster zwangsweise beenden); toter Code entfernt.
- **Doku korrigiert:** Blend-Modi (6 statt 12), Undo-Schritte (20 statt 30), Testzahlen und Beschreibung des Backups/der Testoptionen.

### Bekannte Einschränkungen
- Reparatur/Aktualisieren sind in der aktuellen Suite nicht enthalten (früherer Test mit NeroText).
- „Beenden erzwingen“ und „Im Ordner zeigen“ sind implementiert, aber nicht automatisiert geprüft.
- Der portable NeroCut-Start dauert ca. 45–60 s, weil die 315-MB-EXE bei jedem Start entpackt wird.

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
