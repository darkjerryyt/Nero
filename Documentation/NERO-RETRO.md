# NeroRetro 1.0.0 – Retro-Gaming-Emulatorplattform

NeroRetro ist das achte Programm der NERO GAMING SUITE. Es verwaltet alte PC- und
Android-Spiele in einer eigenen Bibliothek, analysiert die Importe, verwaltet Emulatoren
und Systemprofile, startet Spiele in echten Emulatorfenstern, sichert Spielstände und
führt eine lokale Kompatibilitätsdatenbank.

Stand: 28.12.2026 · Version 1.0.0 · Windows x64 (Electron/React/TypeScript) · Teil der
GAMING-Suite in Nero Launcher 2.6.0.

## Was NeroRetro tut

- **Import:** Datei, Ordner, ZIP, ISO/IMG/CUE, Android-APK und Drag-and-drop. Importe
  werden als **verwaltete Arbeitskopie** unter `%APPDATA%\NeroEcosystem\NeroRetro\games\<id>\files`
  angelegt; ISO/CUE-Abbilder und ihre Track-Dateien werden in den Unterordner `files\cd`
  kopiert. Die Originaldateien werden weder verändert noch gelöscht.
- **Analyse:** Plattform (DOS, Windows 3.x, 95, 98, ME, XP, Vista, 7, 8, 10/11, Android),
  Architektur,   Startdatei, Laufzeit-Hinweise (DirectX, Kopierschutz, CD-Bedarf), ISO- und
  CUE-Struktur, APK-ABIs und Manifest. Unklare Dateien werden nicht stillschweigend
  zugeordnet, sondern verlangen eine ausdrückliche Bestätigung. Startdateien außerhalb des
  Arbeitsordners sowie leere oder auf einen Ordner zeigende Startdateien werden abgelehnt.
  Erkannte Konsolen- und Heimcomputer-ROMs (z. B. NES, SNES, N64, Game Boy, Mega Drive,
  PlayStation Portable, Amiga, C64, Atari ST) werden im Import ausdrücklich als **nicht
  unterstützte Plattform** angezeigt; ein Import wird abgelehnt.
- **Bibliothek:** Kachel- und Listenansicht, Suche, Filter (Plattform, Favoriten, Status),
  Cover, Notizen, Tags, Favorit, manuelle Metadaten, Öffnen des Ordners und Entfernen.
  Beim Entfernen werden nur die Kopien in der Bibliothek gelöscht, nie Originale.
- **Emulatorverwaltung:** DOSBox Staging, DOSBox-X, 86Box, QEMU und Android-Emulator
  (Android SDK). Erkennung bekannter Pfade und `PATH`-Einträge, Versionsabfrage, eigener
  Pfad, Installation über `winget` (nur Katalogpakete, keine beliebigen EXEs) sowie
  Android-AVD-Liste und -Anlage über `avdmanager`/`sdkmanager`. Windows-Kompatibilität
  (Host) ist kein eigener Emulator, sondern eine eigene Startart für Windows-Spiele.
- **Systemprofile:** Vorschlag je Plattform, eigenes Profil, Duplizieren, Zurücksetzen,
  mehrere Profile je Spiel, aktives Profil, alternatives Profil mit anderer Technik
  (z. B. QEMU statt Host, DOSBox-X statt DOSBox Staging), automatische Profilsicherungen
  vor Änderungen und Wiederherstellen von Sicherungen. Grenzen: Auflösung 320×200 bis
  3840×2160, Arbeitsspeicher 4–65536 MB, VM-Datenträger 0–512 GB; unbekannte Emulatoren
  oder Pfadausbrüche werden normalisiert bzw. abgelehnt.
- **Start und Sitzung:** Start erzeugt eine echte Kommandozeile für den gewählten Emulator
  bzw. die Windows-Kompatibilitätsschicht. NeroRetro prüft nach dem Start, ob Prozess und
  Fenster wirklich vorhanden sind; erst dann gilt der Start als erfolgreich. Schlägt der
  Start fehl (fehlender Emulator, fehlende VM, fehlende Startdatei, Zeitüberschreitung),
  wird das ehrlich als Fehlschlag mit Empfehlung protokolliert. Ein reines ISO/CUE-Abbild
  ohne Startdatei gilt nicht als startbar: DOSBox bindet es nur ein und startet nichts;
  dafür ist ein QEMU- oder 86Box-Profil mit eigener VM nötig. Windows-Batchdateien
  (`.bat`/`.cmd`) werden nicht direkt über die Host-Kompatibilität gestartet (klare
  Fehlermeldung); in DOSBox sind DOS-Batchdateien innerhalb der Arbeitskopie möglich. Die Sitzungsleiste bietet Fokus, randloses
  Vollbild, Fenstergröße, Screenshot, Zurück zum Hauptfenster, Beenden und harten Stopp.
  Das Emulatorfenster wird über einen PowerShell/C#-Helfer (`win32.ps1`) gesteuert, nicht
  vorgetäuscht eingebettet.
- **Spielstände und Snapshots:** Dateisicherungen aus dem Arbeits- und Spielstandordner
  des Spiels, optional inklusive Unterordner; Sicherung vor jeder Wiederherstellung ist
  verpflichtend (schlägt sie fehl, wird nichts zurückgeschrieben bzw. kein Snapshot
  geladen). QEMU-Snapshots werden offline über `qemu-img snapshot` erstellt und
  wiederhergestellt (QMP nur auf `127.0.0.1` für Beenden und Screendump); Android-AVD-
  Snapshots laufen über ADB, sofern die Sitzung passend läuft. Screenshots aus der
  Sitzung werden als PNG gespeichert.
- **Kompatibilitätsdatenbank:** lokale Einträge je Spiel mit Plattform, Emulator und
  Version, Ergebnis (`START_VERIFIED`, Fehlercode), Empfehlungen und Alternativvorschlägen;
  Liste, Filter, Export und Zurücksetzen.
- **Eingabe und Controller:** Übersicht der erkannten Gamepads und der Tastaturbelegung
  (F11 Vollbild, F12 Screenshot, F10 Zurück, Strg+Shift+Q Beenden); Gamepad-Zustand über
  die Gamepad-API, sofern der Emulator ihn nutzt.
- **Sicherheit und Netzwerk:** QEMU startet standardmäßig mit `-nic none`; der
  Android-Emulator erhält keine Netzwerk-Freigabe, und nach dem Boot werden Wi-Fi und
  mobile Daten über ADB deaktiviert (`svc wifi disable`, `svc data disable`). **Grenze:**
  Während des Boots und falls die ADB-Befehle scheitern, kann die Android-VM Netzwerk
  haben; eine harte Netzwerkisolation auf Host-Ebene ist nicht enthalten. QMP lauscht nur
  auf `127.0.0.1`. Keine Adminrechte, keine Registry-Eingriffe, keine Telemetrie, keine
  Pflicht-Cloud.
- **Ehrliche Grenzen in der Oberfläche:** nicht verfügbare Funktionen (z. B. FPS-Anzeige,
  Shader/Filter, VSync, Lautstärke der Emulatoren) werden als nicht verfügbar markiert.
  Die Lautstärke des Android-Emulators wird über ADB gesteuert.

## Plattformen und Technik

| Plattform | Standard | Alternative | Hinweis |
| --- | --- | --- | --- |
| DOS | DOSBox Staging | DOSBox-X, 86Box, QEMU | startet direkt aus der Arbeitskopie |
| Windows 3.x | 86Box | DOSBox-X, QEMU | 86Box braucht eine einmalig eingerichtete VM; Windows-Medien stellt der Nutzer |
| Windows 95/98/ME | 86Box | DOSBox-X, QEMU | wie oben; 86Box-VM im NeroRetro-Ordner |
| Windows XP/Vista/7/8/10/11 | Windows-Kompatibilität (Host) | QEMU | QEMU braucht ein eigenes Installationsmedium und einen qcow2-Datenträger |
| Android | Android-Emulator (AVD) | – | APK muss x86/x86_64 unterstützen; Systemabbild und AVD stellt der Nutzer bereit |

Nicht unterstützt und in der Oberfläche entsprechend markiert: Konsolen (NES, SNES, N64,
Game Boy, Mega Drive, PlayStation Portable usw.), Amiga, C64, Atari und andere
Heimcomputer, macOS-Spiele, Linux-Spiele, ARM-APKs ohne x86-Unterstützung,
Windows-11-ARM. Für diese gibt es keine Emulator-Integration und keine vorgetäuschten
Erfolge. PlayStation-1-`.bin/.cue`-Abbilder werden wie andere CUE-Abbilder behandelt und
nicht als Konsolen-ROM erkannt; ein Start scheitert ohne gültige PC-Startdatei ehrlich.

Mitgeliefert werden **keine** Emulator-Binaries, **keine** Windows-Installationsmedien,
**keine** Android-Systemabbilder und **keine** Spiele. Die Nutzer installieren Emulatoren
selbst (winget oder manuell) und verwenden nur eigene, rechtmäßig erworbene Spiele.

## Speicherorte

| Inhalt | Ort |
| --- | --- |
| Bibliothek, Profile, Spielstände, Snapshots, Kompatibilität, Screenshots | `%APPDATA%\NeroEcosystem\NeroRetro\` |
| Arbeitskopien der Spiele | `%APPDATA%\NeroEcosystem\NeroRetro\games\<id>\files` |
| Spielstände des Spiels | `%APPDATA%\NeroEcosystem\NeroRetro\games\<id>\saves` (bzw. Arbeitsordner) |
| 86Box-/QEMU-VMs | `%APPDATA%\NeroEcosystem\NeroRetro\vms\` |
| Einstellungen (Sprache, Design, Hotkeys, Pfade) | `%APPDATA%\NeroEcosystem\NeroRetro\settings.json` |

Die Installer löschen `%APPDATA%\NeroEcosystem` nicht; ein Update oder eine Neuinstallation
erhält die Bibliothek. Ein Backup sichert den Ordner `%APPDATA%\NeroEcosystem\NeroRetro`.

## Installation und Start

1. `Releases/Windows/NeroRetro-Setup-1.0.0.exe` starten (stille Installation `/S`, in Git
   Bash `MSYS2_ARG_CONV_EXCL='*'` setzen). Der Installer ist **unsigniert**; SHA-256 vor der
   Installation mit `Releases/SHA256SUMS.txt` prüfen.
2. NeroRetro über das Startmenü öffnen oder im Nero Launcher 2.6.0 unter **Gaming →
   NeroRetro** starten.
3. Im Reiter **Emulatoren** benötigte Emulatoren installieren oder den Pfad setzen.
4. Spiele über **Import** hinzufügen, Analyse prüfen und importieren.
5. In der Bibliothek das Spiel öffnen, Profil prüfen und **Starten**.

Deinstallation: Windows-Einstellungen → Apps oder
`%LOCALAPPDATA%\Programs\NeroRetro\Uninstall NeroRetro.exe /S`. Die Bibliothek bleibt
erhalten und kann danach manuell gelöscht werden.

## Entwicklungsbefehle

```bash
cd Apps/NeroRetro
npm run typecheck
npx vitest run                 # 52 Tests (42 Kernlogik, 10 IPC/Integration)
npm run build
node scripts/runtime-check.cjs # echte Fensterprüfung mit WinForms-Testfenster
MSYS2_ARG_CONV_EXCL='*' npm run dist:win
```

Verpackter Smoke-Test: `Tests/smoke/neroretro-1.0-eval.js` (siehe `Tests/smoke/README.md`).

## Aufbau

- `electron/main.cjs` → `electron/nero-main.cjs`: Fenster, Single-Instance, IPC-Registrierung.
- `electron/ipc.cjs`: alle IPC-Handler der App.
- `electron/lib/detect.cjs`: Datei-, Archiv-, ISO-, CUE-, APK- und PE/MZ/NE-Erkennung.
- `electron/lib/plan.cjs`: Plattform-/Profilregeln und Startpläne je Emulator.
- `electron/lib/emulators.cjs`: Erkennung, Versionen, winget-Installation, AVD-Verwaltung.
- `electron/lib/session.cjs`: Sitzungen, Startprüfung, Fenstersteuerung, Screenshots,
  QMP-Snapshots, ADB-Snapshots, Spielstände.
- `electron/lib/winhelper.cjs` + `electron/helpers/win32.ps1`: Fokus, Größe, randloses
  Vollbild, Schließen, Fensterprobe, `PrintWindow`-Screenshot.
- `electron/lib/zip.cjs`: sicheres Entpacken (Zip-Slip-Schutz, keine verschlüsselten ZIPs).
- `src/`: React-Oberfläche (Übersicht, Bibliothek, Import, Emulatoren, Spieledetail mit
  Profilen/Spielständen/Snapshots/Screenshots, Kompatibilität, Einstellungen, Sitzungsleiste).

## Nachweisstand

Details und Grenzen stehen im `NERO-RETRO-TEST-REPORT.md`. Kurz: 52/52 Vitest-Tests grün,
Typprüfung und Build grün, echte Laufzeitprüfung mit einem WinForms-Testfenster bestanden
(Start, Fensterprüfung, randloses Vollbild, Größe, Screenshot, Zurück, weiches Beenden),
verpackter Smoke 49/49 Prüfungen, Launcher-Smoke 84/84. **Nicht real geprüft:** Starts mit DOSBox
Staging, DOSBox-X, 86Box und QEMU (nicht installiert), Start eines echten Android-Spiels
(kein APK/AVD-Start durchgeführt), echte alte Spiele, Installation der Emulatoren per
winget. **Veröffentlicht (29.12.2026):** im GitHub-Release `updates` (`https://github.com/darkjerryyt/Nero/releases/tag/updates`), Manifest `https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json`; die frühere Freebuff-Adresse leitet auf GitHub Releases um (Details: `UpdatePortal/README.md`).
