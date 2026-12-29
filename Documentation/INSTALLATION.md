# Installation und Bedienung – NERO ECOSYSTEM 2.0

> **Nero Launcher 2.7.0 (aktuell, veröffentlicht am 29.12.2026):** `Releases/Windows/NeroLauncher-Setup-2.7.0.exe` (102.134.653 Bytes, SHA-256 `7f2b9bb1d08e5eda74497b6d3183735584b72550417bebb361d33d6c6f4a337e`). Im selben Stand neu: **NeroLight 1.0.0** (`Releases/Windows/NeroLight-Setup-1.0.0.exe`, 101.997.192 Bytes, SHA-256 `fccb9d47cf0ff18ab75ad6cf0f8bda9589f1ed71aac3fb0c093a31899103d2e7`) – Lichtsteuerung für Govee (LAN und Cloud), WLED, Philips Hue und Home Assistant, Details `Documentation/NEROLIGHT.md`. Der Update-Stand umfasst 17 aktuelle Pakete und 13 Vorgängerversionen (31 Assets inklusive `updates.json`, 3,05 GiB) und ist im GitHub-Release veröffentlicht; der Launcher lädt beide Installer direkt über das Manifest. Die Update-Quelle bleibt voreingestellt: GitHub Releases, `https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json` (Release `https://github.com/darkjerryyt/Nero/releases/tag/updates`); fehlende Programme lassen sich im Update-Center herunterladen. Launcher 2.2.0 bis 2.5.0 nutzten die frühere Freebuff-Adresse (`https://nero-update-portal-64gh6w.freebuff.site/updates.json`); sie leitet seit 29.12.2026 auf GitHub Releases um, deshalb erhalten auch diese Launcher ihre Updates ohne Neuinstallation. Ab 2.6.0 ersetzt der Launcher eine gespeicherte alte Freebuff-Standardadresse automatisch. Installer sind unsigniert – SmartScreen ggf. über „Weitere Informationen“ → „Trotzdem ausführen“ bestätigen.
>
> **NeroControl 1.1.0:** `Releases/Windows/NeroControl-Setup-1.1.0.exe` (102.016.101 Bytes, SHA-256 `c1f2d216068d1fbd6dd9eab39c937d9a9cbf97af6c7cebc146470ae5ea0e2e0d`) ersetzt 1.0.0. Für den virtuellen Controller ist der separat installierte ViGEmBus-Treiber nötig (nicht gebündelt; Status und Deinstallation zeigt NeroControl unter „Virtueller Controller“). HidHide ist optional und nicht mitgeliefert.
>
> **NERO GAMING SUITE (2.1.0, Dezember 2026):** Zusätzlich zu den bestehenden Programmen gibt es
> sieben eigenständige Gaming-Installer in `Releases/Windows/`:
> `NeroControl-Setup-1.0.0.exe`, `NeroMonitor-Setup-1.0.0.exe`, `NeroPing-Setup-1.0.0.exe`,
> `NeroInput-Setup-1.0.0.exe`, `NeroGameHub-Setup-1.0.0.exe`, `NeroStorage-Setup-1.0.0.exe`,
> `NeroReplay-Setup-1.0.0.exe` sowie `NeroLauncher-Setup-2.2.0.exe` (Vorgänger 2.1.0 bleibt als Rollback). Installation direkt starten
> (still mit `/S`; in Git Bash `MSYS2_ARG_CONV_EXCL='*'` setzen) oder über den Launcher unter
> **GAMING** verwalten. Ziel: `%LOCALAPPDATA%\Programs\<Name>\`; Einstellungen/Profile liegen in
> `%APPDATA%\NeroEcosystem`, Statusdateien unter `%APPDATA%\NeroEcosystem\gaming\state\`.
> Deinstallation über Windows-Einstellungen → Apps oder
> `Uninstall <Name>.exe /S`. Gaming-APKs werden in diesem Release nicht angeboten. SHA-256-Werte:
> `Releases/SHA256SUMS.txt` und `Documentation/NERO-GAMING-RELEASE-MANIFEST.md`.

## Windows

### Voraussetzungen

Windows 10/11 x64. Keine Internetverbindung nötig.

### Empfohlener Weg über den Nero Launcher

1. `Releases/Windows/NeroLauncher-Setup-2.7.0.exe` doppelt anklicken. Der Installer installiert
   ohne Rückfragen nach `%LOCALAPPDATA%\Programs\nerolauncher` und legt Verknüpfungen auf Desktop
   und im Startmenü an. (Die Installer sind nicht mit einem gekauften Zertifikat signiert; Windows
   SmartScreen kann deshalb nachfragen → „Weitere Informationen“ → „Trotzdem ausführen“.)
2. Nero Launcher öffnen. Der Launcher findet die Release-Pakete automatisch unter
   `NeroEcosystem/Releases/Windows`. Falls nicht: **Einstellungen → Standard-Speicherorte** oder
   **Programme → Ordner wählen** → auf `Releases/Windows` zeigen.
3. **PC-Erkennung (NERO PC Discovery):** Beim Aktualisieren oder Neuinstallieren zuerst
   **PC-Erkennung → Scan starten**. Der Schnellscan prüft Windows-Installationsinformationen,
   bekannte Installationsordner, Desktop-/Startmenü-Verknüpfungen und Installationspakete. Optional:
   erweiterter Laufwerksscan (Systemlaufwerk, weitere fest verbaute Laufwerke) und zusätzliche
   Ordner. Gefundene Programme werden nur vorgeschlagen; **„In Launcher übernehmen“** registriert
   einen bestätigten Programmpfad, ohne Dateien zu ändern oder Programme zu installieren.
4. **Update-Center:** Zeigt je Programm und für den Launcher selbst Version, Paket, Prüfsumme aus
   `SHA256SUMS.txt`, Rollback-Kandidaten und Changelog. **Nach Updates suchen**, **Update
   installieren**, **Alle aktualisieren** (ohne Launcher-Selbstupdate), **Prüfsumme prüfen**,
   **Rollback** auf eine frühere Version im Release-Ordner, **Launcher-Installer öffnen**.
   Abweichende Prüfsummen brechen Update oder Rollback ab. Der Update-Verlauf liegt in
   `%APPDATA%/NeroEcosystem/update-log.json`.
5. **Programme** (oder eine Programmseite): bei NeroText, NeroTabelle, NeroNotizen, NeroSlides,
   NeroEdit und NeroPrint auf **Installieren** klicken. NeroCut ist portabel und wird per
   **Installieren** als Kopie nach `%LOCALAPPDATA%\Programs\NeroCut` übernommen
   (Desktop-Verknüpfung inklusive) oder direkt aus dem Release-Ordner gestartet. Hinweis: Die
   portable NeroCut-Datei ist ca. 315 MB groß und wird bei jedem Start in einen Temp-Ordner
   entpackt; bis zum ersten Fenster dauert es daher etwa 45–60 s.
6. **Starten**, **Schließen** (bei Bedarf **Beenden erzwingen**), **Aktualisieren**, **Reparieren**
   (Programmdateien neu installieren, Einstellungen und Dokumente bleiben erhalten) und
   **Deinstallieren** stehen pro Programm und auf der Programmseite bereit.
7. **Spiele & Programme:** eigene Spiele oder Anwendungen über **Hinzufügen** auswählen
   (EXE, Verknüpfung, BAT/CMD), optional Startargumente (z. B. `"Zweite Worte" --demo`), Art
   Spiel/Programm und Favorit festlegen. Karten bieten **Starten**, **Schließen**, **Bearbeiten**,
   **Im Ordner zeigen** und **Entfernen** (die Datei selbst bleibt erhalten).
   **PC scannen** sucht Startmenü-/Desktop-Verknüpfungen und die Windows-Registry nach Spielen und
   Programmen; die Funde werden als Liste mit Auswahlfeldern angeboten („Bereits vorhanden“ wird
   übersprungen). Der Scan liest nur und startet nichts; übernommen wird erst auf Klick.

Direktinstallation ohne Launcher: beliebigen `*-Setup-*.exe` installieren (stille Installation mit
`/S`, z. B. `NeroText-Setup-2.0.0.exe /S`). NeroCut ist eine einzelne portable EXE. Die
1.0.0-Installer bleiben als Rollback-Kandidaten in `Releases/Windows`.

Deinstallation ohne Launcher: Windows-Einstellungen → Apps → das jeweilige Nero-Programm →
Deinstallieren. NeroCut (portable Kopie) über den Launcher deinstallieren.

### Dateizuordnungen

Die Installer registrieren Dateizuordnungen: `.nerotext`, `.docx` (NeroText), `.nerotabelle`,
`.xlsx`, `.ods`, `.csv`, `.tsv`, `.txt`, `.json`, `.xml` (NeroTabelle; im Launcher-Manifest
ergänzt), `.neronotizen` (NeroNotizen), `.neroslides`, `.pptx` (NeroSlides), `.neroedit` (NeroEdit,
zusätzlich PNG/JPG/WebP/BMP/GIF zum Öffnen). Verknüpfungen für die Bestandsapps NeroCut/NeroPrint
bleiben unverändert.

### Wo liegen die Daten?

| Inhalt | Ort |
| --- | --- |
| Gemeinsame Einstellungen, Verlauf, Autosaver | `%APPDATA%\NeroEcosystem\platform.json`, `kv\` |
| Launcher-Einstellungen, Update-Verlauf | `%APPDATA%\NeroEcosystem\launcher.json`, `update-log.json` |
| Spiele & Programme | `%APPDATA%\NeroEcosystem\extras.json` |
| NeroLight-Konfiguration (Zugangsdaten, Hosts, Auswahl) | `%APPDATA%\NeroEcosystem\NeroLight\config.json` |
| Neue Dokumente (Standardvorschlag beim Speichern) | `Dokumente\NeroEcosystem\<App>` |
| Backups des Launchers | `Dokumente\NeroEcosystem\Backups\` |
| Daten von NeroCut / NeroPrint | unverändert an ihren bisherigen Orten |

### Backup und Wiederherstellung

Launcher → **Backup** → **Backup erstellen** sichert Einstellungen, Favoriten, Verlauf,
Anwendungsdaten und Extra-Einträge als ZIP nach `Dokumente\NeroEcosystem\Backups`.
**Wiederherstellen** spielt ein gewähltes ZIP zurücksetzend ein (vorher alle Nero-Apps schließen).
In **Einstellungen → Backup-Einstellungen** lässt sich ein automatisches Backup nach Tagen
aktivieren. Projektdateien selbst werden nicht ins Backup aufgenommen – sie liegen als normale
Dateien in `Dokumente\NeroEcosystem` und können zusätzlich manuell kopiert werden.

### Einstellungen

Launcher → **Einstellungen**:

- **Profil & Sprache:** Anzeigename (lokal), Sprache derzeit nur Deutsch (weitere geplant).
- **Design & Themes:** Dunkel, Hell, System; Akzentfarbe (Standard `#00FF00`).
- **Startverhalten:** Splashscreen, Startseite, Autostart mit Windows.
- **Updateverhalten:** manuell / täglich / wöchentlich, optional Auto-Installation (nur bei Plan).
- **Benachrichtigungen:** Windows-Benachrichtigungen an/aus.
- **Standard-Speicherorte:** Dokumente, Konfiguration, Release-Ordner.
- **Scan-Einstellungen:** erweiterter Scan als Vorschlag, zusätzliche Ordner.
- **Backup-Einstellungen:** automatisches Backup, Intervall (1–90 Tage), Backup-Ordner.
- **Datenschutz:** Übersicht aller lokalen Daten und Regeln.
- **Geräteübersicht:** Hostname, System, CPU, RAM, Laufwerk.

Die Apps haben zusätzlich eigene Einstellungsdialoge für Design und Dokumentoptionen.

## Android

### Installation

1. APK aus `Releases/Android` auf das Gerät übertragen (USB, Dateifreigabe oder Download).
2. Auf dem Gerät antippen. Android fragt nach der Erlaubnis, Apps aus dieser Quelle zu installieren
   → erlauben. Mindestens Android 8.0 (API 26) erforderlich.
3. `NeroLauncher-2.0.0-android.apk` installieren; er zeigt, welche Nero-Apps installiert sind, und
   öffnet sie. Weitere Apps: `NeroText-2.0.0-android.apk`, `NeroTabelle-2.0.0-android.apk`,
   `NeroNotizen-2.0.0-android.apk`, `NeroSlides-2.0.0-android.apk` (sowie die Bestands-APKs).
4. Aktualisierungen: neuere APK über die alte installieren. Die Windows-Funktionen
   (Installer-Verwaltung, PC-Erkennung, Update-Center, Backup, Autostart) sind auf Android bewusst
   nicht verfügbar.

Die APKs sind mit einem Debug-Schlüssel signiert (kein Play-Store-Upload vorgesehen).

### Bedienung und Speicherung

- Touch-optimierte Oberflächen (größere Schaltflächen, umbrechende Werkzeugleisten).
- Speichern/Öffnen über die Android-Dateiauswahl; gespeicherte Dateien landen in `Download/<Unterordner>`
  (in den Apps teils mit Unterordner, z. B. `Download/Nero`). Auf Android 10+ über den Medienspeicher
  ohne Speicherberechtigung; auf Android 8/9 fragt die App beim ersten Speichern nach der
  Speicherberechtigung.
- Teilen: In den Apps Export/Teilen → Android-Teilen-Menü.
- PDF: PDF-Export öffnet auf Android den System-Druckdialog; dort „Als PDF speichern“ wählen.
- Alle Inhalte bleiben lokal. Es gibt keine Cloud und keine Anmeldung.
- Der Android-Launcher zeigt den Verlauf des Launchers selbst und den Installationsstatus der
  Apps; die Verlaufseinträge der einzelnen Apps werden aus technischen Gründen (getrennte
  WebView-Speicher je App) nicht in den Launcher gespiegelt.

## Bekannte Einschränkungen

Siehe `FEATURE-MATRIX.md` und `TEST-REPORT.md`. Kurz: Android wurde nicht auf echtem Gerät
getestet; die Windows-Oberflächen wurden automatisiert (Build, unsichtbarer Start, Logiktests,
Launcher-Smoke, Launcher-End-to-End-Verwaltung), aber nicht visuell durchgeklickt;
DOCX/XLSX/PPTX/ODT wurden nur gegen die eigenen Implementierungen getestet, nicht gegen Microsoft
Office oder LibreOffice.
