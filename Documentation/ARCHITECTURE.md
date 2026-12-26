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
`app.nero.notizen`, `app.nero.slides`; Bestandsapps `studio.nerocut.app` (NeroCut) und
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

Import/Export:

- NeroText: `.nerotext`, DOCX (eigenes OOXML), PDF; Text als Gliederung für NeroSlides nutzbar.
- NeroTabelle: `.nerotabelle`, XLSX (OOXML), CSV, `.nerochart.json` (ChartSpec), SVG/PNG für Diagramme, PDF.
- NeroNotizen: `.neronotizen`, PDF, HTML.
- NeroSlides: `.neroslides`, PPTX (OOXML), PDF, Import aus `.nerotext` und `.nerochart.json`.

## 5. Nero Launcher

Hauptprozess (`Apps/NeroLauncher/electron/main.cjs`):

- App-Liste `electron/apps.cjs` (6 Programme inkl. Version, Installer, APK, Endungen).
- Statusermittlung: Windows-Registry (`HKCU`/`HKLM` Uninstall, Anzeigename „NeroText 1.0.0“),
  Standard-Installationsordner `%LOCALAPPDATA%\\Programs\\<App>`, portable Release-Datei für NeroCut,
  manuell gewählte Pfade (`%APPDATA%/NeroEcosystem/launcher.json`). Versionen aus der Registry,
  Größe durch rekursives Summieren des Installationsordners, Laufstatus über PowerShell-Prozessabfrage.
- Programmverwaltung: Start (getrennt mit `--open/--recent`, ohne interne Testvariablen zu vererben),
  Schließen (CloseMainWindow + Warten auf Prozessende, optional erzwungen), Installieren/Aktualisieren/
  Reparieren (NSIS `/S` über PowerShell `Start-Process -Wait`, bei vorhandener Installation zuerst
  sauberer Uninstall und danach frische Installation, Erfolgskontrolle über Rescan), Deinstallieren
  (Uninstaller `/S`, Warten, Reste im Programmordner entfernen). NeroCut (portabel) wird als Kopie
  nach `%LOCALAPPDATA%\\Programs\\NeroCut` installiert und bekommt eine Desktop-Verknüpfung.
- Release-Ordner: Standard aus `launcher-defaults.json` (Build-Maschine), `Documents/NeroEcosystem/Releases/Windows`,
  Umgebungsvariable `NERO_RELEASES_DIR` oder per Dialog wählbar.
- Backup: ZIP aus `%APPDATA%/NeroEcosystem` nach `Dokumente/NeroEcosystem/Backups` (PowerShell
  `Compress-Archive`), Wiederherstellung per `Expand-Archive`.
- Dateisuche: rekursiver Scan von `Dokumente/NeroEcosystem` nach bekannten Nero-Endungen.
- Renderer: Übersicht (Statistiken, Programm-Kacheln, Favoriten, zuletzt verwendete Projekte, Neuigkeiten),
  Projekte (Filter, Favoriten, entfernen, Verlauf löschen, Dateisuche), Programme (Verwaltung je App),
  Backup, Einstellungen (Profil, Theme, Akzentfarbe, Auto-Save, Verlauf, Favoriten).
- Android-Launcher: erkennt installierte Apps über `NeroAndroid.isAppInstalled` und öffnet sie über
  `openApp`; Einstellungen und eigener Verlauf über die Plattform-APIs. Programmverwaltung/Backup
  sind auf Android nicht verfügbar (bewusst, da kein stiller Installer möglich ist).

## 6. Build-Pipeline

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

`Tools/apps.json` ist die zentrale Liste für APK-Builder, Icons und Paketnamen.

## 7. Datenhaltung

- Gemeinsame Einstellungen/Verlauf/Autosaver: `%APPDATA%/NeroEcosystem/` (Windows), Datei
  `platform.json` und Ordner `kv/`.
- Dokumente: Standard-Speicherort `Dokumente/NeroEcosystem/<App>`; Verlaufseinträge speichern den
  tatsächlichen Pfad.
- Backups: `Dokumente/NeroEcosystem/Backups/*.zip`.
- Android: App-interner Speicher (IndexedDB/localStorage je App), Exporte nach `Download/`.
