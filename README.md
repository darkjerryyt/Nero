# NERO ECOSYSTEM

Eine vollständig lokale, offline nutzbare Software-Suite für Windows und Android.

| Bestandteil | Version | Windows | Android | Art |
| --- | --- | --- | --- | --- |
| **Nero Launcher** | 1.0.0 | `NeroLauncher-Setup-1.0.0.exe` | `NeroLauncher-1.0.0-android.apk` | Zentrale Verwaltung, Projektübersicht, Backup |
| **NeroText** | 1.0.0 | `NeroText-Setup-1.0.0.exe` | `NeroText-1.0.0-android.apk` | Textverarbeitung |
| **NeroTabelle** | 1.0.0 | `NeroTabelle-Setup-1.0.0.exe` | `NeroTabelle-1.0.0-android.apk` | Tabellenkalkulation |
| **NeroNotizen** | 1.0.0 | `NeroNotizen-Setup-1.0.0.exe` | `NeroNotizen-1.0.0-android.apk` | Digitales Notizbuch |
| **NeroSlides** | 1.0.0 | `NeroSlides-Setup-1.0.0.exe` | `NeroSlides-1.0.0-android.apk` | Präsentationen |
| **NeroEdit** | 1.0.0 | `NeroEdit-Setup-1.0.0.exe` | `NeroEdit-1.0.0-android.apk` | Bildbearbeitung (Ebenen, Auswahl, Pinsel, Filter) |
| **NeroCut** | 0.3.1 (Android 0.1.1) | `NeroCut-0.3.1-win-x64.exe` (portabel) | `NeroCut-0.1.1-android.apk` | Bestehendes KI-Videoschnittprogramm (unverändert übernommen) |
| **NeroPrint** | 1.1.0 | `NeroPrint-Setup-1.1.0.exe` | `NeroPrint-1.1.0-android-debug.apk` | Bestehendes Foto-zu-3D-Programm (unverändert übernommen) |

Alle fertigen Pakete liegen in `Releases/Windows` und `Releases/Android`, Prüfsummen in `Releases/SHA256SUMS.txt`.

## Schnellstart (Windows)

1. `Releases/Windows/NeroLauncher-Setup-1.0.0.exe` installieren und starten.
2. Im Launcher unter **Programme** die gewünschten Anwendungen installieren (der Release-Ordner wird automatisch erkannt; falls nicht, über „Ordner wählen“ auf `Releases/Windows` zeigen).
3. Programme starten, Projekte über **Projekte** öffnen, Einstellungen und Backups verwalten.
4. Unter **Spiele & Programme** eigene Spiele oder Anwendungen (EXE, Verknüpfung, BAT/CMD) mit
   optionalen Startargumenten hinzufügen, als Favorit markieren, starten und schließen.

## Schnellstart (Android)

1. APK aus `Releases/Android` auf das Gerät kopieren (oder per Launcher-Dateifreigabe).
2. Installation aus unbekannten Quellen erlauben und APK installieren.
3. Der Nero Launcher erkennt installierte Nero-Apps und öffnet sie. Alle Apps arbeiten offline; Dateien werden über das Android-Teilen-/Öffnen-Menü ausgetauscht.

## Projektstruktur

```
NeroEcosystem/
├─ Shared/                    Gemeinsame Plattform (@nero/platform): Design, Einstellungen, Verlauf,
│                             Dateibridge, Autosave, Dateiformat-Container, Diagramme, Electron-Fabrik
├─ Apps/
│  ├─ NeroLauncher/           Launcher (Windows + Android) inkl. Spiele-&-Programme-Verwaltung
│  ├─ NeroText/               Textverarbeitung
│  ├─ NeroTabelle/            Tabellenkalkulation
│  ├─ NeroNotizen/            Notizen
│  ├─ NeroSlides/             Präsentationen
│  ├─ NeroEdit/               Bildbearbeitung (Ebenen, Auswahlwerkzeuge, Pinsel, Filter, .neroedit)
├─ Tools/                     Android-APK-Builder, Icons, App-Vorlage, gemeinsame Android-Brücke
├─ Releases/                  Fertige Installer und APKs (+ SHA256SUMS.txt)
├─ Documentation/             Architektur, Installation, Changelog, Testbericht, Funktionsmatrix
├─ Tests/smoke/               Automatisierter Launcher-Integrationstest (Programmverwaltung, Backup,
│                             Dateisuche, Pfadwahl, portable Installation, Spiele & Programme)
└─ Backups/                   Quelldatei-Backups von NeroCut 0.3.1 und NeroPrint 1.1.0 (vor Integration)
```

Die bestehenden Projekte NeroCut und NeroPrint wurden **nicht verändert** und bleiben eigenständig
lauffähig an ihren ursprünglichen Orten. Ihre fertigen Pakete wurden nur nach `Releases/` kopiert
und in den Launcher eingetragen. Quelldatei-Backups liegen in `Backups/`.

## Anforderungen an die Entwicklung

- Node.js 20+ (getestet mit Node 26), npm
- Windows 10/11 x64 für die Electron-Installer (electron-builder)
- Android-SDK 35 + JDK 11+ für APKs (der SDK-Pfad ist über `Tools/.android-sdk` bzw. `ANDROID_SDK_ROOT` eingebunden)

Siehe `Documentation/ARCHITECTURE.md`, `Documentation/INSTALLATION.md`, `Documentation/TEST-REPORT.md`
und `Documentation/FEATURE-MATRIX.md`. Kurz zusammengefasst: Es gibt keine Pflicht-Cloud, keine
Abonnements und keine API-Schlüssel. Alle Daten bleiben lokal.

**Ehrlicher Status:** Logik-Tests (213 Tests), Builds, Signaturprüfungen, unsichtbare Starttests aller
sechs neuen Windows-Apps und ein automatisierter End-to-End-Test des Launchers liegen vor. Der Test
prüft Installation, Start, Schließen und Deinstallation von NeroTabelle, NeroNotizen, NeroSlides,
NeroPrint, NeroCut und NeroEdit über den Launcher sowie Backup/Wiederherstellung, Dateisuche,
Pfadwahl, portable NeroCut-Installation und den Spiele-&-Programme-Bereich und räumt danach alle
Testreste auf. Die Bedienung wurde **nicht** visuell durchgeklickt, die Android-APKs wurden **nicht**
auf einem Gerät/Emulator gestartet, und die Interoperabilität mit Microsoft Office (DOCX/XLSX/PPTX)
wurde nicht gegen Office selbst geprüft. Details und bekannte Einschränkungen:
`Documentation/TEST-REPORT.md` und `Documentation/FEATURE-MATRIX.md`.
