# NeroRetro 1.0.0 – Testbericht (28.12.2026)

Geprüft wurde der Stand `Apps/NeroRetro` (Version 1.0.0) auf dem Test-PC (Windows 11 x64,
Node 26) sowie der verpackte Build (`Apps/NeroRetro/release/win-unpacked/NeroRetro.exe`)
und der Installer `Releases/Windows/NeroRetro-Setup-1.0.0.exe`.

## Automatisierte Tests

| Prüfung | Ergebnis | Inhalt |
| --- | --- | --- |
| `tsc --noEmit` | grün | TypeScript-Oberfläche und Typen |
| `vite build` | grün | Produktions-Bundle |
| `npx vitest run` | **49/49** | 40 Kernlogik-Tests (`tests/core.test.ts`) + 9 IPC-/Integrationstests (`tests/ipc.test.ts`) |
| Verpackter Smoke (`Tests/smoke/neroretro-1.0-eval.js`) | **49/49**, `ok: true` | echte IPC der verpackten EXE: Info, Bibliothek, Analyse, Emulatorliste (Android-Emulator 37.3.10.0, AVD `neroprint_api30`, Systemabbild `system-images;android-30;default;x86_64`), Profile, Sitzungsstatus, Kompatibilität, Diagnose; keine JavaScript-Fehler; kein Import und kein Start |
| Launcher 2.6.0: `tsc --noEmit`, Vitest | grün, **58/58** | Manifest mit 15 Programmen (7 Office/Bestand + 8 Gaming inkl. NeroRetro), Release-Notizen, Tools/apps.json |
| Update-Portal: `node --test tests/worker.test.mjs` | **7/7** | Worker-APPS und öffentliche App-Liste enthalten NeroRetro |
| Verpackter Launcher-Smoke 2.6.0 | **84/84** | 8 Gaming-Karten inkl. NeroRetro, 16 Update-Center-Einträge, PC-Erkennung mit NeroRetro-Eintrag, NeroRetro 1.0.0 mit Installer und Prüfsumme |

### Abgedeckte Kernlogik (40 Tests)

- **ZIP:** Entpacken mit Deflate, Zip-Slip-Schutz, Ablehnung verschlüsselter Einträge,
  große Dateien.
- **Erkennung:** DOS-MZ, COM, Windows-3.x-NE, Windows-98-PE, Windows-XP-PE32, Windows-10-x64,
  DirectX-/Kopierschutz-Hinweise, unbekannte Dateien mit Bestätigungspflicht, ISO9660
  inklusive El-Torito, CUE/BIN, APK (ABIs, GMS-Hinweis, x86-Warnung, fehlerhaftes Manifest),
  Startdatei-Auswahl (Spiel-EXE statt Setup/Uninstall), README-Hinweise, fehlende Startdatei.
- **Profile und Startpläne:** Normalisierung und Grenzen, Pfadausbruch-Schutz, erlaubte
  Emulatoren, Vorschläge je Plattform, alternative Technik, Seitenverhältnis `auto`,
  Gast-Architektur; DOSBox-Staging-Konfiguration (`mount c`, `imgmount d`, Startbefehl),
  DOSBox-X (`-conf`), fehlender Emulator (`EMULATOR_MISSING`), 86Box ohne VM
  (`VM_SETUP_REQUIRED`), QEMU mit `-nic none`, qcow2 und QMP nur auf `127.0.0.1`,
  QEMU ohne OS-Medium, QEMU ohne ISO mit ausgeschaltetem Netzwerk, Windows-Kompatibilität
  mit Arbeitsordner als `cwd` (und verweigert für DOS), Android-Plan mit ADB-Infos,
  Netzwerk-Aus und API-Prüfung; Alternativvorschläge je Fehlercode; Versionsparser und
  Werkzeug-Mapping; Auflösungsparser; QMP-Befehle gegen lokalen Testserver; Helfer-Probe
  (PowerShell/C#-Kompilierung).
- **IPC/Integration (9 Tests, mit temporärem Datenordner):** Ordnerimport als Arbeitskopie
  mit unverändertem Original; Bestätigungspflicht; ZIP-, APK- und ISO-Import;
  Pfadausbruch-Schutz; Profil speichern, sichern, duplizieren, zurücksetzen, wiederherstellen,
  Alternative erzeugen, löschen; neues Profil für andere Plattform; Dateisicherung,
  Sicherung vor Wiederherstellung, Zurückschreiben; fehlender Emulator/fehlende VM als
  Fehlschlag ohne Erfolgsmeldung und mit Empfehlung; Entfernen ohne Löschen von Originalen.

## Echte Laufzeitprüfung (`node scripts/runtime-check.cjs`)

Ablauf: Ein harmloses WinForms-Testfenster „NeroRetro Laufzeittest“ wird in `%TEMP%` mit
dem .NET-Compiler `csc.exe` gebaut, als Windows-Spiel importiert und über die echte
Sitzungssteuerung gestartet. Beobachtet:

- Start über die Windows-Kompatibilität: Prozess läuft, Fenster „NeroRetro Laufzeittest“
  gefunden → `START_VERIFIED` in der Kompatibilitätsdatenbank.
- Randloses Vollbild, Wechsel zurück, Fenstergröße 640×480 → Außengröße 656×519.
- `PrintWindow`-Screenshot als PNG gespeichert (6160 Bytes, PNG-Signatur gültig).
- Zurück zum Hauptfenster, weiches Beenden in 1088 ms, Spielzeit 8011 ms, `launchCount` 1.
- Gesamtergebnis: `ok: true`.

Diese Prüfung belegt die Fenstererkennung, Fokus-/Größen-/Vollbildsteuerung, Screenshot-
Erzeugung und die Sitzungsbeendigung mit einem echten Windows-Programm. Sie belegt
**nicht** die Emulatorintegration von DOSBox, 86Box oder QEMU.

## Verpackter Build und Installer

- `NeroRetro-Setup-1.0.0.exe`: 102.044.709 Bytes, SHA-256
  `02e6a90a9c2f8b49b34714c0246b3bd5313407a8ccb86ee08dab23d07d469e01`, NSIS x64,
  per Benutzer, unsigniert (kein Zertifikat).
- `NeroLauncher-Setup-2.6.0.exe`: 102.133.704 Bytes, SHA-256
  `5e2b8b624d2690cf7f639d8f4581dea0228fda4df70a5c64b60ba623ef70e1d3`, NSIS x64,
  unsigniert.
- Beide Installer liegen in `Releases/Windows/`; Prüfsummen in
  `Releases/SHA256SUMS.txt` (59 Einträge: 46 Windows-Installer, 13 Android-APKs).
- Der Installer von NeroRetro wurde gebaut, aber **nicht still installiert und nicht
  deinstalliert** geprüft. Geprüft wurde die verpackte `win-unpacked`-EXE.
- Die Update-Portal-Seite und der Worker führen NeroRetro; **veröffentlicht wurde nichts**
  (Freigabe des Nutzers ausstehend).

## Nicht geprüft / Grenzen

- **Kein realer Start mit DOSBox Staging, DOSBox-X, 86Box oder QEMU:** Diese Emulatoren
  waren auf dem Test-PC nicht installiert. Ihre Startpläne, Konfigurationserzeugung und
  Fehlerfälle sind durch Unit-Tests abgedeckt, nicht durch echte Emulatorstarts.
- **Kein echter Android-Spielstart:** Der vorhandene Android-Emulator 37.3.10.0 und das AVD
  `neroprint_api30` wurden nur lesend erkannt. Das AVD des Nutzers wurde nicht gestartet,
  kein APK importiert oder gestartet, keine ADB-Snapshots im Betrieb geprüft. Die
  ADB-/AVD-Pfade sind durch Unit-Tests und IPC-Tests abgedeckt.
- **Keine echten alten Spiele:** Keine Original-Disketten, CDs, ISOs oder alten
  Windows-Spiele wurden importiert oder gestartet. Die Import- und Analysepfade sind mit
  synthetischen Archiven, ISOs, CUE-Dateien und PE-Dateien getestet.
- **Keine winget-Installation ausgeführt**, keine echten AVD-Anlagen oder -Löschungen.
- **Keine Sichtprüfung aller Oberflächenbereiche** durch Screenshots/Klicken; der
  verpackte Smoke prüft die gerenderte Oberfläche grob (Titel, Wurzelknoten, Text) und die
  IPC-Funktionen, nicht jede Schaltfläche visuell.
- **Keine echten Controller** an der Gamepad-Übersicht.
- **Unsigned Installer:** SmartScreen/Defender-Hinweise sind möglich; SHA-256 prüfen.
- **Nicht im Portal veröffentlicht:** Launcher 2.6.0 und NeroRetro 1.0.0 sind lokal
  gebaut und geprüft. Die Produktion führt weiterhin Launcher 2.2.0 und die bisherigen
  Programmversionen (15 Pakete).
- Der Launcher zeigt für NeroRetro bewusst **kein Android-APK** an (`apk: ''`,
  `androidVersion: ''`); es wurde keine Android-App gebaut.
