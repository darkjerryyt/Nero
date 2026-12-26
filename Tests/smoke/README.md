# Launcher-Integrationstest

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
- `--keep`: Fixture-Ordner (`%TEMP%/nero-launcher-suite`) und Test-Suchordner nicht löschen (zur Fehlersuche)

Ohne `--apps` werden alle Programme getestet, für die in `Releases/Windows` ein Paket liegt:
`nerotabelle`, `neronotizen`, `neroslides`, `neroprint`, `nerocut`, `neroedit`
(NeroText liegt nicht mehr im Release-Ordner und gehört nicht zur Standardauswahl).

Voraussetzungen: gebaute Releases in `Releases/Windows`, Node 20+, Windows mit PowerShell.
Der Lauf dauert ca. 6–8 Minuten (davon ca. 2 × 50 s für das Entpacken von NeroCut).

## Ablauf

1. **Ausgangszustand erfassen:** installierte Programme (Registry/EXE), vorhandene Backups,
   AppData-Schnappschuss (`%APPDATA%/NeroEcosystem`), Testprogramme.
2. **Testumgebung vorbereiten:**
   - Test-Suchordner `Dokumente/NeroEcosystem/Integrationstest-Suche` mit Dateien aller Endungen
     (Token `q7x3findbar`) und einer Datei im Unterordner
   - Ausschlussdatei `Dokumente/NeroEcosystem/Backups/Suchtest-bk9z2versteckt.nerotext`
   - Testprogramm: Kopie von `mstsc.exe` als `%TEMP%/nero-launcher-suite/extras/NeroTestSpiel.exe`
   - Eval-Skript aus `launcher-suite.template.js` mit eingesetzter Konfiguration
3. **Launcher unsichtbar starten** (`NERO_SMOKE_OUT`, `NERO_SMOKE_EVAL_FILE`); das Skript prüft:
   - **Pro Programm** (NeroTabelle, NeroNotizen, NeroSlides, NeroPrint, NeroCut, NeroEdit):
     installieren → Status/Installationsordner (bei NeroCut portable Kopie + Desktop-Verknüpfung) →
     starten → Prozess läuft → sichtbares Hauptfenster (`windowOpen`) → schließen → deinstallieren →
     nicht mehr installiert (bei NeroCut: Verknüpfung entfernt).
   - **Pfadwahl:** ungültige Programmdatei/Ordner abgelehnt; eigener Programm-Pfad (NeroCut-Release)
     gesetzt, gestartet, Fenster geprüft, geschlossen, zurückgesetzt; Release-Ordner gesetzt.
   - **Backup:** Backup erstellen, in der Liste sichtbar, KV-Testwert ändern, Pfad-Ausbruch und
     unbekanntes Backup abgelehnt, Backup wiederherstellen (Testwert zurückgesetzt).
   - **Dateisuche:** findet alle Testdateien inkl. Unterordner und ordnet sie den Programmen zu;
     keine Treffer für unbekannten Begriff; `Backups`-Ordner wird übersprungen.
   - **Spiele & Programme:** fehlende Datei abgelehnt; Testprogramm mit Argumenten hinzufügen;
     gelistet; bearbeiten (Name, Art, Favorit, Argumente); Favorit zuerst; starten; läuft;
     Start gezählt; schließen; entfernen; unbekannte ID abgelehnt.
4. **Aufräumen (immer, auch bei Fehlern):** Testprozesse beenden; Programme ohne Vorinstallation
   restlos entfernen (Deinstaller, Ordner, Registry, Desktop-Verknüpfungen); vorher installierte
   Programme (hier NeroPrint) per Installer `/S` wiederherstellen; Test-Suchordner und
   Backup-Ausschlussdatei löschen; neu erzeugte Backup-ZIPs löschen; AppData-Schnappschuss
   zurücklesen (entfernt Test-KV-Einträge, `extras.json`, geänderte `launcher.json`); Temp-Ordner
   löschen.
5. **Abschlussprüfung:** keine Testinstallation, keine Verknüpfung, kein Test-Backup, kein
   Test-Ordner, keine laufenden Testprozesse; Ergebnis nach `Tests/smoke/launcher-suite-result.json`.

## Ergebnis

- Exit-Code `0` nur, wenn alle Prüfungen bestanden und keine Testreste übrig sind.
- `Tests/smoke/launcher-suite-result.json`: Zusammenfassung (ok, failures, leftovers, Dauer),
  Einzelprüfungen je Programm und Ergebnisse der Bereiche Pfad, Backup, Suche, Spiele & Programme.
- `Tests/smoke/suite.log`: Konsolenausgabe des Orchestrators (nicht versioniert).

## Dateien

| Datei | Zweck |
| --- | --- |
| `run-launcher-suite.mjs` | Orchestrator: Vorbereiten, Launcher starten, Aufräumen, Prüfen, Ergebnis schreiben |
| `launcher-suite.template.js` | Testskript im Launcher-Renderer; enthält den Platzhalter `const CFG = __NERO_TEST_CONFIG__;` (wird ersetzt) |
| `launcher-suite-result.json` | Ergebnis des letzten Laufs |
| `steps/`, `launcher-integration.js`, `Nero*.json` | Ältere Einzelschritt-Skripte und Smoke-Ergebnisse aus der ersten Runde |

Hinweis: Der Test startet bewusst echte Fenster (Electron-Apps, Testprogramm-Kopie) und beendet
sie über den Launcher. Die Testprogramm-Kopie ist `mstsc.exe` (kein `charmap.exe`, weil dessen
Kopie nicht zuverlässig startete). Für portable Apps (NeroCut) dauert der erste Fensterstart
50 s und mehr, weil die 315-MB-EXE bei jedem Start in `%TEMP%` entpackt wird; der Test wartet
entsprechend (`windowWaitMs: 120000`).
