# NERO GAMING SUITE – Architektur

Stand: Dezember 2026 · Gaming-Versionen 1.0.0 · Launcher 2.1.0

## Überblick

Die NERO GAMING SUITE erweitert das bestehende NERO ECOSYSTEM um sieben eigenständige
Windows-Programme und eine neue Launcher-Kategorie **GAMING**. Die bestehende Architektur
(Electron + React + TypeScript + Vite, gemeinsame `@nero/platform`-Schicht, Shared-Sync,
NSIS-Installer, Update-Center, Prüfsummen, Rollback) bleibt erhalten und wird um einen
gemeinsamen Gaming-Core ergänzt.

| Programm | Aufgabe | App-ID | Paket |
| --- | --- | --- | --- |
| NeroControl | Controller-Kalibrierung & Drift-Korrektur | `nerocontrol` | `app.nero.control` |
| NeroMonitor | PC-Performance-Monitoring | `neromonitor` | `app.nero.monitor` |
| NeroPing | Netzwerkdiagnose | `neroping` | `app.nero.ping` |
| NeroInput | Maus- und Tastaturdiagnose | `neroinput` | `app.nero.input` |
| NeroGameHub | Spielebibliothek und Spielverwaltung | `nerogamehub` | `app.nero.gamehub` |
| NeroStorage | Speicheranalyse und sichere Bereinigung | `nerostorage` | `app.nero.storage` |
| NeroReplay | Gameplay-Aufnahme und Instant Replay | `neroreplay` | `app.nero.replay` |

Alle Programme sind eigenständig startbar und funktionieren offline. Der Launcher ist die
zentrale Verwaltungsoberfläche (Start, Installation, Update, Reparatur, Deinstallation,
Backup, Versionshistorie, Fehlerprotokolle).

## Schichten

```
┌──────────────────────────────────────────────────────────────────────┐
│ NeroLauncher 2.1.0 (Kategorie GAMING, Dashboard, Programmkarten)      │
│  – liest Gaming-States, PnP-Geräte, Gamepad-API, Update-Center       │
└───────────────▲──────────────────────────────────────────────────────┘
                │ %APPDATA%/NeroEcosystem/gaming/state/<appId>.json
┌───────────────┴──────────────────────────────────────────────────────┐
│ 7 Gaming-Apps (Electron 38 + React 18 + TypeScript + Vite)           │
│  – eigene Oberfläche, eigener Main-Prozess (electron/main.cjs)       │
│  – electron/ipc.cjs je App (Kanäle mit Präfix nero:gaming:)          │
└───────────────▲──────────────────────────────────────────────────────┘
                │ require
┌───────────────┴──────────────────────────────────────────────────────┐
│ Gemeinsamer Gaming-Core                                              │
│  Shared/src/gaming/core.ts    Prefs DE/EN + Theme, JSON-Speicher,    │
│                               State-Publishing, Diagnose, Statistik  │
│  Shared/src/gaming/ui.tsx     GamingShell, Panel, MetricCard, Pill,  │
│                               Sparkline, GaugeRing, Modal …          │
│  Shared/src/gaming/theme.css  Graphit/Neon-Grün-Designsystem         │
│  Shared/electron/gaming-core.cjs  Systeminfo (CIM), PnP-Geräte,      │
│                               Prozesse, App-Exe-Suche, Dateidialoge, │
│                               State-Store, Diagnose, Kommandohelfer  │
└───────────────▲──────────────────────────────────────────────────────┘
                │ kopiert durch Tools/sync-shared.mjs
┌───────────────┴──────────────────────────────────────────────────────┐
│ Bestehendes @nero/platform (Host, KV, Logger, Theme, Backups)        │
└──────────────────────────────────────────────────────────────────────┘
```

Die Gaming-Apps folgen dem bestehenden Muster `createNeroApp(...)` aus
`Shared/electron/nero-main.cjs` (Fenster, Smoke-Modus, Preload, Fehlerbehandlung) und
registrieren in `setup(ctx)` zuerst den gemeinsamen Gaming-Core und danach ihre eigenen
IPC-Handler. `Tools/sync-shared.mjs` kopiert `gaming-core.cjs`, `nero-main.cjs` und
`preload.cjs` in jede App (Ziel-Auswahl über `cfg.gaming` in `Tools/apps.json`).

## Gemeinsame Komponenten

- **Designsystem:** dunkles Graphit/Anthrazit, Akzent `#00FF00`, Warn-/Fehlerfarben,
  gemeinsame CSS-Klassen `g-*`, Light-Theme, DE/EN-Umschaltung, persistente Prefs
  (`gaming:prefs`).
- **Geräte- und Systemabfragen:** einheitlich in `Shared/electron/gaming-core.cjs`:
  `nero:gaming:system-info` (CIM, 8-s-Cache), `nero:gaming:devices` (PnP-Klassen),
  `nero:gaming:processes` (`tasklist`), `nero:gaming:app-exe`, `nero:gaming:launch-exe`,
  `nero:gaming:pick-file`, `nero:gaming:pick-folder`, `nero:gaming:open-folder`,
  `nero:gaming:state-set/get/states`, `nero:gaming:diagnostics`, `nero:gaming:info`.
  Die Geräteerkennung ist damit zentral und wird nicht je Programm unterschiedlich
  nachgebaut. App-spezifische Abfragen (z. B. CIM-Sampler in NeroMonitor, `ping.exe` in
  NeroPing, Laufwerksscan in NeroStorage) bleiben bewusst in der jeweiligen App.
- **Profil- und Einstellungsverwaltung:** JSON-Speicherung über die bestehende
  KV-Schicht (`host.kv`) mit Export/Import über `host.saveFile`/`host.openFile`.
  Gaming-Profile (Controller, Input, Ping, Replay, Monitor) sind lokale JSON-Dateien.
- **Logging und Diagnose:** bestehender `createLogger`/`readLogs` aus `@nero/platform`;
  Export über `collectGamingDiagnostics` und `exportGamingJson`.
- **Update-System:** unverändert das bestehende Update-Center des Launchers
  (lokaler Release-Ordner, optionale Cloud-Quelle, SHA-256-Prüfung, Rollback).
  Die sieben Gaming-Apps sind im Launcher-Manifest (`apps.ts`/`apps.cjs`) und in den
  Release-Notizen eingetragen.

## Status-Austausch mit dem Launcher

Jede Gaming-App schreibt bei relevanten Änderungen einen kleinen JSON-Status nach
`%APPDATA%/NeroEcosystem/gaming/state/<appId>.json` (`publishGamingState`). Der Launcher
liest alle States über `readGamingStates` (Kanal `nero:gaming:states`) und zeigt nur
tatsächlich gemeldete Werte an. Fehlt ein State, erscheint ein Hinweis wie „keine
Messung“ statt eines erfundenen Werts.

Gemeldete Felder (Auszug):

- **NeroControl:** Controller-Name, verbunden/Simulation, aktives Profil, letzte
  Drift-Diagnose (Zeitpunkt, Drift links/rechts, Ergebnis).
- **NeroMonitor:** Monitoring aktiv, FPS (nur eigenes Fenster), CPU/GPU/Temperatur,
  Overlay, Aufzeichnung, Zeitstempel.
- **NeroPing:** läuft, Ziel, letzte Messung (Durchschnitt/Min/Max/Jitter/Verlust).
- **NeroInput:** Simulation, Geräteanzahl, letzter Test, Live-Zähler (Tasten, Klicks).
- **NeroGameHub:** Anzahl Spiele, installierte Spiele, letztes Spiel/Zeitpunkt, Plattformen.
- **NeroStorage:** letzter Scan (Zeitpunkt, Wurzel, Bytes, Dateien, Kandidaten, Abbruch).
- **NeroReplay:** Aufnahme/Instant-Replay aktiv, Pufferlänge, letzter Clip.

## Hardwarezugriff und Sicherheit

- **Controller:** Web Gamepad API im Renderer (Chrome/Electron) für Live-Achsen, Buttons,
  Trigger und Vibration (nur wenn das Gerät sie über die API bereitstellt) sowie
  Windows-PnP-Abfragen für Gerätenamen/Hersteller. Keine Treiber, kein Kernel-Zugriff,
  keine Injektion in Spieleprozesse, keine Anti-Cheat-Umgehung. Gyroskop/Firmware werden
  nur angezeigt, wenn die Plattform sie tatsächlich liefert.
- **Monitoring:** Windows-CIM (`Win32_Processor`, `Win32_OperatingSystem`, Laufwerke,
  Netzwerk) und `nvidia-smi` für NVIDIA-GPU-Werte. Nicht verfügbare Sensoren werden als
  „nicht verfügbar“ dargestellt. FPS/Frametime entstehen ausschließlich im eigenen
  Draw-Loop des Monitor-Fensters/Overlays; fremde Spiele werden nicht instrumentiert.
- **Netzwerk:** Windows `ping.exe` (Parser für deutsche und englische Ausgabe inkl.
  `<1ms`), DNS über `dns.lookup`/`dns.resolve`, TCP-Verbindungstest, Adapter/WLAN über
  `netsh`/CIM. Keine Änderungen an Netzwerkkonfiguration oder Firewall.
- **Eingabegeräte:** DOM-Ereignisse (Keyboard/Mouse) im eigenen Fenster, PnP-Liste für
  Geräteübersicht. Keine globalen Hooks, keine Makros, keine Umgehung von Anti-Cheat.
- **GameHub:** liest ausschließlich lokale Bibliotheks-/Installationsmetadaten
  (Steam-VDF/ACF, Epic-Manifeste, GOG/Ubisoft/EA/Battle.net/Riot-Registry bzw. -Ordner,
  Xbox-Ordner) read-only. Spiele werden nur auf ausdrückliche Aktion gestartet, Ordner
  geöffnet oder Verknüpfungen erstellt; nichts wird verschoben, gelöscht oder verändert.
- **Storage:** Scan read-only; Klassifizierung mit Schutzpfaden für Windows-Systemordner
  sowie typische Spielstände-/Konfigurationsordner (u. a. Saved Games, My Games, Saved,
  SaveGames, Config) und benutzerdefinierten Ausschlüssen. Löschen nur nach Vorschau und
  Bestätigung über den Papierkorb (`shell.trashItem`); keine automatische Bereinigung.
- **Replay:** Aufnahme nur nach sichtbarer Benutzeraktion über `getDisplayMedia` und
  `MediaRecorder` (WebM); kein verstecktes Aufnehmen, keine stillen Hintergrundprozesse.
  Loopback-Audio über `setDisplayMediaRequestHandler`, soweit die Plattform es liefert.
- **Rechte:** keine Administratorrechte erforderlich, keine Treiber, keine
  undokumentierten Kernel-Modifikationen, keine versteckten Hintergrunddienste.
- **Daten:** lokale Verarbeitung; Update-Prüfung optional über die Cloud-Quelle.
  Keine Tokens oder Zugangsdaten im Quellcode oder in Dokumenten.

## Speicherorte

- Gaming-States: `%APPDATA%/NeroEcosystem/gaming/state/`
- Einstellungen/Profile: über die bestehende Datenverzeichnis-Struktur (`dataDir`) der
  jeweiligen App (KV-Schlüssel mit Präfix `nerocontrol:*`, `neromonitor:*`, `neroping:*`,
  `neroinput:*`, `nerogamehub:*`, `nerostorage:*`, `neroreplay:*` bzw. `gaming:*`).
- Clips/Aufnahmen: vom Benutzer gewählter Ordner; Papierkorb über Windows.
- Release-Dateien: `Releases/Windows/Nero<Name>-Setup-1.0.0.exe`, Prüfsummen in
  `Releases/SHA256SUMS.txt`.

## Build und Release

- Build je App: `npm run dist:win` (Shared-Sync, Vite-Build, electron-builder NSIS x64).
- Artefakt: `Apps/<App>/release/<App>-Setup-<Version>.exe`; Kopie nach
  `Releases/Windows/`.
- Versionierung: Gaming-Apps 1.0.0 (NeroControl 1.1.0, SemVer), Launcher 2.1.0. Bestehende Programme
  behalten ihre Versionen (NeroText/NeroTabelle/NeroSlides 2.0.3, NeroNotizen 2.0.0,
  NeroEdit 1.0.0, NeroCut 0.3.1, NeroPrint 1.1.0).
- **NeroControl 1.1.0 – virtueller Controller:** Renderer liest die Gamepad-API, korrigiert mit
  dem aktiven Profil (`buildVirtualReport`: Mittelpunkt, Deadzone X/Y/dynamisch, Kurve, Trigger,
  Y-Invertierung für XInput) und sendet den Bericht ~60 Hz per IPC an den Main-Prozess. Der Main-Prozess
  steuert den C#-Helfer `native/NeroViGEmBridge.exe` (im Installer als `resources/NeroViGEmBridge.exe`),
  der direkt die dokumentierten ViGEmBus-IOCTLs nutzt. Kein Kernel-Treiber, keine Adminrechte,
  kein npm-Paket. Quellenfilter entfernt den eigenen virtuellen Controller über den XInput-Slot;
  Heartbeat/Watchdog/neutraler Bericht und Not-Aus (`Strg+Alt+F12`) sichern den Rückfall.
  Details: `NEROCONTROL-1.1.0.md`.
- Prüfsummen: `Releases/SHA256SUMS.txt` (Format `<sha256> *Windows/<Datei>`), vom
  Launcher-Update-Center verifiziert.
- Android: Die Programme sind als Electron-Desktop-Apps umgesetzt. Die Gaming-Einträge in
  `Tools/apps.json` führen Paketnamen/Versionen für eine spätere Android-Erweiterung;
  es wurden **keine** Gaming-APKs gebaut. Desktop-spezifische Funktionen (PnP, CIM,
  `ping.exe`, `nvidia-smi`, Aufnahme) sind nicht für Android kopiert.

## Bewusste Grenzen

- Keine hardwarenahe Controller-Kalibrierung im Gerät: NeroControl korrigiert per
  Software (Deadzone, Kurven, Anti-Deadzone, Mittelpunkt) und kennzeichnet das klar.
  Mechanischer Verschleiß wird nicht repariert. Systemweite Wirkung nur bei aktivem virtuellem
  Controller (ViGEmBus muss separat installiert sein); Nachweis in einem externen Spiel steht aus.
- Keine vollständige physische Eingabelatenz-Messung: NeroControl und NeroInput messen
  die im Softwarepfad sichtbare Latenz und dokumentieren die Bedingungen; USB-/Bluetooth-
  Vergleich ist nur so belastbar wie die vorliegenden Messungen.
- Kein In-Game-Overlay für fremde Spiele: NeroMonitor zeigt FPS/Frametime nur für das
  eigene Fenster/Overlay; Hardwarewerte gelten systemweit.
- Keine Hardware-Encoder-Garantie: NeroReplay nutzt die Encoder, die Chromium über
  `MediaRecorder` bereitstellt; eine erzwungene Auswahl von NVENC/AMF/QSV erfolgt nicht.
- Keine erfundenen Spiele-Metadaten: Spielcover werden nur aus lokal importierten Bildern
  oder als schlichte Initial-Kachel dargestellt; Spielzeit wird nur über eigene
  Prozessbeobachtung erfasst, nicht aus Launcher-Datenbanken gelesen.
