# NeroRetro 1.0.0 – Testbericht (28.12.2026)

Geprüft wurde der Stand `Apps/NeroRetro` (Version 1.0.0) auf dem Test-PC (Windows 11 x64,
Node 26) sowie der verpackte Build (`Apps/NeroRetro/release/win-unpacked/NeroRetro.exe`)
und der Installer `Releases/Windows/NeroRetro-Setup-1.0.0.exe`.

## Automatisierte Tests

| Prüfung | Ergebnis | Inhalt |
| --- | --- | --- |
| `tsc --noEmit` | grün | TypeScript-Oberfläche und Typen |
| `vite build` | grün | Produktions-Bundle |
| `npx vitest run` | **52/52** | 42 Kernlogik-Tests (`tests/core.test.ts`) + 10 IPC-/Integrationstests (`tests/ipc.test.ts`); nach der Auditor-Prüfung um 3 Regressionstests ergänzt |
| Verpackter Smoke (`Tests/smoke/neroretro-1.0-eval.js`) | **49/49**, `ok: true` | echte IPC der verpackten EXE: Info, Bibliothek, Analyse, Emulatorliste (Android-Emulator 37.3.10.0, AVD `neroprint_api30`, Systemabbild `system-images;android-30;default;x86_64`), Profile, Sitzungsstatus, Kompatibilität, Diagnose; keine JavaScript-Fehler; kein Import und kein Start |
| Launcher 2.6.0: `tsc --noEmit`, Vitest | grün, **58/58** | Manifest mit 15 Programmen (7 Office/Bestand + 8 Gaming inkl. NeroRetro), Release-Notizen, Tools/apps.json |
| Update-Portal: `node --test tests/worker.test.mjs` | **8/8** | Worker-APPS und öffentliche App-Liste enthalten NeroRetro; `keepPrevious:false` getestet |
| Verpackter Launcher-Smoke 2.6.0 | **84/84** | 8 Gaming-Karten inkl. NeroRetro, 16 Update-Center-Einträge, PC-Erkennung mit NeroRetro-Eintrag, NeroRetro 1.0.0 mit Installer und Prüfsumme |

### Abgedeckte Kernlogik (42 Tests)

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
- **Startdatei-Validierung und nicht unterstützte Plattformen (neu):** Native und DOSBox
  lehnen leere, auf einen Ordner zeigende oder fehlende Startdateien mit
  `EXECUTABLE_MISSING` ab; native `.bat`/`.cmd` ergeben `BATCH_UNSUPPORTED` (DOSBox startet
  `.bat` in der Arbeitskopie); `.nes`/`.adf` usw. werden als nicht unterstützte Plattform
  erkannt.
- **IPC/Integration (10 Tests, mit temporärem Datenordner):** Ordnerimport als Arbeitskopie
  mit unverändertem Original; Bestätigungspflicht; ZIP-, APK- und ISO-Import (ISO wird in
  den verwalteten Unterordner `files/cd` kopiert, `cdImage` zeigt auf die Kopie, nicht auf
  das Original); Ablehnung nicht unterstützter Konsolen-ROMs (`UNSUPPORTED_PLATFORM`) ohne
  Bibliothekseintrag; Pfadausbruch-Schutz; Profil speichern, sichern, duplizieren,
  zurücksetzen, wiederherstellen, Alternative erzeugen, löschen; neues Profil für andere
  Plattform; Dateisicherung, Sicherung vor Wiederherstellung, Zurückschreiben; fehlender
  Emulator/fehlende VM als Fehlschlag ohne Erfolgsmeldung und mit Empfehlung; Entfernen
  ohne Löschen von Originalen.

## Echte Laufzeitprüfung (`node scripts/runtime-check.cjs`)

Ablauf: Ein harmloses WinForms-Testfenster „NeroRetro Laufzeittest“ wird in `%TEMP%` mit
dem .NET-Compiler `csc.exe` gebaut, als Windows-Spiel importiert und über die echte
Sitzungssteuerung gestartet. Beobachtet (Lauf nach den Auditor-Änderungen, Datenordner
des Laufs in `%TEMP%`, danach gelöscht):

- Start über die Windows-Kompatibilität: Prozess läuft, Fenster „NeroRetro Laufzeittest“
  gefunden → `START_VERIFIED` in der Kompatibilitätsdatenbank.
- Randloses Vollbild, Wechsel zurück, Fenstergröße 640×480 → Außengröße 656×519.
- `PrintWindow`-Screenshot als PNG gespeichert (6160 Bytes, PNG-Signatur gültig).
- Zurück zum Hauptfenster, weiches Beenden in 998 ms, Spielzeit 7427 ms, `launchCount` 1.
- Gesamtergebnis: `ok: true`.

Diese Prüfung belegt die Fenstererkennung, Fokus-/Größen-/Vollbildsteuerung, Screenshot-
Erzeugung und die Sitzungsbeendigung mit einem echten Windows-Programm. Sie belegt
**nicht** die Emulatorintegration von DOSBox, 86Box oder QEMU.

## Verpackter Build und Installer

- `NeroRetro-Setup-1.0.0.exe`: 102.045.991 Bytes, SHA-256
  `4da27d8c9fadbf8c0b3d7090de721df7b2c80a4fb1470a13ea00556b15fd4311`, NSIS x64,
  per Benutzer, unsigniert (kein Zertifikat). Nach der Auditor-Prüfung neu gebaut und neu
  geprüft (Vitest 52/52, Laufzeitprüfung bestanden, verpackter Smoke 49/49).
- `NeroLauncher-Setup-2.6.0.exe`: 102.133.924 Bytes, SHA-256
  `746206e1374ee93e3a801975655eaafcb5a04fb4b1bcb5ccd46193ff083cf660`, NSIS x64,
  unsigniert.
- Beide Installer liegen in `Releases/Windows/`; Prüfsummen in
  `Releases/SHA256SUMS.txt` (59 Einträge: 46 Windows-Installer, 13 Android-APKs).
- Der Installer von NeroRetro wurde gebaut, aber **nicht still installiert und nicht
  deinstalliert** geprüft. Geprüft wurde die verpackte `win-unpacked`-EXE.
- `NeroLauncher-Setup-2.6.0.exe` wurde am 28.12.2026 auf dem Test-PC still installiert
  (`%LOCALAPPDATA%\Programs\NeroLauncher\NeroLauncher.exe`, ProductVersion 2.6.0.0). Die neue
  Desktop-Verknüpfung `Nero Launcher.lnk` zeigt auf diese EXE (Ziel geprüft); sie wurde nicht
  per Doppelklick gestartet.
- **Veröffentlicht (29.12.2026):** NeroRetro 1.0.0 und die übrigen 15 aktuellen Pakete (sowie 13
  Vorgängerversionen) liegen im öffentlichen GitHub-Release `updates`
  (`https://github.com/darkjerryyt/Nero/releases/tag/updates`); Manifest:
  `https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json`. Der Launcher 2.6.0
  wurde für die neue Standard-Update-Adresse neu gebaut (102.133.924 Bytes, SHA-256
  `746206e1374ee93e3a801975655eaafcb5a04fb4b1bcb5ccd46193ff083cf660`). Die frühere Freebuff-Site wurde am 29.12.2026 gelöscht;
  die neue Freebuff-Site leitet die alte Adresse auf GitHub Releases um (Details: `UpdatePortal/README.md`).

## Nach der Auditor-Prüfung behoben (28.12.2026)

- **Start ohne echte Startdatei:** `plan.cjs` prüft jetzt, dass die Startdatei eine
  existierende reguläre Datei im Arbeitsordner ist. Leere Angaben, `.`/Ordnerpfade und ein
  reines ISO/CUE-Abbild ohne Startdatei führen bei DOSBox zu `EXECUTABLE_MISSING` statt zu
  einem vermeintlich erfolgreichen Fensterstart.
- **Batchdateien:** Native `.bat`/`.cmd` werden mit `BATCH_UNSUPPORTED` und Hinweis
  abgelehnt (vorher `SPAWN_FAILED`/`EINVAL`).
- **Bildimport:** ISO/CUE (samt referenzierten Track-Dateien, mit Pfadausbruch-Schutz) werden
  in den verwalteten Spielordner `files/cd` kopiert; `cdImage` zeigt auf die Kopie, das
  Original bleibt unberührt. Ein reines Abbild bleibt ohne Startdatei ehrlich nicht
  startbar; dafür sind QEMU/86Box mit eigener VM vorgesehen.
- **Nicht unterstützte Plattformen:** bekannte Konsolen-/Heimcomputer-Endungen werden bei
  Analyse und Import als „Nicht unterstützte Plattform“ markiert; der Import wird im
  Backend (`UNSUPPORTED_PLATFORM`) und in der Oberfläche (Hinweis, deaktivierte Auswahl und
  Importknopf) abgelehnt.
- **Sicherung vor Wiederherstellung verpflichtend:** Schlägt die QEMU-Sicherung oder die
  Dateisicherung vor dem Zurückschreiben fehl, wird nichts wiederhergestellt
  (`SAFETY_BACKUP_FAILED`).
- **Weitere Korrekturen:** `profile-reset` ist während einer laufenden Sitzung gesperrt;
  Fehlschläge vor dem Spawn erzeugen nur noch einen Kompatibilitätseintrag statt zwei.
- **Dokumentation korrigiert:** Android-Netzwerk wird nach dem Boot über ADB deaktiviert
  (während des Boots/bei ADB-Fehlern nicht garantiert); QEMU-Snapshots laufen offline über
  `qemu-img`, QMP nur für Beenden/Screendump.
- **Bewusst nicht umgesetzt (optional):** Aufteilung von `ipc.cjs`/`GameDetail.tsx` in
  kleinere Module (reine Struktur, kein Funktionsfehler).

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
- **Veröffentlicht (29.12.2026):** Launcher 2.6.0 und NeroRetro 1.0.0 wurden mit den übrigen
  14 aktuellen Paketen und 13 Vorgängerversionen im öffentlichen GitHub-Release `updates`
  veröffentlicht. Das alte Freebuff-Portal mit R2-Speicher (15 Pakete) wurde gelöscht; die neue
  Freebuff-Site leitet die alte Adresse auf GitHub Releases um (Live: Manifest und
  Launcher-Setup 2.6.0 über die alte Adresse geladen, SHA-256 stimmt; R2 0 Bytes, Konto aktiv).
- Der Launcher zeigt für NeroRetro bewusst **kein Android-APK** an (`apk: ''`,
  `androidVersion: ''`); es wurde keine Android-App gebaut.
