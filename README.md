# NERO ECOSYSTEM 2.0

Eine vollständig lokale, offline nutzbare Premium-Software-Suite für Windows und Android.
Gemeinsame Marke, gemeinsamer Kern, persönliche Daten bleiben auf dem Gerät: keine Pflicht-Cloud,
keine Abos, keine API-Schlüssel, keine Telemetrie.

| Bestandteil | Version | Windows | Android | Art |
| --- | --- | --- | --- | --- |
| **Nero Launcher** | 2.0.3 (Android 2.0.0) | `NeroLauncher-Setup-2.0.3.exe` | `NeroLauncher-2.0.0-android.apk` | Zentrale Plattform: Dashboard, Programmseiten, PC-Erkennung, Update-Center, Backup, Spiele & Programme, NeroSwitch |
| **NeroText** | 2.0.3 (Android 2.0.0) | `NeroText-Setup-2.0.3.exe` | `NeroText-2.0.0-android.apk` | Textverarbeitung: Abschnitte, wissenschaftliche Dokumente, Serienbrief, DOCX/ODT/RTF/PDF |
| **NeroTabelle** | 2.0.3 (Android 2.0.0) | `NeroTabelle-Setup-2.0.3.exe` | `NeroTabelle-2.0.0-android.apk` | Tabellenkalkulation: 100+ Funktionen, dynamische Arrays, Analyse, Diagramme, XLSX/ODS |
| **NeroNotizen** | 2.0.0 | `NeroNotizen-Setup-2.0.0.exe` | `NeroNotizen-2.0.0-android.apk` | Digitales Notizbuch: Aufgaben, Lernkarten, Wiki-Links, Papierkorb, Schutz, Zeichnen |
| **NeroSlides** | 2.0.3 (Android 2.0.0) | `NeroSlides-Setup-2.0.3.exe` | `NeroSlides-2.0.0-android.apk` | Präsentationen: Master, Vorlagen, Animationen, Präsentationscoach, PPTX/PDF |
| **NeroEdit** | 1.0.0 | `NeroEdit-Setup-1.0.0.exe` | `NeroEdit-1.0.0-android.apk` | Bildbearbeitung (Ebenen, Auswahl, Pinsel, Filter) – unverändert aus 1.0 |
| **NeroCut** | 0.3.1 (Android 0.1.1) | `NeroCut-0.3.1-win-x64.exe` (portabel) | `NeroCut-0.1.1-android.apk` | Bestehendes KI-Videoschnittprogramm (unverändert übernommen) |
| **NeroPrint** | 1.1.0 | `NeroPrint-Setup-1.1.0.exe` | `NeroPrint-1.1.0-android-debug.apk` | Bestehendes Foto-zu-3D-Programm (unverändert übernommen) |

Alle fertigen Pakete liegen in `Releases/Windows` und `Releases/Android`, Prüfsummen in
`Releases/SHA256SUMS.txt`. Die früheren 1.0.0-Pakete bleiben als Rollback-Kandidaten daneben liegen.

**Update-Website:** `UpdatePortal/` ist eine gehostete Update-Quelle (Freebuff Site, Worker + R2). Auf der
Seite werden neue Installer hochgeladen und `updates.json` bereitgestellt; der Launcher bezieht Updates
über die Adresse `<Website>/updates.json` (Update-Center → Cloud-Update-Quelle). Live-Seite:
`https://nero-update-portal-64gh6w.freebuff.site`, Vorschau: `https://nero-update-portal-64gh6w-preview.freebuff.site`.
Details in `UpdatePortal/README.md`.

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

1. `Releases/Windows/NeroLauncher-Setup-2.0.3.exe` installieren und starten.
2. Beim ersten Start **PC-Erkennung** öffnen und „Scan starten“. Der Schnellscan prüft
   Windows-Installationsinformationen, bekannte Installationsordner, Desktop-/Startmenü-Verknüpfungen
   und den Release-Ordner. Ein erweiterter Laufwerksscan ist optional.
3. Erkannte Programme werden nur vorgeschlagen. Mit „In Launcher übernehmen“ wird ein bestätigter
   Programmpfad registriert – es wird nichts gelöscht, verschoben oder überschrieben.
4. Im **Update-Center** Updates prüfen (SHA-256 gegen `SHA256SUMS.txt`), einzeln oder gesammelt
   installieren und bei Bedarf auf eine frühere Version zurückrollen.
5. Programme über **Programme** installieren/starten/aktualisieren/reparieren/deinstallieren oder
   direkt auf der Programmseite bedienen.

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
├─ Tools/                     APK-Builder, Icons, gemeinsame Android-Brücke, Manifest (apps.json)
├─ Releases/                  Fertige Installer/APKs (2.0.3 + 2.0.0/1.0.0-Bestand; Android 2.0.0) + SHA256SUMS.txt
├─ Documentation/             Architektur, Installation, Changelog, Testbericht, Funktionsmatrix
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

- **Automatisierte Tests (28.12.2026, Stand 2.0.3):** 425 Vitest-Tests in 31 Dateien (NeroText 65,
  NeroTabelle 78, NeroNotizen 72, NeroSlides 86, NeroLauncher 57, NeroEdit 67), alle bestanden.
  Typprüfung für NeroText, NeroTabelle, NeroSlides und NeroLauncher grün.
- **Builds:** Windows-Installer (NSIS, x64, unsigniert) für Launcher, NeroText, NeroTabelle und
  NeroSlides in Version 2.0.3 gebaut (NeroNotizen bleibt 2.0.0); SHA-256-Prüfsummen in
  `Releases/SHA256SUMS.txt`. Android-APKs bleiben unverändert auf 2.0.0 (nicht neu gebaut).
- **Starttests:** der Launcher-Smoke der installierten 2.0.3 ist bestanden (60/60 Prüfungen,
  Produktversion 2.0.3.0; PC-Erkennung 8/8, Update-Center, Prüfsummenprüfung). Der
  End-to-End-Launcher-Test (6 Programme, 98 Prüfungen, 608 s) wurde für 2.0.0 bestanden und für
  2.0.3 nicht wiederholt; er hat keine Testreste hinterlassen (Ergebnis in
  `Tests/smoke/launcher-suite-result.json`).
- **Office-Prüfung:** Open XML SDK 3.1.1 (Office 2019) meldet für fünf neue Proben 0 Fehler;
  echtes Microsoft Word/Excel/PowerPoint ist nicht installiert und nicht geprüft.
- **Nicht geprüft:** keine visuelle Sichtprüfung der Oberflächen, Android-APKs nicht auf Gerät/Emulator
  gestartet, kein Abgleich der DOCX/XLSX/PPTX/ODT-Dateien mit Microsoft Office oder LibreOffice,
  keine Last-/Performance-Messungen; NeroSwitch-Oberfläche in 2.0.3 nicht durchgeklickt.
- **Bekannte Grenzen:** kein `.doc`/`.xls`/`.ppt`, kein MP4-Export/ODP, keine OCR-, Audio-/Video- oder
  Handschrift-Erkennung, keine Synchronisation/Kollaboration, Launcher-Oberfläche nur auf Deutsch,
  Online-Downloads mit Wiederaufnahme nicht umgesetzt (Updates aus lokalem Release-Ordner).
  Details: `Documentation/FEATURE-MATRIX.md`, `Documentation/TEST-REPORT.md`.
