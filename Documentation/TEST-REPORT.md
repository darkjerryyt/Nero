# Testbericht – NERO ECOSYSTEM 1.0.0 (26.12.2026)

Dieser Bericht trennt klar zwischen **automatisiert geprüft**, **gebaut**, **nicht geprüft** und
**bekannten Einschränkungen**. Alle Befehle wurden auf dem Entwicklungsrechner ausgeführt
(Windows, Node 26.13.1, npm 11.20.0, Java 25, Android SDK 35).

## 1. Automatisierte Tests (Vitest)

| Anwendung | Testdateien | Tests | Ergebnis |
| --- | --- | --- | --- |
| NeroText | 6 | 35 | bestanden |
| NeroTabelle | 1 | 38 | bestanden |
| NeroNotizen | 2 | 38 | bestanden |
| NeroSlides | 5 | 33 | bestanden |
| NeroLauncher | 1 | 5 | bestanden |
| NeroEdit | 3 | 67 | bestanden |
| **Summe** | **18** | **216** | **alle bestanden** |

Abgedeckt (Auszug): Format-Roundtrips und Fehlerfälle, Formel-Engine (alle Funktionen, Fehler,
Zyklus), CSV/XLSX-Roundtrip, Pivot, Validierung, Sortieren/Filtern, DOCX-Export/Import,
Suchen/Ersetzen, Kommentare, Änderungsverfolgung, TOC, Druckvorlage, Notizbücher/Suche/Radierer,
Folien-/Elementoperationen, PPTX-Roundtrip, `outlineFromHtml`, Diagramm-JSON, Launcher-Manifest
(Renderer ↔ Hauptprozess, 7 Programme), NeroEdit-Kern (Farben, Blend-Modi, Zeichnen, Auswahl,
Filter, Transformationen, Verlauf, Projektformat) und NeroEdit-Editor (Ebenen, Werkzeuge, Auswahl,
Bildoperationen, Speichern/Laden, Projekt-Import, Deckkraft von Pinsel/Radierer/Linie ohne Aufsummieren).

Typprüfung (`npm run typecheck`): für alle sechs neuen Anwendungen (inkl. NeroEdit) fehlerfrei.

### In den Tests gefundene und behobene Fehler (NeroEdit)

1. Schärfen-Filter: Vorzeichen der Unscharfmaskierung vertauscht → dunkelte Kanten ab statt sie zu betonen.
2. Pinsel mit Härte 100 %: weicher Rand durch Mindestbreite der weichen Kante → jetzt harte Kante.
3. Verschieben mit Auswahl: Inhalt ließ sich nur innerhalb der Auswahl bewegen, Quelle wurde nicht geleert → Auswahl wandert jetzt mit dem Inhalt mit.
4. „Auswahl umkehren“ bei komplett ausgewählter Fläche hinterließ eine leere Maske → jetzt „keine Auswahl“.
5. Vier Test-Erwartungen waren fehlerhaft (Vorzeichen beachten, Rotationsrichtung, Undo-Zustand, Maskenauswahl) und wurden korrigiert; die Implementierung blieb dabei jeweils maßgeblich.
6. Pinsel, Radierer und Linien summierten die Deckkraft über die Einzelstempel eines Strichs (50 % ergab fast volle Deckung, 20 % Radieren fast vollständiges Löschen). Jetzt wird die Deckung je Geste in einem Puffer gesammelt (Maximum) und einmalig geblendet; drei neue Tests prüfen 50 %-Pinsel, 20 %-Radierer und 50 %-Linie über die ganze Strichlänge.
7. Nach „Autosave wiederherstellen“ blieb der Sicherungseintrag bestehen, sodass der Dialog bei jedem Start erneut erschien; er wird jetzt nach dem Lesen entfernt und die Kennung für die weitere Sicherung übernommen.

## 2. Builds und Signaturprüfung

Alle Pakete liegen in `Releases/`; Prüfsummen in `Releases/SHA256SUMS.txt`.

**Windows-Installer (NSIS, x64, unsigniert):**

| Datei | Größe (ca.) |
| --- | --- |
| NeroLauncher-Setup-1.0.0.exe | 102 MB |
| NeroText-Setup-1.0.0.exe | 102 MB |
| NeroTabelle-Setup-1.0.0.exe | 102 MB |
| NeroNotizen-Setup-1.0.0.exe | 102 MB |
| NeroSlides-Setup-1.0.0.exe | 102 MB |
| NeroEdit-Setup-1.0.0.exe | 102 MB |
| NeroPrint-Setup-1.1.0.exe (Bestand, kopiert) | 108 MB |
| NeroCut-0.3.1-win-x64.exe (Bestand, portabel, kopiert) | 316 MB |

**Android-APKs (Debug-signiert):**

| Datei | Paket | Signaturprüfung |
| --- | --- | --- |
| NeroLauncher-1.0.0-android.apk | app.nero.launcher | apksigner verify: v2/v3 ok |
| NeroText-1.0.0-android.apk | app.nero.text | apksigner verify: v2/v3 ok |
| NeroTabelle-1.0.0-android.apk | app.nero.tabelle | apksigner verify: v2/v3 ok |
| NeroNotizen-1.0.0-android.apk | app.nero.notizen | apksigner verify: v2/v3 ok |
| NeroSlides-1.0.0-android.apk | app.nero.slides | apksigner verify: v2/v3 ok |
| NeroEdit-1.0.0-android.apk | app.nero.edit | apksigner verify: v2/v3 ok |
| NeroCut-0.1.1-android.apk (Bestand, kopiert) | studio.nerocut.app | nicht neu geprüft |
| NeroPrint-1.1.0-android-debug.apk (Bestand, kopiert) | app.neroprint.mobile | nicht neu geprüft |

Alle neuen APKs: minSdk 26, targetSdk 34, eigenständige `assets/app/index.html` (keine externen
Referenzen; der Builder bricht sonst ab).

## 3. Starttests der verpackten Windows-Apps (unsichtbar)

Die gemeinsame Electron-Fabrik enthält einen nur über Umgebungsvariablen aktivierten
Selbsttest (`NERO_SMOKE_OUT`). Die verpackten Programme (`release/win-unpacked/<App>.exe`) wurden
damit gestartet, ohne ein Fenster anzuzeigen; geprüft wurde, ob `#root` gerendert ist und der
Oberflächentext erscheint. Ergebnisse in `Tests/smoke/*.json`:

| App | Ergebnis | Erkannter Oberflächentext (Auszug) |
| --- | --- | --- |
| NeroText | ok | „NeroText Textverarbeitung Neu Öffnen …“ |
| NeroTabelle | ok | „NeroTabelle … A B C … 1 2 3 …“ |
| NeroNotizen | ok | „NeroNotizen Mein Notizbuch … Auswahl Stift Textmarker Radierer …“ |
| NeroSlides | ok | „NeroSlides Präsentationen … FOLIEN (1) …“ |
| NeroEdit | ok | „NeroEdit NERO ECOSYSTEM Unbenannt.neroedit Neu Öffnen Speichern PNG JPG PDF …“ |
| NeroLauncher | ok | „Nero Launcher … Übersicht Projekte Programme Spiele & Programme Backup Einstellungen …“ |

Zusätzlich wurde NeroEdit headless über das Smoke-Eval-Skript bedient (echtes Renderer-DOM,
keine Sichtprüfung): Werkzeugwechsel (Ellipsenauswahl ↔ Pinsel) aktualisiert den aktiven Knopf,
ein synthetischer Pinselstrich auf der Zeichenfläche setzt den Änderungsmarker und aktiviert
„Rückgängig“, Rückgängig stellt den Ausgangszustand wieder her, „Neue Ebene“ erhöht die
Ebenenzahl auf 2, der Filter-Dialog öffnet und schließt sich; `window.__neroErrors` blieb leer.

Einschränkung: Damit ist belegt, dass die Pakete starten, die Oberfläche initial rendern und
grundlegende Interaktionen im DOM funktionieren. Eine visuelle Prüfung (Layout, Farben, Lesbarkeit)
fand **nicht** statt.

## 4. Launcher-Integrationstest (End-to-End, verpackter Launcher)

Durchgeführt mit `Apps/NeroLauncher/release/win-unpacked/NeroLauncher.exe` über die echte IPC
(`Tests/smoke/run-launcher-suite.mjs`, Details in `Tests/smoke/README.md`).
Letzter Lauf (Commit-Stand nach den Audit-Korrekturen): **bestanden**, 313 s, 98 Prüfungen
(56 Programmprüfungen, 9–11 je Programm, + 42 Querschnittsprüfungen), keine Fehlschläge,
Exit-Code 0, `leftovers: []`. Ergebnis: `Tests/smoke/launcher-suite-result.json`.

Ausgangszustand: nur NeroPrint 1.1.0 installiert, `%APPDATA%/NeroEcosystem` mit `kv/` und `logs/`,
keine Backups, kein Test-Programm im Release-Ordner.

### 4.1 Installation, Start, Schließen, Deinstallation über den Launcher

| Programm | Installieren | Status/Ordner | Start (Prozess + Fenster) | Schließen | Deinstallation | danach weg |
| --- | --- | --- | --- | --- | --- | --- |
| NeroTabelle | ok, 13 s | ok (`%LOCALAPPDATA%\Programs\nerotabelle\NeroTabelle.exe`) | ok, Fenster erkannt | ok | ok, 7 s | ok |
| NeroNotizen | ok, 11 s | ok | ok, Fenster erkannt | ok | ok, 6 s | ok |
| NeroSlides | ok, 10 s | ok | ok, Fenster erkannt | ok | ok, 6 s | ok |
| NeroPrint | ok, 23 s | ok | ok, Fenster erkannt | ok | ok, 8 s | ok |
| NeroCut (portabel) | ok, 2 s (Kopie + Desktop-Verknüpfung) | ok (`%LOCALAPPDATA%\Programs\NeroCut\NeroCut.exe`) | ok, Fenster nach Entpacken erkannt | ok | ok, 1 s (Verknüpfung entfernt) | ok (nur portable Release bleibt) |
| NeroEdit | ok, 10 s | ok (`%LOCALAPPDATA%\Programs\neroedit\NeroEdit.exe`) | ok, Fenster erkannt | ok | ok, 6 s | ok |

Je Programm 9 Prüfungen (NeroCut 11 inkl. portabler Kopie, Verknüpfung und Entfernung).

### 4.2 Weitere Launcher-Funktionen

| Bereich | Prüfungen | Inhalt |
| --- | --- | --- |
| Pfad wählen | 9/9 ok | ungültige Programmdatei, Datei ohne `.exe`-Endung (`keine-exe.txt`) und ungültiger Ordner abgelehnt; eigener Programm-Pfad für NeroCut (portable Release) gesetzt, Quelle `custom`; Start, Fenster erkannt, Schließen; Pfad zurückgesetzt (Quelle wieder `portable-release`, nicht installiert); Release-Ordner gesetzt und aktiv |
| Backup | 9/9 ok | Backup erstellt (`Nero-Backup-2026-12-26-23-33-41-836.zip`), in der Liste sichtbar; KV-Testwert geändert und neuer KV-Wert angelegt; Pfad-Ausbruch (`../ausbruch.zip`) abgelehnt; unbekanntes Backup abgelehnt; wiederhergestellt; Testwert wieder `vor-backup`, der nach dem Backup angelegte Wert ist wieder `null` (ersetzende Wiederherstellung) |
| Dateisuche | 10/10 ok | findet 8 Testdateien (`.nerotext`, `.xlsx`, `.neronotizen`, `.pptx`, `.neroedit`, `.stl`, `.nerocut`, Unterordner-Datei) und ordnet sie den richtigen Programmen zu; keine Treffer bei unbekanntem Begriff; Datei im `Backups`-Ordner wird nicht gefunden |
| Spiele & Programme | 14/14 ok | fehlende Datei abgelehnt; Testprogramm (`mstsc.exe`-Kopie als `NeroTestSpiel.exe`) mit Argumenten `"Zwei Worte" --demo` hinzugefügt und gelistet; bearbeitet (Name, Art, Favorit, Argumente leer); Favorit steht vorn; gestartet, läuft, Start gezählt (`launchCount=1`); geschlossen (`stillRunning=false`), läuft nicht mehr; entfernt, nicht mehr gelistet; unbekannte ID abgelehnt |

### 4.3 Aufräumen und Abschlussprüfung

Nach dem Lauf automatisch geprüft und bestätigt (Abschnitt `leftovers`: leer):

- kein Testprogramm mehr installiert (nur NeroPrint 1.1.0, zuvor vorhandene Installation per Installer `/S` wiederhergestellt),
- NeroPrint-Desktop-Verknüpfung vorhanden, keine Verknüpfungen der Testprogramme (auch nicht `NeroCut.lnk`); vor dem Test vorhandene Verknüpfungen werden gesichert und danach wiederhergestellt,
- leerer Dokumentordner `Dokumente/NeroEcosystem/NeroEdit`, der erst beim Teststart entsteht, wurde entfernt,
- keine laufenden Nero-Prozesse, kein `NeroTestSpiel`,
- Test-Suchordner `Dokumente/NeroEcosystem/Integrationstest-Suche` und Backup-Ausschlussdatei gelöscht,
- Test-Backup-ZIP gelöscht, `Backups` wieder leer,
- `%APPDATA%/NeroEcosystem` aus dem Schnappschuss zurückgespielt (nur `kv/` und `logs/`, kein `extras.json`, kein Test-KV-Eintrag),
- Temp-Ordner `%TEMP%/nero-launcher-suite` gelöscht.

### 4.4 In diesem Test gefundene und behobene Fehler

1. **NeroCut ließ sich nicht über den Launcher schließen.** Ursache: Die portable NeroCut-EXE entpackt beim Start ~315 MB in `%TEMP%` (ca. 45–60 s); der Entpack-Stub heißt `NeroCut.exe` bzw. `NeroCut-0.3.1-win-x64.exe` und hat kein Fenster. `CloseMainWindow` an den Stub lief ins Leere, danach öffnete die App ihr Fenster. Lösung: „Schließen“ spricht alle zugehörigen Prozessnamen an, sendet `CloseMainWindow` nur an Prozesse mit Hauptfenster, wartet, versucht es erneut, falls das Fenster erst während des Wartens erscheint, und beendet nur dann zwangsweise, wenn gar kein Fenster existiert. Zusätzlich liefert der Status jetzt `windowOpen`; der Test wartet auf das echte Fenster, bevor er schließt (auch beim Start über eigenen Pfad).
2. **Deinstallation der portablen NeroCut-Kopie schlug fehl** (`app.getPath is not a function`): Im `operate`-Handler überdeckte die lokale Statusvariable `app` das Electron-`app`-Modul, daher blieb die Desktop-Verknüpfung liegen. Lokale Variable umbenannt; Verknüpfung wird jetzt entfernt.
3. **Test-Orchestrator blieb nach dem Testlauf hängen:** Der Launcher vererbte seine Ausgabe-Pipes an gestartete Programme; `spawnSync` wartete auf deren Schließen. Auf `stdio: 'ignore'` umgestellt.
4. **Aufräumen von Verknüpfungen** erfolgte nur, wenn der Programmordner noch existierte; jetzt werden Verknüpfungen, Registry-Reste und Testprozesse für alle nicht vorinstallierten Testprogramme immer entfernt.
5. **Vorlagenfehler im Testskript:** Der Konfigurationsplatzhalter kam auch in einem Kommentar vor und erzeugte nach dem Ersetzen ungültiges JSON/JS. Kommentar geändert, Ersetzen auf `replaceAll` umgestellt.
6. **Backup-Wiederherstellung war additiv statt ersetzend:** Nach dem Backup erstellte Einträge (KV-Werte, `extras.json`) blieben erhalten. Jetzt wird das Backup in einen Temp-Ordner entpackt, über `NERO_OK` und nicht-leeren Inhalt geprüft und der AppData-Ordner vollständig durch den Backup-Inhalt ersetzt; der Test legt dafür einen neuen KV-Wert an und prüft nach der Wiederherstellung `{value: null}`.
7. **Pfadwahl akzeptierte beliebige Dateien als Programm:** `select-exe` prüft jetzt `.exe`; der Test versucht eine `.txt`-Datei.
8. **Startfehler** gestarteter Programme (Launcher und Spiele & Programme) werden mit `child.on('error')` abgefangen, statt den Hauptprozess zu beenden.
9. **Schließen in Spiele & Programme** nutzt jetzt denselben Ablauf wie das Schließen installierter Programme (gemeinsamer Helfer `closeProcesses`: nur Fenster ansprechen, warten, bei Bedarf erneut, nur ohne Fenster zwangsweise beenden); toter Code entfernt.
10. **`--keep` ließ die Abschlussprüfung fehlschlagen:** Die behaltenen Fixtures (Testprogramm-Kopie) wurden als Rest gemeldet. Bei `--keep` zählen sie jetzt nicht als Rest; das Verhalten wurde in einem Lauf mit `--keep` geprüft (bestanden, 313 s, `leftovers: []`), danach lief die Suite ohne `--keep` für das versionierte Ergebnis.
11. **Leerer Dokumentordner als Testrest:** Der Start von NeroEdit legt `Dokumente/NeroEcosystem/NeroEdit` an. Der Orchestrator entfernt jetzt leere Dokumentordner, die erst durch den Teststart entstanden sind, und prüft in der Abschlussprüfung darauf.

Hinweise: Frühere Runde (Commit `6358ee6`) hatte bereits Reparatur/Aktualisieren von NeroText über den Launcher getestet; diese beiden Aktionen sind nicht Teil der aktuellen Suite (gleicher Mechanismus wie Installation). „Beenden erzwingen“ und „Im Ordner zeigen“ sind implementiert, aber nicht automatisiert geprüft.

## 5. Nicht geprüft / bekannte Grenzen

- **Keine visuelle GUI-Prüfung:** Layout, Bedienung, Tastenkürzel, Drag & Drop, Dialoge und
  Animationen wurden nicht von einem Menschen im Fenster geprüft. Alle Aussagen dazu beruhen auf
  Code, Typprüfung, Logiktests, Render-Smoke-Tests, DOM-Interaktion im Smoke-Modus, Builds und
  dem Launcher-Integrationstest.
- **Android nicht auf Gerät/Emulator gestartet:** APKs sind gebaut und signiert, aber nicht
  installiert oder bedient. Die Java-Bridge wurde nur durch den APK-Build (Kompilierung, dex,
  Signatur) geprüft, nicht zur Laufzeit.
- **Office-Interoperabilität:** DOCX/XLSX/PPTX wurden gegen die eigene Implementierung getestet
  (Export → Import). Eine Prüfung mit Microsoft Word/Excel/PowerPoint fand nicht statt; komplexe
  Fremddokumente können abweichen oder abgefangen werden.
- **Windows-Installer:** Unsigned (SmartScreen-Hinweis). Die Installer der sechs neuen Apps wurden
  über den Launcher still installiert und deinstalliert; eine Installation auf einem frischen
  Windows-System mit Desktop-/Startmenü-Verknüpfungen wurde nicht separat geprüft.
- **Bestandsprojekte NeroCut/NeroPrint:** Quellcode unverändert. Über den Launcher wurden
  Installation (NeroPrint) bzw. portable Installation (NeroCut), Start, Schließen und Deinstallation
  automatisiert getestet; die Programme selbst (Videoschnitt, Foto zu 3D) wurden nicht inhaltlich
  getestet.
- **NeroCut portabel:** Start dauert wegen des Entpackens ca. 45–60 s; in dieser Zeit hat der
  Prozess kein Fenster. Wird in dieser Phase „Schließen“ gewählt, beendet der Launcher den
  Entpack-Stub zwangsweise (das Programm war noch nicht sichtbar).
- **NeroEdit:** keine Frei-Transformation ganzer Ebenen, kein Magnetisch-Lasso/Klonstempel/Textur,
  Text nicht nachträglich editierbar, Filter ohne Live-Vorschau; Import/Export über Canvas
  (PNG/JPG/WebP/BMP/GIF) und PDF-Export nicht automatisiert getestet. Undo speichert bis zu
  20 vollständige Ebenen-Schnappschüsse; bei Dokumenten mit Maximalgröße (8192 × 8192) kann das
  viel Arbeitsspeicher belegen, und die Ebenen-Vorschau ist nicht für große Dokumente optimiert.
- **Performance großer Dateien:** nur im Rahmen der Logiktests, keine Last-/Benchmark-Messungen.
- **Netzwerk-Synchronisation in NeroNotizen:** nicht implementiert.

## 6. Reproduktion der Checks

```bash
cd NeroEcosystem/Apps/NeroEdit && npm install && npm run typecheck && npm test && npm run build && npm run build:mobile
# ebenso für NeroText, NeroTabelle, NeroNotizen, NeroSlides, NeroLauncher

cd NeroEcosystem/Apps/NeroEdit && npm run dist:win            # Windows-Installer
cd NeroEcosystem && node Tools/build-apk.mjs --app neroedit     # Android-APK (baut das Mobile-Bundle mit)

# Unsichtbarer Starttest (Beispiel):
NERO_SMOKE_OUT=C:/temp/smoke.json "NeroEcosystem/Apps/NeroEdit/release/win-unpacked/NeroEdit.exe"

# Launcher-Integrationstest inkl. Aufräumen (ca. 6–8 Minuten, startet kurz echte Fenster):
cd NeroEcosystem && node Tests/smoke/run-launcher-suite.mjs
```
