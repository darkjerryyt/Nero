# Installation und Bedienung

## Windows

### Voraussetzungen

Windows 10/11 x64. Keine Internetverbindung nötig.

### Empfohlener Weg über den Nero Launcher

1. `Releases/Windows/NeroLauncher-Setup-1.0.0.exe` doppelt anklicken. Der Installer installiert
   ohne Rückfragen nach `%LOCALAPPDATA%\Programs\...` und legt Verknüpfungen auf Desktop und im
   Startmenü an. (Die Installer sind nicht mit einem gekauften Zertifikat signiert; Windows
   SmartScreen kann deshalb nachfragen → „Weitere Informationen“ → „Trotzdem ausführen“.)
2. Nero Launcher öffnen. Der Launcher findet die Release-Pakete automatisch unter
   `NeroEcosystem/Releases/Windows`. Falls nicht: Tab **Programme** → **Ordner wählen** → auf
   `Releases/Windows` zeigen.
3. Im Tab **Programme** bei NeroText, NeroTabelle, NeroNotizen, NeroSlides, NeroEdit und NeroPrint auf
   **Installieren** klicken. NeroCut ist portabel und wird per **Installieren** als Kopie nach
   `%LOCALAPPDATA%\Programs\NeroCut` übernommen (Desktop-Verknüpfung inklusive) oder direkt aus
   dem Release-Ordner gestartet. Hinweis: Die portable NeroCut-Datei ist ca. 315 MB groß und wird bei
   jedem Start in einen Temp-Ordner entpackt; bis zum ersten Fenster dauert es daher etwa 45–60 s.
4. **Starten**, **Schließen**, **Aktualisieren**, **Reparieren** (Programmdateien neu installieren,
   Einstellungen und Dokumente bleiben erhalten) und **Deinstallieren** stehen pro Programm bereit.
5. Tab **Spiele & Programme**: eigene Spiele oder Anwendungen über **Hinzufügen** auswählen
   (EXE, Verknüpfung, BAT/CMD), optional Startargumente (z. B. `"Zwei Worte" --demo`), Art Spiel/
   Programm und Favorit festlegen. Karten bieten **Starten**, **Schließen**, **Bearbeiten**,
   **Im Ordner zeigen** und **Entfernen** (die Datei selbst bleibt erhalten).

Direktinstallation ohne Launcher: beliebigen `*-Setup-*.exe` installieren (stille Installation mit
`/S`, z. B. `NeroText-Setup-1.0.0.exe /S`). NeroCut ist eine einzelne portable EXE.

Deinstallation ohne Launcher: Windows-Einstellungen → Apps → das jeweilige Nero-Programm →
Deinstallieren. NeroCut (portable Kopie) über den Launcher deinstallieren.

### Dateizuordnungen

Die Installer registrieren Dateizuordnungen: `.nerotext`, `.docx` (NeroText), `.nerotabelle`,
`.xlsx`, `.csv` (NeroTabelle), `.neronotizen` (NeroNotizen), `.neroslides`, `.pptx` (NeroSlides),
`.neroedit` (NeroEdit, zusätzlich PNG/JPG/WebP/BMP/GIF zum Öffnen).
Verknüpfungen für die Bestandsapps NeroCut/NeroPrint bleiben unverändert.

### Wo liegen die Daten?

| Inhalt | Ort |
| --- | --- |
| Gemeinsame Einstellungen, Verlauf, Autosaver | `%APPDATA%\NeroEcosystem\` |
| Neue Dokumente (Standardvorschlag beim Speichern) | `Dokumente\NeroEcosystem\<App>` |
| Backups des Launchers | `Dokumente\NeroEcosystem\Backups\` |
| Daten von NeroCut / NeroPrint | unverändert an ihren bisherigen Orten |

### Backup und Wiederherstellung

Launcher → Tab **Backup** → **Backup jetzt erstellen** sichert Einstellungen, Favoriten, Verlauf
und Autosaver aller Nero-Anwendungen als ZIP nach `Dokumente\NeroEcosystem\Backups`.
**Wiederherstellen** spielt ein gewähltes ZIP zurück (vorher alle Nero-Apps schließen).
Projektdateien selbst werden nicht ins Backup aufgenommen – sie liegen als normale Dateien in
`Dokumente\NeroEcosystem` und können zusätzlich manuell kopiert werden.

### Einstellungen

Launcher → **Einstellungen**: Anzeigename, Theme (Dunkel/Hell/System), Akzentfarbe (Standard
`#00FF00`), Auto-Save-Intervall, Verlaufslimit, Favoriten. Die Einstellungen gelten für alle
neuen Nero-Anwendungen (gemeinsames Profil in `platform.json`). Die Apps haben zusätzlich eigene
Einstellungsdialoge für Design und Dokumentoptionen.

## Android

### Installation

1. APK aus `Releases/Android` auf das Gerät übertragen (USB, Dateifreigabe oder Download).
2. Auf dem Gerät antippen. Android fragt nach der Erlaubnis, Apps aus dieser Quelle zu installieren
   → erlauben. Mindestens Android 8.0 (API 26) erforderlich.
3. Für den Launcher: `NeroLauncher-1.0.0-android.apk` installieren; er zeigt, welche Nero-Apps
   installiert sind, und öffnet sie. Eigene Programme installieren: jeweilige APK antippen.

Die APKs sind mit einem Debug-Schlüssel signiert (kein Play-Store-Upload vorgesehen). Ein
manuelles Update erfolgt durch Installieren der neueren APK über die alte.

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
Launcher-End-to-End-Verwaltung), aber nicht visuell durchgeklickt; DOCX/XLSX/PPTX wurden nur
gegen die eigenen Implementierungen getestet, nicht gegen Microsoft Office.
