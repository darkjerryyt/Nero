# Architektur – NERO ECOSYSTEM 1.0.0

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
| `interop.ts` | Austausch zwischen Anwendungen: `outlineFromHtml` (NeroText → NeroSlides), `ChartSpec` + `chartToSvg` (gemeinsamer Diagramm-Renderer für NeroTabelle/NeroSlides/NeroText), `isChartSpec`, `svgToDataUrl`. |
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
  AppData-Ordner. IPC: `nero:launcher:extras-list/-pick/-add/-update/-remove/-launch/-close/-reveal`;
  `list` liefert die Einträge als `extras`. Start mit Argumentzeile (Anführungszeichen gruppieren),
  getrennt und ohne Testvariablen; Laufstatus über Prozessnamen, Schließen wie bei den Programmen
  (`CloseMainWindow`, optional erzwungen), Zähler `launchCount`/`lastLaunchedAt`, Favoriten zuerst,
  Icon über `app.getFileIcon`.
- Renderer: Übersicht (Statistiken, Programm-Kacheln, Favoriten, zuletzt verwendete Projekte, Neuigkeiten),
  Projekte (Filter, Favoriten, entfernen, Verlauf löschen, Dateisuche), Programme (Verwaltung je App),
  Spiele & Programme (Karten, Filter, Favorit, Starten, Schließen, Entfernen, Dialog zum Hinzufügen/Bearbeiten),
  Backup, Einstellungen (Profil, Theme, Akzentfarbe, Auto-Save, Verlauf, Favoriten).
- Android-Launcher: erkennt installierte Apps über `NeroAndroid.isAppInstalled` und öffnet sie über
  `openApp`; Einstellungen und eigener Verlauf über die Plattform-APIs. Programmverwaltung/Backup
  sind auf Android nicht verfügbar (bewusst, da kein stiller Installer möglich ist).

## 7. Build-Pipeline

| Aufgabe | Befehl |
| --- | --- |
| Abhängigkeiten einer App | `cd Apps/<App> && npm install` |
| Typprüfung | `npm run typecheck` |
| Tests | `npm test` |
| Desktop-Bundle | `npm run build` |
| Android-Bundle (eine HTML-Datei) | `npm run build:mobile` |
| Electron-Fabrik aktualisieren | `node Tools/sync-shared.mjs` |
| Windows-Installer | `npm run dist:win` (erzeugt `Apps/<App>/release/<App>-Setup-<Version>.exe`) |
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
