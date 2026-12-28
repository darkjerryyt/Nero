# NERO GAMING SUITE – Funktionsmatrix

Stand: Dezember 2026 · Version 1.0.0 · Legende: **ja** = implementiert und (soweit
technisch möglich) automatisiert geprüft; **teilweise** = implementiert, aber von
Hardware/Plattform abhängig oder nicht real getestet; **nein** = nicht enthalten.

## Gemeinsam (alle sieben Programme)

| Funktion | Status | Hinweis |
| --- | --- | --- |
| Einheitliches Nero-Gaming-Design | ja | `Shared/src/gaming/theme.css`, Graphit/Neon-Grün, Light-Theme |
| Gemeinsame UI-Komponenten | ja | `Shared/src/gaming/ui.tsx` |
| Deutsch/Englisch | ja | Umschaltung in jeder App, Prefs in `gaming:prefs` |
| Offline-Betrieb | ja | keine Pflicht-Cloud/API |
| Einstellungen Export/Import | ja | JSON über Host-Dateidialoge (je App/Profil) |
| Fehlerprotokollierung | ja | `@nero/platform` Logger + Diagnoseexport |
| Einheitliche Version 1.0.0 | ja | Launcher-Manifest, Release-Notizen, Installer |
| Windows-Installer NSIS x64 | ja | `Releases/Windows/Nero<Name>-Setup-1.0.0.exe` |
| Portable Version | nein | eigenständige EXE im Installationsordner vorhanden, kein offizielles Portable-Paket |
| Android-App | nein | nur Paketmetadaten vorbereitet, keine APK gebaut |
| Launcher-Statusmeldung | ja | `publishGamingState` → State-JSON |
| Barrierefreie Bedienung | teilweise | Fokus/Semantik und Tastaturgrundlagen; keine systematische Screenreader-Prüfung |

## NeroRetro 1.0.0 (Retro-Gaming-Emulatorplattform)

Vollständige Beschreibung: `NERO-RETRO.md`; Nachweise und Grenzen: `NERO-RETRO-TEST-REPORT.md`.

| Funktion | Status | Hinweis |
| --- | --- | --- |
| Import (Datei, Ordner, ZIP, ISO/IMG/CUE, APK, Drag-and-drop) | ja | als verwaltete Arbeitskopie; Originale bleiben unverändert; ISO/CUE samt Tracks nach `files/cd` kopiert; ZIP-Slip-Schutz, keine verschlüsselten ZIPs |
| Analyse (Plattform, Architektur, Startdatei, Hinweise, ISO/CUE/APK) | ja | Unit-Tests; unklare Dateien mit Bestätigungspflicht; bekannte Konsolen-/Heimcomputer-ROMs werden als nicht unterstützte Plattform markiert und im Import abgelehnt |
| Bibliothek (Suche, Filter, Favoriten, Cover, Notizen, Tags, Entfernen) | ja | Entfernen löscht nur Bibliothekskopien, optionale Kopien nur auf Wunsch |
| Systemprofile je Spiel (Vorschlag, mehrere Profile, Duplizieren, Zurücksetzen, Alternative, Sicherungen) | ja | 52 Tests inkl. IPC; Zurücksetzen während laufender Sitzung gesperrt; keine Tests mit echten Emulatoren |
| Emulatorerkennung und winget-Installation | teilweise | Erkennung/Pfad/Version/Pläne getestet; winget-Installation nicht ausgeführt; Android-Emulator 37.3.10.0 und AVD nur lesend erkannt |
| DOSBox Staging / DOSBox-X / 86Box / QEMU starten | teilweise | Startpläne und Fehlerfälle per Unit-Test; kein realer Start (Emulatoren nicht installiert); 86Box/QEMU brauchen eigene VM/OS-Medien; reine ISO/CUE ohne Startdatei gelten bei DOSBox ehrlich als nicht startbar; `.bat`/`.cmd` nativ abgelehnt |
| Windows-Kompatibilität (Host) starten | ja | echte Laufzeitprüfung mit WinForms-Testfenster: Fensterprüfung, Vollbild, Größe, Screenshot, Zurück, weiches Beenden, `START_VERIFIED` |
| Android-Emulator (AVD-Liste/-Anlage, APK-Start, ADB-Snapshots) | teilweise | AVD-Liste gelesen, Plan-/IPC-Tests; kein AVD-Start, kein APK-Import/Start, keine echte AVD-Anlage oder ADB-Snapshot-Prüfung im Betrieb |
| Sitzungssteuerung (Fokus, randloses Vollbild, Größe, Screenshot, Zurück, Stopp) | ja | mit echtem Windows-Programm geprüft; Emulatorfenster selbst nicht real geprüft |
| Spielstände und Snapshots (Dateien, QEMU `qemu-img`, Android-ADB) | teilweise | Dateisicherung/Wiederherstellung per IPC-Test; Sicherung vor Wiederherstellung verpflichtend; QMP gegen lokalen Testserver; echte QEMU-/ADB-Snapshots nicht ausgeführt |
| Kompatibilitätsdatenbank und Fehlerberichte | ja | lokale Einträge, Empfehlungen, Alternativen, Export |
| Netzwerkstandard aus (QEMU `-nic none`, QMP nur 127.0.0.1) | teilweise | QEMU/QMP in Startplänen und Tests festgelegt; Android: Wi-Fi/mobile Daten werden erst nach dem Boot per ADB deaktiviert, während des Boots und bei ADB-Fehlern nicht garantiert |
| FPS-Anzeige, Shader/Filter, VSync, Emulator-Lautstärke | nein | in der Oberfläche als nicht verfügbar markiert; Android-Lautstärke über ADB |
| Konsolen-Emulatoren (NES/SNES/N64/Game Boy/PlayStation), Amiga, C64, Atari | nein | nicht unterstützt, in der Oberfläche markiert |
| Emulator-Binaries, Windows-Medien, Android-Systemabbilder, Spiele | nein | werden nicht mitgeliefert; Nutzer stellt sie rechtmäßig selbst bereit |
| Android-App (APK) | nein | nur Windows-Installer; Launcher führt NeroRetro ohne APK (`apk: ''`) |

Hinweis: Die übrigen Abschnitte dieses Dokuments beschreiben den Stand 2.1.0/1.0.0 der
Gaming-Suite; die späteren Ergänzungen (Design-Dialog, NeroRetro) stehen in den
jeweiligen Nachtragsdokumenten.

## NeroControl 1.1.0 (Controller-Kalibrierung & Stick-Drift-Korrektur)

| Funktion | Status | Hinweis |
| --- | --- | --- |
| Controller-Erkennung (Gamepad-API + PnP) | teilweise | Xbox, PlayStation, Switch Pro, 8BitDo, Logitech, generische HID soweit von Windows/Chromium gemeldet; keine reale Hardwareprüfung |
| Achsen/Buttons/Trigger live | teilweise | über Gamepad API; Geräteabhängig |
| Stick-Drift-Diagnose mit Rechenweg | ja | 10 s/30 s/1 min/5 min/eigene Dauer, Mittelwert/Min/Max/Schwankung, Rückkehr, Sprünge/Aussetzer, Radius, Stabilität, Bewertung; Kernlogik getestet |
| Automatische Ruhe-Kalibrierung | ja | 2–6 Zeitabschnitte je 2 s; erkennt konstante Drift, zufälliges Rauschen, X/Y-Ungleichmäßigkeit, Mischbefund; Empfehlung je Achse; mit simulierten Daten im Smoke-Test geprüft |
| Dynamische Deadzone | ja | optional, max. Erweiterung 3 × Rausch-RMS (begrenzt durch `dynamicDeadzoneMax`); Kernlogik getestet |
| Vorher/Nachher-Vergleich | ja | Offset, RMS, Maximalausgabe, Ausgabe in Deadzone; Kernlogik getestet |
| Bewegungsbereichstest | ja | Hub X/Y, Symmetrie, Balance, Bewertung; nur mit simulierten Daten geprüft |
| Live-Visualisierung (Original/Korrigiert) | ja | zwei große Diagramme mit Mittelpunkt, Position, Deadzone, Radius, Drift-Richtung, Verlauf, Messwerten; DOM im Smoke-Test geprüft, keine Sichtprüfung |
| Virtueller Xbox-360-Controller (XInput, ViGEmBus) | ja (nur Ausgabe nachgewiesen) | Gerät real in XInput geprüft (10/10), Start/Update/Stop per IPC (20/20); **Drift-Korrektur in einem externen Spiel nicht nachgewiesen** |
| Original ausblenden / HidHide | teilweise | Status wird erkannt und dokumentiert; HidHide nicht mitgeliefert/installiert; ohne Filter mögliche Doppel-Eingaben |
| Software-Kalibrierung | ja | Deadzones je Stick/X/Y, äußere Deadzone, lineare/exponentielle/Reaktionskurven, Anti-Deadzone, Mittelpunkt; roh vs. korrigiert; keine Hardware-Kalibrierung; 32 Tests |
| Button-Test | teilweise | alle von der API gelieferten Buttons inkl. D-Pad, Sticks, Klicks, Schultertasten; Touchpad nur wenn API-gemeldet |
| Trigger-Test | teilweise | Live-Werte, Linearität, Rückstellung, Vergleich links/rechts; geräteabhängig |
| Vibrationstest | teilweise | Intensitäten/Sequenzen/Dauer über Gamepad-Haptics, nur wenn Gerät unterstützt (klarer Hinweis sonst) |
| Gyroskop/Bewegung | teilweise | nur wenn Gerät Sensoren liefert; sonst ehrlich „nicht verfügbar“; Kalibrierung/Stabilität/Drift/Verlauf vorgesehen |
| Latenzanalyse | teilweise | Software-Latenz im eigenen Ereignispfad; keine physische Gesamtlatenz, USB/Bluetooth nur mit Messdaten |
| Profile (FPS, Racing, Plattform, Simulation, Fighting, Allgemein, eigene) | ja | Speichern, Duplizieren, Import/Export |
| Spielintegration per Prozess-Polling | teilweise | Profil automatisch bei laufendem Prozess; kein Eingriff in Spiele/Anti-Cheat |
| Verbindungsmonitor/Verlauf/Benchmark/Firmware | teilweise | Verlauf, Verbindungsereignisse, Diagnoseexport; Firmware nur wenn Gerät sie meldet, kein Update |

## NeroMonitor (PC-Performance-Monitoring)

| Funktion | Status | Hinweis |
| --- | --- | --- |
| CPU/RAM/GPU/VRAM-Auslastung | ja | CIM + `nvidia-smi`; auf diesem PC real geprüft (CPU 20 %, RAM 66,3 %, RTX 3050 GPU 13 %/42 °C) |
| Temperaturen/Takte/Energie | teilweise | GPU-Temp/-Takt über `nvidia-smi`; CPU-Temp ohne Treiber nicht verfügbar → „nicht verfügbar“; `power.draw` kann `[N/A]` sein |
| FPS, Frametime, 1 %/0,1 % Low | teilweise | nur eigenes Draw-Fenster (kein In-Game-Hook); Kernstatistik getestet (11 Tests) |
| Overlay (Position/Größe/Transparenz/Werte/Hotkeys) | teilweise | eigenes Overlay-Fenster, kein Overlay in fremden Spielen |
| Verlaufsdiagramme, Sessions, Vergleich | ja | sichtbare Diagramme, Session-Speicherung, Vergleichsansicht |
| Benchmark-Modus, CSV-Export | ja | CSV über Host-Speicherdialog |
| Warnungen bei Schwellwerten | ja | Temperatur-/Auslastungsschwellen |
| Prozessübersicht | ja | `tasklist` über Gaming-Core |
| Sensorverfügbarkeit | ja | nicht verfügbare Werte werden nicht erfunden |

## NeroPing (Netzwerkdiagnose)

| Funktion | Status | Hinweis |
| --- | --- | --- |
| Live-Ping, Min/Max/Avg, Jitter, Verlust | ja | `ping.exe`, Parser DE/EN inkl. `<1ms`; 22 Tests, reale Messungen (127.0.0.1 0,5 ms, 1.1.1.1 17 ms) |
| Verlaufsgrafik, Verbindungsabbrüche | ja | Zeitreihe, Abbruchprotokoll |
| DNS-Test, TCP-Test, Verbindungstest | ja | `dns.lookup`/`resolve`, TCP-Socket; reale Tests auf diesem PC |
| Adapter/WLAN-Signalstärke | teilweise | `netsh`/CIM; WLAN abhängig vom Adapter |
| Download-/Uploadaktivität | ja | CIM-Netzwerkstatistik |
| Serververgleich, Spielprofile, Langzeitverlauf | ja | mehrere Ziele, Profile, Verlauf über Sitzung |
| Export | ja | JSON/CSV über Host |
| Keine falschen Optimierungsversprechen | ja | nur Diagnose und nachvollziehbare Hinweise, keine Systemänderungen |

## NeroInput (Maus- und Tastaturdiagnose)

| Funktion | Status | Hinweis |
| --- | --- | --- |
| Interaktive Tastaturansicht, Einzeltasten | ja | DOM-Tastaturereignisse, Layout-Darstellung, 18 Tests der Kernlogik |
| Gleichzeitigtest/Ghosting/Aussetzer | teilweise | Erkennung über gleichzeitige DOM-Ereignisse; echte Tastatur-Hardware nicht getestet |
| Reaktionszeitmessung | teilweise | Methodik dokumentiert; ohne reale Hardwareprüfung |
| Maus-Klick/Doppelklick/Rad/Seitentasten | ja | DOM-Ereignisse im eigenen Fenster |
| Klickfrequenz, Polling, Bewegungsanalyse | teilweise | Polling soweit im Browser/Electron messbar, keine Treiberabfrage |
| Geräteübersicht | ja | PnP-Geräteabfrage (gemeinsamer Core) |
| Profile, Testberichte, Gerätevergleich, Export | ja | Berichte lokal, Vergleich mehrerer Testläufe |
| Simulationsmodus | ja | deutlich gekennzeichnet (SIMULATION) |
| Makros/Anti-Cheat-Umgehung | nein | bewusst nicht enthalten |

## NeroGameHub (Spielebibliothek)

| Funktion | Status | Hinweis |
| --- | --- | --- |
| Steam-Erkennung | ja | `libraryfolders.vdf`, `appmanifest_*.acf`, 3 Bibliotheken, auf diesem PC 49 Spiele gefunden |
| Epic/GOG/Ubisoft/EA/Battle.net/Riot/Xbox | teilweise | Manifeste/Registry/Ordner, read-only; auf diesem PC Xbox 3, Ubisoft 1; übrige Quellen nicht vorhanden |
| Manuelle Spiele | ja | Exe-Auswahl, Bearbeiten, Entfernen aus Bibliothek (Datei bleibt) |
| Karten mit Cover/Plattform/Status/Pfad/Größe | ja | Cover nur per lokalem Import, sonst Initial-Kachel |
| Suche/Filter/Sortierung/Favoriten/Tags/Kategorien/Notizen | ja | lokale Bibliothek, 14 Tests |
| Spiel starten, Ordner öffnen, Desktop-Verknüpfung | ja | Start/Spawn bzw. `.lnk` über WScript.Shell; nicht mit realem Spielstart getestet |
| Startparameter, Spielprofile | ja | lokal je Spiel |
| Spielzeit-Erfassung | teilweise | Prozess-Polling alle 3 s; nur eigene Messung, nicht aus Steam/Epic |
| Suite-Integration | ja | Start von NeroControl/NeroMonitor/NeroPing/NeroReplay über gefundene EXE; fehlende Programme werden gemeldet |
| Keine Änderungen an Spielen | ja | keine Verschiebe-/Lösch-/Änderungsfunktionen |

## NeroStorage (Speicheranalyse)

| Funktion | Status | Hinweis |
| --- | --- | --- |
| Laufwerksübersicht | ja | CIM + Fallback |
| Ordner-/Dateigrößen, große Dateien, Caches, Temp-, Download-/Installationsreste | ja | asynchroner Scan mit Fortschritt/Abbruch; Klassifizierung; 13 Tests |
| Filter, Ausschlüsse, Berichte, Ordner öffnen | ja | benutzerdefinierte Ausschlüsse |
| Geschützte Pfade (typische Spielstände-/Konfigurationsordner und Systempfade) | ja | Saved Games, My Games, Saved, SaveGames, Config u. a. sowie Windows-Systemordner werden nie als Kandidaten vorgeschlagen; eigene Ordner über Ausschlüsse ergänzbar |
| Vorschau vor Löschung + Bestätigung + Papierkorb | ja | `shell.trashItem`; keine automatische Löschung |
| Reale Löschung/Wiederherstellung geprüft | nein | im UI nicht ausgeführt (bewusst kein Datenverlust im Test) |
| Speicherentwicklung über Zeitpunkte | nein | nicht als eigene Zeitreihe umgesetzt |

## NeroReplay (Gameplay-Aufnahme und Instant Replay)

| Funktion | Status | Hinweis |
| --- | --- | --- |
| Bildschirm-/Fenster-/Spielaufnahme | teilweise | `getDisplayMedia` + `MediaRecorder` WebM, Quellenauswahl mit Vorschaubildern; echte Aufnahme nicht interaktiv geprüft |
| Instant Replay (15 s bis 5 min/eigene Dauer) | teilweise | Ringpuffer über MediaRecorder-Chunks; Kernlogik 16 Tests; echte Hotkey-Auslösung nicht getestet |
| Manuelle Aufnahme, Screenshot | teilweise | UI/Logik vorhanden; nicht real geprüft |
| Audio: System, Mikrofon, Mix | teilweise | Loopback via `setDisplayMediaRequestHandler`, Mikrofon-Mix; plattformabhängig |
| Videoeinstellungen (Auflösung/FPS/Bitrate/Qualität/Format/Speicherort) | teilweise | Qualität skaliert die effektive Bitrate (0,6×/1×/1,5×), eigener Speicherordner gilt für neue Aufnahmen und Exporte; Auflösung/FPS soweit die Quelle sie liefert; kein erzwungener Hardware-Encoder |
| Clip-Verwaltung: Vorschau, Timeline, Trimmen, Screenshots, Umbenennen, Tags, Favoriten, Export | teilweise | Logik/UI vorhanden; Trimmen über Canvas/`captureStream`, Export über Host; nicht interaktiv geprüft |
| Hotkeys, Spielerkennung, Auto-Start bei Spielen | teilweise | globale Hotkeys über Electron; Prozessbeobachtung; nicht real geprüft |
| Webcam-Input | nein | nicht umgesetzt (Roadmap) |
| Keine heimliche Aufnahme | ja | Aufnahme nur nach sichtbarer Benutzeraktion |

## NeroLauncher 2.1.0 – Gaming-Integration

| Funktion | Status | Hinweis |
| --- | --- | --- |
| Neue Hauptkategorie GAMING | ja | Sidebar-Gruppe GAMING, Palette, Startseite wählbar |
| Gaming-Dashboard | ja | Programmstatus, Controller (Gamepad-API + PnP), Systemstatus, letzte Diagnose, Aufnahme, Monitoring, Ping, Spiele, letzte Aktivitäten |
| 7 Programmkarten | ja | Icon, Name, Beschreibung, Status, Version, Start, Update, Verwalten |
| Schnellzugriffe | ja | je Gaming-App und Verwaltungslinks |
| Update-Center | ja | 15 Einträge (Launcher + 7 Office/Bestand + 7 Gaming), Release-Notizen 2.1.0/1.0.0 |
| Bestehende Funktionen | ja | unverändert; Launcher-Tests 58/58 grün |
