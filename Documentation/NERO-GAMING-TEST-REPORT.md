# NERO GAMING SUITE – Testbericht

Stand: 28.12.2026 · Gaming-Programme 1.0.0 · NeroLauncher 2.1.0

Dieser Bericht trennt automatisiert geprüfte Punkte, gebaute/installierte Artefakte und
nicht geprüfte Punkte. Alle Tests liefen auf dem Entwicklungs-PC (Windows 10/11 x64,
Node 26.13.1, npm 11.20.0, Electron 38.8.6, Git Bash). Es gab keine visuelle
Sichtprüfung der Oberflächen und keine realen Hardwaretests mit Controller, Maus,
Tastatur, Mikrofon oder Aufnahmesoftware.

## 1. Automatisierte Tests und Typprüfung

**Ergebnis: 540 Tests in 39 Dateien, alle bestanden; Typprüfung für alle sieben
Gaming-Programme und den Launcher grün.**

| Programm | Testdateien | Tests | Typprüfung | Build |
| --- | --- | --- | --- | --- |
| NeroText | 7 | 65 | (Bestand) | unverändert |
| NeroTabelle | 2 | 78 | (Bestand) | unverändert |
| NeroNotizen | 3 | 72 | (Bestand) | unverändert |
| NeroSlides | 9 | 86 | (Bestand) | unverändert |
| NeroEdit | 3 | 67 | (Bestand) | unverändert |
| NeroLauncher 2.1.0 | 7 | 58 | grün | grün |
| NeroControl 1.1.0 | 1 | 32 | grün | grün |
| NeroMonitor 1.0.0 | 1 | 11 | grün | grün |
| NeroPing 1.0.0 | 2 | 22 | grün | grün |
| NeroInput 1.0.0 | 1 | 18 | grün | grün |
| NeroGameHub 1.0.0 | 1 | 14 | grün | grün |
| NeroStorage 1.0.0 | 1 | 13 | grün | grün |
| NeroReplay 1.0.0 | 1 | 16 | grün | grün |
| **Gesamt** | **39** | **552** | | |

Hinweise:

- Die 13 Programme ohne `package.json`-Testlauf (NeroCut/NeroPrint) wurden nicht
  verändert und nicht neu gebaut.
- Gegenüber dem Stand 2.0.3 (425 Tests/31 Dateien) kamen 114 Tests in 8 neuen Dateien
  für die sieben Gaming-Programme sowie 1 Launcher-Test (57 → 58) hinzu. Nach der
  Auditor-Prüfung kamen 2 gezielte Tests hinzu (NeroStorage-Schutzpfade, Replay-Qualität).
- Getestet wurden Kernlogik, Parser, Statistik, Klassifizierung, Scan-Manifeste,
  Validierung, Import/Export, Zeit-/Drift-/Frametime-Berechnung, Schutzpfade, CLIP-/
  Timeline-Helfer und Launcher-Manifest/Discovery/Update-Center. Die Tests ersetzen
  keine Hardware- oder UI-Interaktionstests.

## 1a1. Nachtrag Nero Launcher 2.4.0 / NeroMonitor 1.1.0 (28.12.2026)
- **Nero Launcher 2.4.0:** eigene Akzent-/Hintergrund-/Flächenfarben und eigenes Hintergrundbild. Typprüfung grün, Tests 58/58, verpackter Smoke 85/85. Zusatz-IPC-Prüfung: Farben speichern/validieren/zurücksetzen und `appearance-image-get` ok; `cloudOffer` für alle 14 Programme vorhanden, auch mit leerem Release-Ordner. Die 7 Prüfungen liefen 6/6 gültig grün (die CloudOffer-Prüfung erwartete fälschlich ein `url`-Feld; `cloudOffer` enthält Version/Datei/Größe/Notizen, die URL wird erst bei der Installation aufgelöst).
- **Nero Launcher 2.4.0 – Leistung bei Aktualisierung/Scrollen (28.12.2026, verpackte `win-unpacked`-App, Messung per CDP):** Vorher (Build vor der Änderung) blockierte `nero:launcher:list` den Hauptprozess 2434 ms (erster Aufruf), 5146 ms (nach 5 s) und 4385 ms (nach 10 s). Nachher (neuer Build): 357–1077 ms asynchron, ohne den Hauptprozess zu blockieren (Abfragen über `execFile`/`tasklist`/PowerShell, gecacht; Spiele-/Programmstatus asynchron mit 1,5 s bzw. 10 s Cache). Bildratenmessung im Fenster über 15,5 s bei drei Statusabfragen: 4613 Bilder, Mittel 3,36 ms, p95 3,4 ms, Maximum 16,7 ms, 0 Bilder über 33/50/100 ms. Scroll- und Update-Ablauf wurden nicht von Hand am Bildschirm verfolgt; die Messung lief in der verpackten App. Verpackter Smoke 85/85, Typprüfung grün, Vitest 58/58.
- **Nero Launcher 2.4.0 – Sicht- und Funktionsprüfung (28.12.2026, verpackte `win-unpacked`-App):** Farbvorlage „Blau“ stellte Akzent, Hintergrund und Flächen um; einzelner Farbkreis (Cyan) wechselte nur den Akzent; eigene Farbwahl und „Alles zurücksetzen“ wurden nicht separat von mir geklickt (eigene Farbwahl war während der laufenden Sitzung sichtbar aktiv). Der Abdunklungsregler änderte den Wert (55 → 20) und speicherte ihn. Der Bilddialog öffnete sich, `icon.png` wurde als `background.png` in den Launcher-Datenordner kopiert, als Data-URL angezeigt (`has-custom-bg`) und mit Abdunklung dargestellt; der Knopf wechselte auf „Bild wechseln …“, „Aktiv: background.png“ und „Entfernen“ erschien. Ein Bildwechsel während der Sitzung zeigte ein anderes Bild an. Der „Entfernen“-Knopf wurde nicht separat von mir geprüft.
- **NeroMonitor 1.1.0:** Modus „Kombiniert“ mit Uhr, Notizen und App-Status. Typprüfung grün, Tests 11/11 (inkl. Normalisierung des kombinierten Modus); Prozessabfrage für Steam/Discord/Xbox per PowerShell geprüft (erkannte laufendes Steam und Discord).
- **NeroMonitor 1.1.0 – Sicht- und Funktionsprüfung (28.12.2026, verpackte `win-unpacked`-App):** Modus „Kombiniert“ (per Konfigurationsdatei gesetzt) zeigte FPS, Frametime, CPU, GPU, RAM, Temperatur, Uhrzeit/Datum, Notizen und App-Status (Steam und Discord „läuft“, Xbox „aus“) sowie den Hinweis zu den Grenzen. Uhr-Modul ließ sich per Kontrollkästchen aus- und wieder einschalten; die Notiz „Boss Phase 2“ wurde live im Overlay übernommen und in `overlay.json` gespeichert. Den Moduswechsel im Auswahlfeld habe ich nicht separat geklickt. Testwerte im Overlay wurden danach auf den vorherigen Stand zurückgesetzt.
- **Nicht geprüft:** kein Test mit einem gestarteten Spiel, keine echte Steam-/Discord-/Xbox-Integration (nur Prozessstatus). Installer unsigniert. Interaktion mit anderen Fenstern/Spielen nicht getestet.
- **Noch nicht veröffentlicht:** Launcher 2.4.0 und NeroMonitor 1.1.0 liegen in `Releases/Windows/` und wurden nicht ins Portal hochgeladen; inzwischen durch Launcher 2.6.0 / NeroMonitor 1.2.0 überholt (siehe 1a3).

## 1a3. Nachtrag NeroRetro 1.0.0 / Nero Launcher 2.6.0 (28.12.2026)

- **NeroRetro 1.0.0 (neu, achtes Gaming-Programm):** Typprüfung und Vite-Build grün; Vitest **52/52** (42 Kernlogik-Tests für ZIP/Erkennung/Profile/Startpläne/QMP/Helfer-Probe inkl. Startdatei-Validierung und nicht unterstützter ROMs, 10 IPC-/Integrationstests mit temporärem Datenordner: Import als Arbeitskopie mit unverändertem Original, Bestätigungspflicht, ZIP/APK/ISO mit verwalteter Abbild-Kopie, Ablehnung von Konsolen-ROMs, Pfadausbruch-Schutz, Profile inkl. Sicherung/Wiederherstellung/Alternative, Spielstandssicherung, ehrlicher Fehlschlag bei fehlendem Emulator/VM, Entfernen ohne Originale zu löschen). Nach der Auditor-Prüfung behoben: leere/Ordner-Startdateien und reine ISO/CUE-Startversuche abgelehnt, `.bat`/`.cmd` nativ abgelehnt, Sicherung vor Wiederherstellung verpflichtend, `profile-reset` während laufender Sitzung gesperrt, doppelte Fehlereinträge beseitigt. Verpackter Smoke (`Tests/smoke/neroretro-1.0-eval.js`): **49/49**, `ok: true`; erkannt wurde der Android-Emulator 37.3.10.0 mit AVD `neroprint_api30` (nur lesend, nicht gestartet).
- **Echte Laufzeitprüfung (`node scripts/runtime-check.cjs`):** WinForms-Testfenster „NeroRetro Laufzeittest“ in `%TEMP%` kompiliert, als Windows-Spiel importiert, gestartet; Fenster erkannt und `START_VERIFIED`; randloses Vollbild und zurück; Fenstergröße 640×480 → Außengröße 656×519; PrintWindow-Screenshot als PNG (6160 Bytes, gültige PNG-Signatur); Zurück; weiches Beenden in 998 ms; Spielzeit 7427 ms; `launchCount` 1; Ergebnis `ok: true` (Lauf nach den Auditor-Änderungen).
- **Nero Launcher 2.6.0:** NeroRetro in GAMING-Suite aufgenommen (8 Programmkarten, Schnellzugriff, Sidebar-Hinweis, Icon, Release-Notizen); Gaming-Zähler dynamisch; Update-Center 16 Einträge (Launcher + 7 Office/Bestand + 8 Gaming). Typprüfung grün, Vitest **58/58**, verpackter Smoke **84/84** (Build vor der Umstellung der Update-Quelle; inkl. PC-Erkennung mit NeroRetro-Eintrag und NeroRetro 1.0.0 mit Installer/Prüfsumme). Update-Portal: Worker-APPS und öffentliche App-Liste um NeroRetro ergänzt, `keepPrevious:false` ergänzt, Tests **8/8**. Nach der Umstellung auf GitHub Releases: Typprüfung grün, Vitest **58/58**, Manifest-Prüfung mit `parseUpdateManifest` (16 Apps, 13 Vorgängerversionen) und Live-Abruf über die neue Standardadresse; alle 29 Paket-URLs erreichbar, alle 29 Pakete (2,96 GiB) vollständig geladen, SHA-256 und API-Digests stimmen.
- **Installer (unsigniert):** `NeroRetro-Setup-1.0.0.exe` (102.045.991 Bytes, SHA-256 `4da27d8c9fadbf8c0b3d7090de721df7b2c80a4fb1470a13ea00556b15fd4311`, nach Auditor-Änderungen neu gebaut) und `NeroLauncher-Setup-2.6.0.exe` (102.133.924 Bytes, SHA-256 `746206e1374ee93e3a801975655eaafcb5a04fb4b1bcb5ccd46193ff083cf660`) in `Releases/Windows/`, Prüfsummen in `Releases/SHA256SUMS.txt` (59 Einträge: 46 Windows-Installer, 13 Android-APKs). Der NeroRetro-Installer wurde nicht installiert/deinstalliert.
- **Nicht geprüft:** kein realer Start mit DOSBox Staging, DOSBox-X, 86Box oder QEMU (nicht installiert); kein echter Android-Spielstart (AVD des Nutzers nicht gestartet, kein APK-Start), keine echten alten Spiele, keine winget-Installation, keine echte AVD-Anlage, keine Sichtprüfung aller Oberflächenbereiche, keine echten Controller. Details: `NERO-RETRO-TEST-REPORT.md`.
- **Veröffentlichung (29.12.2026):** Statt des pausierten Freebuff-Portals (2-GB-Limit, HTTP 429) wurden alle Pakete im öffentlichen GitHub-Release `updates` veröffentlicht: 16 aktuelle (Launcher 2.6.0, NeroRetro 1.0.0, zwölf aktualisierte Programme, NeroCut 0.3.1, NeroPrint 1.1.0) und 13 Vorgängerversionen (2,96 GiB). Manifest: `https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json`; der Launcher 2.6.0 wurde dafür mit neuer Standardadresse neu gebaut (102.133.924 Bytes, SHA-256 `746206e1374ee93e3a801975655eaafcb5a04fb4b1bcb5ccd46193ff083cf660`; Typprüfung grün, Vitest 58/58). Die alte Portal-Site mit R2-Speicher wurde am 29.12.2026 gelöscht; die neue Freebuff-Site leitet die alte Adresse auf GitHub um (Live: Manifest und Launcher 2.6.0 über die alte Adresse geladen, SHA-256 stimmt). Details: `UpdatePortal/README.md`.
- **Desktop-Verknüpfung (28.12.2026):** Der Launcher 2.6.0 wurde auf dem Test-PC still installiert (`%LOCALAPPDATA%\Programs\NeroLauncher\NeroLauncher.exe`, ProductVersion 2.6.0.0); die Desktop-Verknüpfung `Nero Launcher.lnk` zeigt auf die EXE (Ziel geprüft), per Doppelklick nicht gestartet.

## 1a2. Nachtrag Design & Hintergrund in allen Programmen (28.12.2026)

- **Zentrale Speicherung:** Akzent-, Hintergrund- und Flächenfarbe, Abdunklung und Hintergrundbild liegen in `%APPDATA%\NeroEcosystem\platform.json` und `%APPDATA%\NeroEcosystem\background.<ext>`; die Installer löschen diesen Ordner nicht. Der Launcher migriert bestehende Werte aus `launcher.json` einmalig; die verpackte Migration wurde im verpackten Smoke (2.5.0, 82/82) mitgeprüft; eine separate frühere Prüfung zeigte die übernommenen Werte (Akzent `#FF4D4D`, Hintergrund `#170707`, Fläche `#0C1422`, Abdunklung 10, Bild `background.png`) und ihren Erhalt beim zweiten Start.
- **Versionen und Tests:** Launcher 2.5.0 (58/58), NeroText 2.1.0 (65/65), NeroTabelle 2.1.0 (78/78), NeroNotizen 2.1.0 (72/72), NeroSlides 2.1.0 (86/86), NeroEdit 1.1.0 (67/67), NeroControl 1.2.0 (32/32), NeroMonitor 1.2.0 (11/11), NeroPing 1.1.0 (22/22), NeroInput 1.1.0 (18/18), NeroGameHub 1.1.0 (14/14), NeroStorage 1.1.0 (13/13), NeroReplay 1.1.0 (16/16); Typprüfung und Build in allen 12 Programmen und im Launcher grün; insgesamt 552 Tests in 39 Dateien, alle bestanden. Verpackter Launcher-Smoke: **82/82**.
- **Funktionsprüfung in verpackten `win-unpacked`-Apps (DOM/CDP, Testwerte in `platform.json` vorgegeben und danach wiederhergestellt):**
  - **NeroPing 1.1.0 (Gaming):** `--accent` = `#FF4D4D`, `html[data-nero-bg="1"]`, Body-Hintergrund enthält `blob:`, Knopf „Design & Hintergrund“ vorhanden, Dialog öffnet, Vorlage „Amber“ setzt `--accent` auf `#FFB020`, `nero:platform-get` liefert `accent: #FFB020`, `nero:appearance-image-get` liefert eine Bild-Data-URL; Zurückstellen auf „Rot“ ergab wieder `#FF4D4D`.
  - **NeroText 2.1.0 (Office):** gleiches Ergebnis (Akzent `#FF4D4D`, `data-nero-bg="1"`, Blob-Hintergrund, Dialog öffnet, „Amber“ → `#FFB020` gespeichert, Bild-Data-URL, zurück auf `#FF4D4D`).
  - Die übrigen zehn Apps wurden nicht einzeln im Fenster geprüft; ihre gemeinsame Einbindung ist durch Typprüfung, Vitest und Build abgedeckt. Keine Screenshots/visuelle Sichtprüfung der Dialoge. Gaming-Design-Einstellungen wurden nach dem ersten Prüflauf auf `dark` zurückgesetzt.
- **Nicht geprüft:** Installation der 13 neuen Installer; Verhalten in NeroCut/NeroPrint (keine Quellen, unverändert); kein Test mit allen 12 Apps einzeln.
- **Noch nicht veröffentlicht:** Launcher 2.5.0 und die zwölf aktualisierten Programme liegen in `Releases/Windows/` mit Prüfsummen in `Releases/SHA256SUMS.txt` (57 Einträge); inzwischen durch Launcher 2.6.0 / NeroRetro 1.0.0 überholt (siehe 1a3) und weiterhin nicht im Portal. Die damalige Produktion (15 Pakete) ist inzwischen gelöscht und durch die Redirect-Site auf GitHub Releases ersetzt (siehe 1a3).

## 1a0. Nachtrag Nero Launcher 2.2.0 / Update-Portal (28.12.2026)

- **Launcher:** Version 2.2.0; Update-Quelle standardmäßig `https://nero-update-portal-64gh6w.freebuff.site/updates.json`, tägliche Updateprüfung Standard (Auto-Installation aus). Manifest führt NeroControl 1.1.0. Tests: 58/58, Typprüfung grün, verpackter Smoke **82/82** (inkl. Prüfung „Cloud-Quelle voreingestellt“).
- **Update-Portal:** Worker-`APPS` um die sieben Gaming-Programme erweitert, Seite und App-Metadaten ergänzt, SmartScreen-/SHA-256-Hinweis auf der Seite; Worker-Tests 7/7. Auf der Vorschau Upload und Download mit passender SHA-256 geprüft (NeroPing, NeroControl). Danach in Produktion veröffentlicht: 15 Pakete (Launcher 2.2.0 mit Vorgänger 2.1.0, NeroControl 1.1.0, sechs Gaming-Programme 1.0.0, NeroText/NeroTabelle 2.0.3, NeroNotizen 2.0.0, NeroSlides 2.0.3, NeroEdit 1.0.0, NeroCut 0.3.1, NeroPrint 1.1.0). Produktions-Prüfung nach dem Upload: Manifest enthält 15 Einträge (NeroControl 1.1.0, Launcher 2.2.0 mit Vorgänger 2.1.0); HEAD-Größen für Launcher 2.2.0, NeroControl 1.1.0 und NeroCut 0.3.1 stimmen; SHA-256 von NeroControl 1.1.0 und Launcher 2.2.0 nach Download aus Produktion stimmen; `parseUpdateManifest` liest das Produktions-Manifest mit 15 Apps; Launcher-Smoke danach 82/82. Ein kompletter Download aller 1,3 GB wurde nicht durchgeführt (nur Stichproben und HEAD).
- **Signatur:** Installer weiterhin unsigniert (`Get-AuthenticodeSignature`: NotSigned); Defender-Schnellscan auf dem Test-PC konnte nicht ausgeführt werden (MpCmdRun-Fehler 0x80508023). Keine Entwarnung möglich; Hinweise in App und Portal.

## 1a. Nachtrag NeroControl 1.1.0 (28.12.2026)

- **Kernlogik:** 32/32 Tests grün (20 aus 1.0.0 + 12 neue für dynamische Deadzone, Mehrzeitraum-Analyse, Vorher/Nachher, Bewegungsbereich, Altprofil-Kompatibilität, XUSB-Bericht, Quellenfilter). Typprüfung und Vite-Build grün.
- **Virtueller Controller (real, ViGEmBus 1.22.0 auf dem Test-PC):** `Tests/smoke/vigem-bridge-check.js` **10/10** – Gerät erscheint in XInput (Slot 0), Buttons/Trigger/Achsen korrekt (`buttons=4096, lx=16384`; `buttons=8192, lt=128, rt=255, lx=-32768, ly=32767, rx=12000, ry=-12000`), Entfernung nach `stop` und nach Prozess-Kill (`connected=false, error=1167`).
- **Electron-Smoke NeroControl 1.1.0:** **20/20** in Entwicklung und verpackter `win-unpacked`-EXE (7 Bereiche, Treiberstatus `canCreate=true`, Start/Update/Stop per IPC, Simulation, zwei Live-Diagramme, Ruhe-Kalibrierung mit Ergebnis).
- **Nach Auditor-Prüfung:** Hintergrund-Drosselung abgeschaltet (`backgroundThrottling: false` + Chromium-Schalter), Helfer-Timeout mit `CancelIoEx`/UserIndex-Prüfung gehärtet, Stop/Start-Rennen über getrennte Sitzungen beseitigt. Danach Helfer erneut gebaut (10/10), Smoke erneut 20/20 in Entwicklung **ohne** Drosselungs-Schalter und 20/20 verpackt; Installer neu gebaut (102.016.101 Bytes, SHA-256 `c1f2d216068d1fbd6dd9eab39c937d9a9cbf97af6c7cebc146470ae5ea0e2e0d`).
- **Grenzen:** kein physischer Controller, kein externes Spiel, keine HidHide-Installation; Drift-Korrektur in einem Spiel nicht nachgewiesen. Installer `NeroControl-Setup-1.1.0.exe` (102.016.101 Bytes) gebaut; Stillinstallation endete auf dem Test-PC mit Exit 2, 1.0.0-Installation blieb unverändert. Details: `NEROCONTROL-1.1.0.md`.

## 2. Smoke-Tests (Electron, unsichtbar, eigene temporäre Profile)

| Prüfung | Ergebnis | Details |
| --- | --- | --- |
| 7 Gaming-Apps, verpackte `win-unpacked`-EXE | 7/7 ok | `ok=true`, keine JavaScript-Fehler; jeweils `.n-app` und alle Hauptbereiche im Text |
| 7 Gaming-Apps, installierte EXE unter `%LOCALAPPDATA%\Programs` | 7/7 ok | `ok=true`, keine JavaScript-Fehler |
| NeroLauncher 2.1.0, verpackt | 81/81 Prüfungen | keine JavaScript-Fehler; Gaming-Seite gerendert, 7 Programmkarten, RAM-Anzeige, 15 Update-Center-Einträge |
| NeroLauncher 2.1.0, installiert | 81/81 Prüfungen | keine JavaScript-Fehler; gleiche Gaming-Prüfungen |

Beim ersten Launcher-Smoke-Lauf schlugen 5 UI-Prüfungen fehl, weil `NAV_META.gaming`
fehlte und dadurch die Oberfläche nicht rendern konnte. Der Eintrag wurde ergänzt, der
Launcher neu gebaut und der Smoke erneut ausgeführt: grün. Später ergänzte die
Auditor-Prüfung die RAM-Anzeige; danach wurde der Launcher erneut gebaut und der Smoke
mit 81/81 bestanden. Ein Replay-Test schlug zunächst wegen einer falschen Testannahme
(Bitrate-Minimum 2 statt Fallback 8) fehl und wurde korrigiert; alle anderen Läufe waren grün.

Der Launcher-Smoke nutzt weiterhin die bestehenden Prüfungen (Einstellungen, Gerät,
PC-Erkennung, Update-Center, Prüfsummen, Rollback-Ablehnung) und zusätzlich:
Gaming-Navigation in der Sidebar, Gaming-Seite, 7 Programmkarten, RAM-Anzeige aus der
Geräteinfo, `nero:gaming:states`, `nero:gaming:devices` (28 HID-Geräte auf dem Test-PC,
nicht als Controller gewertet) und `nero:gaming:info` (App-ID `nerolauncher`, Version 2.1.0).
Nach der Auditor-Prüfung wurde der Launcher neu gebaut und der Smoke mit 81 Prüfungen
wiederholt.

Der End-to-End-Launcher-Test (`Tests/smoke/run-launcher-suite.mjs`, echte Fenster,
Installieren/Starten/Deinstallieren von sechs Office-/Bestandsprogrammen) wurde für
diesen Stand **nicht** erneut ausgeführt; sein letzter bestandener Lauf war 2.0.0.
Eigene Gaming-Installationen wurden separat geprüft (Abschnitt 4).

## 3. Reale Messwerte auf dem Entwicklungs-PC (soweit erhoben)

Diese Werte wurden bei den automatisierten Läufen/Prüfungen erhoben und sind keine
simulierten Daten:

- **NeroMonitor:** CPU-Auslastung 20 %, RAM 66,3 %, NVIDIA RTX 3050 GPU 13 % / 42 °C,
  CPU AMD Ryzen 5 5600. CPU-Temperatur war ohne Treiber nicht verfügbar;
  `power.draw` lieferte `[N/A]` und wurde als `null` behandelt. FPS/Frametime nur für
  das eigene Fenster.
- **NeroPing:** `ping.exe` gegen 127.0.0.1: 0,5 ms, TTL 128; gegen 1.1.1.1: 17 ms,
  TTL 55; ungültiger Host liefert Fehler; DNS für localhost lieferte `::1` und
  `127.0.0.1`; TCP gegen geschlossenen Port: `ECONNREFUSED`.
- **NeroGameHub-Scanner (Node-Testlauf, nicht UI):** 53 Spiele in 1351 ms gefunden
  (Steam 49 aus 3 Bibliotheken, Xbox 3 per Ordnererkennung, Ubisoft 1). Epic, GOG, EA,
  Battle.net und Riot wurden nicht gefunden. Keine Datei wurde verändert.
- **NeroControl/NeroInput/NeroReplay/NeroStorage:** keine realen Hardwaremessungen,
  Aufnahmen oder Löschungen (siehe Abschnitt 6).

## 4. Installer, Installation, Deinstallation, Prüfsummen

**Alle acht Installer wurden mit `npm run dist:win` gebaut (Exit 0, NSIS x64,
unsigniert).** Dateien in `Releases/Windows/`:

| Datei | Bytes | SHA-256 | Produktversion |
| --- | ---: | --- | --- |
| `NeroControl-Setup-1.1.0.exe` | 102.016.101 | `c1f2d216068d1fbd6dd9eab39c937d9a9cbf97af6c7cebc146470ae5ea0e2e0d` | 1.1.0 |
| `NeroControl-Setup-1.0.0.exe` | 101.993.342 | `82b60099c154a643552478e40dc2f4dd2780c7775828b3b325de97667d9c8fcd` | 1.0.0 |
| `NeroMonitor-Setup-1.0.0.exe` | 101.980.587 | `a5f7afbae62914a95823452782c7f046d2ed929a85e931efec369b3c6a2dac2e` | 1.0.0 |
| `NeroPing-Setup-1.0.0.exe` | 101.978.310 | `17b6ddaaad05296a53853656c9c87d38ab4878e07be892de2067c3b77e468a77` | 1.0.0 |
| `NeroInput-Setup-1.0.0.exe` | 101.983.029 | `19422e4c860aa02ad0c3158730339a0da0f7b756dbcb12e7c38754ac23a06cbc` | 1.0.0 |
| `NeroGameHub-Setup-1.0.0.exe` | 101.981.883 | `eca7bbd7ecfa74db5da3930ed38c77a961dae2c220b92f5c81e89fe37488cbec` | 1.0.0 |
| `NeroStorage-Setup-1.0.0.exe` | 101.974.401 | `b67ac8d63c6d30bf2eba77d3e73425791bb77973114e01355b599a711b603bc5` | 1.0.0 |
| `NeroReplay-Setup-1.0.0.exe` | 101.987.521 | `c05258856ff65aa75e8dc50b3ebef1c5cddbbb9206668cd3a0ed955bd19c0020` | 1.0.0 |
| `NeroLauncher-Setup-2.1.0.exe` | 102.124.390 | `2d7d51a0526fdef3fc3a4ae50a18e56d8525e8dc02d9020d329a50b57ec75780` | 2.1.0 |

- `CompanyName` aller acht Installer: `Nero Ecosystem`; Dateiversionen 1.0.0.0 bzw.
  2.1.0.0. `Releases/SHA256SUMS.txt` hat jetzt 40 Einträge (32 bestehende + 8 neue),
  Format `<sha256> *Windows/<Datei>`.
- **Installation:** Alle sieben Gaming-Installer wurden still installiert (`/S`,
  Exit 0). Installierte EXE jeweils unter `%LOCALAPPDATA%\Programs\<Name>\<Name>.exe`,
  `ProductVersion` 1.0.0.0; Launcher 2.1.0 installiert, `ProductVersion` 2.1.0.0.
  Alle installierten Programme bestanden den Smoke-Test.
- **Deinstallation:** `NeroStorage` wurde über `Uninstall NeroStorage.exe /S` (mit
  `MSYS2_ARG_CONV_EXCL='*'`, da Git Bash `/S` sonst als Pfad umschreibt)
  deinstalliert (Exit 0); die EXE war danach entfernt (ein leerer Programmordner blieb
  kurzzeitig bestehen). Anschließend wurde `NeroStorage` erneut installiert; EXE und
  Version 1.0.0.0 waren wieder vorhanden. Die Deinstallation der übrigen sechs
  Gaming-Programme und von Launcher 2.1.0 wurde nicht separat ausgeführt.
- **Update-Pfad:** Launcher 2.1.0 wurde per Installer über die vorhandene Installation
  installiert; ein Update über das Update-Center (Cloud) wurde nicht ausgelöst (nur
  Manifest/Download/SHA geprüft). Rollback-Kandidaten für die neuen Gaming-Programme
  existieren lokal noch nicht (nur Version 1.0.0); Rollback auf Launcher 2.0.3 ist im
  Portal als Vorgängerversion vorhanden.
- **Update-Portal (Production):** `NeroLauncher-Setup-2.1.0.exe` in 3 Teilen (bis
  40 MiB) hochgeladen und committet (nach Auditor-Fixes erneut unter Version 2.1.0).
  Manifest: `nerolauncher` 2.1.0 aktuell, Vorgänger 2.0.3; Download von Production
  geprüft: HTTP 200, 102.124.390 Bytes, SHA-256 stimmt.
  Die sieben Gaming-Installer wurden **nicht** ins Portal hochgeladen; sie liegen im
  lokalen Release-Ordner.

## 5. Bestehende Programme

- Quellcode der bestehenden Office-/Bestandsprogramme NeroText, NeroTabelle,
  NeroNotizen, NeroSlides, NeroEdit, NeroCut und NeroPrint wurde nicht verändert;
  ihre Versionen bleiben 2.0.3 / 2.0.0 / 1.0.0 / 0.3.1 / 1.1.0.
- Ihre Testsuiten liefen erneut und sind grün (siehe Tabelle Abschnitt 1).
- Geteilte Änderungen: neuer Ordner `Shared/src/gaming`, neue Datei
  `Shared/electron/gaming-core.cjs`, additive Erweiterungen in `Tools/apps.json`,
  `Tools/make-icons.mjs` und `Tools/sync-shared.mjs`. Bestehende Shared-Dateien wurden
  nicht geändert; `sync-shared` wurde nur auf die Gaming-Apps und den Launcher
  angewendet, nicht auf die Office-Programme.

## 6. Nicht geprüft / bekannte Einschränkungen

- **Keine reale Controller-Hardware** (Xbox, DualShock 4, DualSense, Switch Pro,
  Joy-Con, 8BitDo, Logitech, generischer HID): Achsen, Buttons, Trigger, Vibration,
  Gyro, Verbindungsabbrüche und Latenz sind nur über die Gamepad-API/Logik und den
  klar gekennzeichneten Simulationsmodus geprüft.
- **Keine reale Maus-/Tastatur-Hardware:** Polling-Rate, Ghosting, Doppelklick-
  Hardwareverhalten und Reaktionszeit wurden nicht an physischen Geräten gemessen.
- **NeroReplay:** keine echte Bildschirm-/Audioaufnahme, kein realer Instant-Replay-
  Hotkey, kein Trim-/Export-/Mikrofon-Test; Encoderauswahl hängt von Chromium ab.
- **NeroStorage:** kein echter Laufwerksscan im UI, keine echte Bereinigung/
  Papierkorb-Wiederherstellung getestet (bewusst keine Daten gelöscht).
- **NeroGameHub:** kein realer Spielstart, keine Desktop-Verknüpfung, kein Cover-Import
  im UI getestet; Spielzeit-Erfassung nur per Prozess-Polling, nicht aus
  Launcher-Datenbanken. Xbox/Battle.net/Riot sind best-effort.
- **NeroMonitor:** kein In-Game-Overlay für fremde Spiele; CPU-Temperatur/Lüfter ohne
  Treiber nicht verfügbar; FPS nur eigenes Fenster.
- **NeroPing:** keine Langzeit-/Abbruchmessungen über Stunden, kein WLAN-Signalstärken-
  test an mehreren Adaptern.
- **Oberflächen:** keine visuelle Sichtprüfung durch einen Menschen, kein Klicktest
  der einzelnen Gaming-Seiten; nur Smoke (Rendering/`.n-app`) und Build/Typprüfung.
- **Keine Gaming-APKs** gebaut (Android nur als spätere Erweiterung vorbereitet).
- **Keine Code-Signatur** der Installer (Windows SmartScreen kann warnen).
- **E2E-Launcher-Test** für Installieren/Starten/Deinstallieren über den Launcher
  wurde mit 2.1.0 nicht wiederholt; Einzel-Smokes und Installationsprüfungen siehe oben.
