# Testbericht – NERO ECOSYSTEM 2.0.0 (27.12.2026)

> **Nachtrag NERO GAMING SUITE 1.0.0 / Launcher 2.1.0 (28.12.2026):** 540 Tests in 39 Dateien
> bestanden (114 neue Gaming-Tests, 1 neuer Launcher-Test; Details unten im Abschnitt 2.0.3 bleiben
> historisch). Alle acht Installer gebaut; alle sieben Gaming-Apps verpackt und installiert ohne
> JavaScript-Fehler; Launcher 2.1.0 verpackt und installiert 81/81 Smoke-Prüfungen (Gaming-Seite,
> 7 Programmkarten inkl. RAM-Anzeige, Update-Center 15 Einträge). Installation aller acht Installer und
> Deinstallation/Neuinstallation von NeroStorage geprüft; Launcher 2.1.0 im Portal Production
> veröffentlicht (Download 200, Größe/SHA-256 stimmen). Nicht geprüft: reale Controller-/Maus-/
> Tastatur-Hardware, echte Aufnahmen/Hotkeys/Trim, echte Laufwerkslöschungen, visuelle
> Sichtprüfung, realer Spielstart, E2E-Launcher-Test für 2.1.0. Vollständiger Bericht:
> `Documentation/NERO-GAMING-TEST-REPORT.md`.

Dieser Bericht trennt klar zwischen **automatisiert geprüft**, **gebaut**, **nicht geprüft** und
**bekannten Einschränkungen**. Alle Befehle liefen auf dem Entwicklungsrechner (Windows, Node
26.13.1, npm 11.20.0, Java 25, Android SDK 35). Der Bericht ersetzt den 1.0-Bericht; die
1.0-Funktionen (u. a. NeroEdit) bleiben unverändert enthalten.

## Nachtrag 2.0.3 (28.12.2026)

**Geprüft und bestanden:**
- **Vitest:** 425 Tests in 31 Dateien (NeroText 65, NeroTabelle 78, NeroNotizen 72, NeroSlides 86,
  NeroLauncher 57, NeroEdit 67), alle bestanden. Typprüfung (`npm run typecheck`) für NeroText,
  NeroTabelle, NeroSlides und NeroLauncher grün. Die Tabelle oben ist auf diesen Stand aktualisiert.
- **Neue Tests:** NeroText (`docx.test.ts`): Hyperlinks mit Beziehung, Seitenumbruch, echte Listen, verschachtelte Listenebenen
  (`numbering.xml`, bullet/decimal, verschachtelt), fette Tabellenköpfe, `docProps/core.xml`,
  Import von Hyperlinks/Listen/Seitenumbruch; bestehender `w:rPr`-Reihenfolgetest bleibt.
  NeroTabelle (`v2.test.ts`, `core.test.ts`): `_xlfn._xlws.FILTER`/`SORT`, dynamische Formeln mit
  `cm="1"`/`t="array" ref=…`, `xl/metadata.xml`, gecachte Spill-Werte, Import ohne
  Spill-Blockade; Roundtrip von definierten Namen, Fixierung, AutoFilter, Blattfarbe,
  Datenüberprüfung (ganze Zahl/Liste sowie einseitige Regeln nur min bzw. nur max), bedingter
  Formatierung (gt/between/contains/duplicate).
  NeroSlides (`pptx.test.ts`): `a:latin`, `a:buChar`, Import von Schriftart und `bullets`.
  NeroLauncher (`convert.test.ts`): Verlusthinweise an den neuen Stand angepasst (11 Tests grün).
- **Open XML SDK 3.1.1 (`OpenXmlValidator`, Office 2019):** fünf mit den Exportern erzeugte Proben
  (`docx-features.docx`, `docx-simple.docx`, `xlsx-features.xlsx`, `xlsx-simple.xlsx`,
  `pptx-features.pptx`) → **alle 0 Fehler**. Inhalte: DOCX mit
  Hyperlinks (https/mailto), Seitenumbruch, verschachtelten Listen, Tabellenkopf, Kopf/Fuß, Fußnote,
  Bild, kombinierten Formaten; XLSX mit zwei Blättern, SORTIEREN/FILTER/EINDEUTIG/SEQUENZ, Namen,
  Fixierung, Filter, 5 Validierungen, 6 bedingten Formaten, Blattfarbe, Verbund, Formaten; PPTX mit
  zwei Folien, Notizen, Schriftarten, Bullets, 8 Formen, Bild, Tabelle, Diagramm (als Tabelle),
  Übergang. **Echtes Word/Excel/PowerPoint wurde nicht geprüft (nicht installiert).**
- **Builds (Windows, NSIS, x64, unsigniert):**

| Datei | Größe (Bytes) | SHA-256 |
| --- | --- | --- |
| `NeroLauncher-Setup-2.0.3.exe` | 102.111.816 | `e35912fba865bec85256c1ea1cecef0bf1ef2ffa1777ff283553e0067cc1bade` |
| `NeroText-Setup-2.0.3.exe` | 102.008.847 | `3bb7fca0ec164e9965ce93d903456396780a519476b256d7afc36f7219413b0a` |
| `NeroTabelle-Setup-2.0.3.exe` | 102.028.671 | `4c50549e618290425b9660219f8dd194e8e7c77e0e4af72c3e11351a13000aac` |
| `NeroSlides-Setup-2.0.3.exe` | 102.009.954 | `fcfc2994ec50fb2471a1ad8c7b55c223a9396d68503656f27c3144fd851c0e2d` |

  Dateiversion der vier Installer: `ProductVersion 2.0.3`, `CompanyName Nero Ecosystem`. Nach der
  Auditor-Prüfung wurden NeroText, NeroTabelle und Launcher mit den Fixes (einseitige
  XLSX-Gültigkeitsregeln, verschachtelte DOCX-Listen, Preload-Bereinigung, getrennte Android-Version)
  neu gebaut; Größen/Hashes oben sind der finale Stand. Android-APKs bleiben auf 2.0.0 und wurden
  nicht neu gebaut; die APK-Builder nutzen `androidVersion` aus `Tools/apps.json` getrennt von der
  Desktop-Version. `Releases/SHA256SUMS.txt` hat 32 Einträge.
- **Portal (Production):** `NeroLauncher-Setup-2.0.3.exe` in 3 Teilen (bis 40 MiB) hochgeladen;
  Manifest: `nerolauncher` 2.0.3 aktuell, Vorgänger 2.0.2; Download geprüft (200, 102.111.816 Bytes,
  SHA-256 stimmt).
- **Installation und Smoke:** Installer still installiert, `ProductVersion 2.0.3.0`; Smoke-Test der
  installierten 2.0.3: **60/60 Prüfungen**, 0 JavaScript-Fehler; PC-Erkennung 8/8 installierte
  Programme, 19 Pakete, 0 unbestätigt; Update-Center: Launcher 2.0.3 aktuell, NeroText/NeroTabelle/
  NeroSlides 2.0.0 → 2.0.3, `verify-package` für `NeroText-Setup-2.0.3.exe`: „Prüfsumme stimmt.“;
  `update-all` wegen ausstehender Updates übersprungen. Die installierte `app.asar` enthält die
  neuen Marker `_xlfn._xlws.FILTER`, `w:hyperlink`, `a:buChar`, `numbering.xml`.
- **Backup vor den Änderungen:** `Backups/NeroEcosystem-source-backup-2026-12-28-pre-2.0.3.tar.gz`.

**Nicht geprüft / offen:** echtes Word/Excel/PowerPoint; visuelle Oberfläche; NeroSwitch-Klickstrecke
in der installierten 2.0.3 (nur Exporter-Tests, SDK-Validierung, Bundle-Marker und Launcher-Smoke);
Android auf Gerät/Emulator; End-to-End-Launcher-Suite für 2.0.3 (letzter Lauf: 2.0.0, 98 Prüfungen).

## 1. Automatisierte Tests (Vitest)

| Anwendung | Testdateien | Tests | Ergebnis |
| --- | --- | --- | --- |
| NeroText | 7 | 64 | bestanden |
| NeroTabelle | 2 | 78 | bestanden |
| NeroNotizen | 3 | 72 | bestanden |
| NeroSlides | 9 | 86 | bestanden |
| NeroLauncher | 7 | 57 | bestanden |
| NeroEdit (1.0, unverändert) | 3 | 67 | bestanden |
| **Summe** | **31** | **425** | **alle bestanden** |

Typprüfung (`npm run typecheck`): für NeroText, NeroTabelle, NeroNotizen, NeroSlides, NeroLauncher
und NeroEdit fehlerfrei (nach allen Änderungen erneut ausgeführt).

Neu in 2.0 getestet (Auszug):
- **NeroLauncher:** Manifest (Renderer ↔ Hauptprozess, 7 Programme, 2.0.0-Paketnamen),
  `Tools/apps.json`-Abgleich, Änderungsprotokolle, `discovery.cjs` (Versionsvergleich,
  Installer-Versionen, Registry-Namen, EXE-Metadaten inkl. Ablehnung fremder Programme,
  Dateinamen-Hinweise, Prüfsummenparser, Rollback-Kandidaten nur älterer Versionen,
  `batchUpdateTargets` ohne Launcher, Skip-Liste) und `app-scan.cjs` (PC-Scan für Spiele & Programme:
  Icon-Pfade, Filter für Deinstaller/Setup/Windows-Bordwerkzeuge/System-Apps, Spiel-Erkennung,
  Duplikate, bereits vorhandene Einträge); Dialog-Logik `scan-extras-state` (Schlüssel, Vorauswahl,
  Filter). Im verpackten Launcher per IPC geprüft (21 Prüfungen): 61 Treffer in ~1,7 s, Sammelübernahme
  mit Testprogramm, `extras-add` legt kein Duplikat an (`existing: true`), `extras-add-many` überspringt
  Duplikate, nach Neuscan `already: true`, Testeinträge wieder entfernt (`extras.json` danach unverändert
  leer). Der Scan-Dialog wurde nicht visuell geprüft.
- **NeroText:** Abschnitte/Seitenlayout, eigene Formatvorlagen, Fuß-/Endnoten inkl.
  DOCX-Roundtrip, Quellen/Zitierstile, Verzeichnisse, Vergleich/Zusammenführung, Lesbarkeit,
  Barrierefreiheit, Serienbrief, ODT/RTF/HTML/TXT/Markdown, Verschlüsselung/Schreibschutz,
  Vorlagen.
- **NeroTabelle:** 100+ Funktionen (DE/EN), dynamische Arrays mit Spill, Namensmanager,
  Fixierung, Schutz, Zahlenformate, Zielwertsuche, Szenarien, Prognose, Text-zu-Formel,
  Bereinigung, Blitzvorschau, Sparklines, neue Diagrammtypen, Importe JSON/TSV/XML/ODS,
  ODS-Export.
- **NeroNotizen:** Aufgaben, Papierkorb, Favoriten, Unterseiten, Lernkarten/Leitner,
  Wiki-Links/Backlinks, Verschlüsselung/Sitzungssperre, Versionen, Markdown, Vorlagen.
- **NeroSlides:** Abschnitte, Folienimport/-zusammenführung, Master/Felder, Vorlagen,
  SmartArt, neue Formen, Animationen (mehrere je Objekt, Startmodi, Dauer/Delay), neue
  Übergänge, Präsentationswerkzeuge, Coach, erweiterte PPTX-/PDF-Formate.

## 2. Builds und Signaturprüfung

Alle Pakete liegen in `Releases/`; Prüfsummen in `Releases/SHA256SUMS.txt` (26 Einträge, inklusive
der 1.0.0-Bestandspakete als Rollback-Kandidaten).

**Windows-Installer (NSIS, x64, unsigniert), Version 2.0.0:**

| Datei | Größe |
| --- | --- |
| NeroLauncher-Setup-2.0.0.exe | 97,3 MB |
| NeroText-Setup-2.0.0.exe | 97,3 MB |
| NeroTabelle-Setup-2.0.0.exe | 97,3 MB |
| NeroNotizen-Setup-2.0.0.exe | 97,3 MB |
| NeroSlides-Setup-2.0.0.exe | 97,3 MB |

Die EXE-Ressourcen tragen jetzt `ProductName` = App-Name, `CompanyName` = „Nero Ecosystem“ und
`ProductVersion` = 2.0.0.0 (geprüft über PowerShell `VersionInfo`).

**Android-APKs (Debug-signiert), Version 2.0.0:**

| Datei | Paket | Größe | Signaturprüfung (`apksigner verify`) |
| --- | --- | --- | --- |
| NeroLauncher-2.0.0-android.apk | app.nero.launcher | 140 KB | v2/v3 ok |
| NeroText-2.0.0-android.apk | app.nero.text | 165 KB | v2/v3 ok |
| NeroTabelle-2.0.0-android.apk | app.nero.tabelle | 185 KB | v2/v3 ok |
| NeroNotizen-2.0.0-android.apk | app.nero.notizen | 152 KB | v2/v3 ok |
| NeroSlides-2.0.0-android.apk | app.nero.slides | 169 KB | v2/v3 ok |

Alle APKs: eigenständige `assets/app/index.html`, keine externen Referenzen, `.idsig`-Dateien
entfernt. minSdk 26, targetSdk 34. Nicht auf Gerät/Emulator installiert.

## 3. Starttests der verpackten Windows-Apps (unsichtbar)

Über die gemeinsame Electron-Fabrik (`NERO_SMOKE_OUT`) wurden die neuen Windows-Builds
(`release/win-unpacked/<App>.exe`) ohne Fenster gestartet. Ergebnisse in `Tests/smoke/*.json`:

| App | Ergebnis | Fehlerliste | Oberflächentext (Auszug) |
| --- | --- | --- | --- |
| NeroText 2.0.0 | ok | leer | „NeroText Textverarbeitung Neu Öffnen Normal Überschrift 1 …“ |
| NeroTabelle 2.0.0 | ok | leer | „NeroTabelle NERO ECOSYSTEM Neu Datei …“ |
| NeroNotizen 2.0.0 | ok | leer | „NeroNotizen Mein Notizbuch Neu Öffnen Speichern … Papierkorb …“ |
| NeroSlides 2.0.0 | ok | leer | „NeroSlides Präsentationen … Neu Öffnen Speichern Import PDF PPTX …“ |
| NeroLauncher 2.0.0 | ok | leer | Shell, Sidebar und Dashboard gerendert (63/63 Eval-Prüfungen, siehe 4) |

## 4. Launcher-2.0-Smoke (Einstellungen, PC-Erkennung, Update-Center)

`Tests/smoke/launcher-2.0-eval.js`, ausgeführt im Renderer des verpackten Launchers über die echte
IPC. **Ergebnis: 63/63 Prüfungen bestanden**, `window.__neroErrors` leer (Datei:
`Tests/smoke/NeroLauncher-2.0.json`).

- **Oberfläche:** `.launcher-shell`, Sidebar, Dashboard-Hero und Kommandosuche vorhanden.
- **Einstellungen:** `settings-get/set` für Benachrichtigungen, Splash, Startseite, Updateplan,
  Auto-Backup, Backup-Tage und erweiterten Scan; ungültige Startseite wird ignoriert;
  Ausgangszustand vollständig wiederhergestellt.
- **Gerät:** Hostname, CPU-Kerne (12), RAM, Laufwerk und Pfade geliefert.
- **Autostart:** Status gelesen (`supported`/`enabled`); Setzen nicht getestet (würde Registry ändern).
- **PC-Erkennung (Schnellscan):** 8 von 8 Programme gefunden und bestätigt (7 installierte Programme;
  NeroCut über Installationspaket und portables Release-Paket, nicht installiert), 13 Installationspakete, 0 unbestätigt, 0 unbekannt,
  0 Duplikate, 0 beschädigt. Quellen je App: Registry, Installationsordner, Verknüpfung,
  Installationspaket (NeroCut: Paket + portables Release-Paket). NeroText-Installer 2.0.0 und
  Launcher-Installer 2.0.0 als Paket erkannt. Übernahme des Launchers → „bereits integriert“;
  unbekannte App abgelehnt; kein Fehler.
- **Update-Center:** Release-Ordner gefunden, Prüfsummen verfügbar, 8 Einträge (Launcher + 7
  Programme). Für NeroText/NeroTabelle/NeroNotizen/NeroSlides: Ziel 2.0.0, Paket 2.0.0,
  Prüfsumme vorhanden, Rollback-Kandidat 1.0.0 und Changelog. Launcher-Selbstupdate erkennt
  2.0.0 als aktuell. `verify-package` NeroText: `ok`, `verified`, „Prüfsumme stimmt.“
  `update-check` (force): fällig, keine Auto-Installation. `rollback` für nicht installiertes
  Programm: abgelehnt.
- **Echter Update-Pfad:** Auf dem Entwicklungsrechner waren NeroText, NeroTabelle, NeroNotizen und
  NeroSlides in 1.0.0 installiert. Ein Lauf von „Alle aktualisieren“ (während der Entwicklung)
  aktualisierte alle vier still auf 2.0.0; der Update-Verlauf protokollierte jede Aktion mit
  `fromVersion 1.0.0`, `toVersion 2.0.0`, `ok: true`. Danach wurde der Smoke so angepasst, dass
  `update-all` bei ausstehenden Updates übersprungen wird, damit der Test keine Programme ändert.
- **Hinweis:** Der Test schreibt `update.lastCheckedAt` (wie eine manuelle Updateprüfung). Die
  übrigen Einstellungen werden zurückgesetzt. Der Smoke installiert keine Programme.

## 5. Launcher-Integrationstest (End-to-End, verpackter Launcher 2.0)

`Tests/smoke/run-launcher-suite.mjs` gegen `Apps/NeroLauncher/release/win-unpacked/NeroLauncher.exe`
mit den 2.0.0-Installern aus `Releases/Windows`. Der Test startet den Launcher mit eigenem
Chromium-Profil (`--user-data-dir` im Temp-Ordner), damit ein bereits geöffneter installierter
Launcher den Test nicht über den Single-Instance-Schutz blockiert. Der letzte Lauf fand statt, während
der installierte Launcher 1.0.0 geöffnet war (er blieb unangetastet); vorher laufende Nero-Prozesse
zählen nicht als Testrest. Letzter Lauf: **bestanden**, 608 s,
**98 Prüfungen** (56 Programmprüfungen + 42 Querschnittsprüfungen), keine Fehlschläge,
Exit-Code 0, `leftovers: []`. Ergebnis: `Tests/smoke/launcher-suite-result.json`.

Ausgangszustand dieses Laufs: NeroTabelle 2.0.0, NeroNotizen 2.0.0, NeroSlides 2.0.0,
NeroPrint 1.1.0, NeroEdit 1.0.0 installiert; NeroCut nicht installiert. (NeroText ist nicht Teil
der Standardauswahl der Suite; die 2.0.0-Installation wurde über Update-Center und Smoke geprüft.)

### 5.1 Installation, Start, Schließen, Deinstallation

| Programm | Installieren | Start (Prozess + Fenster) | Schließen | Deinstallation | danach weg |
| --- | --- | --- | --- | --- | --- |
| NeroTabelle 2.0.0 | ok, 29,2 s | ok, Fenster erkannt | ok | ok, 11,8 s | ok |
| NeroNotizen 2.0.0 | ok, 28,3 s | ok, Fenster erkannt | ok | ok, 11,9 s | ok |
| NeroSlides 2.0.0 | ok, 27,4 s | ok, Fenster erkannt | ok | ok, 11,5 s | ok |
| NeroPrint 1.1.0 | ok, 35,2 s | ok, Fenster erkannt | ok | ok, 12,5 s | ok |
| NeroCut (portabel) | ok, 5,0 s (Kopie + Desktop-Verknüpfung) | ok, Fenster nach Entpacken | ok | ok, 4,6 s (Verknüpfung entfernt) | ok (nur portable Release bleibt) |
| NeroEdit 1.0.0 | ok, 30,6 s | ok, Fenster erkannt | ok | ok, 13,4 s | ok |

Je Programm 9 Prüfungen (NeroCut 11 inkl. portabler Kopie, Verknüpfung und Entfernung).

### 5.2 Weitere Launcher-Funktionen

| Bereich | Prüfungen | Inhalt |
| --- | --- | --- |
| Pfad wählen | 9/9 ok | ungültige Programmdatei, Datei ohne `.exe`-Endung und ungültiger Ordner abgelehnt; eigener Pfad für NeroCut (portable Release) gesetzt, gestartet, Fenster erkannt, geschlossen, zurückgesetzt; Release-Ordner gesetzt |
| Backup | 9/9 ok | Backup erstellt und gelistet; KV-Testwert geändert und neuer Wert angelegt; Pfad-Ausbruch und unbekanntes Backup abgelehnt; wiederhergestellt (Wert zurück, neuer Wert weg) |
| Dateisuche | 10/10 ok | Testdateien inkl. Unterordner gefunden und zugeordnet; unbekannter Begriff ohne Treffer; `Backups` übersprungen |
| Spiele & Programme | 14/14 ok | fehlende Datei abgelehnt; Testprogramm hinzugefügt, bearbeitet, Favorit zuerst, gestartet, Start gezählt, geschlossen, entfernt; unbekannte ID abgelehnt |

### 5.3 Aufräumen

Automatisch geprüft und bestätigt (`leftovers: []`): alle fünf zuvor installierten Programme per
Installer wiederhergestellt (NeroTabelle, NeroNotizen, NeroSlides → 2.0.0; NeroPrint 1.1.0,
NeroEdit 1.0.0), NeroCut-Testkopie samt Verknüpfung entfernt, Testdateien und Test-Backup gelöscht,
AppData aus dem Schnappschuss zurückgespielt, Temp-Ordner gelöscht, keine laufenden Testprozesse.
Die Desktop-Verknüpfungen der wiederhergestellten Programme sind vorhanden. Der Test selbst
startete den Launcher mit eigenem Chromium-Profil im Temp-Ordner; der vom Nutzer geöffnete,
installierte Launcher 1.0.0 blieb unberührt und weiterhin lauffähig.

### 5.4 In der 2.0-Prüfung gefundene und behobene Fehler

1. **EXE-Metadaten trugen „GitHub, Inc.“ statt „Nero Ecosystem“:** Ohne `author`-Feld in
   `package.json` übernimmt electron-builder den Electron-Standard als `CompanyName`. Die
   PC-Erkennung verlangte für die Hersteller-Regel „Nero Ecosystem“ und stufte die eigenen
   installierten Programme als „nicht bestätigt“ ein (8 unbestätigte Funde, 0 bestätigte
   Installationen). Behoben: `"author": { "name": "Nero Ecosystem" }` in allen fünf
   `package.json`, alle Windows-Pakete neu gebaut, `Releases/Windows` und `SHA256SUMS.txt`
   aktualisiert. Folgeprüfung: `CompanyName` = „Nero Ecosystem“, PC-Erkennung bestätigt 8/8
   Programme, 0 unbestätigt.
2. **Zu strenge Metadaten-Regel:** Zwischenzeitlich wurde ein exakter Produktname mit fremdem
   Hersteller abgelehnt. Das verhinderte die Erkennung älterer eigener 1.0.0-Installationen (dort
   steht noch „GitHub, Inc.“). Regel jetzt: exakter Produktname aus der Windows-Versionsinfo
   bestätigt; Hersteller „Nero Ecosystem“ + Metadaten bestätigt ebenfalls; Dateinamen allein oder
   fremde Metadaten ohne exakten Produktnamen bestätigen nie. Unit-Tests angepasst; Smoke: 0
   unbestätigte Funde.
3. **Testannahme korrigiert:** Der erste Smoke-Lauf ging davon aus, dass NeroText nicht installiert
   ist, und rief `update-all` unbedingt auf. Beides traf nicht zu (vier Apps waren in 1.0.0
   installiert) – der Aufruf aktualisierte sie real auf 2.0.0 (siehe Abschnitt 4). Der Smoke prüft
   jetzt konsistent „installiert oder Paket vorhanden“ und überspringt `update-all`, solange
   Updates ausstehen.
4. **NeroTabelle-Dateizuordnungen** im Launcher-Manifest um `ods`, `tsv`, `txt`, `json`, `xml`
   ergänzt (passend zu `Apps/NeroTabelle/electron/main.cjs` und `Tools/apps.json`).
5. **Sammel- und Auto-Update schlossen den Launcher nicht aus:** Der Launcher-Eintrag im
   Update-Center erfüllte den Filter und landete bei `performOperate` als „Unbekannte App“.
   Behoben über `batchUpdateTargets` (Launcher wird nie still aktualisiert); Unit-Test ergänzt.
   Die Oberfläche aktiviert „Alle aktualisieren“ nur noch bei echten Programmzielen, der Zähler
   zeigt den Launcher getrennt mit an.
6. **Update-Verlauf:** Zeigte die ältesten statt der neuesten 25 Einträge (umgekehrte Reihenfolge);
   `auto-update` hatte keine deutsche Bezeichnung. Behoben.
7. **Rollback-Kandidaten:** Enthielten auch neuere Versionen; jetzt nur ältere, Unit-Test angepasst.
   `verify-package` unterstützt nun auch den Launcher-Installer (Prüfsummenknopf beim Selbstupdate).
8. **Discovery:** Der Uninstaller-Filter wirkte erst nach der Metadatenprüfung und war damit
   wirkungslos; jetzt greift er in `addExe`. Ungenutzte Funktion `kindOf` entfernt.
9. **`secure.ts`:** Ohne `crypto.getRandomValues` wird jetzt ein Fehler geworfen statt auf
   `Math.random()` zurückzufallen.

Nach diesen Fixes wurden Tests, Typprüfung, alle Windows-Installer und APKs erneut gebaut,
Prüfsummen erneuert und Smoke- sowie End-to-End-Test wiederholt. Eine letzte UI-Korrektur im
Update-Center (Meldung nach der Updateprüfung, Prüfsummenknopf und Beschriftung beim Launcher)
wurde danach mit erneutem Launcher-Build, Launcher-APK, Prüfsummen und frischem Smoke-Lauf
(63/63, 27.12. 12:37) abgeschlossen; der End-to-End-Test (608 s) lief zuvor auf demselben
Backend-Stand. Danach kamen der PC-Scan und seine Vereinfachung (Commit mit Footer „Generated
with Freebuff“): Launcher-Tests 30/30, Typprüfung grün, IPC-Test gegen den verpackten Build 21/21
(61 Funde, ~1,7 s), Launcher-Installer neu gebaut und installiert (Registry 2.0.0), Launcher-APK
neu signiert, `SHA256SUMS.txt` erneuert (26 Pakete).

Hinweise: Reparatur/Aktualisieren sind nicht Teil der Suite (gleicher Mechanismus wie Installation;
der Update-Pfad wurde real ausgeführt, siehe Abschnitt 4). „Beenden erzwingen“, „Im Ordner zeigen“,
erweiterter Laufwerksscan, Rollback-Rückstufung, Autostart-Setzen und Backup-Timer sind
implementiert, aber nicht automatisiert ausgeführt.

## 6. Nicht geprüft / bekannte Grenzen

- **Keine visuelle GUI-Prüfung:** Layout, Farben, Lesbarkeit, Animationen, Dialoge und
  Tastaturbedienung (inkl. Strg+K, Präsentationsmodus, Zeichenwerkzeuge) wurden nicht von einem
  Menschen im Fenster geprüft. Aussagen dazu beruhen auf Typprüfung, Logik-/DOM-Tests, Builds,
  Render-Smoke-Tests und IPC-Tests.
- **Android nicht auf Gerät/Emulator gestartet:** APKs gebaut und signiert (v2/v3), aber nicht
  installiert oder bedient. Stifteingabe, Teilen-Menü, Dateiauswahl und Tablet-Layouts sind nicht
  auf Gerät geprüft.
- **Office-Interoperabilität:** DOCX, XLSX, PPTX, ODT wurden gegen die eigene Implementierung
  getestet. Kein Abgleich mit Microsoft Word/Excel/PowerPoint oder LibreOffice. Komplexe
  Fremddokumente können abweichen. Ergänzende Prüfung vom 28.12.2026 der NeroSwitch-Ergebnisse
  mit Microsofts Open XML SDK (Validator) und XML-Analyse: siehe `Documentation/NEROSWITCH-OFFICE-CHECK.md`
  (Word/Excel/PowerPoint sind auf dem Entwicklungsrechner nicht installiert; DOCX-Schemafehler
  bei kombinierten Zeichenformaten und PPTX-Paketfehler bei Notizen wurden behoben, Nachprüfung
  mit dem Validator 0 Fehler; fehlende XLSX-/PPTX-Funktionen und XLSX-Formelthemen offen).
- **Bewusste Funktionslücken:** kein `.doc`, `.xls`, `.ppt`, ODP; kein MP4-Export, keine Kamera-/
  Bildschirm-/Audioaufzeichnung, keine Übergangstöne; keine OCR, Handschrift-, Audio- oder
  Videoerkennung, kein Lasso/Lineal in NeroNotizen; keine Synchronisation/Echtzeit-Zusammenarbeit;
  keine KI-Integration (nur lokale Heuristiken); keine Makros/VBA, kein Solver, kein Datenmodell/
  Power Query in NeroTabelle; Briefumschläge/Etiketten, Formularfelder, Index, Querverweise und
  Spracheingabe in NeroText nicht bzw. nur teilweise umgesetzt; Launcher-Oberfläche nur Deutsch;
  Online-Downloads mit Wiederaufnahme nicht umgesetzt.
- **Windows-Installer unsigniert** (SmartScreen-Hinweis möglich); Installation auf einem frischen
  Windows-System ohne vorhandene Testumgebung nicht separat geprüft.
- **NeroCut/NeroPrint:** Quellcode unverändert; über den Launcher getestet, ihre eigenen
  Fachfunktionen nicht erneut geprüft.
- **Performance:** keine Last-/Benchmark-Messungen; Caps der PC-Erkennung (Laufwerksscan 6000 Ordner
  mit Tiefe 5, je Zusatzordner 600 Ordner mit Tiefe 4) begrenzen den erweiterten Scan.
- **Update-Center:** Prüfsummen aus `SHA256SUMS.txt`; fehlt sie, ist ein Update ohne
  Prüfsummenprüfung möglich (in der Oberfläche angezeigt). „Alle aktualisieren“ schließt den
  Launcher selbst aus; sein Installer wird nur auf Klick geöffnet.

## 7. Reproduktion der Checks

```bash
cd NeroEcosystem/Apps/NeroLauncher && npm run typecheck && npm test && npm run build && npm run dist:win
cd NeroEcosystem/Apps/NeroText     && npm run typecheck && npm test && npm run build && npm run dist:win
cd NeroEcosystem/Apps/NeroTabelle  && npm run typecheck && npm test && npm run build && npm run dist:win
cd NeroEcosystem/Apps/NeroNotizen  && npm run typecheck && npm test && npm run build && npm run dist:win
cd NeroEcosystem/Apps/NeroSlides   && npm run typecheck && npm test && npm run build && npm run dist:win

cd NeroEcosystem && node Tools/build-apk.mjs --app nerolauncher   # ebenso nerotext, nerotabelle, neronotizen, neroslides
cd NeroEcosystem/Releases && sha256sum Windows/*.exe Android/*.apk > SHA256SUMS.txt

# Unsichtbarer Starttest (Beispiel):
NERO_SMOKE_OUT="$(cygpath -w "$PWD/Tests/smoke/NeroText.json")" "Apps/NeroText/release/win-unpacked/NeroText.exe"

# Launcher-2.0-Smoke (Einstellungen, PC-Erkennung, Update-Center):
NERO_SMOKE_OUT="$(cygpath -w "$PWD/Tests/smoke/NeroLauncher-2.0.json")" \
NERO_SMOKE_EVAL_FILE="$(cygpath -w "$PWD/Tests/smoke/launcher-2.0-eval.js")" \
"Apps/NeroLauncher/release/win-unpacked/NeroLauncher.exe"

# End-to-End-Launcher-Test inkl. Aufräumen (ca. 6–9 Minuten, startet kurz echte Fenster):
node Tests/smoke/run-launcher-suite.mjs
```
