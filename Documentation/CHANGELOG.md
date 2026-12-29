# Änderungsprotokoll – NERO ECOSYSTEM

Format angelehnt an „Keep a Changelog“. Die neuen Anwendungen folgen SemVer.

## [NeroLight 1.0.0 / Nero Launcher 2.7.0] – 2026-12-29

### Hinzugefügt
- **NeroLight 1.0.0 – Lichtsteuerung:** Neue eigenständige Windows-App (`app.nero.light`) auf Basis der gemeinsamen Plattform; löst die frühere Govee-Lichtsteuerung ab. Quellen: Govee LAN (UDP-Suche, Steuerung, manuelle IPs; **kein Govee Desktop nötig**), Govee Cloud OpenAPI (Fähigkeitserkennung, Ratenlimits), WLED (JSON-API), Philips Hue (Bridge-Kopplung per Taste, SSDP-Suche, Lichtgruppen als Raum) und Home Assistant (alle `light.*`-Entitäten, damit auch LIFX, Nanoleaf, Tuya, Shelly, Matter, Zigbee u. a.).
- **Bedienung:** Mehrfachauswahl mit gemeinsamer Steuerung (Ein/Aus, Helligkeit, Farbe, Weißton), 12 Szenen, Suche und Quellenfilter, gespeicherte Auswahl, Quellenstatus, ehrliche Anzeige nicht erreichbarer Geräte, „Design & Hintergrund“-Dialog.
- **Bildschirm-Farbsync:** Durchschnitts- oder Dominanzfarbe eines Bildschirms (160×90-Vorschau, BGRA-Analyse) wird live an ausgewählte farbfähige Geräte gesendet; Modus, Bildschirm und Intervall (250–2000 ms) wählbar, Senden nur bei Farbänderung, automatischer Stopp ohne Ziele.
- **Nero Launcher 2.7.0:** NeroLight im Manifest und Update-Center (17 Einträge), Icon (`light`, Warmgelb), Release-Notizen, News-Eintrag, Update-Portal-Metadaten; GAMING bleibt bei acht Programmkarten. Version 2.7.0 in `Tools/apps.json`, Launcher-Paket und Manifest-Skript.
- **Werkzeuge:** `Tools/apps.json` um Liste `home` erweitert; `sync-shared.mjs` und `make-icons.mjs` berücksichtigen `home`, neues Icon-Motiv `light`; `publish-github-release.mjs` mit 17 Paketen und Vorgänger Launcher 2.6.0; `Tests/smoke/nerolight-1.0-eval.js`.
- **Dokumentation:** `Documentation/NEROLIGHT.md`.

### Geprüft
- NeroLight: Typprüfung und Vite-Build grün; Vitest **40/40** (Farblogik, Geräte-Helfer, Konfiguration, BGRA-Farbanalyse, Bildschirmquellen-Attrappen, Govee-LAN-Befehlspakete, Govee-Cloud-Parser inkl. Ratenlimit sowie kompletter Scan-/Steuerungsablauf gegen lokalen Testserver, Bildschirm-Sync-Zielauswahl, WLED/Hue/Home-Assistant-Parser, IPC-Integration gegen lokale Testserver für WLED, Hue inkl. Kopplung und Home Assistant inkl. Tokenprüfung, HTTP-Redirect-Härtung); verpackter Smoke **56/56** (Oberfläche, vier Bereiche, Quellenformulare, IPC lesend mit leerem Scan, Bildschirmquellen inkl. echter Farbprobe `#838C87` und Ablehnung unbekannter Display-IDs).
- **Sicherheit/Funktion (nach Prüfung gehärtet):** HTTP-Weiterleitungen an einen anderen Ursprung entfernen Zugangsdaten-Header (`Authorization`, `Govee-API-Key`, `Cookie` u. a.), andere Schemata als http/https werden abgelehnt. Bildschirm-Sync merkt sich pro Gerät die zuletzt erfolgreich gesendete Farbe: neue Geräte und zuvor fehlgeschlagene Ziele erhalten die aktuelle Farbe auch bei ruhigem Bildschirm; abgewählte Geräte werden vergessen. Govee-LAN meldet „0 Geräte“ nicht mehr als Erfolg; Farbe sendet nur noch nach tatsächlicher Änderung; toter Code entfernt.
- Launcher 2.7.0: Typprüfung grün, Vitest **59/59**, verpackter Smoke **89/89** (17 Update-Center-Einträge, NeroLight-Eintrag mit Installer und Prüfsumme, PC-Erkennung mit NeroLight, Selbstupdate 2.7.0 aktuell).
- Update-Portal-Tests **10/10** (Worker- und App-Liste um NeroLight ergänzt).
- Manifest `Releases/github/updates.json` mit `--build` erzeugt: 17 Apps, 13 mit Vorgängerversion (Launcher-Vorgänger 2.6.0), SHA-256 gegen `Releases/SHA256SUMS.txt` geprüft.

### Installer (unsigniert, nicht installiert)
- `NeroLight-Setup-1.0.0.exe`: 101.997.192 Bytes, SHA-256 `fccb9d47cf0ff18ab75ad6cf0f8bda9589f1ed71aac3fb0c093a31899103d2e7`.
- `NeroLauncher-Setup-2.7.0.exe`: 102.134.653 Bytes, SHA-256 `7f2b9bb1d08e5eda74497b6d3183735584b72550417bebb361d33d6c6f4a337e`.
- Beide in `Releases/Windows/`, Prüfsummen in `Releases/SHA256SUMS.txt` (61 Einträge: 48 Windows-Installer, 13 Android-APKs).

### Nicht geprüft / offen
- Keine realen Lichtgeräte oder Dienste angesprochen (Govee LAN/Cloud, WLED, Hue, Home Assistant); Govee Cloud über Parser-, Ratenlimit- und lokalen HTTP-Testserver-Tests, kein echter API-Aufruf mit Schlüssel. UDP-Suche (Govee LAN, Hue SSDP) nicht mit echten Geräten geprüft. Bildschirm-Farbsync: echte Farbprobe in der verpackten App geprüft, aber keine Farbübertragung auf echte Hardware; Oberfläche nicht visuell durchgeklickt; Installer nicht installiert/deinstalliert. Details: `Documentation/NEROLIGHT.md`.
- **Veröffentlicht (29.12.2026):** Commit `a822a8d` nach `main` gepusht. GitHub-Release `updates` aktualisiert: 31 Assets (17 aktuelle Pakete, 13 Vorgängerversionen, `updates.json`; 3,05 GiB). Neu hochgeladen: `NeroLight-Setup-1.0.0.exe` und `NeroLauncher-Setup-2.7.0.exe`; `updates.json` ersetzt. Das nicht mehr referenzierte Alt-Asset `NeroLauncher-Setup-2.5.0.exe` wurde entfernt (Vorgängerversion des Launchers ist jetzt 2.6.0); die erste Abschlussprüfung des Veröffentlichungsskripts hatte es als unerwartetes Asset gemeldet, der zweite Lauf bestand mit 31 geprüften Assets. Live anonym geprüft: Manifest bytegleich mit `Releases/github/updates.json` (auch über die alte Freebuff-Adresse), Launcher-Parser liest 17 Apps mit 13 Vorgängerversionen, alle 30 Paket-URLs liefern HTTP 206 mit passender Gesamtgröße, `NeroLight-Setup-1.0.0.exe` und `NeroLauncher-Setup-2.7.0.exe` vollständig geladen, SHA-256 stimmt.

## [NeroRetro 1.0.0 / Nero Launcher 2.6.0] – 2026-12-28

### Hinzugefügt
- **NeroRetro 1.0.0 – Retro-Gaming-Emulatorplattform:** Import per Datei, Ordner, ZIP, ISO/IMG/CUE, APK und Drag-and-drop als verwaltete Arbeitskopie (Originale bleiben unverändert); Analyse von Plattform, Architektur, Startdatei und Hinweisen (DirectX, Kopierschutz, CD, APK-ABIs) mit Bestätigungspflicht bei unklaren Dateien.
- **Bibliothek und Profile:** Kachel-/Listenansicht, Suche, Filter, Favoriten, Cover, Notizen, Tags; Systemprofile je Spiel mit Vorschlägen, Duplizieren, Zurücksetzen, mehreren Profilen, alternativer Technik und automatischen Profilsicherungen.
- **Emulatoren:** DOSBox Staging, DOSBox-X, 86Box, QEMU und Android-Emulator (Android SDK) mit Erkennung, Versionsabfrage, eigenem Pfad, Installation per winget-Katalogpaket, AVD-Liste und -Anlage; Windows-Kompatibilität (Host) als eigene Startart. Keine Emulator-Binaries, Windows-Medien oder Android-Systemabbilder mitgeliefert.
- **Sitzungen:** echte Startprüfung (Prozess und Fenster), Fokus, randloses Vollbild, Fenstergröße, Screenshot, Zurück, weiches Beenden und harter Stopp über PowerShell/C#-Fensterhelfer; QEMU mit `-nic none` und QMP nur auf `127.0.0.1`; Android-VMs ohne Netzwerk.
- **Spielstände, Snapshots, Kompatibilität:** Dateisicherungen mit Sicherung vor Wiederherstellung, QEMU-qcow2-Snapshots, Android-AVD-Snapshots über ADB, Screenshots, lokale Kompatibilitätsdatenbank mit Ergebnis, Empfehlung und Export.
- **Ehrliche Markierung:** nicht unterstützte Plattformen und nicht verfügbare Funktionen (FPS, Filter, VSync, Emulator-Lautstärke außer Android über ADB) werden als nicht verfügbar angezeigt; kein vorgetäuschter Erfolg.
- **Nero Launcher 2.6.0:** NeroRetro in der GAMING-Suite (8 Programmkarten, Schnellzugriff „Alte Spiele starten“, Icon, Hinweis in der Seitenleiste, Release-Notizen, Update-Center mit 16 Einträgen); Gaming-Zähler dynamisch. NeroRetro wird ohne Android-APK geführt.
- **Update-Portal:** Worker- und App-Liste um NeroRetro ergänzt; `keepPrevious:false` erlaubt das Ersetzen einer Version ohne Vorgängerversion (für das begrenzte Freebuff-Speicherkontingent); das Freebuff-Portal wurde später durch die Weiterleitung auf GitHub ersetzt (siehe Geändert).
- **Dokumentation:** `Documentation/NERO-RETRO.md`, `Documentation/NERO-RETRO-TEST-REPORT.md`.

### Geändert
- **Update-Quelle auf GitHub Releases umgestellt (29.12.2026):** Repository `https://github.com/darkjerryyt/Nero` (öffentlich), Release-Tag `updates`, Manifest `https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json`. Veröffentlicht sind 16 aktuelle Pakete (Launcher 2.6.0, NeroRetro 1.0.0, zwölf aktualisierte Programme, NeroCut 0.3.1, NeroPrint 1.1.0) und 13 Vorgängerversionen für den Cloud-Rollback (Launcher 2.5.0, Office 2.0.3/2.0.0, Edit 1.0.0, Control/Monitor 1.1.0, Ping/Input/GameHub/Storage/Replay 1.0.0) – 29 Assets, 3.178.068.207 Bytes (2,96 GiB). Die SHA-256-Prüfung im Launcher bleibt Pflicht. Die frühere Freebuff-Adresse wird seit 29.12.2026 auf GitHub Releases umgeleitet (siehe unten).
- **Launcher 2.6.0 neu gebaut:** neue Standardadresse `DEFAULT_UPDATE_URL = https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json`; eine gespeicherte frühere Freebuff-Standardadresse (`https://nero-update-portal-64gh6w.freebuff.site/updates.json`) wird in `launcher.json` automatisch durch die GitHub-Adresse ersetzt, eigene Quellen bleiben unverändert. Release-Notiz zur Umstellung ergänzt; in den Notizen zu 2.5.0 wurde der Pfad `%APPDATA%\\NeroEcosystem` korrigiert (bisher fehlte der Backslash). Launcher 2.2.0–2.5.0 nutzten die frühere Freebuff-Adresse; sie wird seit 29.12.2026 auf GitHub umgeleitet und funktioniert weiter.
- **Veröffentlichungsskript:** `Tools/publish-github-release.mjs` (`--build` erzeugt `Releases/github/updates.json` aus `apps.cjs`, `release-notes.cjs` und `SHA256SUMS.txt`; `--publish` prüft Größe/SHA-256, stellt das Repository öffentlich, legt den Release-Tag an und lädt fehlende/geänderte Assets hoch).
- **Weiterleitung der alten Freebuff-Adresse live (29.12.2026):** Die alte Freebuff-Site `1c6e45d4-2bfb-47c3-968a-f6ac7d310a31` mit R2-Speicher (2.056.010.866 Bytes, 15 Pakete) wurde gelöscht; das Konto ist wieder aktiv (R2 0 Bytes, die übrigen Freebuff-Seiten sind wieder erreichbar). Die neue Site `0b2995c7-c75b-430a-bc9f-e1403c2152a5` (keine Speicherbindung, kein Secret) läuft unter der alten Production-Adresse `https://nero-update-portal-64gh6w.freebuff.site` mit `UpdatePortal/redirect/worker.js` und leitet `/updates.json`, `/files/<datei>`, `/` und `/admin` per 302 auf GitHub Releases um (nur GET/HEAD; sonst 405/404). Preview und Production sind veröffentlicht; Tests 10/10 (2 Redirect + 8 Worker). Live geprüft: Manifest über die alte Adresse gelesen (16 Apps), `NeroLauncher-Setup-2.6.0.exe` über die alte Adresse geladen (102.133.924 Bytes, SHA-256 stimmt), `/admin` → Release-Seite, ungültige Pfade 404.

### Geprüft
- NeroRetro: Typprüfung und Build grün; Vitest **52/52** (42 Kernlogik, 10 IPC/Integration); echte Laufzeitprüfung mit WinForms-Testfenster bestanden (Start, Fenstererkennung, randloses Vollbild, Größe 640×480 → 656×519, Screenshot 6160 Bytes, Zurück, weiches Beenden 998 ms, Spielzeit 7427 ms, `START_VERIFIED`); verpackter Smoke **49/49**.
- Launcher 2.6.0: Typprüfung grün, Vitest **58/58**, verpackter Smoke **84/84** (8 Programmkarten, 16 Update-Center-Einträge, PC-Erkennung mit NeroRetro; Build vor der Umstellung der Update-Quelle); Update-Portal-Tests **8/8** (inkl. `keepPrevious:false`). Nach der Umstellung auf GitHub Releases: Typprüfung grün, Vitest **58/58**, Manifest mit `parseUpdateManifest` gelesen (16 Apps, 13 Vorgängerversionen); Live-Prüfung: alle 29 Paket-URLs erreichbar, alle 29 Pakete (2,96 GiB) vollständig geladen, SHA-256 stimmt, API-Digests aller 30 Assets stimmen, Manifest-Download identisch mit `Releases/github/updates.json`.

### Installer (unsigniert)
- `NeroRetro-Setup-1.0.0.exe`: 102.045.991 Bytes, SHA-256 `4da27d8c9fadbf8c0b3d7090de721df7b2c80a4fb1470a13ea00556b15fd4311`.
- `NeroLauncher-Setup-2.6.0.exe`: 102.133.924 Bytes, SHA-256 `746206e1374ee93e3a801975655eaafcb5a04fb4b1bcb5ccd46193ff083cf660` (neu gebaut mit GitHub-Update-Adresse; der frühere Build mit Freebuff-Adresse hatte 102.133.704 Bytes).
- Beide in `Releases/Windows/`, Prüfsummen in `Releases/SHA256SUMS.txt` (59 Einträge: 46 Windows-Installer, 13 Android-APKs).

### Nicht geprüft / offen
- Kein realer Start mit DOSBox Staging, DOSBox-X, 86Box oder QEMU (nicht installiert), kein echter Android-Spielstart (AVD des Nutzers nur lesend erkannt), keine echten alten Spiele, keine winget-Installation, keine Sichtprüfung aller Oberflächenbereiche, kein realer Controller; NeroRetro-Installer nicht installiert/deinstalliert. Details: `Documentation/NERO-RETRO-TEST-REPORT.md`.
- **Veröffentlichung (29.12.2026):** Auf GitHub Releases veröffentlicht (Release `updates`, Manifest `https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json`) – 16 aktuelle Pakete und 13 Vorgängerversionen. Die alte Freebuff-Site mit R2-Speicher wurde gelöscht; die neue Freebuff-Site leitet die alte Adresse auf GitHub um (Live-Prüfung: Manifest und Launcher 2.6.0 über die alte Adresse geladen, SHA-256 stimmt; R2 0 Bytes, Konto aktiv). Der Launcher-Smoke 84/84 wurde mit dem Build vor der Umstellung der Update-Quelle ausgeführt (danach nur Typprüfung, Vitest 58/58, Manifest-Prüfung). Details: `UpdatePortal/README.md`.

### Nach Auditor-Prüfung behoben
- Startdatei-Validierung (keine leeren/Ordner-Pfade, reine ISO/CUE ohne Startdatei nicht startbar), `.bat`/`.cmd` nativ mit klarer Meldung abgelehnt, ISO/CUE samt Tracks in den verwalteten Spielordner kopiert, Konsolen-/Heimcomputer-ROMs als nicht unterstützte Plattform markiert und im Import abgelehnt, Sicherung vor Wiederherstellung verpflichtend, `profile-reset` während laufender Sitzung gesperrt, doppelte Fehlereinträge beseitigt, Dokumentation zu Android-Netzwerk und QEMU-Snapshots präzisiert. Details: `Documentation/NERO-RETRO-TEST-REPORT.md`.

## [Design & Hintergrund für alle Programme – Launcher 2.5.0] – 2026-12-28

### Hinzugefügt
- **Design & Hintergrund in allen Programmen:** gemeinsamer Dialog (Akzent-, Hintergrund- und Flächenfarbe, Vorlagen, Hintergrundbild bis 10 MB, Abdunklung, Zurücksetzen) in NeroText, NeroTabelle, NeroNotizen, NeroSlides und NeroEdit (Titelleiste/Werkzeugleiste) sowie über die gemeinsame Gaming-Oberfläche in allen sieben Gaming-Programmen (NeroControl, NeroMonitor, NeroPing, NeroInput, NeroGameHub, NeroStorage, NeroReplay; Knopf „Design & Hintergrund“ in der Seitenleiste).
- **Speicherung über Updates und Schließen hinaus:** Farben, Abdunklung und Hintergrundbild liegen zentral in `%APPDATA%\NeroEcosystem\platform.json` und `background.<ext>`; die Installer löschen diesen Ordner nicht. Der Launcher übernimmt bestehende Werte aus `launcher.json` beim ersten Start einmalig (`appearanceMigratedFromLauncher: true`).
- **Hintergrundbild als Blob-URL:** 2-MB-Data-URLs überschritten das Chromium-Limit für Inline-CSS; das Bild wird in eine Blob-URL umgewandelt und als `--nero-bg-image` gesetzt (`html[data-nero-bg='1']`, Body-Hintergrund), auch in Gaming-Programmen mit halbtransparenten Flächen. Der Gaming-Akzent ist nicht mehr fest auf Grün vorgegeben.
- **Versionen:** Nero Launcher 2.5.0, NeroText/NeroTabelle/NeroNotizen/NeroSlides 2.1.0, NeroEdit 1.1.0, NeroControl/NeroMonitor 1.2.0, NeroPing/NeroInput/NeroGameHub/NeroStorage/NeroReplay 1.1.0. NeroCut 0.3.1 und NeroPrint 1.1.0 haben keine Quellen im Repository und bleiben unverändert (ohne Design-Dialog).
- **Prüfungen:** Typprüfung in allen Apps grün; Vitest: Launcher 58/58, NeroText 65/65, NeroTabelle 78/78, NeroNotizen 72/72, NeroSlides 86/86, NeroEdit 67/67, NeroControl 32/32, NeroMonitor 11/11, NeroPing 22/22, NeroInput 18/18, NeroGameHub 14/14, NeroStorage 13/13, NeroReplay 16/16. Verpackter Launcher-Smoke (2.5.0, `win-unpacked`): 82/82. In verpackten `win-unpacked`-Apps (NeroPing, NeroText) per DOM/CDP geprüft: `html[data-nero-bg="1"]`, Body-Hintergrund als Blob-URL, Dialog „Design & Hintergrund“ öffnet, Vorlage „Amber“ setzt den Akzent auf `#FFB020` und schreibt ihn nach `platform.json`, Bild-IPC liefert die Data-URL; Testwerte danach zurückgesetzt, Einstellungen des Nutzers wiederhergestellt.
- **Installer (unsigniert):** 13 neue Installer in `Releases/Windows/`, Prüfsummen in `Releases/SHA256SUMS.txt` (57 Einträge). Launcher 2.5.0: 102.132.717 Bytes, SHA-256 `708dc63840d8d3e6a009702f81bca23a4cd563abbccd3b186008dfba2b2bd1c6`.
- **Nicht geprüft:** keine visuelle Sichtprüfung/Screenshots der Dialoge in den 12 Apps, keine Installation der neuen Installer, kein Einzeltest in allen 12 Apps (Dialog und Bild nur in NeroPing und NeroText in der verpackten App; die übrigen Apps per Typprüfung, Vitest und Build). Veröffentlichung im Portal damals noch offen; inzwischen über GitHub Releases und die Weiterleitung gelöst (siehe oben).

## [Nero Launcher 2.4.0 / NeroMonitor 1.1.0] – 2026-12-28

### Hinzugefügt
- **Launcher 2.4.0 – eigene Farben:** Akzent-, Hintergrund- und Flächenfarbe frei wählbar (Farbwähler + Vorlagen Nero-Grün, Blau, Violett, Rot, Amber, Zurücksetzen). Akzentfarben steuern jetzt die gesamte Launcher-Oberfläche (Grün-RGBA in `styles.css` durch `color-mix` mit `--accent` ersetzt).
- **Launcher 2.4.0 – eigenes Hintergrundbild:** PNG/JPG/WebP/BMP/GIF bis 10 MB, wird in den Launcher-Datenordner kopiert, mit Abdunklungsregler (0–90 %); Seitenleiste/Panels werden bei aktivem Bild halbtransparent. Einstellungen im Bereich Design.
- **Launcher 2.4.0 – Cloud-Downloads fehlender Programme:** fehlende Programme haben unter „Programme“ und „Gaming“ einen Download-Knopf über die Cloud-Quelle (aus 2.3.0-Arbeit übernommen); funktioniert auch ohne lokalen Release-Ordner.
- **NeroMonitor 1.1.0 – kombiniertes Overlay (Steam-/Discord-/Xbox-Stil):** Modus „Kombiniert“ mit Performance-Werten, Uhrzeit/Datum, frei editierbaren Notizen und App-Status für Steam/Discord/Xbox (Prozess läuft/aus).
- **Grenzen offen dokumentiert:** kein Eingriff in Spiele, keine Steuerung von Steam/Discord/Xbox, kein Discord-Sprachchat, keine Game-Bar-Integration; FPS/Frametime beziehen sich nur auf das Overlay- bzw. NeroMonitor-Fenster (rAF).
### Geändert
- **Launcher 2.4.0 – flüssiger bei Aktualisierungen und beim Scrollen:** Statusabfragen blockieren den Hauptprozess nicht mehr (Prozessliste über `tasklist`, Spiele-/Programmstatus asynchron, Caches für Registry 30 s, Prozesse 1,5 s, Programmversionen pro Datei, Ordnergrößen 60 s und Cloud-Angebot 1,5 s); Fortschrittsmeldungen höchstens ~8-mal pro Sekunde; die Oberfläche setzt den Zustand nur bei Änderungen, pausiert die 5,6-s-Abfrage bei verstecktem Fenster; `backdrop-filter`-Unschärfe über dem Hintergrundbild und weiches Scrollen entfernt. Messung an der verpackten App: Statusabfrage vorher 2,4–5,1 s (synchron blockierend), nachher 0,36–1,4 s asynchron ohne Blockade; 4613 Bilder in 15,5 s, davon 0 über 33 ms (Maximum 16,7 ms).
- Tests: Launcher 58/58, Typprüfung grün, verpackter Smoke 85/85; Zusatzprüfung Erscheinungsbild/Cloud-Angebot 6/6 fachlich grün (CloudOffer vorhanden, Farb-IPC speichert/validiert); NeroMonitor 11/11, Typprüfung grün. Installer: `NeroLauncher-Setup-2.4.0.exe` (102.130.303 Bytes, SHA-256 `9f27f904dd9502b1081ec6e5be5c5191706ea0d46b8724f4e36ee1c7fdf887d2`), `NeroMonitor-Setup-1.1.0.exe` (101.982.169 Bytes, SHA-256 `07542224486aad5148fb174892367e00bbe48dd1275d8bb4812aea2b515df60a`).
- **Geprüft:** Farben, Hintergrundbild und kombiniertes Overlay wurden in der verpackten `win-unpacked`-App gesichtet (Details im Testbericht 1a1). Scrollen und Update-Ablauf wurden nicht von Hand am Bildschirm verfolgt, sondern über die Bildratenmessung (CDP) in der verpackten App. Kein Test mit einem gestarteten Spiel. Veröffentlichung im Portal damals noch offen (inzwischen über GitHub Releases veröffentlicht, siehe oben).

## [Nero Launcher 2.2.0 / Update-Portal] – 2026-12-28

### Geändert
- **Update-Quelle voreingestellt:** `DEFAULT_UPDATE_URL = https://nero-update-portal-64gh6w.freebuff.site/updates.json`; leeres Feld setzt darauf zurück. Tägliche Updateprüfung ist Standard (automatische Installation bleibt aus).
- **Cloud-Downloads für alle Programme:** Portal-Worker erlaubt jetzt auch die sieben Gaming-Programme (`APPS`-Liste), Portal-Seite und App-Metadaten ergänzt. In Produktion veröffentlicht: NeroLauncher 2.2.0 (Vorgänger 2.1.0) und alle 14 Programme (NeroControl 1.1.0, sechs Gaming-Programme 1.0.0, NeroText/NeroTabelle 2.0.3, NeroNotizen 2.0.0, NeroSlides 2.0.3, NeroEdit 1.0.0, NeroCut 0.3.1, NeroPrint 1.1.0) – insgesamt 15 Pakete mit SHA-256.
- Launcher-Manifest: NeroControl 1.1.0 mit neuem Installer und Beschreibung; Versionshistorie für Launcher 2.2.0 und NeroControl 1.1.0.
- **Windows-Warnungen:** Hinweise zu unsignierten Installern (SmartScreen/Defender) im Update-Center und auf der Portal-Seite; keine Signatur vorgetäuscht (Code-Signing-Zertifikat weiterhin nötig).
- Tests: Launcher 58/58, Typprüfung grün, Launcher-Smoke 82/82; Portal-Worker-Tests 7/7; Upload/Download über die Vorschau mit passender SHA-256 geprüft, danach Produktion veröffentlicht.

## [NeroControl 1.1.0] – 2026-12-28

### Hinzugefügt
- **Systemweite Stick-Drift-Korrektur über virtuellen Xbox-360-Controller** (ViGEmBus, bereits installierter signierter Treiber; kein Treiber-Bundling, keine Adminrechte): eigener C#-Helfer `NeroViGEmBridge.exe` spricht die dokumentierten ViGEmClient-IOCTLs, Main-Prozess steuert Start/Update/Stop, Quellenfilter über XInput-Slot, Heartbeat, Watchdog und neutraler Bericht bei Stillstand.
- **Sicherheit:** Not-Aus per Button und global `Strg+Alt+F12`, sicherer Rückfall bei Fehler/Absturz (Gerät wird entfernt, Originaleingabe direkt aktiv), Treiberstatus, HidHide-Hinweis, Deinstallation über Windows-Ablauf/App-Liste, keine Anti-Cheat-Umgehung.
- **Erweiterte Kalibrierung:** automatische Ruhe-Kalibrierung über 2–6 Zeitabschnitte (konstante Drift, zufälliges Rauschen, X/Y-Ungleichmäßigkeit, Mischbefund), Empfehlung je Achse, dynamische Deadzone, Vorher/Nachher-Vergleich, Bewegungsbereichstest (Hub/Symmetrie/Balance), Kalibrierung als Profil speichern.
- **Oberfläche:** Bereiche Übersicht, Drift-Diagnose, Kalibrierung, Virtueller Controller, Profile, Gerätetest, Einstellungen; zwei große Live-Diagramme (Original links, korrigiert rechts) mit Mittelpunkt, Position, Deadzone, Radius, Drift-Richtung, Verlauf und Messwerten; Kurvenvorschau.
- Tests: 32 Kernlogik-Tests (vorher 20), Helfer/XInput-Prüfung 10/10, Electron-Smoke 20/20 (Entwicklung und verpackt). Installer `NeroControl-Setup-1.1.0.exe` (102.016.101 Bytes, SHA-256 `c1f2d216068d1fbd6dd9eab39c937d9a9cbf97af6c7cebc146470ae5ea0e2e0d`).

### Nach Auditor-Prüfung behoben
- Fenster-Drosselung: `backgroundThrottling: false` und Chromium-Schalter gegen Timer-/Renderer-Drosselung, damit Gamepad-Polling und Ausgabe auch bei verdecktem/minimiertem Fenster weiterlaufen (Smoke 20/20 ohne Kommandozeilen-Schalter).
- Helfer: ausstehende E/A wird bei Timeout mit `CancelIoEx` abgebrochen und abgeschlossen, bevor Speicher/Event freigegeben werden; `CreateTarget` bricht bei Timeout von `WAIT_DEVICE_READY` oder Fehler von `XUSB_GET_USER_INDEX` ab und steckt den Controller ab.
- Main-Prozess: getrennte Sitzungszustände pro Helferprozess gegen Stop/Start-Rennen; Neustart wird von einem alten Prozess nicht mehr gestört.

### Einschränkungen
- Kein physischer Controller und kein externes Spiel auf dem Test-PC: Drift-Korrektur in einem Spiel nicht nachgewiesen; HidHide nicht installiert (Doppel-Eingaben ohne Filter möglich); Stillinstallation des 1.1.0-Installers endete auf dem Test-PC mit Exit 2, 1.0.0-Installation blieb unverändert. Details: `Documentation/NEROCONTROL-1.1.0.md`.

## [NERO GAMING SUITE 1.0.0 / NERO ECOSYSTEM 2.1.0] – 2026-12-28

### Überblick
- **Sieben neue eigenständige Windows-Programme** (Version 1.0.0) mit gemeinsamem Gaming-Core, einheitlichem Nero-Gaming-Design (Graphit/Anthrazit, Akzent `#00FF00`, Light-Theme), DE/EN und lokalem Offline-Betrieb: NeroControl, NeroMonitor, NeroPing, NeroInput, NeroGameHub, NeroStorage, NeroReplay.
- **NeroLauncher 2.1.0** mit neuer Hauptkategorie **GAMING**: Dashboard (Controller, Systemstatus, letzte Diagnose, Aufnahme, Performance, Spiele, letzte Aktivitäten), sieben Programmkarten (Icon, Beschreibung, Status, Version, Start, Update-Status, Verwaltung) und Schnellzugriffe.
- **Bestandsschutz:** NeroText/NeroTabelle/NeroSlides bleiben 2.0.3, NeroNotizen 2.0.0, NeroEdit 1.0.0, NeroCut 0.3.1, NeroPrint 1.1.0. Bestehende Launcher-Funktionen, Update-Center, Prüfsummen und Portal-Struktur bleiben erhalten. Backup vor Beginn: `Backups/NeroEcosystem-source-backup-2026-12-28-pre-gaming.tar.gz` (nicht im Git).

### Gemeinsamer Gaming-Core
- `Shared/src/gaming/{core.ts,ui.tsx,theme.css,index.ts}`: Prefs/Theme (DE/EN), JSON-Speicher/Export/Import, State-Publishing, Diagnosesammlung, Statistik, UI-Bausteine (`GamingShell`, `Panel`, `MetricCard`, `Sparkline`, `GaugeRing`, `Modal`, …).
- `Shared/electron/gaming-core.cjs`: zentrale IPC-Helfer für Systeminfo (CIM, 8-s-Cache), PnP-Geräte, Prozesse, App-EXE-Suche, Start, Datei-/Ordnerdialoge, Ordner öffnen, State-Store und Diagnose. `Tools/sync-shared.mjs` kopiert den Core in alle Gaming-Apps und den Launcher.
- `Tools/apps.json` um Gaming-Liste erweitert; `Tools/make-icons.mjs` erzeugt Gaming-Motive/Icons. Keine neuen npm-Pakete, keine Treiber, keine Adminrechte, keine Anti-Cheat-Umgehung.

### NeroControl 1.0.0 (Controller-Toolkit)
- Gamepad-API- und PnP-Erkennung, Live-Stick-Diagnose mit nachvollziehbarem Rechenweg (10 s/30 s/1 min/5 min/eigene Dauer, Mittel/Min/Max/Schwankung, Rückkehr, Sprünge/Aussetzer, Radius, Stabilität, Bewertung), Software-Kalibrierung (Deadzones je Stick/X/Y, äußere Deadzone, Kurven, Anti-Deadzone, Mittelpunkt, Vorher/Nachher), Button-/Trigger-/Vibrationstest, Software-Latenz, Gyro nur bei Geräteunterstützung, Profile (FPS, Racing, Plattform, Simulation, Fighting, Allgemein, eigene) mit Import/Export, Spielzuordnung per Prozess-Polling; klar gekennzeichneter Simulationsmodus. 20 Tests.

### NeroMonitor 1.0.0 (PC-Performance-Monitoring)
- CIM- und `nvidia-smi`-Sampler (1 s), CPU/GPU/RAM/VRAM/Temperaturen/Takte soweit verfügbar (nicht verfügbare Sensoren werden angezeigt), Prozesse, FPS/Frametime/1 %/0,1 % Low nur für das eigene Fenster, Diagramme, Sessions/Vergleich, Benchmark, CSV-Export, Schwellwertwarnungen, eigenes Overlay-Fenster mit Hotkeys. 11 Tests.

### NeroPing 1.0.0 (Netzwerkdiagnose)
- `ping.exe`-Parser DE/EN inkl. `<1 ms`, Live-Ping/Jitter/Verlust/Min/Max/Avg, Verlauf, Abbrüche, DNS-/TCP-/Verbindungstest, Adapter/WLAN, Download-/Uploadaktivität (CIM), Serververgleich, Spielprofile, Export; keine Systemänderungen, keine Ping-Verbesserungsversprechen. 22 Tests.

### NeroInput 1.0.0 (Maus- und Tastaturdiagnose)
- Interaktive Tastaturansicht, Einzel-/Gleichzeitigtest, Ghosting-/Aussetzererkennung, Reaktionszeit mit dokumentierter Methodik, Maus-Klick/Doppelklick/Rad/Seitentasten/Bewegung/Polling, Geräteübersicht, Profile, Testberichte, Gerätevergleich, Simulationsmodus; keine Makros/Anti-Cheat-Umgehung. 18 Tests.

### NeroGameHub 1.0.0 (Spielebibliothek)
- Read-only-Erkennung: Steam (VDF/ACF), Epic-Manifeste, GOG/Ubisoft/EA/Battle.net/Riot (Registry/Ordner), Xbox-Ordner, manuelle Spiele; auf dem Test-PC 53 Spiele gefunden (Steam 49, Xbox 3, Ubisoft 1). Spielkarten mit Cover(-Import)/Status/Pfad/Größe, Suche/Filter/Sortierung, Favoriten/Tags/Kategorien/Notizen, Start, Ordner öffnen, Desktop-Verknüpfung, Startparameter, Spielzeit per Prozess-Polling, Suite-Integration (Start von Control/Monitor/Ping/Replay); keine Änderungen an Spielen. 14 Tests.

### NeroStorage 1.0.0 (Speicheranalyse)
- Laufwerke (CIM + Fallback), asynchroner Ordner-/Dateiscan mit Fortschritt/Abbruch, Klassifizierung (große Dateien, Caches, Temp-, Download-/Installationsreste), Filter/Ausschlüsse, Berichte, Schutzpfade (Spielstände/Konfigurationen/System), Vorschau + Bestätigung + Papierkorb (`shell.trashItem`); keine automatische Löschung. 12 Tests.

### NeroReplay 1.0.0 (Gameplay-Aufnahme und Instant Replay)
- `getDisplayMedia`/`MediaRecorder` (WebM), Quellenauswahl mit Vorschaubildern, System-/Mikrofon-Audio-Mix, Instant-Replay-Ringpuffer (15 s bis 5 min/eigene Dauer), manuelle Aufnahme, Screenshot, Clip-Verwaltung (Vorschau, Timeline, Trimmen, Screenshot, Umbenennen, Tags, Favoriten, Export, Papierkorb), Hotkeys, Spielerkennung/Auto-Start; Aufnahme nur nach sichtbarer Benutzeraktion. 15 Tests.

### Launcher 2.1.0
- `GamingPage` mit Dashboard, Programmkarten, Schnellzugriffen; Gaming-Core im Launcher registriert; Gaming-Icons in `Brand.tsx`; Startseite „Gaming Suite“ wählbar; Dashboard-Schnellaktion; Splash-/Einstellungsversion 2.1.0; Update-Center-Einträge und Release-Notizen für Launcher 2.1.0 und alle sieben Gaming-Programme 1.0.0; Manifest/Discovery/Smoke-Erwartungen aktualisiert.

### Release, Tests und Portal
- **Tests:** 540 Tests in 39 Dateien grün (NeroText 65, NeroTabelle 78, NeroNotizen 72, NeroSlides 86, NeroEdit 67, NeroLauncher 58, NeroControl 20, NeroMonitor 11, NeroPing 22, NeroInput 18, NeroGameHub 14, NeroStorage 13, NeroReplay 16). Typprüfung aller Gaming-Apps und des Launchers grün; alle acht `dist:win`-Builds erfolgreich.
- **Installer (NSIS x64, unsigniert):** `NeroControl/NeroMonitor/NeroPing/NeroInput/NeroGameHub/NeroStorage/NeroReplay-Setup-1.0.0.exe` und `NeroLauncher-Setup-2.1.0.exe` in `Releases/Windows/`; SHA-256 in `Releases/SHA256SUMS.txt` (40 Einträge). Größen/Hashes im Release-Manifest (`Documentation/NERO-GAMING-RELEASE-MANIFEST.md`).
- **Smoke:** alle sieben Gaming-Apps verpackt und installiert ohne JavaScript-Fehler; Launcher 2.1.0 verpackt und installiert 81/81 Prüfungen (7 Programmkarten, RAM-Anzeige, Gaming-IPC, Update-Center 15 Einträge, bestehende Funktionen). Erster Smoke-Lauf fand fehlendes `NAV_META.gaming`; behoben und neu gebaut.
- **Installation/Deinstallation:** alle acht Installer still installiert (Exit 0), Produktversionen 1.0.0.0/2.1.0.0; Deinstallation und Neuinstallation von NeroStorage geprüft.
- **Portal Production:** Launcher 2.1.0 in 3 Teilen hochgeladen; Manifest 2.1.0 aktuell, 2.0.3 Vorgänger; Download 200, Größe/SHA-256 stimmen. Gaming-Installer nur lokal.
- **Auditor-Fixes (vor Commit):** Gaming-Dashboard nutzt `totalMem` für die RAM-Anzeige und lädt PnP-Geräte seltener als States; Replay-Qualität skaliert die effektive Video-Bitrate (0,6×/1×/1,5×) und der eigene Speicherordner gilt für neue Aufnahmen und Exporte; NeroStorage schützt zusätzlich typische Spielstände-/Konfigurationsordner. Dafür 2 neue Tests (NeroStorage 13, NeroReplay 16), NeroStorage/NeroReplay/Launcher neu gebaut und 2.1.0 im Portal erneut unter gleicher Version veröffentlicht.
- **Nicht geprüft:** reale Controller-/Maus-/Tastatur-Hardware, echte Aufnahmen/Hotkeys/Trim, echte Laufwerkslöschungen, visuelle Sichtprüfung der Oberflächen, realer Spielstart/Verknüpfung, E2E-Launcher-Test mit 2.1.0, Gaming-APKs (nicht gebaut). Details: `Documentation/NERO-GAMING-TEST-REPORT.md`, `NERO-GAMING-DEVICE-COMPATIBILITY.md`, `NERO-GAMING-FEATURE-MATRIX.md`, `NERO-GAMING-ARCHITECTURE.md`, `NERO-GAMING-ROADMAP.md`.

## [NERO ECOSYSTEM 2.0.3] – 2026-12-28

### Nero Launcher 2.0.3 (Office-Kompatibilität)
- **Version 2.0.3**, Installer `Releases/Windows/NeroLauncher-Setup-2.0.3.exe` (102.111.816 Bytes, SHA-256 `e35912fba865bec85256c1ea1cecef0bf1ef2ffa1777ff283553e0067cc1bade`; nach den Auditor-Fixes neu gebaut), über die Admin-Schnittstelle des Portals auf Production veröffentlicht (3 Teile, bis 40 MiB; Manifest: 2.0.3 aktuell, 2.0.2 als Vorgängerversion). Download von Production geprüft (200, 102.111.816 Bytes, SHA-256 stimmt). Installer still installiert (Produktversion 2.0.3.0).
- **Smoke-Test der installierten 2.0.3:** 60/60 Prüfungen bestanden, 0 JavaScript-Fehler; PC-Erkennung 8/8 installierte Programme, 19 Pakete, 0 unbestätigt; Update-Center: Launcher 2.0.3 aktuell, NeroText/NeroTabelle/NeroSlides installiert 2.0.0 → Ziel 2.0.3, `verify-package` für `NeroText-Setup-2.0.3.exe` „Prüfsumme stimmt.“; `update-all` wegen ausstehender Updates übersprungen. Die installierte `app.asar` enthält die neuen Exporter-Marker (`_xlfn._xlws.FILTER`, `w:hyperlink`, `a:buChar`, `numbering.xml`). Die NeroSwitch-Oberfläche wurde in 2.0.3 nicht durchgeklickt.
- **App-Liste/Update-Center:** NeroText, NeroTabelle und NeroSlides als Desktop-Version 2.0.3 mit Installern `…-Setup-2.0.3.exe` geführt; Android-Version und APK-Namen bleiben 2.0.0 (APKs nicht neu gebaut). NeroNotizen/NeroEdit/NeroCut/NeroPrint unverändert. Änderungsprotokolle (Update-Center) für Launcher und die drei Office-Programme ergänzt; Splash-/Einstellungsversion 2.0.3; Smoke-Erwartungen an 2.0.3 angepasst.
- **NeroSwitch-Verlusthinweise:** an den neuen Stand angepasst (DOCX mit Listen/Tabellen/Bildern/Hyperlinks; XLSX mit fixierten Bereichen, Filtern, Validierung, bedingter Formatierung und Namen, aber ohne Diagramme/Sparklines/Blattschutz/Pivot; PPTX ohne Freihand/Medien/Animationen, Diagramme als Tabelle).

### NeroText 2.0.3
- **Version 2.0.3**, Installer `Releases/Windows/NeroText-Setup-2.0.3.exe` (102.008.847 Bytes, SHA-256 `3bb7fca0ec164e9965ce93d903456396780a519476b256d7afc36f7219413b0a`; nach den Auditor-Fixes neu gebaut).
- **DOCX-Export:** externe Hyperlinks als `w:hyperlink` mit Beziehung (`TargetMode="External"`), Seitenumbrüche als `w:br w:type="page"`, echte Word-Listen über `word/numbering.xml` (`w:numPr`, bullet/decimal, verschachtelt, je Liste eigene `w:num`), Tabellenkopfzellen (`th`) fett, `docProps/core.xml` (Titel, Autor).
- **DOCX-Import:** erkennt Hyperlinks, echte Listen (bullet/decimal über `numbering.xml`), verschachtelte Ebenen (`w:ilvl`) und Seitenumbruch-Absätze; `numId="0"` gilt nicht als Liste.
- **Tests:** `docx.test.ts` um Hyperlinks/Seitenumbruch/Listen/Tabellenkopf/docProps/Import erweitert; Regressionstest zur `w:rPr`-Reihenfolge bleibt; NeroText gesamt 65 Tests grün.
- **Weiter offen:** Tabellenbreiten/-verbünde/-hintergründe, Wasserzeichen, Seitenhintergrund/-rahmen, Abschnitts-/Spaltenlayout, Kommentare, Inhaltsverzeichnis als Word-Feld, erste Seite anders.

### NeroTabelle 2.0.3
- **Version 2.0.3**, Installer `Releases/Windows/NeroTabelle-Setup-2.0.3.exe` (102.028.671 Bytes, SHA-256 `4c50549e618290425b9660219f8dd194e8e7c77e0e4af72c3e11351a13000aac`; nach den Auditor-Fixes neu gebaut).
- **XLSX-Export:** korrekte Präfixe `_xlfn._xlws.FILTER` und `_xlfn._xlws.SORT`; dynamische Formeln mit `cm="1"`, `<f t="array" ref="…">` (Spill-Bereich aus der Engine) und `xl/metadata.xml` (XLDAPR, Content Type, Beziehung); gecachte Spill-Werte als Zellen; `definedNames` (inkl. `_xlnm._FilterDatabase`, lokale Sheet-Namen werden nicht dupliziert); fixierte Zeilen/Spalten (`pane`); AutoFilter inkl. Kriterium; Datenüberprüfung (Liste, ganze Zahl, Dezimal, Textlänge; einseitige Regeln nur min oder nur max); bedingte Formatierung (`cellIs`/`between`/`containsText`/`duplicateValues` mit `dxfs`); Blattfarbe (`sheetPr/tabColor`).
- **XLSX-Import:** liest Fixierung, Blattfarbe, AutoFilter-Kriterium, Datenüberprüfung (einseitige Regeln korrekt als min bzw. max), bedingte Formatierung, definierte Namen; überspringt gecachte Spill-Zellen, damit dynamische Arrays nicht als blockiert gelten; entfernt `_xlfn._xlws.`/`_xlfn.`-Präfixe aus Formeln.
- **Tests:** neue Tests zu dynamischen Formeln/Metadaten/Spill und zum Roundtrip von Namen, Fixierung, Filter, Blattfarbe, Validierung und bedingter Formatierung; NeroTabelle gesamt 78 Tests grün.
- **Weiter offen:** Diagramme, Sparklines, Blattschutz, Pivot-Tabellen, Hyperlinks und `docProps` im XLSX.

### NeroSlides 2.0.3
- **Version 2.0.3**, Installer `Releases/Windows/NeroSlides-Setup-2.0.3.exe` (102.009.954 Bytes, SHA-256 `fcfc2994ec50fb2471a1ad8c7b55c223a9396d68503656f27c3144fd851c0e2d`).
- **PPTX-Export:** `fontFamily` als `a:latin typeface`; Aufzählungen als echte Bullets (`a:buFont`/`a:buChar`, `marL`/`indent`) statt `• `-Textpräfix.
- **PPTX-Import:** erkennt `a:latin` und `a:buChar`/`a:buAutoNum` und stellt Schriftart bzw. `bullets` wieder her.
- **Tests:** `pptx.test.ts` um Schriftart-/Bullet-Export und -Import erweitert (7 Tests); NeroSlides gesamt 86 Tests grün.
- **Weiter offen:** Animationen, Freihand, Video/Audio, echte Diagramme (werden ohne Vorrenderbild als Tabelle exportiert), Folienlayouts, Notizformatierung.

### Prüfung und Release 2.0.3
- **Open XML SDK 3.1.1 (`OpenXmlValidator`, Office 2019):** fünf neue Proben mit den Exportern erzeugt (`docx-features.docx` mit Hyperlinks, Seitenumbruch, verschachtelten Listen, Kopf/Fuß, Fußnote, Bild, Tabelle; `docx-simple.docx`; `xlsx-features.xlsx` mit zwei Blättern, SORTIEREN/FILTER/EINDEUTIG/SEQUENZ, definierten Namen, Fixierung, Filter, 5 Validierungen, 6 bedingten Formaten, Blattfarbe, Verbund und Formaten; `xlsx-simple.xlsx`; `pptx-features.pptx` mit zwei Folien, Notizen, Schriftarten, Bullets, 8 Formen, Bild, Tabelle, Diagramm als Tabelle, Übergang) → **alle 5: 0 Fehler.** Echtes Word/Excel/PowerPoint bleibt ungeprüft (nicht installiert).
- **Tests/Typprüfung:** NeroText 65, NeroTabelle 78, NeroNotizen 72, NeroSlides 86, NeroLauncher 57, NeroEdit 67 = **425 Tests in 31 Dateien grün**; Typprüfung für die vier geänderten Programme grün. Die APK-Builder nutzen `androidVersion` aus `Tools/apps.json` getrennt von der Desktop-Version, damit ein späterer APK-Build weiterhin VersionName 2.0.0 erhält.
- **Weitere Pakete:** `Releases/Windows` enthält die vier 2.0.3-Installer; `Releases/SHA256SUMS.txt` um vier Einträge ergänzt (32 Einträge). Android-APKs bleiben auf 2.0.0 und wurden nicht neu gebaut. Quelldatei-Backup vor den Änderungen: `Backups/NeroEcosystem-source-backup-2026-12-28-pre-2.0.3.tar.gz`.
- **Nicht in dieser Runde umgesetzt (offen):** vollständige Office-Funktionsparität (siehe Funktionsmatrix), umfassendes Launcher-Premium-Redesign, echte Windows-UI-Tests von NeroSwitch mit Screenshots, Android-Realtests und Release-Signaturstrategie, weitere PC-Discovery-Verbesserungen (automatische Wiedererkennung nach Launcher-Update) sowie echte Word-/Excel-/PowerPoint-Tests.

## [NERO ECOSYSTEM 2.0.2] – 2026-12-27

### Nero Launcher 2.0.2
- **Version 2.0.2**, Installer `Releases/Windows/NeroLauncher-Setup-2.0.2.exe` (102.106.292 Bytes, SHA-256 `45f5c7b1a65fd148cf45d0c8f47312a75cdc8357d35358ef71a1bd10eb4b9327`), über die Admin-Schnittstelle des Portals auf Production veröffentlicht (ein erster Build wurde nach der Audit-Überarbeitung durch diesen ersetzt); das Manifest führt 2.0.2 als aktuelle Version und 2.0.1 als Vorgängerversion (Rollback). Download von Production geprüft (200, 102.106.292 Bytes, SHA-256 stimmt). Installer still installiert (Produktversion 2.0.2.0).
- **Smoke-Test der installierten 2.0.2 (NeroSwitch, finaler Build):** Seite über die Seitenleiste geöffnet; Testdateien per Datei-Eingabe übergeben; Standardziele `.docx`, `.xlsx`, `.png`; `.nerotext` → `.docx` (2,1 KB, MIME `application/vnd.openxmlformats-officedocument.wordprocessingml.document`), `.csv` → `.xlsx` (2,4 KB, MIME `…spreadsheetml.sheet`), `.neroedit` → `.png` (90 Bytes, 79 % kleiner, MIME `image/png`); 3 Verlusthinweise angezeigt, 0 JavaScript-Fehler. Ein früherer Build wandelte außerdem `.png` → `.jpg` um (MIME `image/jpeg`); ein 1×1-PNG-Sample lehnte der Bilddecoder ab (Fehlermeldung korrekt), ein gültiges 32×24-PNG funktionierte. IPC-Prüfungen: ungültige Daten werden beim Speichern abgelehnt, „Öffnen“/„Im Ordner zeigen“ melden bei fehlendem Pfad „Datei nicht gefunden.“ Nicht geklickt: nativer Speichern-Dialog, Ordnerauswahl „Alle speichern“, „Öffnen“/„Im Ordner zeigen“ mit vorhandener Datei, Ziehen und Ablegen; Oberfläche nicht visuell gesichtet.
- **NeroSwitch (Datei-Konverter):** Neue Seite im Launcher mit Ziehen/Ablegen und Mehrfachauswahl. Wandelt Dateien lokal im Renderer um und lädt die Format-Engines der Programme erst beim Umwandeln nach (Code-Splitting).
  - Dokumente: `.nerotext`, `.docx`, `.odt`, `.rtf`, `.html`, `.txt`, `.md` → untereinander; Standardziel für `.nerotext` ist `.docx` (Word).
  - Tabellen: `.nerotabelle`, `.xlsx`, `.ods`, `.csv`, `.tsv`, `.json`, `.xml` → `.xlsx`, `.nerotabelle`, `.ods`, `.csv`, `.tsv`, druckbares `.html`; Standardziel für `.nerotabelle` ist `.xlsx` (Excel).
  - Präsentationen: `.neroslides`, `.pptx` → `.pptx`, `.neroslides`, druckbares `.html`; Standardziel für `.neroslides` ist `.pptx` (PowerPoint).
  - Notizen: `.neronotizen` → `.docx`, `.html`, `.md`, `.txt` (Inhalte der Seiten, Tabellen, Checklisten, Bilder als Data-URL).
  - Bilder: `.png`, `.jpg`/`.jpeg`, `.webp`, `.bmp`, `.gif`, `.neroedit` → `.png`, `.jpg`, `.webp` (Browser-Canvas der Oberfläche; JPEG/WebP sind verlustbehaftet, PNG verlustfrei).
  - Gleiche Endung (bzw. jpg/jpeg) kopiert die Bytes unverändert. Speichern über nativen Dialog, gesammelt in einen gewählten Ordner (mit Namensschutz), danach „Öffnen“ und „Im Ordner zeigen“.
  - **Datenverlust-Hinweise je Zielformat (in der Oberfläche pro Zeile sichtbar):** Dokumente → TXT/MD verlieren Layout/Formatierung/Bilder; Tabellen → CSV/TSV nur aktives Blatt, Formeln als Werte; Tabellen → HTML nur Druckansicht; Präsentationen → PPTX ohne Freihand, Video/Audio und Animationen; Notizen → DOCX ohne Handschrift-Striche, Seitenhintergründe, Lernkarten- und Aufgaben-Metadaten; GIF → nur erstes Bild, EXIF entfällt; JPEG/WebP verlustbehaftet, JPEG ohne Transparenz; `.neroedit` → Ebenen werden zu einem Bild zusammengeführt. Gleiche Endung kopiert bytegenau.
  - **Grenzen (ehrlich):** Kein Format wird in jedes andere umgewandelt. Audio/Video, PDF (auch PDF-Import), NeroCut, NeroPrint und unbekannte Endungen werden abgelehnt. Die Engine-Tests decken Dokument-, Tabellen-, Präsentations-, Notiz- und die Ebenen-Zusammenführung von NeroEdit ab; die Bildcodierung (Canvas → PNG/JPG/WebP) ist nicht in Vitest, sondern nur im Smoke-Test der Oberfläche geprüft.
  - **Tests:** 11 neue Vitest-Tests in `src/switch/convert.test.ts` (Formatmatrix inkl. `.neroedit`, Standardziele, Verlusthinweise, Ebenen-Zusammenführung, Ablehnung, bytegenaues Kopieren, NeroText ↔ DOCX, CSV → NeroTabelle/XLSX/TSV/HTML, mehrblättrige Mappe → ein HTML-Dokument, NeroSlides → PPTX/HTML → NeroSlides, NeroNotizen → DOCX/HTML/MD/TXT); Launcher gesamt 57 Tests grün, Typecheck und Build grün. `discovery.test.ts` leitet die Launcher-Version jetzt aus `package.json` ab statt fest 2.0.1 zu erwarten. Native Speichern-/Öffnen-Dialoge nicht automatisiert geklickt. Installierter Smoke-Test siehe oben.
- **Änderungsprotokoll:** Eintrag 2.0.2 im Update-Center; Splash- und Einstellungsversion auf 2.0.2.
- **Kleine Dateien:** Nero-Dateien sind bereits verlustfreie ZIP-Container mit deflate-Kompression (Beispiel: 279 KB Dokument-JSON → 11 KB `.nerotext`; Entpacken ergibt bytegleichen Inhalt). Ein Test mit ZIP-Level 9 statt 6 brachte auf Textinhalten keine Ersparnis, daher bleibt Level 6. Originale werden von NeroSwitch nie verändert.
- **Office-Prüfung (28.12.2026, nur Dokumentation):** Der Test in echtem Word, Excel und PowerPoint war nicht möglich, weil diese Programme auf dem Entwicklungsrechner nicht installiert sind. Ersatzweise mit Microsofts Open XML SDK 3.1.1 (Validator, Office 2019) und XML-Analyse geprüft: XLSX schema-gültig; DOCX-Schemafehler in der `w:rPr`-Reihenfolge bei kombinierten Zeichenformaten; PPTX-Paketfehler, sobald Folien Notizen haben; dazu mehrere fehlende Funktionen. Kein Fix in diesem Schritt (Behebung siehe nächster Punkt). Bericht: `Documentation/NEROSWITCH-OFFICE-CHECK.md`.
- **Office-Schemafehler behoben (28.12.2026):** `NeroText/src/core/docx.ts` schreibt `w:rPr` jetzt in der OOXML-Reihenfolge (`w:rFonts` zuerst, `w:u` nach `w:color`/`w:sz`/`w:strike`); `NeroSlides/src/pptx.ts` legt keine unzulässige Beziehung mehr vom Präsentationsteil auf `notesSlide` an (Notizen hängen nur an der Folie). Regressionstests ergänzt (`NeroText/src/core/__tests__/docx.test.ts`, `NeroSlides/src/pptx.test.ts`). Nachprüfung der 8 NeroSwitch-Proben mit Microsofts Open XML SDK 3.1.1 (Validator, Office 2019): alle 0 Fehler (vorher DOCX 1 bzw. 2 Schemafehler, PPTX 1 Paketfehler bei Notizen). Tests/Typprüfung grün (NeroText `docx.test.ts` + `v2.test.ts` 33/33, NeroSlides `pptx.test.ts` 7/7, Launcher `convert.test.ts` 11/11); Installer nicht neu gebaut (die veröffentlichte/installierte 2.0.2 enthält weiterhin die alten Exporter), echtes Word/Excel/PowerPoint weiterhin nicht geprüft.

## [NERO ECOSYSTEM 2.0.1] – 2026-12-27

### Nero Launcher 2.0.1
- **Version 2.0.1**, Installer `Releases/Windows/NeroLauncher-Setup-2.0.1.exe` (SHA-256 `6c61bb771904f7d61d79be504c374e13a94fd6928389956090b5cd82a78f7abe`), über die Admin-Schnittstelle des Portals veröffentlicht und auf diesem PC installiert (Produktversion 2.0.1.0; Smoke-Test ok, Version 2.0.1).
- **Fortschritts-Bridge korrigiert:** `on(channel, callback)` für Ereignisse aus dem Hauptprozess liegt jetzt in `Shared/electron/preload.cjs` (Quelle für `Tools/sync-shared.mjs`); eine Änderung nur in `Apps/NeroLauncher/electron/preload.cjs` wurde beim Build überschrieben. Installer neu gebaut und unter derselben Version 2.0.1 im Portal ersetzt; die installierte 2.0.1 meldet im Smoke-Test `window.neroDesktop.on` als Funktion.
- **Cloud-Updates für alle Programme:** Einzel-Update, „Alle aktualisieren“ und Auto-Update laden Cloud-Pakete (Manifest → Download → SHA-256 → Installer). Der Download meldet Fortschritt an das Fenster (`nero:launcher:update-progress`, Prozent bzw. MB), die Update-Karten zeigen die Notizen der neuen Version aus dem Manifest. Im IPC-Test wurden die gesendeten Fortschrittsereignisse mitgeschnitten; die Übergabe an die Oberfläche bei einem echten Download im laufenden Fenster wurde nicht mitgeschnitten.
- **Rollback aus der Cloud:** Das Update-Center bietet zusätzlich alle Cloud-Pakete an, die älter als die installierte Version sind (aktuelle und Vorgängerversion). Die Kandidatenauswahl (lokal vor Cloud) ist als reine Funktion `pickRollbackCandidate` mit Unit-Test abgedeckt; der Rollback-Zweig lädt mit SHA-256-Prüfung nach `%APPDATA%/NeroEcosystem/downloads` und installiert. Lokale Rollback-Kandidaten bleiben erhalten. Geprüft wurden das Rollback-Angebot im Update-Center (IPC-Test mit Test-Release) und die Worker-Rollback-Funktion; der Cloud-Rollback-Download und die Rückstufung im Launcher wurden nicht an installierten Apps ausgeführt.
- **Manifest-Prüfung:** `parseUpdateManifest` liest jetzt `notes` und `previous` (Vorgängerversionen) mit; 20 Tests in `discovery.test.ts`, 46 Tests im Launcher insgesamt.
- **Änderungsprotokoll:** Eintrag 2.0.1 im Update-Center; Splash- und Einstellungsversion auf 2.0.1.

### Nero Update Portal
- **Vorgängerversion & Rollback:** Beim Veröffentlichen einer neuen Version bleibt die bisherige Version als Vorgängerversion erhalten (eine je Programm; Teile werden nicht gelöscht). Das Manifest liefert sie als `previous` mit Version, Datei, Größe, SHA-256, Notizen und URL. `POST /api/admin/rollback {appId}` tauscht aktuelle und vorherige Version; die Admin-Seite zeigt die Vorgängerversion und bietet „Zurück auf vX“. „Entfernen“ löscht aktuelle und Vorgängerversion samt Teilen. Ein dritter Upload entfernt die älteste Version.
- **Tests:** 7 Node-Tests (`UpdatePortal/tests/worker.test.mjs`), neu für Vorgängerversion, Rollback-Tausch, gleiche Version neu hochladen, Aufräumen abgelehnter Commits und Aufräumen; Live-Rollback-Test gegen Preview und Production je 14/14 OK.
- **Produktion:** `NeroLauncher 2.0.1` ist als einziges Release veröffentlicht (Live-Test 16/16 mit finalem Installer: Upload in 3 Teilen, Manifest, Cloud-Update, Notizen, Rollback-Angebot, Download 102 MB, Fortschrittsereignisse; Test-Release danach entfernt).

## [NERO ECOSYSTEM 2.0.0] – 2026-12-27

### Nero Shared Core 2.0.0
- `secure.ts`: Passwortverschlüsselung mit AES-256-GCM und PBKDF2 (WebCrypto), Format `NEROSEC1|salt|iv|iterationen|cipher`, `encryptBytes`, `decryptBytes`, `isEncryptedBytes`, `passwordStrength`; von NeroText und NeroNotizen genutzt.
- `interop.ts`: `ChartType` um `barh`, `area`, `doughnut`, `scatter` erweitert; `ChartSeries.x`, `dataLabels`, `trendline`; `chartToSvg` rendert alle Typen; `PLATFORM_VERSION = 2.0.0`.
- Weiterhin gemeinsam: Designsystem, Profil/Einstellungen, Verlauf, Dateicontainer, Autosave, Logging, Benachrichtigungen, Electron-Fabrik.

### Nero Launcher 2.0.0
- **Redesign:** eigenes Nero-Logo (SVG), Graphit/Schwarz mit Neon-Grün #00FF00 als sparsamem Akzent, helle Variante, Splashscreen, Sidebar mit Markenblock und Profil, Topbar, Statusleiste, dezente Animationen, einheitliche Dialoge und Toasts.
- **Dashboard:** Begrüßung, Schnellaktionen, Kennzahlen, Favoriten, Programmstatus, zuletzt verwendete Projekte, Updateübersicht, Speicherübersicht, Neuigkeiten.
- **Suche & Sortierung in „Programme“ und „Spiele & Programme“:** Das Suchfeld filtert Spiele und Programme nach Name, Art, Pfad, Argumenten und Steam-App-ID, die Programmseite nach Name, Beschreibung und Status (mehrere Wörter, Groß-/Kleinschreibung egal). Sortiert wird nach Name (A–Z/Z–A), Favoriten zuerst, Spiele zuerst, zuletzt gestartet, zuletzt hinzugefügt (Spiele & Programme) bzw. Name, Favoriten zuerst, installiert zuerst (Programme), mit Trefferzähler und Leeren-Knopf.
- **Kommandosuche (Strg+K):** Navigation, Programme, Projekte, Spiele & Programme, Dateisuche im Nero-Ordner und Schnellaktionen.
- **Programmseiten:** eigene Detailseite je Programm mit Öffnen, Schließen, Version, Installationsstatus, letzten Projekten, Update, Reparatur, Pfad öffnen/wählen, Deinstallation, Favorit und Versionshistorie.
- **NERO PC Discovery:** Schnellscan über Windows-Installationsinformationen, bekannte Installationsordner, Desktop-/Startmenü-Verknüpfungen und Release-Pakete; optionaler erweiterter Laufwerksscan (Systemlaufwerk, optional weitere lokale Laufwerke, keine Netzlaufwerke ohne ausdrückliche Ordnerauswahl). Live-Fortschritt, Abbruch, Liste gefundener Programme mit Quellen, Versionen, Pfaden, Duplikaten, unvollständigen Komponenten, Projekten, Konfiguration, Backups, Paketen und nicht bestätigten Funden. Übernahme nur auf Bestätigung und nur in den Launcher-Pfad – keine Datei wird gelöscht, verschoben, überschrieben oder ausgeführt; keine Dokumenteninhalte werden gelesen.
- **NERO Update Center:** Übersicht je Programm und für den Launcher selbst, Einzel- und Sammelupdate, Prüfsummenprüfung (SHA-256 gegen `SHA256SUMS.txt`), Rollback auf frühere Installer im Release-Ordner, Update-Verlauf (`update-log.json`), Updateplanung (manuell/täglich/wöchentlich, optional Auto-Installation nur bei Plan), Changelog je Programm. Abweichende Prüfsumme bricht Update/Rollback ab.
- **Einstellungen:** Profil, Theme (Dunkel/Hell/System), Akzentfarbe, Startseite, Splashscreen, Autostart mit Windows, Updateverhalten, Benachrichtigungen, Standard-Speicherorte, Datenschutzübersicht, Scan-Ordner, Backup-Plan, Geräteübersicht (Hostname, System, CPU, RAM, Laufwerk).
- **Spiele & Programme, Projekte, Backup** aus 1.0 übernommen und neu gestaltet; automatisches Backup optional nach Tagen.
- **PC nach Spielen & Programmen scannen** (`electron/app-scan.cjs`, IPC `nero:launcher:extras-scan` und `nero:launcher:extras-add-many`): findet installierte Programme und Spiele über Startmenü-Verknüpfungen (Benutzer + alle Benutzer), Desktop-Verknüpfungen und die Windows-Registry. Deinstaller, Setup-/Update-Hilfsprogramme, Windows-Bordwerkzeuge und System-Apps werden gefiltert; Spiele werden an Launcher-Ordnern (Steam, Epic, XboxGames, Ubisoft …) erkannt. Ergebnis als Liste mit Checkboxen (Filter, Alle wählen/Keine, „Bereits vorhanden“), Übernahme nur auf Klick; nichts wird dabei gestartet oder verändert. 11 Unit-Tests (`src/app-scan.test.ts`, `src/scan-extras-state.test.ts`), laufender IPC-Test im verpackten Launcher: 21 Prüfungen ok (61 Einträge in ~1,7 s, Sammelübernahme, Duplikat-Schutz, Testeinträge entfernt).
- **Steam-Spiele im PC-Scan:** Der Scan liest zusätzlich die Steam-Bibliotheken (`libraryfolders.vdf` und `appmanifest_*.acf`) und bietet installierte Spiele mit Name, App-ID und Spielordner an. Gestartet wird über `steam.exe -applaunch <App-ID>`; „Läuft“/„Schließen“ beziehen sich auf Prozesse im Spielordner, nicht auf den Steam-Client.
- **Cloud-Update-Quelle:** „Für Cloud vorbereiten“ im Update-Center legt unter `Dokumente/NeroEcosystem/Cloud-Updates` die neuesten Installer aller Nero-Programme und des Launchers, `updates.json` und `SHA256SUMS.txt` ab. Der Ordner kann manuell zu einer beliebigen Cloud hochgeladen werden; im Update-Center wird die HTTPS-Adresse der `updates.json` eingetragen. Die Prüfung lädt das Manifest (max. 1 MB, keine HTTP-Umleitung), bietet nur Pakete mit SHA-256-Prüfsumme an, lädt neue Pakete nach `%APPDATA%/NeroEcosystem/downloads` und prüft die Prüfsumme vor Installation oder Selbst-Update. Ohne eingetragene Quelle bleibt der Launcher rein lokal.
- **Update-Website (`UpdatePortal/`):** gehostete Update-Quelle (Freebuff Site, Cloudflare Worker + R2) mit öffentlicher Download-Seite und Admin-Seite zum Veröffentlichen. Installer werden in 40-MB-Teilen hochgeladen, im Browser mit SHA-256 versehen und unter `updates.json` (Schema 1) angeboten; der Server prüft Größe und MZ-Header, räumt abgebrochene Uploads nach 24 Stunden auf und schützt die Admin-API mit einem Token (`PORTAL_TOKEN`, lokal in `UpdatePortal/.portal-token`). Preview und Production veröffentlicht (`https://nero-update-portal-64gh6w.freebuff.site`).
- **Behoben bei der Prüfung:** Gebaute EXEs trugen als Hersteller „GitHub, Inc.“ (Electron-Standard), weil `author` fehlte → `author: { name: "Nero Ecosystem" }` ergänzt und alle fünf Windows-Pakete neu gebaut. Die PC-Erkennung bestätigt EXEs über den exakten Produktnamen aus der Windows-Versionsinfo (auch ältere Builds) oder über Hersteller „Nero Ecosystem“ plus Metadaten; fremde Programme mit ähnlichem Namen werden nicht zugeordnet. Weitere Prüf-Fixes: Sammel- und Auto-Update schließen den Launcher aus (`batchUpdateTargets`, Unit-Test), Update-Verlauf neueste zuerst, Rollback nur auf ältere Versionen, Prüfsummenprüfung auch für den Launcher-Installer, Discovery-Uninstaller-Filter vor der Metadatenprüfung, Fehlerzustand der PC-Erkennung, `secure.ts` ohne unsicheren Zufallsfallback, Zähler im Update-Center.
- **Bekannte Einschränkungen:** Oberfläche nur auf Deutsch (Weitere Sprachen geplant); Updates aus lokalem Release-Ordner oder optionaler Cloud-Quelle (nur HTTPS, SHA-256-Pflicht, kein Wiederaufnehmen abgebrochener Downloads); Launcher-Selbstupdate öffnet den Installer, installiert ihn nicht automatisch; Oberfläche nicht visuell geprüft, Android-APK nicht auf Gerät gestartet.

### NeroText 2.0.0
- Abschnitte mit eigenem Layout (Hoch-/Querformat, eigene Ränder, Spalten, Spaltenumbrüche, erste/gerade/ungerade Seite), Wasserzeichen, Seitenhintergrund und Seitenrahmen, Seitenzahlen und -formate.
- Eigene Formatvorlagen, Dokumentdesigns, Format übertragen, erweiterte Listen und mehrstufige Nummerierungen.
- Fuß- und Endnoten mit DOCX-Roundtrip, Quellenverwaltung mit APA/MLA/Chicago, Literatur-, Abbildungs- und Tabellenverzeichnis, Hyperlinks.
- Dokumentvergleich und -zusammenführung, Lesbarkeitsanalyse, Barrierefreiheitsprüfung, Vorlesen (Systemstimmen), Wortzählung/Statistik.
- Serienbrief mit CSV-/JSON-Empfängern und `{{Feld}}`-Platzhaltern, Umschläge/Etiketten nicht umgesetzt.
- Zusätzliche Formate: ODT, RTF, HTML, TXT, Markdown (Import/Export, einfacher Funktionsumfang); Passwortschutz (AES-256-GCM) und Schreibschutz.
- 7 Dokumentvorlagen; 62 Tests.
- **Bekannte Einschränkungen:** ODT/RTF nur mit einfachem Funktionsumfang; DOCX ohne Abschnitte/Wasserzeichen/Rahmen; `.doc` wird abgelehnt; keine OCR, keine KI-gestützte Dokumenterzeugung, keine Spracheingabe, keine gemeinsame Bearbeitung.

### NeroTabelle 2.0.0
- Über 100 Funktionen auf Deutsch und Englisch, `;`/`,` als Trennzeichen, dynamische Arrays (FILTER, SORTIEREN, EINDEUTIG, SEQUENZ) mit Spill, Namensmanager, Fixierung, geteilte Fenster.
- Blattschutz und Passwortschutz, benutzerdefinierte Zahlenformate, Zellstile, Gruppierung/Gliederung.
- Zielwertsuche, Szenariomanager, Prognose, Datenanalyse, Text-zu-Formel, Datenbereinigung, Blitzvorschau, AutoAusfüllen, Sparklines, neue Diagrammtypen.
- Import von JSON, TSV, XML und ODS; Export von ODS; XLSX/CSV weiterhin vorhanden.
- 76 Tests.
- **Bekannte Einschränkungen:** kein `.xls`; keine Makros/VBA, keine Pivot-Diagramme, kein Datenmodell/Power Query, kein Solver; Formeln werden bei Sortieren/Strukturänderungen nicht automatisch angepasst.

### NeroNotizen 2.0.0
- Aufgaben mit Priorität, Fälligkeit und Erinnerung inklusive Aufgabenübersicht; Papierkorb mit Wiederherstellung; Favoriten; Unterseiten.
- Lernkarten mit Leitner-System und Lernmodus; Wiki-Links, Backlinks und verwandte Notizen; automatische Lernkarten aus Notizen.
- Verschlüsselung und Sitzungssperre (die Anzeige wird verdeckt; die Bibliothek selbst bleibt unverschlüsselt gespeichert – ehrlicher Hinweis in der App), Seiten-Versionen, Markdown-Export/-Import, neue Vorlagen und eigene Vorlagen, Formwerkzeuge, Raster und Zoom.
- 72 Tests.
- **Bekannte Einschränkungen:** kein Lasso, keine OCR-/Handschrifterkennung, keine Audio-/Videoaufnahmen, keine Synchronisation oder Echtzeit-Zusammenarbeit, kein Kalenderabgleich.

### NeroSlides 2.0.0
- Abschnitte, Folienimport und -zusammenführung, Folienmaster mit Feldern (`{{nr}}`, `{{datum}}`, `{{fuss}}`, `{{titel}}`), 10 Vorlagen in 7 Kategorien, eigene Designsysteme.
- Freihandstift, Video-/Audio-Assets, SmartArt-Generator (Prozess, Zyklus, Liste), weitere Formen.
- Animationen: Eingang/Ausgang/Puls, mehrere je Objekt, Start bei Klick/mit/nach vorheriger, Dauer, Verzögerung; Übergänge Push, Wipe, Morph, Cover, Dissolve.
- Präsentationsmodus: Laserpointer, Stift, Blackout, Zoom, Folienübersicht, Untertitel, Proben/Zeitmessung; Präsentationscoach (Design, Lesbarkeit, überflüssige Inhalte).
- PPTX- und PDF-Export/-Import erweitert; 86 Tests.
- **Bekannte Einschränkungen:** kein ODP, kein `.ppt`, kein MP4-Videoexport, keine Kamera-/Bildschirmaufzeichnung, keine Übergangstöne; PPTX nicht gegen Microsoft PowerPoint geprüft.

### Builds und Prüfungen
- Windows-Installer 2.0.0 für Launcher, NeroText, NeroTabelle, NeroNotizen, NeroSlides; Android-APKs 2.0.0; `Releases/SHA256SUMS.txt` neu erzeugt (26 Pakete inklusive 1.0.0-Bestand).
- 393 Vitest-Tests bestanden (28 Dateien; Launcher 30), Typprüfung grün, unsichtbare Starttests bestanden, Launcher-2.0-Smoke 63/63, End-to-End-Launcher-Test bestanden (6 Programme, 98 Prüfungen, 608 s, keine Testreste; Details in `Documentation/TEST-REPORT.md`).

## [NeroEdit 1.0.0] – 2026-12-26

### Hinzugefügt
- Neues Bildbearbeitungsprogramm (Photoshop-Klon) als Windows-Installer und Android-APK, dunkles Design mit Neon-Grün, offline.
- Ebenen: hinzufügen, duplizieren, umordnen, löschen, Sichtbarkeit, Deckkraft, 6 Blend-Modi (Normal, Multiplizieren, Negativ multiplizieren, Überlagern, Abdunkeln, Aufhellen), zusammenführen, reduzieren, umbenennen, Miniaturen.
- Werkzeuge: Verschieben, Rechteck-/Ellipsenauswahl, Lasso, Zauberstab, Pinsel (Größe/Härte/Deckkraft), Bleistift, Radierer, Farbeimer (Toleranz, zusammenhängend), Verlauf, Pipette, Text, Rechteck, Ellipse, Linie, Zuschneiden, Hand.
- Auswahloperationen (alles, aufheben, umkehren, löschen, kopieren, ausschneiden, einfügen als neue Ebene); Verschieben mit Auswahl verschiebt Inhalt und Auswahl gemeinsam.
- Filter: Helligkeit/Kontrast, Graustufen, Sepia, Invertieren, Schwellenwert, Box-Blur, Schärfen, Verpixeln – auf Wunsch nur im ausgewählten Bereich.
- Bildoperationen: horizontal/vertikal spiegeln, 90°/180° drehen, Größe ändern (bilinear), zuschneiden.
- Undo/Redo (20 Schritte), Verlaufsverwaltung, Autosave mit Wiederherstellungsdialog, Verlauf, Einstellungen, Startargumente `--open`/`--recent`.
- Eigenes Projektformat `.neroedit` (ZIP-Container mit Ebenen-Metadaten und RGBA-Rohdaten); Import PNG/JPG/WebP/BMP/GIF, Export PNG/JPG/PDF.
- 67 automatisierte Tests (Kern, Projektformat, Editor), Smoke-Test der Oberfläche, Installer und APK.

### Behoben (während der Tests gefunden)
- Schärfen-Filter hatte das Vorzeichen der Unscharfmaskierung vertauscht (Abdunkeln statt Kantenbetonung).
- Pinsel mit Härte 100 % erzeugte trotzdem einen weichen Rand; jetzt knallharte Kante.
- Verschieben mit aktiver Auswahl ließ Inhalte nur innerhalb der Auswahl zu und löschte die Quelle nicht sauber; jetzt wird die Auswahl mitverschoben.
- „Auswahl umkehren“ bei komplett ausgewählter Fläche hinterließ eine leere Maske statt „keine Auswahl“.
- Pinsel, Radierer und Linien summierten ihre Deckkraft über die vielen Einzelstempel eines Strichs (50 % Deckkraft ergab fast volle Deckung); jetzt wird die Deckung je Geste in einem Puffer gesammelt und einmalig geblendet – die Deckkraft bleibt über den ganzen Strich konstant.
- Nach „Autosave wiederherstellen“ blieb die Sicherung liegen und der Dialog erschien bei jedem Start erneut; der Eintrag wird jetzt nach dem Wiederherstellen entfernt.

### Bekannte Einschränkungen
- Keine Frei-Transformation ganzer Ebenen (nur Pixelverschieben), kein Magnetisch-Lasso/Klonstempel/Textur; Text wird als Pixel gerastert und ist nicht nachträglich editierbar; Filter ohne Live-Vorschau; Oberfläche nicht visuell geprüft, Android-APK nicht auf Gerät gestartet.

## [Nero Launcher 1.0.0] – Erweiterung 2026-12-26

### Hinzugefügt
- **Spiele & Programme:** eigener Tab, um Spiele und Anwendungen (`.exe`, `.lnk`, `.bat`, `.cmd`) mit optionalen Startargumenten hinzuzufügen, zu bearbeiten, als Favorit zu markieren, zu starten, zu schließen, im Ordner zu zeigen und zu entfernen; eigene Datei `extras.json`, Icon über die Windows-Shell, Startzähler und zuletzt verwendet.
- **NeroEdit** im Launcher-Manifest (7 Programme), in der Übersicht, Projektzuordnung (`.neroedit`) und Dateisuche.
- **Pfadwahl** akzeptiert für Automatisierung einen Pfad ohne Dialog; ungültige Pfade werden abgelehnt.
- **Backup** mit eindeutigem Zeitstempel und Erfolgsprüfung; Wiederherstellung nur gültiger Namen im Backups-Ordner.
- **Automatisierter Integrationstest** (`Tests/smoke/run-launcher-suite.mjs`): Installation, Start, Fenster, Schließen und Deinstallation von NeroTabelle, NeroNotizen, NeroSlides, NeroPrint, NeroCut und NeroEdit; Pfadwahl, Backup/Wiederherstellung, Dateisuche, portable NeroCut-Installation und Spiele-&-Programme-Verwaltung; vollständiges Aufräumen und Abschlussprüfung auf Reste.
- Statusfeld `windowOpen` (sichtbares Hauptfenster erkannt) neben `running`.

### Behoben (während der Tests gefunden)
- **NeroCut ließ sich über den Launcher nicht schließen:** Bei portablen Apps heißt der Entpack-Stub anders als der App-Prozess und hat zunächst kein Fenster. „Schließen“ spricht jetzt alle zugehörigen Prozessnamen an, sendet `CloseMainWindow` nur an Prozesse mit Fenster, wartet, versucht es erneut, wenn das Fenster erst während des Wartens erscheint, und beendet nur ohne Fenster (z. B. einen noch entpackenden Stub) zwangsweise.
- **Deinstallation der portablen NeroCut-Kopie schlug fehl** (`app.getPath is not a function`): lokale Variable überdeckte das Electron-`app`-Modul; Desktop-Verknüpfung wird jetzt korrekt entfernt.
- Test-Orchestrator blieb nach dem Testlauf hängen, weil gestartete Programme die geerbten Ausgabe-Pipes offen hielten (`stdio: 'ignore'`).
- Test-Orchestrator entfernt Desktop-Verknüpfungen und Reste von Testprogrammen jetzt unabhängig davon, ob der Programmordner noch existiert; vor dem Test vorhandene Verknüpfungen (z. B. eine eigene portable NeroCut-Verknüpfung) werden gesichert und danach wiederhergestellt.
- **Backup-Wiederherstellung war additiv statt ersetzend:** Nach dem Backup erstellte Einträge (KV-Werte, `extras.json`) blieben erhalten. Jetzt wird das Backup in einen Temp-Ordner entpackt, geprüft und der AppData-Ordner vollständig ersetzt; der Test prüft das mit einem nach dem Backup gesetzten Wert.
- **Pfadwahl akzeptierte beliebige Dateien als Programm:** `select-exe` prüft jetzt die Endung `.exe`; der Test versucht eine `.txt`-Datei.
- **Startfehler** gestarteter Programme (Launcher und Spiele & Programme) werden abgefangen (`child.on('error')`), statt den Hauptprozess zu beenden.
- **Schließen in Spiele & Programme** nutzt jetzt denselben Ablauf wie das Schließen installierter Programme (nur Fenster ansprechen, warten, bei Bedarf erneut versuchen, nur ohne Fenster zwangsweise beenden); toter Code entfernt.
- **Doku korrigiert:** Blend-Modi (6 statt 12), Undo-Schritte (20 statt 30), Testzahlen und Beschreibung des Backups/der Testoptionen.

### Bekannte Einschränkungen
- Reparatur/Aktualisieren sind in der aktuellen Suite nicht enthalten (früherer Test mit NeroText).
- „Beenden erzwingen“ und „Im Ordner zeigen“ sind implementiert, aber nicht automatisiert geprüft.
- Der portable NeroCut-Start dauert ca. 45–60 s, weil die 315-MB-EXE bei jedem Start entpackt wird.

## [Nero Launcher 1.0.0] – 2026-12-26

### Hinzugefügt
- Vollständige Electron-Anwendung (Windows) und Android-APK.
- Übersicht mit Programm-Kacheln, Versionen, Status, Favoriten, zuletzt verwendeten Projekten und Neuigkeiten.
- Einheitliche Projektverwaltung über alle sechs Programme (öffnen mit `--open`/`--recent`, Favoriten, entfernen, Verlauf löschen).
- Programmverwaltung: Starten, Schließen (freundlich/erzwungen), Installieren, Aktualisieren, Reparieren, Deinstallieren, Pfad wählen, im Ordner zeigen, Speicherplatz und Versionen.
- Release-Ordner-Erkennung und Auswahl; fortlaufender Status (4-Sekunden-Cache, 5-Sekunden-Aktualisierung).
- Backup und Wiederherstellung von Einstellungen, Verlauf und Autosavern als ZIP.
- Dateisuche im Nero-Dokumentordner.
- Gemeinsames Profil, Theme (Dunkel/Hell/System), Akzentfarbe, Auto-Save-Intervall, Favoriten.
- Android: Erkennung installierter Nero-Apps und Start über die Android-Bridge.
- Automatisierter Smoke-/Integrationstest (siehe `Tests/smoke`).

### Behoben (während der Tests gefunden)
- NSIS-Installer startete die App nach stiller Installation ungewollt (`runAfterFinish: false`).
- Prozesserkennung in der verpackten App auf PowerShell umgestellt.
- Versionsvergleich normalisiert (`1.0.0.0` = `1.0.0`).
- Interne Testvariablen werden nicht mehr an gestartete Programme vererbt.
- Reparatur/Aktualisierung entfernt bei installierter App zuerst sauber die alte Version und installiert frisch (umgeht NSIS-In-Place-Updateproblem), mit Erfolgskontrolle.

### Bekannte Einschränkungen
- Programmverwaltung und Backup nur unter Windows; auf Android ist die Installation manuell per APK vorgesehen.
- Das Installationsprogramm signiert nicht (SmartScreen-Hinweis möglich).
- Die Installer-Reparatur ist als „deinstallieren + neu installieren“ umgesetzt; Einstellungen/Dokumente bleiben erhalten.

## [NeroText 1.0.0] – 2026-12-26
- Rich-Text-Editor: Schriftart, Größe, Farbe, Fett/Kursiv/Unterstrichen/Durchgestrichen, Ausrichtung, Zeilen-/Absatzabstand, Formatvorlagen, Überschriften, Listen, Einzug, Tabellen (Zeilen/Spalten), Bilder, Linien, Seitenumbruch, Undo/Redo.
- Kopf-/Fußzeile, Seitenzahlen, Seitenformat/-ränder, paginierte Vorschau, PDF-Export, Inhaltsverzeichnis, Suchen/Ersetzen, Kommentare, Änderungsverfolgung (annehmen/ablehnen), Autosave mit Wiederherstellung, Verlauf, Startargumente.
- Eigenes Format `.nerotext`; DOCX-Export und -Import (OOXML); System-Rechtschreibprüfung (Chromium).
- Bekannte Einschränkungen: kein Diagramm-Import aus `.nerochart.json`; DOCX-Import ohne Nummerierungsdefinitionen/Kopf-/Fußzeilen/Kommentare; TOC-Einträge nicht klickbar; Änderungsverfolgung deckt nicht jede Sonderaktion ab.

## [NeroTabelle 1.0.0] – 2026-12-26
- Formel-Engine mit Bezügen, Bereichen, Blattbezügen, Operatoren, Zykluserkennung, Fehlerwerten und ca. 45 deutschen/englischen Funktionen (SUMME, MITTELWERT, WENN, SVERWEIS, XVERWEIS, WVERWEIS, RANG, SUMMEWENN, ZÄHLENWENN, WENNFEHLER, Text-/Mathe-/Datumsfunktionen u. a.).
- Raster mit Bereichsauswahl, Tastatur-/Formelbearbeitung, Kopieren/Einfügen (intern + TSV), Undo/Redo, Formatierung, Rahmen, Zahlenformate, Spalten-/Zeilengröße, Verbinden, Einfügen/Löschen.
- Sortieren, AutoFilter, bedingte Formatierung, Datenvalidierung, Diagramme (Balken/Linie/Kreis, Export `.nerochart.json`/SVG/PNG, Import), Pivot-Tabellen.
- `.nerotabelle`, XLSX-Import/-Export, CSV, Druckansicht/PDF, Autosave, Verlauf, Startargumente.
- Bekannte Einschränkungen: Formeln werden bei Sortieren/Strukturänderungen nicht automatisch angepasst; „Außenrahmen“ wirkt pro Zelle; XLSX-Import ohne geteilte Formeln/Diagramme/Pivots/Validierung.

## [NeroNotizen 1.0.0] – 2026-12-26
- Notizbücher, verschachtelte Abschnitte, unbegrenzt viele Seiten; freie Notizfläche mit Textblöcken (Formatierung), Bildern, editierbaren Tabellen, Checklisten, Anhängen, internen Links und URLs.
- Verschieben/Skalieren per Pointer (Touch), Duplizieren, Ebenen, Undo/Redo.
- Zeichnen mit Stift, Textmarker und Radierer, Farben/Stärken, glatte Linien, Touch-/Stift-fähig.
- 7 Seitenvorlagen, Tags und Tag-Filter, Volltextsuche über alle Notizbücher, PDF-/HTML-Export.
- `.neronotizen` (ZIP mit Assets), Öffnen/Import, Autosave, Verlauf, Startargumente.
- Nicht implementiert: optionale lokale Netzwerk-Synchronisation (bewusst weggelassen, keine Attrappe).

## [NeroSlides 1.0.0] – 2026-12-26
- Folienverwaltung mit 6 Layouts, Miniaturen, Übersicht (Sorter), Duplizieren/Löschen/Umordnen.
- Editor mit Textbearbeitung und Formatierung, 6 Formen, Bildern, Tabellen, Diagrammen (gemeinsamer SVG-Renderer), Verschieben/Skalieren/Drehen, Ebenen, Deckkraft, Undo/Redo.
- 5 Vorlagen/Design-Paletten + eigene Farben, Animationen (Erscheinen/Einblenden/Hereinfliegen) und Übergänge (Fade/Slide/Zoom).
- Präsentationsmodus mit Vollbild und schrittweisem Aufdecken, Referentenansicht (Notizen, nächste Folie, Timer), Notizen-Ansicht.
- PDF-Export, PPTX-Export/-Import, Import aus `.nerotext` (Gliederung) und `.nerochart.json`; Autosave, Verlauf, Startargumente.
- Bekannte Einschränkungen: PPTX-Import ohne Gruppen/SmartArt/OLE/Medien; native PPTX-Diagramme nur über zwischengespeicherte Werte; Prüfung gegen echtes PowerPoint steht aus.

## Bestandsprojekte (unverändert übernommen)
- **NeroCut 0.3.1** (Windows, portable) und Android 0.1.1 – Quellcode und Releases unverändert; Backup in `Backups/`.
- **NeroPrint 1.1.0** (Windows-Installer, Android-APK) – Quellcode und Releases unverändert; Backup in `Backups/`.
- Beide sind im Launcher eingetragen, werden als installiert/portabel erkannt und lassen sich starten.
