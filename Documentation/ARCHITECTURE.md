# Architektur – NERO ECOSYSTEM 2.0.0

> **Erweiterung 2.1.0 – NERO GAMING SUITE:** Die Architektur bleibt unverändert und wird um
> einen gemeinsamen Gaming-Core (`Shared/src/gaming/*`, `Shared/electron/gaming-core.cjs`), sieben
> eigenständige Electron-Programme (NeroControl, NeroMonitor, NeroPing, NeroInput, NeroGameHub,
> NeroStorage, NeroReplay) und die Launcher-Kategorie **GAMING** ergänzt. Die Apps nutzen die
> bestehende `createNeroApp`-Fabrik und IPC mit dem Präfix `nero:gaming:`; der Launcher liest
> deren Status über `%APPDATA%/NeroEcosystem/gaming/state/<appId>.json`. Vollständige Details:
> `Documentation/NERO-GAMING-ARCHITECTURE.md`.

> **Erweiterung 2.7.0 – NeroLight 1.0.0:** Eigene Electron-App `Apps/NeroLight` (App-ID
> `app.nero.light`, Windows) auf Basis derselben Fabrik. Der Hauptprozess kapselt alle
> Netzwerkzugriffe (Govee LAN UDP, Govee Cloud OpenAPI, WLED JSON, Hue v1, Home Assistant REST,
> Bildschirmfarbe über `desktopCapturer`) hinter IPC-Kanälen `nero:light:*`; die
> Renderer-Oberfläche hat eine strikte CSP ohne externe Verbindungen. Konfiguration in
> `%APPDATA%/NeroEcosystem/NeroLight/config.json`, Eintrag in `Tools/apps.json` unter `home`.
> Details: `Documentation/NEROLIGHT.md`.

## 1. Überblick

Alle neuen Anwendungen folgen demselben Muster:

- **Oberfläche:** React 18 + TypeScript + Vite → eine `dist/` (Desktop) und eine eigenständige
  `dist-mobile/index.html` (Android-WebView, alles inline, keine externen Dateien/Netzwerkzugriffe).
- **Windows:** Electron 38 mit gemeinsamer Hauptprozess-Fabrik `Shared/electron/nero-main.cjs`.
  Jede App hat nur eine kleine `electron/main.cjs`, die die Fabrik mit App-ID, Produktname und
  Dateiendungen aufruft. Installer: electron-builder NSIS (x64, Ein-Klick, Desktop-/Startmenü-Verknüpfung,
  Dateizuordnungen), Ausgabe nach `Apps/<App>/release`.
- **Android:** gemeinsame WebView-Hülle `Tools/android/MainActivity.java` + `Tools/build-apk.mjs`
  (aapt2, javac, d8, zipalign, apksigner; signiert mit Debug-Schlüssel `Tools/keys/nero-debug.keystore`).
  Kein Gradle nötig; Java 11, minSdk 26, targetSdk 34.
- **Design:** gemeinsames Design-System `Shared/src/theme.css` (dunkles Standarddesign, Neon-Grün
  `#00FF00` als Akzent, helles Theme über `data-theme="light"`, einheitliche Toolbars, Dialoge, Toasts,
  Touch-Größen).

## 2. Gemeinsame Plattform (`Shared/src`, Paket `@nero/platform`)

| Modul | Aufgabe |
| --- | --- |
| `host.ts` | Einheitliche Datei- und System-API: `openFile`, `saveFile`, `readPath`, `savePdf`, `shareFile`, `notify`, `openExternal`, `launchArgs`, `kv` (Schlüssel-Wert-Speicher: Desktop Dateien unter `%APPDATA%/NeroEcosystem/kv`, Android/Web IndexedDB mit localStorage-Fallback). |
| `native.ts` | Plattformerkennung (Windows/Android/Web), Desktop-IPC-Brücke, Android-Bridge mit Request-IDs. |
| `settings.ts` | Gemeinsames Profil: Benutzername, Theme (`dark`/`light`/`system`), Akzentfarbe, Auto-Save-Intervall, Verlaufslimit, Favoriten. Gespeichert in `%APPDATA%/NeroEcosystem/platform.json` (gemeinsam für alle Apps), auf Android lokal je App. |
| `recents.ts` | Einheitlicher Verlauf: `recordRecent`, `getRecents`, `loadRecent`, `removeRecent`, `toggleRecentFavorite`, `clearRecents`. Einträge enthalten App-ID, Name, Pfad (Desktop) und/oder gespeicherten Inhalt (Android/Web). Maximal `recentsLimit` Einträge. |
| `format.ts` | Gemeinsamer Dateicontainer: ZIP mit `nero.json` (`{header, content}`) und `assets/*`; `packNeroFile`/`unpackNeroFile` (fflate). Wird von allen nativen Nero-Dateiformaten genutzt. |
| `autosave.ts` | Autosave-Speicher je App (`autosave:<app>:<docId>`) mit Name, Zeitstempel und Inhalt; Wiederherstellung nach Neustart/Absturz. |
| `interop.ts` | Austausch zwischen Anwendungen: `outlineFromHtml` (NeroText → NeroSlides), `ChartSpec` + `chartToSvg` (gemeinsamer Diagramm-Renderer für NeroTabelle/NeroSlides/NeroText; 2.0: `bar`, `barh`, `line`, `area`, `pie`, `doughnut`, `scatter`, `x`-Werte, Datenbeschriftungen, Trendlinie), `isChartSpec`, `makeChartSpec`, `CHART_TYPES`, `svgToDataUrl`. |
| `secure.ts` | 2.0: lokaler Dokumentenschutz. AES-256-GCM, Schlüssel über PBKDF2-SHA-256 (Standard 150 000 Iterationen, 10 000–5 000 000 erlaubt), Format `NEROSEC1` + Salt (16 B) + IV (12 B) + Iterationen (uint32) + Ciphertext/Tag; `encryptBytes`, `decryptBytes`, `isEncryptedBytes`, `passwordStrength`. Keine Daten verlassen das Gerät. |
| `log.ts` | Einheitliches Logging mit Ringpuffer im KV-Speicher. |
| `theme.css` | Design-Tokens und gemeinsame Komponentenklassen (`n-app`, `n-titlebar`, `n-toolbar`, `n-btn`, `n-panel`, `n-dialog`, `n-toast`, `n-tabs`, `n-statusbar`, …). |

### Datei-IPC (nur mit Präfix `nero:` erlaubt)

`nero:info`, `nero:open-file`, `nero:save-file`, `nero:read-path`, `nero:save-pdf`,
`nero:platform-get/set`, `nero:kv-get/set/del/keys`, `nero:notify`, `nero:open-external`,
`nero:show-item`, `nero:launch-args`.

`savePdf` erzeugt unter Windows über einen unsichtbaren BrowserWindow echtes PDF (`printToPDF`),
auf Android öffnet sich der System-Druckdialog („Als PDF speichern“), im Web der Druckdialog.

### Startargumente

Der Launcher startet Programme mit `--open=<pfad>` oder `--recent=<id>`. Die Apps lesen das über
`host.launchArgs()` und öffnen die Datei bzw. den Verlaufseintrag.

## 3. Android-Hülle

`MainActivity.java` lädt `assets/app/index.html` (eine einzelne, eigenständige HTML-Datei) in einem
WebView und stellt `window.NeroAndroid` bereit:

- `appVersion()`, `toast()`, `isAppInstalled()`, `openApp()`, `openUrl()`
- `openFile()` (ACTION_OPEN_DOCUMENT, max. 64 MB, liefert Name + Base64-Inhalt)
- `saveFile()` (MediaStore Downloads ab Android 10, sonst externer Download-Ordner mit Berechtigungsabfrage)
- `shareFile()` (MediaStore + ACTION_SEND, ab Android 10)
- `printHtml()` (WebView-Druckadapter + System-Druckdialog)

Spezielle App-Pakete: `app.nero.launcher`, `app.nero.text`, `app.nero.tabelle`,
`app.nero.notizen`, `app.nero.slides`, `app.nero.edit`; Bestandsapps `studio.nerocut.app` (NeroCut) und
`app.neroprint.mobile` (NeroPrint). Das Manifest listet diese Pakete im `<queries>`-Block, damit
der Launcher ihren Installationsstatus unter Android 11+ abfragen darf.

## 4. Native Dateiformate

Alle sind ZIP-Container (`packNeroFile`) mit `nero.json` und optionalen `assets/`:

| Endung | App | Inhalt (Auszug) |
| --- | --- | --- |
| `.nerotext` | NeroText | `{title, html, page, header, footer, showPageNumbers, …}` + Bilder |
| `.nerotabelle` | NeroTabelle | `{title, activeSheet, sheets:[{name, cells, colWidths, rowHeights, merged, validations, conditional}]}` |
| `.neronotizen` | NeroNotizen | `{title, sections:[{name, parentId, pages:[{blocks, strokes, tags, …}]}]}` + Assets |
| `.neroslides` | NeroSlides | `{title, theme, slides:[{layout, elements, notes, transition, …}]}` + Bilder |
| `.neroedit` | NeroEdit | `{width, height, activeLayerId, layers:[{id, name, visible, opacity, blend, asset}]}` + `layers/*.rgba` (RGBA-Pixelrohdaten je Ebene) |

Import/Export:

- NeroText: `.nerotext`, DOCX (eigenes OOXML), PDF; Text als Gliederung für NeroSlides nutzbar.
- NeroTabelle: `.nerotabelle`, XLSX (OOXML), CSV, `.nerochart.json` (ChartSpec), SVG/PNG für Diagramme, PDF.
- NeroNotizen: `.neronotizen`, PDF, HTML.
- NeroSlides: `.neroslides`, PPTX (OOXML), PDF, Import aus `.nerotext` und `.nerochart.json`.
- NeroEdit: `.neroedit`; Export als PNG/JPG (Canvas, bei JPG weißer Hintergrund) und PDF; Import
  von PNG/JPG/WebP/BMP/GIF als neues Dokument (eine Ebene).

## 5. NeroEdit

NeroEdit ist in drei Schichten aufgebaut:

- **Kern (`src/core/*.ts`, framework-frei, vollständig unit-getestet):**
  `color` (Hex/RGBA, Mischen, Luminanz), `blend` (Compositing mit 6 Blend-Modi, Alpha-Blending,
  `putPixel` mit Maske), `draw` (Pinsel mit Härte/Deckkraft, Radierer, Linien, Farbeimer,
  Verlauf, Rechteck/Ellipse/Linie; Pinselstriche und Linien sammeln die Deckung in einem
  Puffer und blenden sie einmalig mit der eingestellten Deckkraft ein, statt sie pro Stempel zu
  addieren), `selection` (Rechteck-, Ellipsen-, Lasso-, Zauberstabmaske,
  Invertieren, Verschieben, Grenzen), `filters` (Helligkeit/Kontrast, Graustufen, Sepia,
  Invertieren, Schwellenwert, Box-Blur, Schärfen, Verpixeln), `transform` (Spiegeln, Drehen 90°/180°,
  bilineares Skalieren, Zuschneiden, Verschieben mit/ohne Auswahl, Ausschneiden), `history`
  (Undo/Redo-Stapel mit Limit 20), `project` (`.neroedit` lesen/schreiben über den ZIP-Container).
- **Editor (`src/editor.ts`):** Klasse `Editor` als beobachtbarer Zustand (Version, Abonnenten,
  `useSyncExternalStore`-tauglich) mit Werkzeugen `move`, `marquee`, `ellipse-select`, `lasso`,
  `wand`, `brush`, `pencil`, `eraser`, `bucket`, `gradient`, `eyedropper`, `text`, `rect`, `ellipse`,
  `line`, `crop`, `hand`; Ebenenverwaltung (hinzufügen, duplizieren, verschieben, löschen,
  zusammenführen, reduzieren, Sichtbarkeit, Deckkraft, Blend-Modus); Auswahloperationen
  (alles, aufheben, umkehren, löschen, kopieren, ausschneiden, einfügen); Bildoperationen;
  Zeigerlogik mit Vorschau (`preview`) und Text-Rasterizer-Hook (`textRasterizer`).
- **Oberfläche (`src/App.tsx`, `src/components/*.tsx`):** Titelleiste, Menüleiste (Datei, Bearbeiten,
  Auswahl, Bild, Filter), werkzeugabhängige Optionsleiste, Werkzeugleiste, CanvasStage (Anzeige,
  Vorschau-Overlay, Zoom per Strg+Mausrad, Verschieben mit Leertaste/Hand), Ebenenpanel mit
  Miniaturen, Dialoge (Neu, Größe, Filter, Einstellungen, Tastenkürzel, Autosave-Wiederherstellung),
  Statusleiste, Toasts, Tastenkürzel. Anbindung an die Plattform: Öffnen/Speichern über `host`,
  PNG/JPG/PDF-Export, Verlauf, Autosave, Einstellungen/Theme, Startargumente `--open`/`--recent`.

Bekannte Grenzen: Ebenen werden nicht mit dem Verschieben-Werkzeug "gefree-transformt" (nur Pixel
verschieben), kein Magnetisch-Lasso/Klonstempel/Textur, Text wird beim Klick als Pixel in die aktive
Ebene gerastert (nicht nachträglich editierbar), Filter arbeiten auf der aktiven Ebene ohne
Live-Vorschau. Große Dokumente sind auf 8192 × 8192 Pixel (16 Mio. Pixel) begrenzt.

## 6. Nero Launcher

Hauptprozess (`Apps/NeroLauncher/electron/main.cjs`):

- App-Liste `electron/apps.cjs` (7 Programme inkl. Version, Installer, APK, Endungen), muss mit
  `src/apps.ts` übereinstimmen (per Test abgesichert).
- Statusermittlung: Windows-Registry (`HKCU`/`HKLM` Uninstall, Anzeigename „NeroText 1.0.0“),
  Standard-Installationsordner `%LOCALAPPDATA%\\Programs\\<App>`, portable Release-Datei für NeroCut,
  manuell gewählte Pfade (`%APPDATA%/NeroEcosystem/launcher.json`). Versionen aus der Registry,
  Größe durch rekursives Summieren des Installationsordners, Laufstatus über PowerShell-Prozessabfrage.
  Zusätzlich liefert der Status `running` (Prozess vorhanden) und `windowOpen` (ein zugehöriger
  Prozess hat ein sichtbares Hauptfenster). Bei portablen Apps hat der Entpack-Stub zunächst kein
  Fenster; erst der gestartete Electron-Hauptprozess öffnet es (NeroCut entpackt ~315 MB, ca. 45–60 s).
- Programmverwaltung: Start (getrennt mit `--open/--recent`, ohne interne Testvariablen zu vererben),
  Schließen (gemeinsamer Helfer `closeProcesses`, auch für Spiele & Programme; sendet
  `CloseMainWindow` nur an Prozesse mit Hauptfenster; berücksichtigt alle
  zugehörigen Prozessnamen – Produktname, EXE-Name und portable Datei; wartet, versucht es erneut,
  falls das Fenster erst während des Wartens erscheint, und beendet nur dann zwangsweise, wenn kein
  Fenster existiert, z. B. einen noch entpackenden portablen Stub; optional erzwungen; Startfehler
  gestarteter Programme werden abgefangen), Installieren/Aktualisieren/
  Reparieren (NSIS `/S` über PowerShell `Start-Process -Wait`, bei vorhandener Installation zuerst
  sauberer Uninstall und danach frische Installation, Erfolgskontrolle über Rescan), Deinstallieren
  (Uninstaller `/S`, Warten, Reste im Programmordner entfernen). NeroCut (portabel) wird als Kopie
  nach `%LOCALAPPDATA%\\Programs\\NeroCut` installiert und bekommt eine Desktop-Verknüpfung.
- Release-Ordner: Standard aus `launcher-defaults.json` (Build-Maschine), `Documents/NeroEcosystem/Releases/Windows`,
  Umgebungsvariable `NERO_RELEASES_DIR` oder per Dialog wählbar.
- Pfadwahl (`nero:launcher:select-exe`, `select-release-dir`): Dialog oder – für Automatisierung –
  `payload.path` ohne Dialog (`''` setzt einen eigenen Programm-Pfad zurück). Ungültige Pfade werden
  abgelehnt; als Programmdatei werden nur vorhandene `.exe`-Dateien akzeptiert.
- Backup: ZIP aus `%APPDATA%/NeroEcosystem` nach `Dokumente/NeroEcosystem/Backups` (PowerShell
  `Compress-Archive`, eindeutiger Zeitstempel im Namen; Erfolg wird über die entstandene ZIP-Datei
  geprüft), Wiederherstellung ersetzend: Das Backup wird per `Expand-Archive` in einen Temp-Ordner
  entpackt, dort über `NERO_OK` und nicht-leeren Inhalt geprüft, danach wird der komplette
  AppData-Ordner geleert und mit dem Backup-Inhalt gefüllt (dadurch verschwinden auch Einträge,
  die erst nach dem Backup entstanden sind). Backup-Namen werden gegen Pfad-Ausbruch geprüft
  (`^[a-zA-Z0-9._-]+\.zip$`, kein `..`) und müssen im Backups-Ordner existieren.
- Dateisuche: rekursiver Scan von `Dokumente/NeroEcosystem` (bis Tiefe 5, maximal 200 Treffer /
  4000 Einträge) nach bekannten Nero-Endungen; der Ordner `Backups` und versteckte Ordner werden
  übersprungen; Treffer werden dem Programm über die Endung zugeordnet.
- Spiele & Programme: frei hinzufügbare Starts (`.exe`, `.lnk`, `.bat`, `.cmd`) in `extras.json` im
  AppData-Ordner. IPC: `nero:launcher:extras-list/-pick/-add/-add-many/-update/-remove/-launch/-close/-reveal/-scan`;
  `scan` liefert die Funde aus `app-scan.cjs` mit `already`-Kennzeichen, `add-many` übernimmt eine Auswahl
  (Duplikate nach Pfad + Argumenten werden übersprungen, IDs als `extra-<uuid>`);
  `list` liefert die Einträge als `extras`. Start mit Argumentzeile (Anführungszeichen gruppieren),
  getrennt und ohne Testvariablen; Laufstatus über Prozessnamen, Schließen wie bei den Programmen
  (`CloseMainWindow`, optional erzwungen), Zähler `launchCount`/`lastLaunchedAt`, Favoriten zuerst,
  Icon über `app.getFileIcon`.
- Renderer (1.0-Stand; in 2.0 durch die Seiten in §6a ersetzt): Übersicht, Projekte, Programme, Spiele & Programme,
  Backup, Einstellungen (Profil, Theme, Akzentfarbe, Auto-Save, Verlauf, Favoriten).
- Android-Launcher: erkennt installierte Apps über `NeroAndroid.isAppInstalled` und öffnet sie über
  `openApp`; Einstellungen und eigener Verlauf über die Plattform-APIs. Programmverwaltung/Backup
  sind auf Android nicht verfügbar (bewusst, da kein stiller Installer möglich ist).

## 6a. NERO Launcher 2.0

**Hauptprozess** (`Apps/NeroLauncher/electron/`):

- `main.cjs`: unveränderte Basis aus 1.0 plus Einstellungen, Update-Center, Geräteinfo, Autostart und PC-Erkennung.
  - `launcherSettings()` / `nero:launcher:settings-set`: `notifications`, `splash`, `startPage`, `update.check` (manual/daily/weekly), `update.autoInstall`, `update.lastCheckedAt`, `backup.auto`, `backup.days`, `scanExtended`; gespeichert in `%APPDATA%/NeroEcosystem/launcher.json`. Scan-Ordner (`discoveryFolders`) werden nur über die Ordner-Auswahl/-Entfernung geändert.
  - Update-Center: `updateCenterState()` führt je App (`+ nerolauncher` als Selbstupdate) Version, Paket, Prüfsumme aus `SHA256SUMS.txt` (Release-Ordner oder Elternordner), Rollback-Kandidaten (andere Installer derselben App im Release-Ordner) und Changelog (`release-notes.cjs`) zusammen. IPC: `update-center`, `update-check` (Plantabelle, optional Auto-Installation nur bei Plan, `verifyPackage`-OK und nie für den Launcher selbst), `update-all` (ohne Launcher-Selbstupdate; Ziele über `batchUpdateTargets`), `verify-package` (auch für den Launcher-Installer), `run-self-update` (öffnet den neuesten Launcher-Installer nach Prüfsummenprüfung, ersetzt nichts automatisch), `rollback` (prüft Kandidat + Prüfsumme, installiert still), `verify-package` (SHA-256, gecacht), `update-log`-Datei `update-log.json` (max. 200 Einträge).
  - `discovery.cjs`: reine, unit-getestete Hilfsfunktionen (`parseVersion`, `compareVersions`, `installerVersionFromName`, `classifyInstallName`, `classifyExecutableMeta`, `filenameHintsApp`, `parseChecksums`, `checksumFor`, `rollbackCandidates` (nur ältere Versionen), `batchUpdateTargets` (nie der Launcher), `shouldSkipDir`).
  - `discovery-scan.cjs`: `createDiscoveryScanner` mit Phasen `registry` → `known` → `shortcuts` → `folders` → `drives` (optional) → `packages` → `metadata` → `projects` → `summary`, Statusabfrage, Abbruch, Fortschritt. Bestätigung einer EXE ausschließlich über exakten Produktnamen aus der Windows-Versionsinfo oder Hersteller „Nero Ecosystem“ + Metadaten; fremde Programme mit Nero-ähnlichem Dateinamen landen unter `unconfirmed`/`unknown`. Es werden keine EXEs ausgeführt und keine Dokumentinhalte gelesen. Caps: Laufwerksscan 6000 Ordner mit Tiefe 5, je Zusatzordner 600 Ordner mit Tiefe 4, 80 EXE-Metadatenprüfungen; Deinstaller (`unins*`, `Uninstall*`) werden nie als Programmdatei übernommen. Skip-Liste für System-/Cache-Ordnernamen. `discovery-register` übernimmt einen bestätigten Pfad nur in `launcher.json` und nur, wenn die App nicht schon installiert ist.
  - `device-info` (Hostname, OS, CPU, RAM, Laufwerk über `statfsSync`, Pfade), `autostart-get/set` (`app.setLoginItemSettings`), automatisches Backup 4 s nach Start, wenn `backup.auto` aktiv und Intervall abgelaufen.
- **Renderer** (`src/`): `App.tsx` (Zustand, Aktionen, Kommandosuche, Dialoge, Toasts, Splash), `ctx.ts` (Kontextvertrag der Seiten), `launcher-api.ts` (typisierte IPC-Aufrufe inkl. Discovery/Update-Center/Einstellungen/Gerät), `ui/Brand.tsx` (Logo, App-Symbole, Bausteine, RecentRow, FileResults), `pages/{Dashboard,Apps,Discovery,Updates,Projects,Extras,Backup,Settings}.tsx`, `styles.css` (Premium-Design, responsiv bis Smartphone-Breite; hilft der Android-APK).

**Sicherheitsregeln der PC-Erkennung:** nichts löschen/verschieben/überschreiben, keine EXE ausführen, keine Dokumentinhalte lesen, keine Netzlaufwerke ohne ausdrücklich hinzugefügten Ordner, fremde Anwendungen nie zuordnen, Übernahme nur nach Bestätigung.

## 6b. Office-Anwendungen 2.0 – neue Kernmodule

- **NeroText:** `core/styles.ts` (Dokument-/Abschnitts-/Seiteneinstellungen), `core/academic.ts` (Fuß-/Endnoten, Quellen, APA/MLA/Chicago, Verzeichnisse), `core/compare.ts` (Vergleich/Zusammenführung), `core/analysis.ts` (Lesbarkeit, Barrierefreiheit, Statistik), `core/mailmerge.ts` (CSV/JSON, `{{Feld}}`), `core/formats.ts` (ODT/RTF/HTML/TXT/Markdown), `core/templates.ts` (7 Vorlagen), `core/protect.ts` (Verschlüsselung, Schreibschutz); Dialoge `ExtraDialogs.tsx`, `DocumentSettingsDialog.tsx`.
- **NeroTabelle:** `core/analysis.ts` (Zielwertsuche, Szenarien, Prognose, Text-zu-Formel, Bereinigung, Blitzvorschau, Datenanalyse), `core/importers.ts` (JSON/TSV/XML/ODS), `components/ToolsDialogs.tsx`; Formel-Engine um 100+ DE/EN-Funktionen, dynamische Arrays und Namensmanager erweitert.
- **NeroNotizen:** `model/tasks.ts`, `model/flashcards.ts`, `model/links.ts`, `model/security.ts`, `model/versions.ts`, `model/markdown.ts`; Aufgaben, Papierkorb, Favoriten, Unterseiten, Lernkarten/Leitner, Wiki-Links/Backlinks, Sitzungssperre, Versionen, Formen/Raster, Vorlagen.
- **NeroSlides:** `animations.ts` (Animationen, Startmodi, Zeitachsen), `coach.ts` (Design-/Lesbarkeits-/Inhaltsanalyse), erweiterte Master/Felder, Vorlagen, SmartArt, Medien, Präsentationswerkzeuge, PPTX/PDF.
- **Gemeinsam:** Dokumentenschutz über `Shared/src/secure.ts`; Diagramme über `Shared/src/interop.ts`.
- **2.0.3 (Office-Kompatibilität):** DOCX mit echten Hyperlinks, Seitenumbrüchen, Word-Listen (`numbering.xml`), fetten Tabellenköpfen und `docProps/core.xml`; XLSX mit `_xlfn._xlws.`-Präfixen, dynamischen Array-Metadaten (`xl/metadata.xml`), definierten Namen, Fixierung, AutoFilter, Datenüberprüfung, bedingter Formatierung und Blattfarbe; PPTX mit `a:latin` und `a:buChar`; Importe entsprechend erweitert. Einzelheiten: `CHANGELOG.md`, `NEROSWITCH-OFFICE-CHECK.md`.

## 7. Build-Pipeline

| Aufgabe | Befehl |
| --- | --- |
| Abhängigkeiten einer App | `cd Apps/<App> && npm install` |
| Typprüfung | `npm run typecheck` |
| Tests | `npm test` |
| Desktop-Bundle | `npm run build` |
| Android-Bundle (eine HTML-Datei) | `npm run build:mobile` |
| Electron-Fabrik aktualisieren | `node Tools/sync-shared.mjs` |
| Windows-Installer | `npm run dist:win` (erzeugt `Apps/<App>/release/<App>-Setup-<Version>.exe`; `author.name` in `package.json` setzt `CompanyName` = „Nero Ecosystem“) |
| Android-APK | `node Tools/build-apk.mjs --app <id>` (aus `NeroEcosystem/`) |
| Icons erzeugen | `node Tools/make-icons.mjs` |
| Launcher-Integrationstest | `node Tests/smoke/run-launcher-suite.mjs` (aus `NeroEcosystem/`, Details in `Tests/smoke/README.md`) |

`Tools/apps.json` ist die zentrale Liste für APK-Builder, Icons und Paketnamen.

## 8. Datenhaltung

- Gemeinsame Einstellungen/Verlauf/Autosaver: `%APPDATA%/NeroEcosystem/` (Windows), Datei
  `platform.json` und Ordner `kv/`.
- Dokumente: Standard-Speicherort `Dokumente/NeroEcosystem/<App>`; Verlaufseinträge speichern den
  tatsächlichen Pfad.
- Backups: `Dokumente/NeroEcosystem/Backups/*.zip`.
- Spiele & Programme des Launchers: `%APPDATA%/NeroEcosystem/extras.json` (wird mitgesichert,
  da die Datei im AppData-Ordner liegt).
- Android: App-interner Speicher (IndexedDB/localStorage je App), Exporte nach `Download/`.
