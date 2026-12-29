# Funktionsmatrix – NERO ECOSYSTEM 2.0

> **Nachtrag 2.1.0 / NERO GAMING SUITE 1.0.0 (28.12.2026):** Sieben neue Gaming-Programme
> (NeroControl, NeroMonitor, NeroPing, NeroInput, NeroGameHub, NeroStorage, NeroReplay) und die
> Launcher-Kategorie **GAMING** sind implementiert. Die vollständige, ehrliche Einordnung nach
> Status (ja/teilweise/nein) steht in `Documentation/NERO-GAMING-FEATURE-MATRIX.md`; Testnachweise
> in `NERO-GAMING-TEST-REPORT.md`, Gerätegrenzen in `NERO-GAMING-DEVICE-COMPATIBILITY.md`.

Statusangaben:
- **Vollständig** – implementiert und durch automatisierte Tests (Logik/Format/DOM), Build und/oder Starttest belegt.
- **Teilweise** – implementiert, aber mit klar benannten Einschränkungen oder nur teilweise geprüft.
- **Geplant** – nicht umgesetzt, nur als Vorhaben dokumentiert.
- **Nicht unterstützt** – bewusst nicht umgesetzt (z. B. wegen Plattformgrenzen oder Offline-Prinzip).

> **Stand 2.0.3 (28.12.2026):** Launcher 2.0.3 und die geänderten Office-Programme NeroText,
> NeroTabelle und NeroSlides 2.0.3 sind veröffentlicht (Update-Portal und `Releases/Windows`);
> Einzelheiten in `CHANGELOG.md` und `NEROSWITCH-OFFICE-CHECK.md`. Android-APKs bleiben auf 2.0.0.
>
> **Für alle Oberflächen gilt:** Es fand keine visuelle Sichtprüfung durch einen Menschen statt.
> „Vollständig“ bei UI-Funktionen heißt: Code vorhanden, Typprüfung grün, Logik-/DOM-Tests grün,
> Build und unsichtbarer Starttest bestanden, im Launcher-Smoke geprüft soweit dort abgedeckt.
> **Android:** APKs sind gebaut und signiert, aber nicht auf Gerät/Emulator gestartet.
> **Office-Interoperibilität:** DOCX/XLSX/PPTX/ODT wurden gegen die eigene Implementierung getestet,
> nicht gegen Microsoft Office oder LibreOffice.

## Nero Shared Core

| Funktion | Status | Nachweis / Hinweis |
| --- | --- | --- |
| Designsystem (`theme.css`), dunkel/hell, Neon-Grün #00FF00 | Vollständig | von allen Apps genutzt |
| Benutzerprofil, Einstellungen, Theme, Akzent, Favoriten | Vollständig | Shared-Tests + Launcher-Smoke |
| Verlauf, Favoriten, Autosave, Dateicontainer, Logging | Vollständig | Shared-Tests |
| Diagramm-Renderer für 7 Typen (`bar`, `barh`, `line`, `area`, `pie`, `doughnut`, `scatter`), Datenbeschriftung, Trendlinie | Vollständig | Unit-Tests in NeroTabelle/NeroSlides |
| Dokumentenschutz AES-256-GCM/PBKDF2 (`secure.ts`) | Vollständig | Unit-Tests (NeroText/NeroNotizen) |
| Benachrichtigungen (System + in-App) | Teilweise | in Launcher/Apps implementiert; System-Notification nicht automatisiert geprüft |
| Geräteverwaltung | Teilweise | Geräteinfo im Launcher; keine geräteübergreifende Synchronisation |
| Update-Engine, Discovery, Backup | Teilweise | im Launcher umgesetzt; Updates aus lokalem Ordner oder optionaler Cloud-Quelle (HTTPS, SHA-256-Pflicht) |
| Gemeinsame Bearbeitung / Echtzeit-Kollaboration | Geplant | nicht umgesetzt (Offline-Prinzip) |
| Cloud-Konto, Telemetrie, kostenpflichtige APIs | Nicht unterstützt | bewusst ausgeschlossen |

## Nero Launcher 2.0

| Funktion | Status | Nachweis / Hinweis |
| --- | --- | --- |
| Markenauftritt: Logo, Graphit/Schwarz + Neon-Grün, helle Variante, Splashscreen, Sidebar, Topbar, Statusleiste | Vollständig (nicht visuell geprüft) | Smoke: Oberfläche rendert, keine JS-Fehler; 63/63 Eval-Prüfungen |
| Dashboard (Begrüßung, Schnellaktionen, Kennzahlen, Favoriten, Programmstatus, Updates, Speicher, Neuigkeiten) | Vollständig (nicht visuell geprüft) | Daten aus echter IPC; Oberfläche nicht gesichtet |
| Kommandosuche Strg+K (Navigation, Programme, Projekte, Extras, Dateien, Aktionen) | Vollständig (nicht visuell geprüft) | implementiert; nicht per Tastatur automatisiert getestet |
| Programmseiten (Öffnen, Schließen, Status, Version, letzte Projekte, Update, Reparatur, Pfad, Deinstallation, Favorit, Changelog) | Teilweise | Aktionen nutzen dieselbe geprüfte IPC wie die Programmliste; Detailseite nicht separat durchgeklickt |
| Programmverwaltung (Installieren, Starten, Schließen, Aktualisieren, Reparieren, Deinstallieren, Pfad wählen) | Vollständig | End-to-End-Suite: Installation, Start, Fenster, Schließen, Deinstallation je Programm; Reparatur/Aktualisieren gleicher Mechanismus, in dieser Suite nicht enthalten |
| „Im Ordner zeigen“ / „Beenden erzwingen“ | Teilweise | implementiert, nicht automatisiert geprüft |
| Spiele & Programme (hinzufügen, bearbeiten, Favorit, starten, schließen, entfernen) | Vollständig | End-to-End-Suite (14 Prüfungen) |
| Programme und Spiele & Programme: **Suche und Sortierung** | Vollständig (nicht visuell geprüft) | Spiele & Programme: Suchfeld über Name, Art, Pfad, Argumente, Steam-App-ID; Sortierung Name (A–Z/Z–A), Favoriten zuerst, Spiele zuerst, zuletzt gestartet, zuletzt hinzugefügt; 4 Unit-Tests (`extras-filter.test.ts`). Programme: Suchfeld über Name, Beschreibung, Status; Sortierung Name (A–Z/Z–A), Favoriten zuerst, installiert zuerst; 3 Unit-Tests (`apps-filter.test.ts`). Typecheck und Build grün; Seiten nicht im Browser angesehen |
| Spiele & Programme: **PC scannen** (installierte Programme und Spiele finden und übernehmen) | Vollständig (nicht visuell geprüft) | `app-scan.cjs`: Startmenü-, Desktop-Verknüpfungen, Registry (Anzeigename/Icon-Pfad) und Steam-Bibliotheken (`libraryfolders.vdf`, `appmanifest_*.acf`); Filter für Deinstaller, Setup/Update, Windows-Bordwerkzeuge und System-Apps; Spiel-Erkennung über Launcher-Ordner. 15 Unit-Tests (Scan + Dialog-Logik); echter Scan auf diesem PC: 109 Funde, davon 48 Steam-Spiele; IPC-Test (Electron-Stub): Steam-Felder, Sammelübernahme, Duplikat-Schutz. Steam-Start/-Schließen mit echtem laufendem Spiel nicht geprüft; Dialog nicht angesehen; Aufnahme aus dem Startmenü nur, nicht von Start-Kachel-Apps (UWP/MSIX) |
| Projekte: Verlauf, Favoriten, entfernen, löschen, Filter | Vollständig (nicht visuell geprüft) | Shared-Verlauf; Öffnen per `--open/--recent`; nicht mit echten App-Dateien durchgeklickt |
| Dateisuche im Nero-Ordner | Vollständig | Suite: Testdateien gefunden und zugeordnet, Backups ausgeschlossen |
| Backup erstellen/wiederherstellen (ersetzend) | Vollständig | Suite (9 Prüfungen) |
| Automatisches Backup nach Tagen | Teilweise | implementiert (Timer 4 s nach Start); nicht automatisiert getestet |
| **PC Discovery:** Schnellscan (Registry, Installationsordner, Verknüpfungen, Pakete) | Vollständig | Launcher-Smoke: 8/8 Programme erkannt, Quellen, Versionen, Pakete, keine Fehlzuordnung; keine Datei geändert |
| **PC Discovery:** erweiterter Laufwerksscan, weitere Laufwerke, Zusatzordner, Abbruch, Fortschritt | Teilweise | implementiert (Caps, Skip-Liste, Abbruch); nicht im Smoke durchlaufen (zu langsam) |
| **PC Discovery:** Projekte/Konfiguration/Backups zählen | Vollständig | Launcher-Smoke |
| **PC Discovery:** „In Launcher übernehmen“ | Teilweise | implementiert (nur bestätigte Pfade, nur wenn nicht installiert, `nerolauncher` → bereits integriert, unbekannte App abgelehnt); Übernahme eines echten Zweitpfads nicht im Smoke getestet |
| **PC Discovery:** Duplikate, beschädigte Einträge, unbestätigte Funde | Vollständig | Logik + Unit-Tests; Smoke: 0 unbestätigt nach Metadatenkorrektur |
| **Update-Center:** Übersicht, Changelog, Updateplanung, Verlauf | Vollständig | Smoke: 8 Einträge, Prüfsummen, Rollback-Kandidaten, Verlauf lesbar |
| **Update-Center:** Prüfsummenprüfung (SHA-256) | Vollständig | Smoke: `verify-package` NeroText „Prüfsumme stimmt“; fehlende Prüfsumme erlaubt Update, falsche bricht ab (Logik + Unit-Tests) |
| **Update-Center:** Einzel-/Sammelupdate | Teilweise | Update-Pfad real ausgeführt (4 Apps von 1.0.0 auf 2.0.0 still aktualisiert); Cloud-Paket-Pfad für Einzel-, Sammel- und Auto-Update implementiert und per IPC-Test (Manifest → Download → SHA-256) sowie Fortschrittsereignissen des Hauptprozesses geprüft (Bridge `on` in installierter 2.0.1 vorhanden, echter Renderer-Fortschritt bei laufendem Download nicht mitgeschnitten); Sammel- und Auto-Update schließen den Launcher aus (Unit-Test `batchUpdateTargets`); echtes stilles Installieren eines Cloud-Pakets in eine App nicht ausgeführt (würde installierte Version ändern) |
| **Update-Center:** Rollback auf frühere Version | Teilweise | Kandidatenfindung (nur ältere Versionen, Unit-Test) + Validierung + Prüfsumme getestet; Cloud-Vorgängerversion wird im Update-Center als Rollback-Kandidat angezeigt (IPC-Test mit Test-Release), Kandidatenauswahl `pickRollbackCandidate` per Unit-Test abgedeckt; Cloud-Rollback-Download und echte Rückstufung im Launcher nicht ausgeführt (würde installierte Version ändern), Worker-Rollback live 14/14 je Environment |
| **Update-Center:** Launcher-Selbstupdate | Vollständig | 2.0.0 → 2.0.1 über die Production-Website: Manifest geholt, Update angeboten, 102 MB geladen (Fortschrittsereignisse im IPC-Test), SHA-256 geprüft; Installer still installiert (Produktversion 2.0.1.0), Smoke-Test der installierten 2.0.1 ok (Version 2.0.1, `window.neroDesktop.on` vorhanden, 0 Fehler); 2.0.2 als eigener Installer gebaut, veröffentlicht und installiert (Manifest: 2.0.2 aktuell, 2.0.1 als Vorgängerversion; Download 102.106.292 Bytes, SHA-256 OK) |
| **Update-Center:** automatische Prüfung täglich/wöchentlich, optional Auto-Installation | Teilweise | implementiert, inaktiv bei „manuell“, Launcher wird nie automatisch ersetzt (Unit-Test); nicht über Zeitsprung getestet |
| **Update-Center:** Cloud-Update-Quelle (`updates.json` per HTTPS) | Vollständig | Seit 29.12.2026 GitHub Releases (HTTPS-Manifest mit absoluten Paket-URLs, Redirect auf release-assets.githubusercontent.com); davor gegen die Freebuff-Production-Website geprüft: Manifest, Notizen, Vorgängerversion/Rollback-Angebot, Download mit SHA-256-Pflicht und Fortschrittsereignissen, Selbst-Update 2.0.1 (16/16). „Für Cloud vorbereiten“ bleibt für eigene Hosting-Ziele; nur Nero-Programme und Launcher, nicht Android-APKs oder fremde Programme |
| **Update-Center:** Online-Download mit Wiederaufnahme | Geplant | nicht umgesetzt; Cloud-Pakete werden nur komplett geladen |
| **NeroSwitch:** Datei-Konverter im Launcher | Teilweise (nicht visuell geprüft) | Konvertierungen für Dokumente (`.nerotext`/DOCX/ODT/RTF/HTML/TXT/MD), Tabellen (`.nerotabelle`/XLSX/ODS/CSV/TSV/JSON/XML → ohne JSON/XML-Ausgabe), Präsentationen (`.neroslides`/PPTX/HTML), Notizen (`.neronotizen` → DOCX/HTML/MD/TXT) und Bilder (PNG/JPG/WebP/BMP/GIF/`.neroedit`-Projekt → PNG/JPG/WebP); Verlusthinweise je Zielformat in der Oberfläche. 11 Vitest-Tests grün, Launcher gesamt 57/57, Typecheck/Build grün (Engines als eigene Chunks). Installierter Smoke-Test 2.0.2 (finaler Build): `.nerotext` → `.docx`, `.csv` → `.xlsx`, `.neroedit` → `.png` in der echten Oberfläche umgewandelt (MIME und Größen korrekt, 3 Hinweise, 0 JS-Fehler); früherer Build `.png` → `.jpg`; ungültige Speicherdaten und fehlende Pfade werden abgelehnt. Bildcodierung nicht in Vitest, nur per Smoke; Native Dialoge/Ordnerauswahl, Öffnen/Im Ordner mit vorhandener Datei, Ziehen und Ablegen nicht geklickt; Oberfläche nicht gesichtet. Nicht unterstützt: Audio/Video, PDF, NeroCut, NeroPrint, unbekannte Endungen. Kleine Dateien: ZIP-Container verlustfrei (279 KB → 11 KB im Test); Level 9 bringt keine Ersparnis, daher Level 6. Office-Prüfung 28.12.2026 (Open XML SDK statt echtem Word/Excel/PowerPoint, da nicht installiert): DOCX-/PPTX-Schemafehler in 2.0.3 behoben; 2.0.3 ergänzt echte DOCX-Hyperlinks, Seitenumbrüche und Listen, XLSX-Dynamik-Metadaten, Fixierung, Filter, Validierung, bedingte Formatierung, Blattfarben und Namen sowie PPTX-Schriftarten und Bullets; 5 neue Proben mit Open XML SDK 0 Fehler; XLSX-Diagramme/Sparklines/Pivot, echte PPTX-Diagramme/Animationen und echtes Office weiterhin offen bzw. ungeprüft (siehe `Documentation/NEROSWITCH-OFFICE-CHECK.md`) |
| **Update-Website (`UpdatePortal/`):** öffentliche Download-Seite, Admin-Upload (Token), `updates.json`, Teile-Upload/Download, Vorgängerversion & Rollback | Ja (aktive Update-Quelle seit 29.12.2026: GitHub Releases; alte Freebuff-Adresse leitet seit 29.12.2026 per Redirect-Worker auf GitHub um, alte Site mit R2 gelöscht) | GitHub Release `updates` in `darkjerryyt/Nero`: Manifest `https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json`, 16 aktuelle Pakete + 13 Vorgängerversionen (2,96 GiB); Launcher 2.6.0 neu gebaut mit dieser Standardadresse; Prüfskript `Tools/publish-github-release.mjs`; Live-Prüfung 29.12.2026: alle 29 Pakete vollständig geladen, SHA-256 und API-Digests stimmen. Freebuff-Site `0b2995c7-c75b-430a-bc9f-e1403c2152a5` (Redirect-Worker, 2 Redirect-Tests + 8 Archiv-Worker-Tests = 10/10, Live-Weiterleitung 29.12.2026 geprüft: Manifest und Launcher 2.6.0 über die alte Adresse geladen, R2 0 Bytes); frühere Portal-Sites `nero-update-portal-64gh6w(-preview).freebuff.site` gelöscht. **Historisch (archivierter Portal-Worker, vor 29.12.2026):** 7 Node-Tests damals (heute 8 mit `keepPrevious:false`; Worker mit In-Memory-R2, SHA-256-Vektoren, Manifest-Kompatibilität, Vorgängerversion, Rollback-Tausch); Live-Tests Preview: Admin-API/Download 18/18, Launcher ↔ Website 10/10, 41-MB-Upload in 2 Teilen in 20 s; Rollback-Livetest Preview und Production je 14/14; Production: 28/28 (API + Launcher-Hauptprozess), 2.0.1-Release 16/16 (echter Installer, 102 MB in 3 Teilen, Launcher-Download in 7–13 s); Seiten im Browser geladen (keine Konsolenfehler), Admin-Rollback-Knopf nicht im Browser geklickt, Upload-Formular nicht durchgeklickt |
| Einstellungen: Profil, Theme, Akzent, Startseite, Splash, Updateverhalten, Benachrichtigungen, Speicherorte, Datenschutz, Scan-Ordner, Backup-Plan | Vollständig | Smoke: `settings-set/get` inkl. Wiederherstellung und Ungültig-Prüfung |
| Autostart mit Windows | Teilweise | `autostart-get/set` implementiert; Status im Smoke gelesen, Setzen nicht getestet (würde Registry ändern) |
| Geräteübersicht | Vollständig | Smoke: Hostname, CPU-Kerne, RAM, Laufwerk, Pfade |
| Sprache | Teilweise | Oberfläche nur Deutsch; Umschaltung „Weitere Sprachen“ geplant |
| Android: installierte Nero-Apps erkennen und öffnen | Teilweise | über `NeroAndroid`; nicht auf Gerät getestet |
| Android: Installer-Verwaltung, PC-Erkennung, Update-Center, Backup, Autostart | Nicht unterstützt | Windows-Funktionen; auf Android manuelle APK-Installation |

## NeroText 2.0

| Funktion | Status | Nachweis / Hinweis |
| --- | --- | --- |
| Mehrseitige Dokumente, Seitenumbrüche, Abschnittsumbrüche, Hoch-/Querformat, eigene Ränder, Spalten, Spaltenumbrüche | Vollständig (Logik/Tests) | Abschnittsmodell + Tests; Oberfläche nicht visuell geprüft |
| Kopf-/Fußzeile, erste/gerade/ungerade Seite, Seitenzahlen und -formate | Vollständig | Tests |
| Wasserzeichen, Seitenhintergrund, Seitenrahmen | Vollständig | Tests; DOCX-Export/-Import ohne Abschnitte/Wasserzeichen/Rahmen (Teilweise) |
| Schriftbibliothek/-verwaltung, Zeichen-/Zeilen-/Absatzabstand, Einzüge, Tabstopps | Vollständig | vorhandene + neue Tests; Systemschriften |
| Absatzrahmen/-schattierung, Formatvorlagen, eigene Formatvorlagen, Dokumentdesigns, Format übertragen | Vollständig | Tests zu eigenen Vorlagen/Designs |
| Erweiterte Listen, mehrstufige Nummerierungen, eigene Nummerierungsformate, Textfelder, Formen, WordArt-ähnliche Gestaltung | Teilweise | Grundfunktionen vorhanden; nicht jede Sonderform im Detail getestet |
| Tabellen (verbinden/teilen, Vorlagen, automatische Formatierung) | Vollständig | Tests |
| Bilder (frei positionieren, Zuschnitt, Korrekturen, Transparenz, Rahmen, Effekte), Formen, Diagramme, SVG, Gleichungen, Sonderzeichen, eingebettete Dateien | Teilweise | Vorhandenes aus 1.0 + Erweiterungen; Gleichungen/Gleichungseditor nicht als vollständiger Formeleditor umgesetzt |
| Hyperlinks, Lesezeichen, Querverweise, Beschriftungen, Index/Stichwortverzeichnis | Teilweise | Hyperlinks, Beschriftungen, Abbildungs-/Tabellenverzeichnis vorhanden; Index und Querverweise nur teilweise/teilweise geplant; DOCX-Export schreibt externe Links als echte `w:hyperlink` (2.0.3) |
| Inhaltsverzeichnis, Abbildungs-/Tabellen-/Literaturverzeichnis | Vollständig | Tests |
| Fuß-/Endnoten (DOCX-Roundtrip), Quellenverwaltung APA/MLA/Chicago | Vollständig | Tests |
| Gliederungsansicht, Dokumentstruktur | Teilweise | Struktur vorhanden, Gliederungsansicht eingeschränkt |
| Änderungsverfolgung, annehmen/ablehnen, Dokumente vergleichen/zusammenführen | Vollständig | Tests (Vergleich/Zusammenführung neu) |
| Serienbrief (CSV/JSON, `{{Feld}}`), personalisierte Dokumente | Vollständig | Tests |
| Briefumschläge und Etiketten | Geplant | nicht umgesetzt |
| Formulare/Formularfelder, Bearbeitungsrechte | Teilweise | Schreibschutz/Passwortschutz vorhanden; Formularfelder nicht umgesetzt |
| Passwortschutz (AES-256-GCM), Schreibschutz | Vollständig | Tests |
| Rechtschreib- und Grammatikprüfung, Synonymwörterbuch | Teilweise | System-Rechtschreibprüfung; Grammatik/Synonyme nicht umgesetzt |
| Wortzählung, Lesbarkeitsanalyse, Barrierefreiheitsprüfung, Vorlesen | Vollständig | Tests; Vorlesen nutzt Systemstimmen, nicht automatisiert hörbar geprüft |
| Spracheingabe | Geplant | nicht umgesetzt |
| Kommentare und Erwähnungen, gemeinsame Bearbeitung | Teilweise | Kommentare vorhanden; Erwähnungen/Echtzeit-Zusammenarbeit nicht umgesetzt |
| Dokumentwiederherstellung, Versionsverlauf | Vollständig | Autosave/Wiederherstellung vorhanden; Versionsverlauf als Sitzungsfunktion |
| KI-Funktionen (Erstellung, Zusammenfassung, Umformulierung, Stil, Gliederung, intelligente Formatierung, Vorlagenvorschläge) | Geplant | keine KI-Integration (offline, keine APIs) |
| PDF analysieren / OCR | Nicht unterstützt | kein PDF-Import in bearbeitbaren Text, keine OCR – bewusst nicht als Attrappe |
| Formate: `.nerotext`, DOCX (Import/Export), PDF | Vollständig | Roundtrip-Tests, kein Abgleich mit MS Word; 2.0.3: DOCX mit echten Hyperlinks, Seitenumbrüchen, Word-Listen (`numbering.xml`), fetten Tabellenköpfen und `docProps/core.xml`; Open XML SDK 3.1.1 (Office 2019) für neue Proben 0 Fehler; echtes Word nicht geprüft (siehe `Documentation/NEROSWITCH-OFFICE-CHECK.md`) |
| Formate: ODT, RTF, HTML, TXT, Markdown | Teilweise | Import/Export mit einfachem Funktionsumfang, Tests |
| Format: `.doc` | Nicht unterstützt | wird abgelehnt |
| Windows-Installer, Android-APK | Vollständig (Build) | Starttest Windows ok; Android nicht auf Gerät |

## NeroTabelle 2.0

| Funktion | Status | Nachweis / Hinweis |
| --- | --- | --- |
| Arbeitsmappen, mehrere Blätter, umbenennen, verschieben, einfügen/löschen, verbinden, formatieren, Rahmen, Farben, Schrift | Vollständig | Tests; Oberfläche nicht visuell geprüft |
| Zahlen-/Währungs-/Datums-/Prozentformate, benutzerdefinierte Zahlenformate | Vollständig | Tests |
| Bedingte Formatierung, Zellstile, Zellschutz, Blattschutz, Passwortschutz | Vollständig | Tests; XLSX-Export/Import übernimmt bedingte Formatierung (Zellregeln, zwischen, enthält, Duplikate) und Blattfarbe (2.0.3); Blattschutz nicht als XLSX |
| Fixierte Zeilen/Spalten, geteilte Fenster, Gruppierung/Gliederung | Vollständig | Tests zu Fixierung; Gliederung implementiert; XLSX-Export/Import übernimmt fixierte Zeilen/Spalten (2.0.3) |
| AutoAusfüllen, Blitzvorschau, intelligente Tabellen | Vollständig | Tests |
| Formel-Engine: relative/absolute/gemischte Bezüge, Blattbezüge, verschachtelte Formeln, Fehlerwerte, Zykluserkennung, `;`/`,` | Vollständig | Tests |
| Funktionen: Mathe, Statistik, Logik, Suche, Text, Datum/Zeit, Finanz-, Info-, technische Funktionen (100+ DE/EN) | Vollständig | 76 Tests |
| Dynamische Arrays (FILTER, SORTIEREN, EINDEUTIG, SEQUENZ) mit Spill | Vollständig | Tests; XLSX-Export nutzt `_xlfn._xlws.FILTER`/`SORT`, `cm="1"`, `xl/metadata.xml` und gecachte Spill-Werte; Import überspringt Cache-Spill-Zellen (2.0.3) |
| Namensmanager, Formelassistent, Formelvorschläge | Teilweise | Namensmanager + Vorschläge implementiert; Assistent nicht separat geprüft; benannte Bereiche werden als `definedNames` exportiert/importiert (2.0.3) |
| Arbeitsmappenübergreifende Bezüge | Teilweise | eingeschränkt/nicht vollständig getestet |
| Zielwertsuche, Szenarien, Prognose, Datenanalyse, Text-zu-Formel, Bereinigung, Anomalieerkennung | Vollständig | Tests |
| Pivot-Tabellen (Zeile/Spalte/Wert, Aggregationen) | Vollständig | Tests; Pivot-Diagramme nicht umgesetzt (Geplant) |
| Datenmodell, Beziehungen, Power Query, Daten aus Datenbanken, Datenschnitte, Zeitachsen | Geplant | nicht umgesetzt |
| Filter, erweiterte Sortierung, Duplikate erkennen | Vollständig | Tests; AutoFilter inkl. Kriterium wird nach XLSX exportiert und daraus importiert (2.0.3) |
| Import: CSV, JSON, TSV, XML, ODS, XLSX | Teilweise | CSV/XLSX/JSON/TSV/XML/ODS-Import mit Tests; XLSX-Import ohne geteilte Formeln/Diagramme/Pivots/Validierung |
| Import: `.xls` | Nicht unterstützt | nicht umgesetzt |
| Import: Datenbanken | Geplant | nicht umgesetzt |
| Diagramme: Säule, Balken, Linie, Kreis, Ring, Fläche, Punkt, Blase, Wasserfall, Histogramm, Kombination | Vollständig | gemeinsamer SVG-Renderer, Tests; Blasen/Wasserfall/Kombination eingeschränkt |
| Sparklines, Datenbeschriftungen, Trendlinien, Fehlerindikatoren, mehrere Reihen | Teilweise | Sparklines/Datenbeschriftungen/Trendlinien vorhanden; Fehlerindikatoren und interaktive Dashboards eingeschränkt/geplant |
| Makros/VBA, Skripting, Solver | Geplant | nicht umgesetzt |
| KI-Formelgenerator, natürliche Sprache zu Formeln/Pivot, automatische Diagrammempfehlung, Berichte aus Tabellen | Teilweise | Text-zu-Formel, Datenanalyse, Diagramm-/Berichtsempfehlungen als lokale Heuristiken; keine KI, kein NLP |
| Formate: `.nerotabelle`, XLSX, ODS, CSV, TSV, JSON | Vollständig | Roundtrip-Tests; kein Abgleich mit MS Excel/LibreOffice; 2.0.3: dynamische Formeln mit korrekten Präfixen und Metadaten, definierte Namen, Fixierung, Filter, Datenüberprüfung, bedingte Formatierung und Blattfarbe im XLSX-Export/Import; Open XML SDK 3.1.1 für neue Proben 0 Fehler; Diagramme, Sparklines, Blattschutz, Pivot und `docProps` fehlen weiterhin im XLSX (siehe `Documentation/NEROSWITCH-OFFICE-CHECK.md`) |
| Windows-Installer, Android-APK | Vollständig (Build) | Starttest Windows ok; Android nicht auf Gerät |

## NeroNotizen 2.0

| Funktion | Status | Nachweis / Hinweis |
| --- | --- | --- |
| Notizbücher, Abschnittsgruppen, Abschnitte, Seiten, Unterseiten, Favoriten, Papierkorb, Wiederherstellung | Vollständig | Tests |
| Seiten verschieben/duplizieren/gruppieren, Drag-and-drop | Teilweise | Logik getestet; Drag-and-drop nicht visuell geprüft |
| Freie Arbeitsfläche: Textfelder, Bilder, Formen, Verbindungen, Tabellen, Verschieben/Skalieren, Ebenen, Raster, Zoom | Vollständig | Datenmodell-Tests; Bedienung nicht visuell geprüft |
| Zeichnen: Stift, Textmarker, Radierer, Farben/Stärken, Touch/Stift | Vollständig | Logik-Tests; druckempfindliche Stifte nur soweit der Browser Pointer-Druck liefert |
| Lasso, Lineal, Formererkennung, Handschrift zu Text/Formel, Handschriftsuche | Geplant | nicht umgesetzt |
| Checklisten, Aufgaben mit Priorität/Fälligkeit/Erinnerung, Aufgabenübersicht, Tags, Kategorien | Vollständig | Tests; Erinnerungen nur solange die App läuft |
| Anhänge, PDF-Ansicht, PDF-Annotation, OCR | Teilweise | Anhänge/PDF-Export vorhanden; PDF-Annotation und OCR nicht umgesetzt |
| Audio-/Videoaufnahmen, Sprachmemos | Geplant | nicht umgesetzt |
| Weblinks, Screenshots, interne/externe Verlinkungen, Wiki-Links, Backlinks, verwandte Notizen | Vollständig | Tests |
| Volltextsuche über alle Notizbücher, Tag-Suche, Filter, Sortierung, zuletzt bearbeitet | Vollständig | Tests |
| Vorlagenbibliothek, eigene Vorlagen, Markdown-Export/-Import, Seiten-Versionen | Vollständig | Tests |
| Verschlüsselung, Sitzungssperre | Teilweise | Sitzungssperre verdeckt nur die Anzeige; Bibliothek bleibt unverschlüsselt gespeichert – in der App benannt |
| Kalenderintegration | Geplant | nicht umgesetzt |
| Gemeinsame Notizbücher, Echtzeit-Zusammenarbeit, Synchronisation | Geplant | bewusst nicht als Attrappe gebaut |
| Lernkarten (Leitner), Lernmodus, automatische Karten aus Notizen, Wissensdatenbank | Vollständig | Tests |
| KI-Zusammenfassungen, Audio-Zusammenfassungen | Geplant | nicht umgesetzt |
| Formate: `.neronotizen`, PDF, HTML, Markdown | Vollständig | Tests; PDF-Ausgabe nicht visuell geprüft |
| Windows-Installer, Android-APK | Vollständig (Build) | Starttest Windows ok; Android nicht auf Gerät |

## NeroSlides 2.0

| Funktion | Status | Nachweis / Hinweis |
| --- | --- | --- |
| Folien: beliebig viele, Übersicht, Duplizieren, Löschen, Umordnen, Abschnitte, Import/Zusammenführung | Vollständig | Tests |
| Seitenformate 16:9, 4:3, eigene | Vollständig | Tests |
| Folienmaster, Layoutmaster, Designmaster, Platzhalter, globale Designänderungen | Vollständig | Tests |
| Foliennummern, Fußzeile, Datum/Uhrzeit, Master-Felder (`{{nr}}`, `{{datum}}`, `{{fuss}}`, `{{titel}}`) | Vollständig | Tests |
| 10 Vorlagen in 7 Kategorien, eigene Designsysteme, Farbpaletten, Schriftkombinationen | Vollständig | Tests |
| Elemente: Text, Formen, Linien, Pfeile, SVG, Bilder, Tabellen, Diagramme (7 Typen), Freihand, Gruppen, Ebenen, Ausrichten/Verteilen, Raster, Hilfslinien | Vollständig | Tests; Oberfläche nicht visuell geprüft |
| Video- und Audio-Einbindung (Assets) | Teilweise | Einbindung/Wiedergabe im Präsentationsmodus implementiert; nicht mit echten Medien getestet |
| 3D-Modelle, Icons, Gleichungen, Bildbearbeitung | Geplant | nicht umgesetzt |
| SmartArt-ähnliche Grafiken (Prozess, Zyklus, Liste) | Vollständig | Tests |
| Animationen: Eingang/Ausgang/Puls, mehrere je Objekt, Reihenfolge, Dauer, Verzögerung, Start bei Klick/mit/nach vorheriger | Vollständig | Tests; Bewegungspfade/Animationen kopieren eingeschränkt |
| Übergänge: Überblenden, Schieben, Wischen, Zoom, Morph, Cover, Dissolve, Dauer | Vollständig | Tests |
| Übergangssound | Geplant | nicht umgesetzt |
| Präsentationsmodus: Vollbild, Referentenansicht, Notizen, nächste Folie, Timer | Vollständig | Logik getestet; Vollbild nicht visuell geprüft |
| Laserpointer, Stift, Blackout, Zoom, Folienübersicht, Untertitel, Proben/Zeitmessung | Vollständig | Logik-/DOM-Tests |
| Bildschirm-/Audioaufzeichnung, Kamera, Videoexport MP4 | Geplant | nicht umgesetzt |
| Präsentationscoach, Designqualität, Lesbarkeit, überflüssige Inhalte | Vollständig | Tests (`coach.ts`) |
| KI-Präsentationserstellung, automatische Foliengestaltung, Layoutvorschläge, Sprechernotizen generieren | Teilweise | lokale Heuristiken (Coach, Layoutvorschläge, Textverteilung); keine KI |
| Import aus NeroText (`.nerotext`), aus Diagrammen/`.nerochart.json` | Vollständig | Tests |
| Import aus NeroTabelle-Daten | Teilweise | über Diagramm-/CSV-Werte nutzbar; kein direkter XLSX-Import |
| Formate: `.neroslides`, PPTX, PDF | Vollständig | Roundtrip-Tests; kein Abgleich mit MS PowerPoint; 2.0.3: Schriftarten (`a:latin`) und echte Aufzählungen (`a:buChar`) im Export/Import, Notizen korrekt an der Folie; Open XML SDK 3.1.1 für neue Proben 0 Fehler; Animationen, Freihand, Medien, echte Diagramme und Folienlayouts fehlen weiterhin (siehe `Documentation/NEROSWITCH-OFFICE-CHECK.md`) |
| Formate: ODP, `.ppt` | Nicht unterstützt | nicht umgesetzt |
| Windows-Installer, Android-APK | Vollständig (Build) | Starttest Windows ok; Android nicht auf Gerät |

## NeroEdit 1.0 (unverändert)

| Funktion | Status | Nachweis / Hinweis |
| --- | --- | --- |
| Ebenen, 6 Blend-Modi, Werkzeuge, Auswahl, Filter, Bildoperationen, Undo/Redo (20 Schritte), `.neroedit`, PNG/JPG/PDF-Export | Vollständig | 67 Tests (unverändert aus 1.0) |
| Bekannte Lücken | Teilweise | keine Frei-Transformation ganzer Ebenen, kein Magnetisch-Lasso/Klonstempel/Textur; Text nicht nachträglich editierbar; Filter ohne Live-Vorschau |

## Bestandsprojekte (unverändert)

| Projekt | Status | Nachweis / Hinweis |
| --- | --- | --- |
| NeroCut 0.3.1 (Windows portabel), Android 0.1.1 | Unverändert | Quellcode nicht geändert; Releases kopiert; über Launcher getestet (portable Installation, Start, Schließen, Deinstallation) |
| NeroPrint 1.1.0, Android 1.1.0 | Unverändert | Quellcode nicht geändert; Releases kopiert; über Launcher getestet (Installation, Start, Schließen, Deinstallation) |

## Plattformübergreifend

| Funktion | Status | Nachweis / Hinweis |
| --- | --- | --- |
| Windows: Electron-Apps, NSIS-Installer, Dateizuordnungen, Desktop-/Startmenü-Verknüpfungen | Vollständig | Builds + Suite; Installer unsigniert (SmartScreen-Hinweis möglich) |
| Windows: Multi-Monitor, Tastaturkürzel, Fensterverwaltung | Teilweise | Electron-Standard + App-Kürzel; Multi-Monitor nicht separat getestet |
| Windows: Kontextmenüintegration | Geplant | nicht umgesetzt |
| Android: WebView-APKs, Teilen/Öffnen, Dateiauswahl, Offline | Vollständig (Build) | APKs signiert (v2/v3); nicht auf Gerät gestartet |
| Android: Tablet-/Smartphone-Layouts, Stifteingabe, externe Tastatur | Teilweise | responsive Layouts, Pointer/Touch, Tastaturereignisse im Code; nicht auf Gerät getestet |
| Android: gleicher Funktionsumfang wie Windows | Teilweise | Kernfunktionen der Office-Apps enthalten; Installer-/Update-/Backup-/Discovery-Funktionen des Launchers sind Windows-only (dokumentiert) |
