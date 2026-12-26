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
| **Summe** | **15** | **149** | **alle bestanden** |

Abgedeckt (Auszug): Format-Roundtrips und Fehlerfälle, Formel-Engine (alle Funktionen, Fehler,
Zyklus), CSV/XLSX-Roundtrip, Pivot, Validierung, Sortieren/Filtern, DOCX-Export/Import,
Suchen/Ersetzen, Kommentare, Änderungsverfolgung, TOC, Druckvorlage, Notizbücher/Suche/Radierer,
Folien-/Elementoperationen, PPTX-Roundtrip, `outlineFromHtml`, Diagramm-JSON, Launcher-Manifest
(Renderer ↔ Hauptprozess).

Typprüfung (`npm run typecheck`): für alle fünf neuen Anwendungen fehlerfrei.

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
| NeroLauncher | ok | „Nero Launcher … 6 Anwendungen · Windows & Android …“ |

Einschränkung: Damit ist belegt, dass die Pakete starten und die Oberfläche initial rendern.
Interaktionen (Klicks, Tippen, Dialoge, Dateiöffnen) wurden **nicht** in der GUI getestet.

## 4. End-to-End-Test der Launcher-Programmverwaltung

Durchgeführt mit der verpackten `Apps/NeroLauncher/release/win-unpacked/NeroLauncher.exe` über
die echte IPC-Schnittstelle (Skripte in `Tests/smoke/steps`, Ergebnisse `out3-*.json`), Testobjekt
NeroText (Version 1.0.0):

| Schritt | Ergebnis | Dauer |
| --- | --- | --- |
| Ausgangszustand | nicht installiert | – |
| Installieren | ok, `%LOCALAPPDATA%\Programs\nerotext\NeroText.exe`, Version 1.0.0, ~340 MB | 24 s |
| Status danach | installiert = true, Start möglich | – |
| Starten | ok, Prozess läuft (`running=true`) | ~4 s |
| Schließen | ok, Prozess beendet (`running=false`) | ~5 s |
| Reparieren | ok (alte Version entfernt, frisch installiert) | 36 s |
| Aktualisieren | ok | 30 s |
| Deinstallieren | ok, danach nicht installiert, Registry/Ordner bereinigt | 9 s |

Dabei gefundene und behobene Fehler:
1. `MainActivity.java`: `PrintManager.print` brauchte drei Argumente → behoben; APK-Build aller Apps über gemeinsamen Builder erneut erfolgreich.
2. Inline-HTML-Prüfung wertete `src="…"`-Strings in eingebettetem JavaScript als externe Referenz → Prüfung blendet Skript-/Style-Inhalte aus.
3. `fflate`-Auflösung in den Vite-Konfigurationen ergänzt (Vorlage und Launcher).
4. NSIS-Installer startete die App nach stiller Installation automatisch (`runAfterFinish`) → deaktiviert.
5. Prozesserkennung über `tasklist` lieferte in der verpackten App keine Treffer → PowerShell-Abfrage.
6. Versionsvergleich `1.0.0.0` vs. `1.0.0` → normalisiert.
7. Test-Umgebungsvariablen wurden an gestartete Apps vererbt → werden vor dem Start entfernt.
8. NSIS-„In-Place“-Update schlug beim Start aus Electron fehl (Rename der Installation) → Reparatur/Aktualisierung entfernt die alte Version sauber und installiert frisch, mit Erfolgskontrolle.

Nicht getestet in diesem Durchlauf: Installation der übrigen sechs Programme über den Launcher,
„Beenden erzwingen“, „Pfad wählen“, „Im Ordner zeigen“, portable NeroCut-Installation, Backup/
Wiederherstellung über die Oberfläche. Die Schaltflächen sind implementiert, aber nicht automatisiert ausgeführt.

## 5. Nicht geprüft / bekannte Grenzen

- **Keine visuelle GUI-Prüfung:** Layout, Bedienung, Tastenkürzel, Drag & Drop, Dialoge und
  Animationen wurden nicht von einem Menschen im Fenster geprüft. Alle Aussagen dazu beruhen auf
  Code, Typprüfung, Logiktests, Render-Smoke-Test und Builds.
- **Android nicht auf Gerät/Emulator gestartet:** APKs sind gebaut und signiert, aber nicht
  installiert oder bedient. Die Java-Bridge wurde nur durch den APK-Build (Kompilierung, dex,
  Signatur) geprüft, nicht zur Laufzeit.
- **Office-Interoperabilität:** DOCX/XLSX/PPTX wurden gegen die eigene Implementierung getestet
  (Export → Import). Eine Prüfung mit Microsoft Word/Excel/PowerPoint fand nicht statt; komplexe
  Fremddokumente können abweichen oder abgefangen werden.
- **Windows-Installer:** Unsigned (SmartScreen-Hinweis). Getestet wurde der still installierte
  NeroText-Installer über den Launcher sowie Build und Smoke-Start aller Pakete; eine Installation
  auf einem frischen Windows-System mit Desktop-/Startmenü-Verknüpfungen wurde nicht separat geprüft.
- **Bestandsprojekte NeroCut/NeroPrint:** nicht neu getestet oder verändert; nur Pakete kopiert,
  im Launcher eingetragen und bestehende Installation erkannt.
- **Performance großer Dateien:** nur im Rahmen der Logiktests (z. B. XLSX/DOCX-Roundtrips), keine
  Last-/Benchmark-Messungen.
- **Netzwerk-Synchronisation in NeroNotizen:** nicht implementiert.

## 6. Reproduktion der Checks

```bash
cd NeroEcosystem/Apps/NeroText && npm install && npm run typecheck && npm test && npm run build && npm run build:mobile
# ebenso für NeroTabelle, NeroNotizen, NeroSlides, NeroLauncher

cd NeroEcosystem/Apps/NeroText && npm run dist:win          # Windows-Installer
cd NeroEcosystem && node Tools/build-apk.mjs --app nerotext   # Android-APK (nach build:mobile)

# Unsichtbarer Starttest (Beispiel):
NERO_SMOKE_OUT=C:/temp/smoke.json "NeroEcosystem/Apps/NeroText/release/win-unpacked/NeroText.exe"
```
