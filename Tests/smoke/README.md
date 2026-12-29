# Smoke-Test NeroLight 1.0.0

`nerolight-1.0-eval.js` prüft die verpackte App unsichtbar über die echte IPC (nur lesend:
kein `config-set`, kein voller Scan, keine Schreibzugriffe auf echte Nutzerdaten). Ergebnis: 56/56
(inkl. echter Bildschirm-Farbprobe über `screen-sample` mit einer gemeldeten Display-ID).

```bash
cd NeroEcosystem
rm -f "$TEMP/nerolight-smoke.json"
NERO_SMOKE_OUT="$(cygpath -w "$TEMP/nerolight-smoke.json")" \
NERO_SMOKE_EVAL_FILE="$(cygpath -w "$PWD/Tests/smoke/nerolight-1.0-eval.js")" \
timeout 180 "$PWD/Apps/NeroLight/release/win-unpacked/NeroLight.exe" --user-data-dir="$(cygpath -w "$TEMP/nerolight-smoke-profile")"
node -e "const j=require(process.env.TEMP+'/nerolight-smoke.json'); const e=j.evalResult||{}; console.log(j.ok, e.passed+'/'+(e.passed+e.failed))"; rm -rf "$TEMP/nerolight-smoke-profile" "$TEMP/nerolight-smoke.json"
```

Hinweis: Der Start legt (wie jede App der Suite) den Datenordner `%APPDATA%\NeroEcosystem`
an, falls er fehlt; die NeroLight-Konfiguration wird vom Smoke-Test nicht geschrieben. Das
Chromium-Profil in `%TEMP%` danach löschen.

# Launcher-Smoke 2.7.0

`launcher-2.0-eval.js` prüft den verpackten Launcher 2.7.0 (17 Update-Center-Einträge inkl.
NeroLight, Selbstupdate 2.7.0). Der Aufruf ist derselbe wie unten für Launcher 2.0 beschrieben; der
Test stellt die Launcher-Einstellungen am Ende wieder her. Ergebnis: 89/89.

# Smoke-Tests NeroControl 1.1.0 (virtueller Controller, Kalibrierung, Oberfläche)

## Helfer/XInput-Test (realer ViGEmBus-Treiber)

`vigem-bridge-check.js` startet `Apps/NeroControl/native/NeroViGEmBridge.exe`, erstellt einen virtuellen Xbox-360-Controller und liest den Zustand über XInput (`vigem-xinput-read.ps1`). Geprüft werden: Start, Sichtbarkeit in XInput, Buttons/Trigger/Achsen, Entfernung nach `stop` und nach Prozess-Kill (Absturzsimulation). Voraussetzung: ViGEmBus ist installiert; der Helfer wird mit `npm run build:native` in `Apps/NeroControl` gebaut (oder `Tools/build-vigem-bridge.ps1`).

```bash
cd NeroEcosystem
node Tests/smoke/vigem-bridge-check.js
```

## Electron-Smoke NeroControl 1.1.0

`nerocontrol-1.1-eval.js` prüft die gebaute/verpackte App unsichtbar (7 Bereiche, Treiberstatus, Treiber-IPC, Start/Update/Stop des virtuellen Controllers, Simulation, zwei Live-Diagramme, Ruhe-Kalibrierung mit simulierten Daten). Ergebnisdatei unter `Tests/smoke/steps/out-nerocontrol-1.1.json` (gitignoriert).

```bash
cd NeroEcosystem/Apps/NeroControl
NERO_SMOKE_OUT="$(cd ../../Tests/smoke/steps && pwd)/out-nerocontrol-1.1.json" \
NERO_SMOKE_EVAL_FILE="$(cd ../../Tests/smoke && pwd)/nerocontrol-1.1-eval.js" \
../NeroTabelle/node_modules/electron/dist/electron.exe .
```

Für die verpackte EXE `../../Apps/NeroControl/release/win-unpacked/NeroControl.exe` statt des Electron-Binaries verwenden. Ergebnis: 20/20 Prüfungen (Entwicklung und verpackt). Die App setzt die Drosselungs-Schalter selbst (`backgroundThrottling: false` + Chromium-Schalter); die früher nötigen Kommandozeilen-Schalter sind nicht mehr erforderlich.

# Smoke-Test NeroRetro 1.0.0

`neroretro-1.0-eval.js` prüft die verpackte App unsichtbar über die echte IPC, **ohne**
Spiele zu importieren oder zu starten. Ergebnis: 49/49.

```bash
cd NeroEcosystem
rm -f "$TEMP/neroretro-smoke.json"
NERO_SMOKE_OUT="$(cygpath -w "$TEMP/neroretro-smoke.json")" \
NERO_SMOKE_EVAL_FILE="$(cygpath -w "$PWD/Tests/smoke/neroretro-1.0-eval.js")" \
timeout 180 "$PWD/Apps/NeroRetro/release/win-unpacked/NeroRetro.exe" --user-data-dir="$(cygpath -w "$TEMP/neroretro-smoke-profile")"
node -e "const j=require(process.env.TEMP+'/neroretro-smoke.json'); const e=j.evalResult||{}; console.log(j.ok, e.passed+'/'+e.total)"
```

Der Test legt beim ersten Start leere Datenordner unter `%APPDATA%\NeroEcosystem\NeroRetro`
an. Vorhandene echte Daten vorher sichern; für einen sauberen Lauf den Ordner danach
wiederherstellen bzw. entfernen. Das Chromium-Profil in `%TEMP%` danach löschen.

# Launcher-Tests (Smoke 2.0 und Integrationstest)

## Smoke-Test NERO Launcher 2.0

`launcher-2.0-eval.js` prüft den verpackten Launcher 2.0 über die echte IPC, **ohne** Dateien zu
ändern oder Programme zu installieren:

```bash
cd NeroEcosystem
rm -f Tests/smoke/NeroLauncher-2.0.json   # alte Ergebnisdatei entfernen, damit kein Altstand als Erfolg gilt
mkdir -p "$TEMP/nero-launcher-smoke-profile"
NERO_SMOKE_OUT="$(cygpath -w "$PWD/Tests/smoke/NeroLauncher-2.0.json")" \
NERO_SMOKE_EVAL_FILE="$(cygpath -w "$PWD/Tests/smoke/launcher-2.0-eval.js")" \
timeout 180 "Apps/NeroLauncher/release/win-unpacked/NeroLauncher.exe" --user-data-dir="$(cygpath -w "$TEMP/nero-launcher-smoke-profile")"
rm -rf "$TEMP/nero-launcher-smoke-profile"
node -e "const j=require('./Tests/smoke/NeroLauncher-2.0.json'); console.log(j.ok, j.evalResult.passed + '/' + j.evalResult.total)"
```

Wichtig: Läuft bereits ein installierter Nero Launcher, beendet sich ein zweiter Start sofort
(Single-Instance-Schutz). Deshalb startet der Test den Launcher mit eigenem Chromium-Profil:
`--user-data-dir="%TEMP%\nero-launcher-smoke-profile"` (danach löschen). Die App-Daten bleiben
unverändert in `%APPDATA%\NeroEcosystem`.

Geprüft werden: gerenderte Oberfläche (Sidebar, Dashboard, Kommandosuche), Einstellungen
(`settings-get/set`, ungültige Startseite, Wiederherstellung des Ausgangszustands), Geräteinfo,
Autostart-Status, PC-Erkennung (Schnellscan bis Abschluss, Einträge aller 15 Programme, Pakete im
Release-Ordner, Übernahme des Launchers → bereits integriert, unbekannte App abgelehnt),
Update-Center (15 Einträge inkl. 7 Gaming-Programme 1.0.0, Prüfsummen, Rollback-Kandidaten, Changelog, Verlauf),
Gaming-Kategorie (Seite gerendert, 7 Programmkarten, `nero:gaming:states/devices/info`),
`verify-package` für NeroText, `update-all` (nur wenn keine Updates ausstehen – der Test löst keine
Installation aus), `update-check`, `run-self-update` (nur „bereits aktuell“) und `rollback` für ein
nicht installiertes Programm (Ablehnung). Ergebnis für Launcher 2.1.0: **81/81 Prüfungen bestanden**
(verpackt und installiert; Ergebnis nicht als getrackte Datei aktualisiert).

Hinweis: Der Test setzt `update.lastCheckedAt` (wie eine manuelle Updateprüfung). Er installiert
keine Updates und öffnet keine Installer. Stehen Updates aus, wird `update-all` bewusst
übersprungen. Der Test setzt voraus, dass der geprüfte Launcher-Build die neueste
Launcher-Version im Release-Ordner ist (sonst würde `run-self-update` den Installer öffnen).

## Launcher-Integrationstest (End-to-End)

Automatisierter End-to-End-Test des verpackten Nero Launchers (`Apps/NeroLauncher/release/win-unpacked/NeroLauncher.exe`).
Er nutzt die echte IPC-Schnittstelle im Renderer (`window.neroDesktop.invoke('nero:...')`) und
startet/beendet echte Programme. Während des Laufs erscheinen kurz echte Fenster.

## Aufruf

```bash
cd NeroEcosystem
node Tests/smoke/run-launcher-suite.mjs [--exe <NeroLauncher.exe>] [--apps a,b,c] [--keep]
```

- `--exe`: anderer Launcher-Pfad (Standard: `Apps/NeroLauncher/release/win-unpacked/NeroLauncher.exe`)
- `--apps`: kommagetrennte App-IDs statt der Standardauswahl
- `--keep`: Fixture-Ordner (`%TEMP%/nero-launcher-suite`) mit Eval-Skript und Testprogramm-Kopie behalten (zur Fehlersuche); die Abschlussprüfung meldet diese behaltenen Dateien dann nicht als Rest. Test-Suchordner und Backup-Ausschlussdatei in `Dokumente/NeroEcosystem` werden trotzdem immer entfernt, ebenso AppData- und Backup-Zustand wiederhergestellt.

Ohne `--apps` werden alle Programme getestet, für die in `Releases/Windows` ein Paket liegt:
`nerotabelle`, `neronotizen`, `neroslides`, `neroprint`, `nerocut`, `neroedit`
(NeroText liegt zwar weiterhin in `Releases/Windows`, gehört aber nicht zur Standardauswahl, weil
sein Launcher-Integrationstest bereits in der ersten Runde lief).

Voraussetzungen: gebaute Releases in `Releases/Windows`, Node 20+, Windows mit PowerShell.
Der Lauf dauert ca. 6–9 Minuten. Der Launcher startet dabei mit eigenem Chromium-Profil
(`%TEMP%/nero-launcher-suite/profile`), damit ein bereits laufender installierter Launcher den
Test nicht über den Single-Instance-Schutz blockiert.

## Ablauf

1. **Ausgangszustand erfassen:** installierte Programme (Registry/EXE), vorhandene Backups,
   AppData-Schnappschuss (`%APPDATA%/NeroEcosystem`), Testprogramme.
2. **Testumgebung vorbereiten:**
   - Test-Suchordner `Dokumente/NeroEcosystem/Integrationstest-Suche` mit Dateien aller Endungen
     (Token `q7x3findbar`) und einer Datei im Unterordner
   - Ausschlussdatei `Dokumente/NeroEcosystem/Backups/Suchtest-bk9z2versteckt.nerotext`
   - Testprogramm: Kopie von `mstsc.exe` als `%TEMP%/nero-launcher-suite/extras/NeroTestSpiel.exe`
   - Eval-Skript aus `launcher-suite.template.js` mit eingesetzter Konfiguration
   - Nicht-EXE-Testdatei `%TEMP%/nero-launcher-suite/keine-exe.txt` für die Pfadprüfung
   - Vorhandene Desktop-Verknüpfungen der Testprogramme (z. B. eine eigene portable
     `NeroCut.lnk`) werden in den Temp-Ordner gesichert und nach dem Test wiederhergestellt
3. **Launcher unsichtbar starten** (`NERO_SMOKE_OUT`, `NERO_SMOKE_EVAL_FILE`); das Skript prüft:
   - **Pro Programm** (NeroTabelle, NeroNotizen, NeroSlides, NeroPrint, NeroCut, NeroEdit):
     installieren → Status/Installationsordner (bei NeroCut portable Kopie + Desktop-Verknüpfung) →
     starten → Prozess läuft → sichtbares Hauptfenster (`windowOpen`) → schließen → deinstallieren →
     nicht mehr installiert (bei NeroCut: Verknüpfung entfernt).
   - **Pfadwahl:** ungültige Programmdatei/Ordner und eine Datei ohne `.exe`-Endung abgelehnt; eigener
     Programm-Pfad (NeroCut-Release) gesetzt, gestartet, Fenster geprüft, geschlossen,
     zurückgesetzt; Release-Ordner gesetzt.
   - **Backup:** Backup erstellen, in der Liste sichtbar, KV-Testwert ändern und einen neuen
     KV-Wert anlegen, Pfad-Ausbruch und unbekanntes Backup abgelehnt, Backup wiederherstellen
     (Testwert zurückgesetzt, nach dem Backup angelegter Wert wieder verschwunden).
   - **Dateisuche:** findet alle Testdateien inkl. Unterordner und ordnet sie den Programmen zu;
     keine Treffer für unbekannten Begriff; `Backups`-Ordner wird übersprungen.
   - **Spiele & Programme:** fehlende Datei abgelehnt; Testprogramm mit Argumenten hinzufügen;
     gelistet; bearbeiten (Name, Art, Favorit, Argumente); Favorit zuerst; starten; läuft;
     Start gezählt; schließen; entfernen; unbekannte ID abgelehnt.
4. **Aufräumen (immer, auch bei Fehlern):** Testprozesse beenden (laufende Instanzen der getesteten
   Programme werden dafür geschlossen; ein geöffneter Nero Launcher bleibt unberührt); Programme ohne Vorinstallation
   restlos entfernen (Deinstaller, Ordner, Registry, Desktop-Verknüpfungen); vorher installierte
   Programme (alle, die vor dem Test installiert waren) per Installer `/S` wiederherstellen; gesicherte Desktop-Verknüpfungen
   zurückschreiben; Test-Suchordner und
   Backup-Ausschlussdatei löschen; leere Dokumentordner entfernen, die erst durch den Teststart
   angelegt wurden (z. B. `Dokumente/NeroEcosystem/NeroEdit`); neu erzeugte Backup-ZIPs löschen; AppData-Schnappschuss
   zurücklesen (entfernt Test-KV-Einträge, `extras.json`, geänderte `launcher.json`); Temp-Ordner
   löschen.
5. **Abschlussprüfung:** keine Testinstallation, keine Verknüpfung, kein Test-Backup, kein
   Test-Ordner, kein neu angelegter leerer Dokumentordner, keine laufenden Testprozesse; Ergebnis
   nach `Tests/smoke/launcher-suite-result.json`.

## Ergebnis

- Exit-Code `0` nur, wenn alle Prüfungen bestanden und keine Testreste übrig sind.
- `Tests/smoke/launcher-suite-result.json`: Zusammenfassung (ok, failures, leftovers, Dauer),
  Einzelprüfungen je Programm und Ergebnisse der Bereiche Pfad, Backup, Suche, Spiele & Programme.

Hinweis: Bereits vor dem Test laufende Nero-Prozesse (z. B. ein geöffneter installierter Launcher)
werden nicht beendet und nicht als Testrest gezählt; die Restprüfung vergleicht die Prozessliste
mit dem Zustand vor dem Test. Der Test startet den Launcher mit eigenem Chromium-Profil im
Temp-Ordner.
- `Tests/smoke/suite.log`: Konsolenausgabe des Orchestrators (nicht versioniert).

## Dateien

| Datei | Zweck |
| --- | --- |
| `run-launcher-suite.mjs` | Orchestrator: Vorbereiten, Launcher starten, Aufräumen, Prüfen, Ergebnis schreiben |
| `launcher-suite.template.js` | Testskript im Launcher-Renderer; enthält den Platzhalter `const CFG = __NERO_TEST_CONFIG__;` (wird ersetzt) |
| `launcher-suite-result.json` | Ergebnis des letzten Laufs |
| `launcher-2.0-eval.js`, `NeroLauncher-2.0.json` | Smoke-Test Launcher 2.0 (Einstellungen, PC-Erkennung, Update-Center, Prüfsummen) und sein Ergebnis |
| `NeroText.json`, `NeroTabelle.json`, `NeroNotizen.json`, `NeroSlides.json` | Unsichtbare Starttests der 2.0-Windows-Builds |
| `steps/`, `launcher-integration.js` | Ältere Einzelschritt-Skripte aus der ersten Runde |

Hinweis: Der Test startet bewusst echte Fenster (Electron-Apps, Testprogramm-Kopie) und beendet
sie über den Launcher. Die Testprogramm-Kopie ist `mstsc.exe` (kein `charmap.exe`, weil dessen
Kopie nicht zuverlässig startete). Für portable Apps (NeroCut) dauert der erste Fensterstart
50 s und mehr, weil die 315-MB-EXE bei jedem Start in `%TEMP%` entpackt wird; der Test wartet
entsprechend (`windowWaitMs: 120000`).
