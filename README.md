# NERO ECOSYSTEM 2.7

Eine vollständig lokale, offline nutzbare Premium-Software-Suite für Windows und Android.
Gemeinsame Marke, gemeinsamer Kern, persönliche Daten bleiben auf dem Gerät: keine Pflicht-Cloud,
keine Abos, keine API-Schlüssel, keine Telemetrie.

| Bestandteil | Version | Windows | Android | Art |
| --- | --- | --- | --- | --- |
| **Nero Launcher** | 2.7.0 (Android 2.0.0) | `NeroLauncher-Setup-2.7.0.exe` | `NeroLauncher-2.0.0-android.apk` | Zentrale Plattform: Dashboard, Programmseiten, PC-Erkennung, Update-Center (Update-Quelle GitHub Releases voreingestellt), Backup, Spiele & Programme, NeroSwitch, **GAMING** |
| **NeroText** | 2.1.0 (Android 2.0.0) | `NeroText-Setup-2.1.0.exe` | `NeroText-2.0.0-android.apk` | Textverarbeitung: Abschnitte, wissenschaftliche Dokumente, Serienbrief, Design & Hintergrund, DOCX/ODT/RTF/PDF |
| **NeroTabelle** | 2.1.0 (Android 2.0.0) | `NeroTabelle-Setup-2.1.0.exe` | `NeroTabelle-2.0.0-android.apk` | Tabellenkalkulation: 100+ Funktionen, dynamische Arrays, Analyse, Diagramme, Design & Hintergrund, XLSX/ODS |
| **NeroNotizen** | 2.1.0 (Android 2.0.0) | `NeroNotizen-Setup-2.1.0.exe` | `NeroNotizen-2.0.0-android.apk` | Digitales Notizbuch: Aufgaben, Lernkarten, Wiki-Links, Papierkorb, Schutz, Zeichnen, Design & Hintergrund |
| **NeroSlides** | 2.1.0 (Android 2.0.0) | `NeroSlides-Setup-2.1.0.exe` | `NeroSlides-2.0.0-android.apk` | Präsentationen: Master, Vorlagen, Animationen, Präsentationscoach, Design & Hintergrund, PPTX/PDF |
| **NeroEdit** | 1.1.0 (Android 1.0.0) | `NeroEdit-Setup-1.1.0.exe` | `NeroEdit-1.0.0-android.apk` | Bildbearbeitung (Ebenen, Auswahl, Pinsel, Filter), Design & Hintergrund |
| **NeroCut** | 0.3.1 (Android 0.1.1) | `NeroCut-0.3.1-win-x64.exe` (portabel) | `NeroCut-0.1.1-android.apk` | Bestehendes KI-Videoschnittprogramm (unverändert übernommen) |
| **NeroPrint** | 1.1.0 | `NeroPrint-Setup-1.1.0.exe` | `NeroPrint-1.1.0-android-debug.apk` | Bestehendes Foto-zu-3D-Programm (unverändert übernommen) |
| **NeroControl** | 1.2.0 | `NeroControl-Setup-1.2.0.exe` | — (keine APK) | Controller-Kalibrierung und systemweite Stick-Drift-Korrektur: virtueller Xbox-360-Controller (ViGEmBus), Ruhe-Kalibrierung, dynamische Deadzone, Live-Diagramme, Spielprofile, Gerätetests, Design & Hintergrund |
| **NeroMonitor** | 1.2.0 | `NeroMonitor-Setup-1.2.0.exe` | — (keine APK) | PC-Monitoring: FPS/Frametime (eigenes Fenster), CPU/GPU/RAM, Temperaturen, Overlay, Benchmarks, Design & Hintergrund |
| **NeroPing** | 1.1.0 | `NeroPing-Setup-1.1.0.exe` | — (keine APK) | Netzwerkdiagnose: Ping, Jitter, Verlust, DNS, TCP, Adapter, Spielprofile, Export, Design & Hintergrund |
| **NeroInput** | 1.1.0 | `NeroInput-Setup-1.1.0.exe` | — (keine APK) | Maus-/Tastaturdiagnose: Tastentest, Klicks, Polling, Ghosting, Reaktionszeit, Berichte, Design & Hintergrund |
| **NeroGameHub** | 1.1.0 | `NeroGameHub-Setup-1.1.0.exe` | — (keine APK) | Spielebibliothek: Steam/Epic/GOG/Ubisoft/EA/Xbox/Battle.net/Riot (read-only), Verwaltung, Suite-Integration, Design & Hintergrund |
| **NeroStorage** | 1.1.0 | `NeroStorage-Setup-1.1.0.exe` | — (keine APK) | Speicheranalyse: Laufwerke, Ordnergrößen, Caches, Schutzpfade, Papierkorb nach Vorschau, Design & Hintergrund |
| **NeroReplay** | 1.1.0 | `NeroReplay-Setup-1.1.0.exe` | — (keine APK) | Gameplay-Aufnahme: Bildschirm/Audio, Instant Replay, Clips, Timeline, Export, Design & Hintergrund |
| **NeroRetro** | 1.0.0 | `NeroRetro-Setup-1.0.0.exe` | — (keine APK) | Retro-Gaming-Emulatorplattform: Spielebibliothek, Plattform-Erkennung, Systemprofile, DOSBox/86Box/QEMU/Android-Emulator, Spielstände, Kompatibilitätsdatenbank |
| **NeroLight** | 1.0.0 | `NeroLight-Setup-1.0.0.exe` | — (keine APK) | Lichtsteuerung: Govee (LAN & Cloud), WLED, Philips Hue, Home Assistant; Mehrfachauswahl, 12 Szenen, Weißton, Bildschirm-Farbsync |

Alle fertigen Pakete liegen in `Releases/Windows` und `Releases/Android`, Prüfsummen in
`Releases/SHA256SUMS.txt`. Die früheren 1.0.0-Pakete bleiben als Rollback-Kandidaten daneben liegen.

**Update-Quelle (GitHub Releases):** Die Updates werden im öffentlichen Repository
`https://github.com/darkjerryyt/Nero` veröffentlicht. Release: `https://github.com/darkjerryyt/Nero/releases/tag/updates`,
Manifest: `https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json`. Veröffentlicht sind seit 29.12.2026
**17 aktuelle Pakete und 13 Vorgängerversionen** für den Cloud-Rollback (30 Pakete, 31 Assets inklusive `updates.json`, 3,05 GiB):
Nero Launcher 2.7.0, NeroLight 1.0.0 und die übrigen Programme. Der Nero Launcher 2.7.0 hat diese Adresse voreingestellt (eine gespeicherte frühere Freebuff-Standardadresse
ersetzt er automatisch); sie ist im Update-Center änderbar. Auch Launcher 2.2.0–2.5.0 bekommen ihre Updates ohne
Neuinstallation: Die frühere Freebuff-Adresse `https://nero-update-portal-64gh6w.freebuff.site` leitet seit
29.12.2026 per 302 auf GitHub Releases um. Dafür wurde die alte Freebuff-Site mit ihrem 2-GB-R2-Speicher gelöscht
und eine neue Freebuff-Site mit dem Redirect-Worker (`UpdatePortal/redirect/worker.js`) unter derselben Adresse
veröffentlicht. R2-Belegung 0 Bytes, die übrigen Freebuff-Seiten sind wieder erreichbar. Live geprüft (29.12.2026):
Manifest über GitHub und über die alte Freebuff-Adresse bytegleich mit `Releases/github/updates.json` (17 Apps,
13 Vorgängerversionen), alle 30 Paket-URLs erreichbar, `NeroLight-Setup-1.0.0.exe` und `NeroLauncher-Setup-2.7.0.exe`
vollständig geladen mit passender SHA-256. Der nicht mehr referenzierte Alt-Asset `NeroLauncher-Setup-2.5.0.exe` wurde
aus dem Release entfernt (Vorgängerversion des Launchers ist jetzt 2.6.0). Neu veröffentlichen:
`node Tools/publish-github-release.mjs --build`, Manifest committen, pushen, dann
`node Tools/publish-github-release.mjs --publish`. Meldet die Abschlussprüfung nicht mehr referenzierte
Alt-Assets, diese nach Prüfung im Release entfernen und `--publish` erneut ausführen. Details in `UpdatePortal/README.md`.

## NeroLight 1.0.0 und Nero Launcher 2.7.0 (29.12.2026)

- **NeroLight 1.0.0** löst die frühere Govee-Lichtsteuerung ab und ist die neue Lichtsteuerung im Ecosystem: Govee LAN (UDP, ohne Konto und ohne Govee Desktop) und Govee Cloud OpenAPI, WLED, Philips Hue (Bridge-Kopplung per Taste) sowie Home Assistant (alle `light.*`-Entitäten, damit auch LIFX, Nanoleaf, Tuya, Shelly, Matter, Zigbee u. a.). Mehrfachauswahl mit gemeinsamer Steuerung (Ein/Aus, Helligkeit, Farbe, Weißton), 12 Szenen, Suche/Filter, gespeicherte Auswahl sowie Bildschirm-Farbsync (Durchschnitts- oder Dominanzfarbe, lokal analysiert). Details: `Documentation/NEROLIGHT.md`.
- **Nero Launcher 2.7.0:** NeroLight im Manifest und Update-Center (17 Einträge), Icon, Release-Notizen, Update-Portal-Metadaten; GAMING bleibt bei acht Programmkarten.
- **Nachweisstand:** NeroLight Typprüfung/Build grün, **40/40 Vitest** (u. a. lokale Testserver für WLED, Hue, Home Assistant und Govee Cloud inkl. Scan/Steuerung, Govee-LAN-Befehlspakete, Bildschirm-Sync-Zielauswahl, Redirect-Härtung), verpackter Smoke **56/56** (inkl. echter Bildschirmprobe); Launcher 2.7.0 Typprüfung grün, **59/59 Vitest**, verpackter Smoke **89/89**; Update-Portal-Tests **10/10**. Installer (unsigniert) in `Releases/Windows/`: `NeroLight-Setup-1.0.0.exe` (101.997.192 Bytes, SHA-256 `fccb9d47cf0ff18ab75ad6cf0f8bda9589f1ed71aac3fb0c093a31899103d2e7`), `NeroLauncher-Setup-2.7.0.exe` (102.134.653 Bytes, SHA-256 `7f2b9bb1d08e5eda74497b6d3183735584b72550417bebb361d33d6c6f4a337e`), Prüfsummen in `Releases/SHA256SUMS.txt` (61 Einträge).
- **Nicht real geprüft:** Verbindung zu echten Govee-, WLED-, Hue-Geräten oder einer echten Home-Assistant-Instanz, echte Bildschirm-Farbübertragung auf Hardware, Sichtprüfung der Oberfläche; Installer nicht installiert. **Veröffentlicht (29.12.2026):** Commit `a822a8d` nach `main` gepusht, GitHub-Release `updates` aktualisiert (31 Assets: 17 aktuelle Pakete, 13 Vorgängerversionen, `updates.json`; 3,05 GiB), `NeroLight-Setup-1.0.0.exe` und `NeroLauncher-Setup-2.7.0.exe` hochgeladen, nicht mehr referenziertes `NeroLauncher-Setup-2.5.0.exe` entfernt. Live geprüft: Manifest identisch mit `Releases/github/updates.json` (auch über die alte Freebuff-Adresse), Launcher-Parser liest 17 Apps mit 13 Vorgängerversionen, alle 30 Paket-URLs erreichbar, beide neuen Installer vollständig geladen und per SHA-256 bestätigt.

## NeroRetro 1.0.0 und Nero Launcher 2.6.0 (28.12.2026)

- **NeroRetro 1.0.0** ist das achte Programm der GAMING-Suite: Import als verwaltete Arbeitskopie (Originale bleiben unverändert), Analyse, Bibliothek, Systemprofile, Emulatorverwaltung (DOSBox Staging, DOSBox-X, 86Box, QEMU, Android-Emulator), echte Sitzungssteuerung mit Startprüfung, Spielstände/Snapshots, Kompatibilitätsdatenbank. Keine Emulator-Binaries, Windows-Medien oder Android-Systemabbilder mitgeliefert; nicht unterstützte Plattformen sind markiert. Details: `Documentation/NERO-RETRO.md`.
- **Nero Launcher 2.6.0:** NeroRetro in der GAMING-Suite (8 Programmkarten, Schnellzugriff, Update-Center 16 Einträge); Update-Portal-Metadaten ergänzt. **Update-Quelle auf GitHub Releases umgestellt** (Adresse `https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json`); der Installer wurde dafür neu gebaut und ersetzt eine gespeicherte frühere Freebuff-Standardadresse automatisch. Die frühere Freebuff-Adresse leitet seit 29.12.2026 auf GitHub Releases um (siehe `UpdatePortal/README.md`).
- **Nachweisstand:** NeroRetro Typprüfung/Build grün, 52/52 Vitest, verpackter Smoke 49/49, echte Fenster-Laufzeitprüfung mit WinForms-Testfenster bestanden (nach Auditor-Korrekturen erneut); Launcher 2.6.0 Typprüfung grün, 58/58 Vitest (vor und nach der Umstellung der Update-Quelle), verpackter Smoke 84/84 (Build vor der Umstellung; danach nicht erneut ausgeführt); Portal-Tests 8/8. Der Launcher 2.6.0 wurde auf dem Test-PC still installiert (ProductVersion 2.6.0.0) und die Desktop-Verknüpfung `Nero Launcher.lnk` angelegt (Ziel geprüft). Installer: `NeroRetro-Setup-1.0.0.exe` (102.045.991 Bytes, SHA-256 `4da27d8c9fadbf8c0b3d7090de721df7b2c80a4fb1470a13ea00556b15fd4311`), `NeroLauncher-Setup-2.6.0.exe` (102.133.924 Bytes, SHA-256 `746206e1374ee93e3a801975655eaafcb5a04fb4b1bcb5ccd46193ff083cf660`), unsigniert, in `Releases/Windows/`, Prüfsummen in `Releases/SHA256SUMS.txt` (59 Einträge).
- **Nicht real geprüft:** Starts mit DOSBox/86Box/QEMU (nicht installiert), echter Android-Spielstart, echte alte Spiele, winget-Installation, Sichtprüfung aller Oberflächenbereiche; NeroRetro-Installer nicht installiert/deinstalliert. **Veröffentlichung (29.12.2026):** Die 16 aktuellen Pakete und 13 Vorgängerversionen wurden im GitHub-Release `updates` veröffentlicht. Live geprüft: Manifest gelesen (16 Apps, 13 Vorgängerversionen), alle 29 Paket-URLs erreichbar, alle 29 Pakete (2,96 GiB) vollständig geladen und per SHA-256 gegen das Manifest geprüft. Details in `Documentation/NERO-GAMING-RELEASE-MANIFEST.md`. Das alte Freebuff-Portal mit R2-Speicher wurde am 29.12.2026 gelöscht; seine frühere Adresse leitet jetzt auf GitHub Releases um (Live-Prüfung: Manifest und Launcher 2.6.0 über die alte Adresse geladen, SHA-256 stimmt). Details: `Documentation/NERO-RETRO-TEST-REPORT.md`, `UpdatePortal/README.md`.

## Nero Launcher 2.2.0 und Update-Portal (28.12.2026)

- **Update-Quelle voreingestellt (historisch, bis 2.5.0):** Bis Launcher 2.5.0 wurde ohne eigene Einstellung `https://nero-update-portal-64gh6w.freebuff.site/updates.json` genutzt (seit 29.12.2026 auf GitHub umgeleitet); ab 2.6.0 ist es `https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json`. Die tägliche Updateprüfung ist voreingestellt (automatische Installation bleibt aus). Die Quelle ist im Update-Center änderbar.
- **Cloud-Downloads für alle Programme:** Das Update-Portal führt jetzt auch die sieben Gaming-Programme und Nero Launcher 2.2.0; alle 15 aktuellen Installer sind in Produktion veröffentlicht (Launcher 2.1.0 bleibt als Vorgängerversion). Damit lassen sich fehlende Programme im Launcher herunterladen und installieren.
- **NeroControl 1.1.0** ist im Launcher-Manifest eingetragen.
- **Windows-Warnungen:** Die Installer bleiben unsigniert (kein Code-Signing-Zertifikat vorhanden). Portal-Seite und Update-Center erklären SmartScreen/Defender-Hinweise und den Weg „Weitere Informationen → Trotzdem ausführen“; jede Datei wird per SHA-256 geprüft.

## NeroControl 1.1.0 (28.12.2026)

- **Systemweite Stick-Drift-Korrektur** über einen virtuellen Xbox-360-Controller (ViGEmBus, bereits installierter signierter Treiber; keine Treiberinstallation, keine Adminrechte), inkl. Not-Aus (`Strg+Alt+F12`), Watchdog, sicherem Rückfall und Deinstallationsmöglichkeit.
- **Erweiterte Kalibrierung:** automatische Ruhe-Kalibrierung über mehrere Zeitabschnitte, Erkennung von konstanter Drift, Rauschen und X/Y-Ungleichmäßigkeit, dynamische Deadzone, Vorher/Nachher-Vergleich, Bewegungsbereichstest, Profile speichern/importieren/exportieren.
- **Oberfläche:** Übersicht, Drift-Diagnose, Kalibrierung, Virtueller Controller, Profile, Gerätetest, Einstellungen; zwei große Live-Diagramme (Original links, korrigiert rechts).
- **Nachweisstand:** virtueller Controller in XInput real geprüft (10/10), Electron-Smoke 20/20, 32 Kernlogik-Tests; **nicht** geprüft: realer Controller, Drift-Korrektur in einem externen Spiel, HidHide-Ausblendung. Details: `Documentation/NEROCONTROL-1.1.0.md`.

## Was ist neu in 2.1.0 (NERO GAMING SUITE)

- **Sieben neue Gaming-Programme 1.0.0:** NeroControl, NeroMonitor, NeroPing, NeroInput,
  NeroGameHub, NeroStorage und NeroReplay als eigenständige Windows-Programme mit gemeinsamem
  Gaming-Core, einheitlichem Nero-Gaming-Design (Graphit/Neon-Grün, DE/EN), Offline-Betrieb und
  NSIS-Installern. Keine Gaming-APKs gebaut.
- **NeroLauncher 2.1.0:** neue Hauptkategorie **GAMING** mit Dashboard (Controller, Systemstatus,
  letzte Diagnose, Aufnahme, Performance, Spiele, Aktivitäten), sieben Programmkarten und
  Schnellzugriffen; Update-Center mit 15 Einträgen und Release-Notizen.
- **Release:** alle acht Installer in `Releases/Windows/`, Prüfsummen in `Releases/SHA256SUMS.txt`,
  Launcher 2.1.0 im Update-Portal (Vorgänger 2.0.3). Details in
  `Documentation/NERO-GAMING-RELEASE-MANIFEST.md` und `Documentation/NERO-GAMING-TEST-REPORT.md`.

## Was ist neu in 2.0.3

- **Office-Kompatibilität:** DOCX mit echten Hyperlinks, Seitenumbrüchen, Word-Listen, fetten
  Tabellenköpfen und Dokumenteigenschaften; XLSX mit `_xlfn._xlws.FILTER`/`SORT`,
  Dynamik-Metadaten (`xl/metadata.xml`), Spill-Werten, definierten Namen, Fixierung, AutoFilter,
  Datenüberprüfung, bedingter Formatierung und Blattfarbe; PPTX mit echten Schriftarten
  (`a:latin`) und Aufzählungen (`a:buChar`). Importe entsprechend erweitert.
- **Release:** Launcher und die drei geänderten Office-Programme in 2.0.3 gebaut (Windows);
  Launcher 2.0.3 auf dem Update-Portal veröffentlicht (Vorgänger 2.0.2). Android-APKs bleiben 2.0.0.
- **Prüfung:** Open XML SDK 3.1.1 (Office 2019) meldet für 5 neue Proben 0 Fehler; echtes Office
  bleibt ungeprüft.

## Was ist neu in 2.0

- **NERO Launcher 2.0:** neues Markendesign (Graphit/Schwarz, Neon-Grün als sparsamer Akzent),
  Splashscreen, Sidebar, Dashboard, Kommandosuche (Strg+K), eigene Programmseiten,
  **NERO PC Discovery**, **NERO Update Center** mit SHA-256-Prüfsummen und Rollback,
  Startseite/Design/Autostart/Benachrichtigungen/Geräteübersicht, Backup-Plan.
- **NeroText 2.0:** Abschnitte mit eigenem Layout, Spalten, Wasserzeichen, Seitenhintergrund und
  -rahmen, eigene Formatvorlagen, Fuß- und Endnoten, Quellenverwaltung (APA/MLA/Chicago),
  Abbildungs-/Tabellen-/Literaturverzeichnis, Dokumentvergleich und -zusammenführung,
  Lesbarkeitsanalyse, Barrierefreiheitsprüfung, Vorlesen, Serienbrief, ODT/RTF/HTML/TXT/Markdown,
  Passwortschutz (AES-256-GCM).
- **NeroTabelle 2.0:** über 100 Funktionen auf Deutsch und Englisch, dynamische Arrays
  (FILTER, SORTIEREN, EINDEUTIG, SEQUENZ), Namensmanager, Fixierung, Blattschutz, Zielwertsuche,
  Szenarien, Prognose, Datenanalyse, Text-zu-Formel, Datenbereinigung, Blitzvorschau, Sparklines,
  weitere Diagrammtypen, Import von JSON/TSV/XML/ODS, Export von ODS.
- **NeroNotizen 2.0:** Aufgaben mit Priorität/Fälligkeit/Erinnerung, Papierkorb, Favoriten,
  Unterseiten, Lernkarten mit Leitner-System und Lernmodus, Wiki-Links/Backlinks, Verschlüsselung
  und Sitzungssperre, Formen/Raster/Zoom, Seiten-Versionen, Markdown-Export/-Import.
- **NeroSlides 2.0:** Abschnitte, Folienimport und -zusammenführung, Folienmaster mit Feldern,
  10 Vorlagen, Freihandstift, Video-/Audio-Einbindung, SmartArt-Generator (Prozess/Zyklus/Liste),
  mehrere Animationen je Objekt mit Startmodi/Dauer/Verzögerung, neue Übergänge, Laserpointer,
  Stift, Blackout, Zoom, Übersicht, Untertitel, Probenzeiten, Präsentationscoach.
- **Shared Core:** neue Module für Verschlüsselung (`secure.ts`) und erweiterte Diagrammtypen
  (`interop.ts`), gemeinsame Einstellungen, Verlauf, Backup, Update- und Discovery-Grundlage.

## Schnellstart (Windows)

1. `Releases/Windows/NeroLauncher-Setup-2.7.0.exe` installieren und starten.
2. Beim ersten Start **PC-Erkennung** öffnen und „Scan starten“. Der Schnellscan prüft
   Windows-Installationsinformationen, bekannte Installationsordner, Desktop-/Startmenü-Verknüpfungen
   und den Release-Ordner. Ein erweiterter Laufwerksscan ist optional.
3. Erkannte Programme werden nur vorgeschlagen. Mit „In Launcher übernehmen“ wird ein bestätigter
   Programmpfad registriert – es wird nichts gelöscht, verschoben oder überschrieben.
4. Im **Update-Center** Updates prüfen (SHA-256 gegen `SHA256SUMS.txt`), einzeln oder gesammelt
   installieren und bei Bedarf auf eine frühere Version zurückrollen.
5. Programme über **Programme** installieren/starten/aktualisieren/reparieren/deinstallieren oder
   direkt auf der Programmseite bedienen.
6. **GAMING:** Gaming-Programme installieren/starten, das Gaming-Dashboard öffnen und die
   Schnellzugriffe nutzen. Die Programme schreiben ihren Status lokal nach
   `%APPDATA%/NeroEcosystem/gaming/state/`; ohne Messung zeigt das Dashboard einen Hinweis.

## Schnellstart (Android)

1. APK aus `Releases/Android` auf das Gerät kopieren (oder per Dateifreigabe senden).
2. Installation aus unbekannten Quellen erlauben und APK installieren.
3. Der Nero Launcher erkennt installierte Nero-Apps und öffnet sie. Alle Apps arbeiten offline;
   Dateien werden über das Android-Teilen-/Öffnen-Menü ausgetauscht. Die Programmverwaltung mit
   Installern, PC-Erkennung, Update-Center und Backup ist Windows-Funktionen; auf Android werden
   APK-Aktualisierungen manuell installiert.

## Projektstruktur

```
NeroEcosystem/
├─ Shared/                    Gemeinsame Plattform (@nero/platform): Designsystem, Einstellungen, Profil,
│                             Verlauf, Dateibridge, Autosave, Dateicontainer, Diagramme (7 Typen),
│                             Verschlüsselung (AES-256-GCM), Benachrichtigungen, Electron-Fabrik
├─ Apps/
│  ├─ NeroLauncher/           Launcher 2.0 (Windows + Android): Dashboard, Programmseiten,
│  │                          PC-Erkennung, Update-Center, Backup, Spiele & Programme
│  ├─ NeroText/               Textverarbeitung 2.0
│  ├─ NeroTabelle/            Tabellenkalkulation 2.0
│  ├─ NeroNotizen/            Notizen 2.0
│  ├─ NeroSlides/             Präsentationen 2.0
│  ├─ NeroEdit/               Bildbearbeitung 1.0 (unverändert)
│  ├─ NeroControl/            Controller-Kalibrierung & Drift-Korrektur 1.1.0
│  ├─ NeroMonitor/            PC-Performance-Monitoring 1.0.0
│  ├─ NeroPing/               Netzwerkdiagnose 1.0.0
│  ├─ NeroInput/              Maus- und Tastaturdiagnose 1.0.0
│  ├─ NeroGameHub/            Spielebibliothek 1.0.0
│  ├─ NeroStorage/            Speicheranalyse 1.0.0
│  ├─ NeroReplay/             Gameplay-Aufnahme und Instant Replay 1.0.0
│  ├─ NeroRetro/              Retro-Gaming-Emulatorplattform 1.0.0 (Windows)
│  ├─ NeroLight/              Lichtsteuerung 1.0.0 (Windows): Govee, WLED, Hue, Home Assistant
├─ Tools/                     APK-Builder, Icons, gemeinsame Android-Brücke, Manifest (apps.json)
├─ Releases/                  Fertige Installer/APKs (2.0.3 + 2.0.0/1.0.0-Bestand; Android 2.0.0) + SHA256SUMS.txt
├─ Documentation/             Architektur, Installation, Changelog, Testbericht, Funktionsmatrix,
│                             NERO-GAMING-{ARCHITECTURE,ROADMAP,FEATURE-MATRIX,TEST-REPORT,
│                             DEVICE-COMPATIBILITY,RELEASE-MANIFEST}.md, NERO-RETRO*.md, NEROLIGHT.md
├─ Tests/smoke/               Starttests, Launcher-2.0-Smoke, Launcher-Integrationstest
└─ Backups/                   Quelldatei-Backups von NeroCut 0.3.1 und NeroPrint 1.1.0
```

NeroCut und NeroPrint wurden **nicht verändert** und bleiben eigenständig lauffähig an ihren
ursprünglichen Orten. NeroEdit bleibt auf dem Stand 1.0.0.

## Anforderungen an die Entwicklung

- Node.js 20+ (getestet mit Node 26), npm
- Windows 10/11 x64 für die Electron-Installer (electron-builder)
- Android-SDK 35 + JDK 11+ für APKs (SDK-Pfad über `Tools/.android-sdk` bzw. `ANDROID_SDK_ROOT`)

## Ehrlicher Status

**Aktueller Nachtrag (29.12.2026, NeroLight 1.0.0 / Launcher 2.7.0):** NeroLight: Typprüfung und Build grün, **40/40 Vitest**, verpackter Smoke **56/56** (Oberfläche, IPC lesend, Bildschirmquellen inkl. echter Farbprobe); Launcher 2.7.0: Typprüfung grün, **59/59 Vitest**, verpackter Smoke **89/89**; Update-Portal-Tests **10/10**. Installer unsigniert in `Releases/Windows/` (`NeroLight-Setup-1.0.0.exe`, `NeroLauncher-Setup-2.7.0.exe`; 61 Prüfsummen-Einträge). **Nicht real geprüft:** echte Lichtgeräte/Dienste, echte Bildschirm-Farbübertragung, Sichtprüfung; Installer nicht installiert. **Veröffentlicht (29.12.2026):** Commit `a822a8d` nach `main` gepusht, GitHub-Release `updates` mit 17 aktuellen Paketen und 13 Vorgängerversionen (31 Assets inkl. `updates.json`, 3,05 GiB), Live-Prüfung bestanden (Manifest identisch, alle 30 Paket-URLs erreichbar, beide neuen Installer per SHA-256 bestätigt); Alt-Asset `NeroLauncher-Setup-2.5.0.exe` entfernt. Details: `Documentation/NEROLIGHT.md`.

**Nachtrag (28.12.2026, NeroRetro 1.0.0 / Launcher 2.6.0):** NeroRetro: Typprüfung und Build grün, 52/52 Vitest, verpackter Smoke 49/49, echte Laufzeitprüfung mit WinForms-Testfenster bestanden (nur Windows-Kompatibilität; kein realer DOSBox-/86Box-/QEMU- oder Android-Spielstart, keine echten alten Spiele; Auditor-Korrekturen eingearbeitet). Launcher 2.6.0: Typprüfung grün, 58/58 Vitest, verpackter Smoke 84/84 (Build vor der Umstellung der Update-Quelle); Update-Portal-Tests 8/8. Installer unsigniert in `Releases/Windows/` (59 Prüfsummen-Einträge). **Veröffentlicht (29.12.2026):** 16 aktuelle Pakete und 13 Vorgängerversionen im GitHub-Release `updates` (`https://github.com/darkjerryyt/Nero/releases/tag/updates`), Manifest `https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json`. Die frühere Freebuff-Adresse leitet auf GitHub Releases um; Portal-Tests 10/10 (2 Redirect + 8 Worker). Vollständig: `Documentation/NERO-RETRO-TEST-REPORT.md`.

**Stand 2.1.0 (historisch):**

- **Automatisierte Tests (28.12.2026, Stand 2.1.0 / Gaming 1.0.0 / NeroControl 1.1.0):** 552 Vitest-Tests in 39 Dateien
  (NeroText 65, NeroTabelle 78, NeroNotizen 72, NeroSlides 86, NeroEdit 67, NeroLauncher 58,
  NeroControl 32, NeroMonitor 11, NeroPing 22, NeroInput 18, NeroGameHub 14, NeroStorage 13,
  NeroReplay 16), alle bestanden. Typprüfung aller Gaming-Programme und des Launchers grün;
  Launcher-Smoke 82/82 (Cloud-Quelle voreingestellt, Manifest 2.2.0/NeroControl 1.1.0).
  Zusätzlich für NeroControl 1.1.0: Helfer/XInput-Prüfung 10/10 und Electron-Smoke 20/20 (Entwicklung und verpackt);
  die Drift-Korrektur in einem externen Spiel ist nicht nachgewiesen (kein realer Controller auf dem Test-PC).
- **Builds:** Windows-Installer (NSIS, x64, unsigniert) für alle sieben Gaming-Programme 1.0.0,
  **NeroControl 1.1.0** und **NeroLauncher 2.2.0** gebaut; die Office-Installer bleiben 2.0.3 (NeroNotizen 2.0.0, NeroEdit 1.0.0,
  NeroCut 0.3.1, NeroPrint 1.1.0). SHA-256 in `Releases/SHA256SUMS.txt` (42 Einträge).
  Android-APKs bleiben unverändert auf 2.0.0; keine Gaming-APKs gebaut.
- **Starttests/Installation:** Gaming-Apps verpackt und installiert ohne JavaScript-Fehler; Launcher
  2.2.0 verpackt mit 82/82 Smoke-Prüfungen (Cloud-Quelle voreingestellt, Manifest mit NeroControl 1.1.0; Gaming-Seite mit 7 Programmkarten
  inkl. RAM-Anzeige, Gaming-IPC, Update-Center 15 Einträge). Alle acht Installer still installiert (Produktversionen
  1.0.0.0/2.1.0.0); Deinstallation und Neuinstallation von NeroStorage geprüft. Launcher 2.1.0 im
  Portal Production veröffentlicht und Download geprüft (200, Größe/SHA-256 stimmen).
- **Gaming-Messwerte auf dem Test-PC:** NeroMonitor (CIM/`nvidia-smi`: CPU 20 %, RAM 66,3 %,
  RTX 3050 13 %/42 °C; CPU-Temp. nicht verfügbar), NeroPing (127.0.0.1 0,5 ms, 1.1.1.1 17 ms, DNS,
  TCP), NeroGameHub-Scanner (53 Spiele: Steam 49, Xbox 3, Ubisoft 1).
- **Nicht geprüft (Gaming):** keine reale Controller-/Maus-/Tastatur-Hardware, keine echte
  Bildschirm-/Audioaufnahme oder Hotkey-Auslösung, keine echten Laufwerkslöschungen, keine
  visuelle Sichtprüfung der Oberflächen, kein realer Spielstart/Desktop-Verknüpfung im UI, kein
  E2E-Launcher-Test für 2.1.0. Die Gaming-Programme sind eigenständig, aber nicht gegen alle
  Hardware-/Launcher-Varianten getestet. Details: `Documentation/NERO-GAMING-TEST-REPORT.md` und
  `Documentation/NERO-GAMING-DEVICE-COMPATIBILITY.md`.
- **Office/Bestand:** Open XML SDK 3.1.1 (Office 2019) meldet für fünf Proben 0 Fehler; echtes
  Microsoft Word/Excel/PowerPoint ist nicht geprüft. Android-APKs nicht auf Gerät/Emulator
  gestartet. End-to-End-Launcher-Test (6 Programme, 98 Prüfungen) zuletzt für 2.0.0 bestanden,
  für 2.1.0 nicht wiederholt.
- **Bekannte Grenzen:** kein `.doc`/`.xls`/`.ppt`, kein MP4-Export/ODP, keine OCR-/Audio-/
  Video-Erkennung, keine Synchronisation/Kollaboration, Launcher-Oberfläche nur auf Deutsch;
  Gaming: kein In-Game-Overlay fremder Spiele, kein erzwungener Hardware-Encoder, keine
  Hardware-Kalibrierung von Controllern. Details: `Documentation/FEATURE-MATRIX.md`,
  `Documentation/TEST-REPORT.md`, `Documentation/NERO-GAMING-FEATURE-MATRIX.md`.
