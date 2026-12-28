# NeroControl 1.1.0 – Controller-Kalibrierung und systemweite Stick-Drift-Korrektur

Stand: 28.12.2026 · Programm: NeroControl 1.1.0 (Erweiterung von 1.0.0, keine Neuentwicklung) · Installer: `Releases/Windows/NeroControl-Setup-1.1.0.exe` (102.016.101 Bytes, SHA-256 `c1f2d216068d1fbd6dd9eab39c937d9a9cbf97af6c7cebc146470ae5ea0e2e0d`)

## 1. Technische Umsetzung

### 1.1 Ablauf der systemweiten Korrektur

1. **Quelle:** Der Originalcontroller wird im Renderer über die Chromium-Gamepad-API gelesen (bestehende Erkennung aus 1.0.0). Der eigene virtuelle Controller wird über seinen XInput-Slot (`userIndex`) aus der Quellenliste gefiltert (`filterSourcePads`), damit keine Rückkopplung und keine Doppelquelle entsteht.
2. **Korrektur:** Pro Bericht (~60 Hz, alle 16 ms) rechnet der Renderer mit dem aktiven Profil: Mittelpunkt-Offset X/Y, innere Deadzone X/Y (statisch oder dynamisch), Außen-Deadzone, Sensitivitätskurve (linear/exponentiell/weich), Anti-Deadzone und Trigger-Deadzone/-Kurve. Die Y-Achse wird für XInput invertiert (Gamepad-API: positiv unten, XInput: positiv oben). Buttons werden auf XUSB-Bits abgebildet, Trigger auf 0–255.
3. **Ausgabe:** Der Main-Prozess sendet den Bericht per IPC an den Helfer `NeroViGEmBridge.exe` (C#, .NET Framework 4, x64, 12,8 KB, im Installer unter `resources/NeroViGEmBridge.exe`). Der Helfer spricht direkt mit dem installierten ViGEmBus-Treiber über die dokumentierten IOCTLs (`IOCTL_VIGEM_CHECK_VERSION`, `IOCTL_VIGEM_PLUGIN_TARGET`, `IOCTL_VIGEM_WAIT_DEVICE_READY`, `IOCTL_XUSB_GET_USER_INDEX`, `IOCTL_XUSB_SUBMIT_REPORT`, `IOCTL_VIGEM_UNPLUG_TARGET`). Er erstellt einen virtuellen Xbox-360-Controller (XUSB/XInput) und aktualisiert ihn.
4. **Sicherheitsnetze:**
   - **Not-Aus:** Button in der Oberfläche und globales Kürzel `Strg+Alt+F12` (Electron `globalShortcut`, nur registriert, solange der virtuelle Controller aktiv ist).
   - **Absturz/Fallback:** Helfer liest stdin; bei EOF (Elternprozess beendet), `stop` oder 4 s ohne Lebenszeichen (Watchdog) unpluggt er den Controller und beendet sich. Schließt Windows ein Bus-Handle, entfernt der Treiber die virtuellen Geräte automatisch. Die Originaleingabe bleibt direkt nutzbar.
   - **Hängende Eingaben:** Der Main-Prozess sendet alle 500 ms ein Lebenszeichen (`ping`); liefert der Renderer > 1,5 s keine Berichte, wird ein neutraler Bericht (alle Tasten/Trigger/Achsen 0) gesendet.
   - **Quellenfilter:** XInput-Slot des virtuellen Geräts wird aus der Gamepad-API-Quellenliste entfernt.
   - **Hintergrundbetrieb (Audit-Fix):** `NeroControl` setzt `backgroundThrottling: false` für das Fenster sowie die Chromium-Schalter `disable-background-timer-throttling`, `disable-renderer-backgrounding` und `disable-backgrounding-occluded-windows`. Gamepad-Polling und Sendeintervall laufen dadurch auch bei minimiertem/verdecktem Fenster weiter, wenn ein Spiel im Vordergrund ist. Geprüft: Electron-Smoke besteht 20/20 **ohne** diese Schalter auf der Kommandozeile.
   - **Helfer-Sitzungen (Audit-Fix):** Jeder Helferprozess hat einen eigenen Sitzungszustand; ein alter Prozess kann einen sofortigen Neustart nicht mehr stören. Bei IOCTL-Timeout wird die ausstehende E/A mit `CancelIoEx` abgebrochen und abgeschlossen, bevor Overlapped-Struktur und Event freigegeben werden. `CreateTarget` bricht bei Timeout von `WAIT_DEVICE_READY` oder Fehler von `XUSB_GET_USER_INDEX` ab und steckt das Gerät wieder ab.

### 1.2 Erweiterte Drift-Kalibrierung (Kernlogik in `src/core/control.ts`)

- **Automatische Ruhe-Kalibrierung** über 2–6 Zeitabschnitte je 2 s (`analyzeRestCalibration`): Mittellage, Offset je Achse, Rauschen (RMS X/Y/gesamt), Streuung, maximaler Ausschlag, Stabilität der Abschnittsmittel (Drift-Konsistenz), Konfidenz.
- **Erkennung:**
  - **Konstante Drift:** Offset ≥ 0,03 und Abschnittsmittel stabil (Konsistenz ≥ 0,6); bei nur einem Abschnitt Offset ≥ 0,06 und RMS ≤ 0,015.
  - **Zufälliges Rauschen:** RMS ≥ 0,015 oder Maximalabweichung ≥ 0,06.
  - **Ungleichmäßiges X/Y-Verhalten:** Anisotropie der Rausch-RMS ≥ 1,8 bei Achsen-RMS ≥ 0,008.
  - **Mehrfachbefund (mixed)** bei mindestens zwei Auffälligkeiten; sonst `clean`; zu wenige Messwerte → `insufficient`.
- **Empfehlung:** Mittelpunkt-Offset X/Y, Deadzone X/Y getrennt (max. 0,06 + 1,5·|Mittelwert| + 3·RMS, begrenzt 0,05–0,40), dynamische Deadzone (empfohlen bei Rauschen) mit max. Erweiterung 3·RMS (0,02–0,20) und Rauschwert.
- **Dynamische Deadzone:** `effectiveDeadzone` = innere Deadzone + min(`dynamicDeadzoneMax`, 3 · `noiseEstimate`) je Achse; wirkt in Vorschau, virtueller Ausgabe und Validierung. Alte Profile ohne diese Felder bleiben gültig und werden mit Standardwerten ergänzt.
- **Vorher/Nachher-Vergleich:** `compareCorrection` rechnet dieselben Ruhemesswerte mit „Roh“ (keine Korrektur) und der empfohlenen Kalibrierung: Offset, RMS, Maximalausgabe, Anteil Ausgabe in Deadzone, prozentuale Reduktion.
- **Bewegungsbereich:** 5-s-Test (`analyzeMovementRange`) mit Hub X/Y, Symmetrie (Asymmetrie), X/Y-Balance und Bewertung „Gleichmäßig / Ungleichmäßig / Bewegung unvollständig“; Mittelpunkt aus min/max kann ins Profil übernommen werden.
- **Kalibrierungsprofile:** Empfehlungen in das aktive Profil übernehmen oder als neues Profil speichern (lokal, Import/Export über bestehende Profilverwaltung).

### 1.3 Oberfläche (Nero-Design: Graphit/Anthrazit, Weiß, `#00FF00`)

Bereiche: **Übersicht, Drift-Diagnose, Kalibrierung, Virtueller Controller, Profile, Gerätetest, Einstellungen.**
Bestehende Funktionen (Button-/Trigger-/Vibrations-/Gyro-/Latenztests, Spielintegration, Verlauf, Diagnose, PnP) bleiben erhalten und sind in „Gerätetest“ (Untertabs) bzw. „Einstellungen“ und „Profile“ (Spielintegration) gruppiert.

- **Live-Visualisierung:** zwei große Stick-Diagramme nebeneinander – links Originalcontroller (Rohdaten), rechts korrigierte Ausgabe. Enthalten: Mittelpunkt, aktuelle Position, Deadzone-Ellipse X/Y, Bewegungsradius, Drift-Richtungspfeil, Verlauf, Live-Werte X/Y/|r|/Winkel, wirksame Deadzone, Drift-Richtung. Umschaltbar linker/rechter Stick. Die Daten stammen live aus der Gamepad-API (Simulation klar gekennzeichnet).
- **Virtueller Controller:** Treiberstatus (ViGEmBus-Version/Dienst/Gerät/Lizenz), Helferstatus, HidHide-Status, Start/Deaktivieren/Not-Aus, XInput-Slot, Quellgerät, gesendete Berichte, Zuordnung und Sicherheitshinweise, Deinstallation über Windows-Ablauf oder App-Liste.
- **Kalibrierung:** Ruhe-Kalibrierung mit Zeitabschnitten, Ergebnispanels je Stick, Empfehlungen, Vorher/Nachher, Zeitabschnittstabelle, Bewegungsbereich-Test, dynamische Deadzone, Kurvenvorschau.
- **Profile:** Kurvenvorschau links/rechts, neue Felder (Mittelpunkt, dynamische Deadzone, Rauschwert), Untertab Spielintegration; Import/Export unverändert.
- **Einstellungen:** Auto-Aktivierung, Simulationsmodus, Sicherheitsübersicht, Diagnoseexport, Verlauf, Firmware-/PnP-Informationen.

### 1.4 Dateien (Auswahl)

- `Apps/NeroControl/src/core/control.ts` + `control.test.ts`: erweiterte Kernlogik, XUSB-Bericht, Quellenfilter, 32 Tests.
- `Apps/NeroControl/src/App.tsx`: neue Bereiche, Live-Visualisierung, Kalibrierungsabläufe, virtueller Controller, Einstellungen.
- `Apps/NeroControl/src/components/visuals.tsx`: `StickDiagram`, `CurvePreview`; `styles.css`: neue Darstellung.
- `Apps/NeroControl/electron/virtual-controller.cjs`: IPC, Treiberstatus, Helfersteuerung, Heartbeat, Not-Aus, Deinstallation.
- `Apps/NeroControl/native/NeroViGEmBridge.cs` + `Tools/build-vigem-bridge.ps1`: Helferquelle und Build (csc.exe, .NET Framework 4).
- `Apps/NeroControl/electron-builder.yml`: `extraResources` für `NeroViGEmBridge.exe`.
- `Tests/smoke/vigem-bridge-check.js`, `vigem-xinput-read.ps1`, `nerocontrol-1.1-eval.js`.

## 2. Geprüfte Technologien und Lizenzen

| Technologie | Status / Lizenz | Bewertung |
| --- | --- | --- |
| **ViGEmBus** (Nefarius, 1.22.0) | BSD-3-Clause; Projekt am 2.11.2023 archiviert/„retired“ (Trademark-Konflikt), letzte Version 1.22.0 für Windows 10/11 x64 | **Verwendet.** Signierter, auf dem Test-PC bereits installierter Treiber; keine Neuinstallation durch NeroControl. Reif und ohne Zusatzabhängigkeit, aber nicht mehr gepflegt. |
| **ViGEmClient-Protokoll** | MIT | **Verwendet** als dokumentierte IOCTL-Schnittstelle, in eigenem C#-Helfer nachgebildet (keine native Node-Abhängigkeit, keine neuen npm-Pakete). `node-vigem`/`vigemclient` (MIT) benötigen native Build-Tools und sind älter; deshalb nicht eingebunden. |
| **Windows GameInput** | Microsoft-API | **Nicht verwendet.** Öffentlich dokumentiert als Eingabe-Lese-API (Nachfolger von XInput/DirectInput); keine dokumentierte öffentliche Schnittstelle zum Erzeugen virtueller Controller. |
| **Virtual HID Framework (VHF)** | Windows-Kernel-Framework | **Nicht verwendet.** Eigener Kernel-/UMDF-Treiber mit Signatur und Installation nötig; widerspricht „keine unsicheren/undokumentierten Treiber, keine automatische Installation“. |
| **LizardByte libvirtualhid / Virtual HID Driver** | Client MIT; Windows-Treiber quelloffen verfügbar mit kostenpflichtiger Lizenz für Gamepad-Erstellung (Jahres-/Einmallizenz) | **Nicht verwendet** (Kosten-/Lizenzabhängigkeit, zusätzlicher Dienst/Treiber). |
| **HIDMaestro** | MIT (C#/WinRT, 2026) | **Nicht verwendet** (kein Bedarf an Geräteidentitäts-Emulation; zusätzliche Abhängigkeit). |
| **Estrade Gamepad / LuminalVGBus** | ViGEmBus-Nachfolger/Fork, sehr neu bzw. Alpha/unsigniert | **Nicht verwendet** (Reife/Signatur unklar, nicht installiert). |
| **HidHide** (Nefarius) | Separates, nicht mitgeliefertes Tool | **Nur erkannt/dokumentiert.** Wird benötigt, um das Originalgerät für Spiele auszublenden; NeroControl installiert es nicht automatisch. |

**Fazit:** ViGEmBus ist der einzige Treiber, der bereits signiert und auf dem Zielsystem vorhanden ist; er wird ohne Installation/Bundling genutzt. Langfristig ist wegen der Archivierung ein Wechsel auf einen gepflegten Nachfolger (z. B. eines der oben genannten Projekte) oder eine andere dokumentierte Schnittstelle zu prüfen.

## 3. Unterstützte Geräte

- **Quelle:** alle Controller, die Windows/Chromium über die Gamepad-API mit Standard-Mapping melden (Xbox, DualSense/DualShock, Switch Pro, 8BitDo, Logitech, generische XInput/HID-Geräte). Nicht real getestet – auf dem Test-PC war kein physischer Controller angeschlossen.
- **Virtuelle Ausgabe:** ein generischer **Xbox-360-Controller** über ViGEmBus (XInput-Slot 0–3). Spiele sehen dessen Geräte-ID (`045e:028e`-Klasse), nicht die des Originals; herstellerspezifische Funktionen (DualSense-Haptik, Gyro, Touchpad) werden nicht übertragen.
- **Nicht enthalten:** Vibration/Rumble-Rückkanal vom Spiel zum Originalcontroller (virtueller Rumble wird nicht an den physischen Controller weitergegeben), Hersteller-Identität, kabellose Sonderprotokolle.

## 4. Treiberabhängigkeiten

- **Erforderlich:** ViGEmBus (getestet mit 1.22.0, Dienst `ViGEmBus` läuft, Gerät „Nefarius Virtual Gamepad Emulation Bus“). Auf dem Test-PC bereits installiert; NeroControl installiert nichts automatisch und braucht keine Adminrechte.
- **Helfer:** `NeroViGEmBridge.exe` (im Installer enthalten, .NET Framework 4 x64 – Bestandteil von Windows 10/11).
- **Optional:** HidHide zum Ausblenden des Originalcontrollers vor ausgewählten Spielen (auf dem Test-PC nicht installiert).
- **Deinstallation:** über Windows-App-Liste oder von NeroControl gestarteter `msiexec /x {GUID}` (Windows-Abfrage/UAC); MSI-Eintrag „ViGEm Bus Driver 1.22.0“ auf dem Test-PC gefunden.

## 5. Tatsächlich systemweit funktionierende Korrekturen (Nachweisstand)

**Nachgewiesen (automatisiert, auf dem Test-PC):**
- Erstellen eines virtuellen Xbox-360-Controllers über ViGEmBus, Sichtbarkeit in **XInput** (Slot 0, Paketnummer > 0).
- Übertragung von Buttons (A/B/D-Pad), Triggern (0–255) und Achsen über XInput – **10/10 Prüfungen** in `Tests/smoke/vigem-bridge-check.js` (inkl. Stop und Absturzsimulation: Gerät wird entfernt).
- Ende-zu-Ende in der App (Entwicklungs- und verpackte `win-unpacked`-EXE): alle 7 Bereiche, Treiberstatus (ViGEmBus 1.22.0, `canCreate=true`, Helfer vorhanden, HidHide nicht installiert), virtuellen Controller per IPC starten/aktualisieren/stoppen, Live-Visualisierung mit zwei Diagrammen, Ruhe-Kalibrierung mit simulierten Daten inkl. Ergebnis und Profilspeicherung – **20/20 Prüfungen** (`nerocontrol-1.1-eval.js`).
- Prüfsumme des Installers in `Releases/SHA256SUMS.txt` (41/41 OK).

**NICHT nachgewiesen (und daher hier nicht als systemweit funktionsfähig bezeichnet):**
- Betrieb mit einem **realen physischen Controller** (kein solches Gerät vorhanden).
- **Stick-Drift-Korrektur in einem externen Spiel**: kein Spielstart, keine Eingabe aus einem echten Controller, kein visueller Vergleich in einem Spiel. Die Kette „Original → Profilkorrektur → virtueller Controller“ ist nur mit simulierten Quellwerten und synthetischen Testberichten sowie per XInput-Messung des virtuellen Geräts belegt.
- **Ausblenden des Originalcontrollers/Doppel-Eingaben:** HidHide ist nicht installiert; ohne Eingabefilter sehen Spiele Original und virtuellen Controller gleichzeitig. Das ist in der Oberfläche dokumentiert; eine Lösung ist nur mit separatem HidHide (oder spielseitiger Geräteauswahl) möglich.
- Sichtprüfung der neuen Oberfläche: nur DOM-/Textprüfungen im Smoke-Test, keine Screenshots/Bildprüfung.

## 6. Testergebnisse

| Prüfung | Ergebnis | Details |
| --- | --- | --- |
| Kernlogik-Tests (`npm test`) | **32/32 grün** | 20 bestehende + 12 neue Tests: dynamische Deadzone, Mehrzeitraum-Analyse (konstante Drift, Rauschen, X/Y-Ungleichmäßigkeit, mixed, insufficient), Empfehlung, Vorher/Nachher, Bewegungsbereich, Altprofil-Kompatibilität, XUSB-Bericht (Buttons/Trigger/Y-Invertierung), Quellenfilter |
| Typprüfung (`tsc --noEmit`) | grün | NeroControl |
| Vite-Build | grün | `dist/` |
| Helfer/XInput (`vigem-bridge-check.js`) | **10/10** | u. a. A+Stick: `buttons=4096, lx=16384`; B+LT/RT: `buttons=8192, lt=128, rt=255, lx=-32768, ly=32767, rx=12000, ry=-12000`; nach `stop` und nach Prozess-Kill `connected=false, error=1167` |
| Electron-Smoke Entwicklung | **20/20** | `ok=true`, keine JS-Fehler; 7 Bereiche; Treiberstatus; Start/Update/Stop per IPC; Simulation; 2 Diagramme; Ruhe-Kalibrierung mit Ergebnis. Nach den Audit-Fixes erneut **ohne** Chromium-Drosselungs-Schalter auf der Kommandozeile bestanden (20/20). |
| Electron-Smoke verpackt (`win-unpacked`) | **20/20** | Helfer wird aus `resources/NeroViGEmBridge.exe` gefunden (`canCreate=true`); nach Audit-Fixes und Neu-Build erneut 20/20, ebenfalls ohne Drosselungs-Schalter |
| Helfer/XInput nach Audit-Fixes | **10/10** | Neu gebaute `NeroViGEmBridge.exe` (CancelIoEx/UserIndex-Prüfung), gleiche XInput-Werte |
| Installer-Build | Exit 0 | `NeroControl-Setup-1.1.0.exe` (nach Audit-Fixes neu gebaut), 102.016.101 Bytes, SHA-256 `c1f2d216068d1fbd6dd9eab39c937d9a9cbf97af6c7cebc146470ae5ea0e2e0d`, Kopie in `Releases/Windows/`; `resources/NeroViGEmBridge.exe` enthalten |
| Installer-Stillinstallation (`/S`) | **Fehlgeschlagen (Exit 2)** | Auf dem Test-PC blieb die bestehende Installation 1.0.0 unverändert; Ursache nicht ermittelt. Der Installer-Inhalt wurde über die verpackte `win-unpacked`-EXE geprüft. Manuelle Installation muss geprüft werden. |

## 7. Sicherheit

- **Keine automatische Treiberinstallation**, kein Bündeln des Treibers, keine Adminrechte nötig; Treiberstatus und Deinstallationsmöglichkeit sind sichtbar.
- **Not-Aus** per Button und global `Strg+Alt+F12`; danach Originaleingabe sofort direkt aktiv.
- **Absturzfall:** Windows entfernt virtuelle Geräte beim Schließen des Bust-Handles; Helfer-Watchdog (4 s) und neutraler Bericht bei Renderer-Stillstand verhindern hängende Eingaben.
- **Keine Anti-Cheat-Umgehung**, kein Prozesszugriff, keine versteckten Eingabefilter, keine Spieländerung. Die Profil-Auto-Aktivierung nutzt weiterhin nur `tasklist`-Prozessnamen.
- **Rückkopplungsfrei:** eigener virtueller Controller wird über den XInput-Slot aus der Quelle gefiltert.

## 8. Offene Einschränkungen / nächste Schritte

1. **Realer Controller + externes Spiel:** zuerst mit angeschlossenem Xbox-/DualSense-Controller die Kette in einem XInput-Spiel testen (Drift vorher/nachher, Buttons/Trigger, Latenz) und erst dann „systemweit funktionsfähig“ für Drift-Korrektur bestätigen.
2. **Doppelte Eingaben:** HidHide installieren/konfigurieren oder eine dokumentierte Anleitung/Integration ergänzen; bis dahin im Spiel ggf. das Originalgerät abwählen.
3. **Installationsfehler Exit 2** des 1.1.0-Installers auf dem Test-PC klären (z. B. manuelle Installation/UAC-Protokoll); 1.0.0-Installation blieb erhalten.
4. **Rumble-Rückkanal** vom virtuellen Controller zum physischen Controller (IOCTL_XUSB_REQUEST_NOTIFICATION) und Profile für weitere Spiele.
5. **Treiberzukunft:** ViGEmBus ist archiviert; gepflegten Nachfolger beobachten/prüfen.
6. **UI-Sichtprüfung** der neuen Bereiche/Diagramme mit echtem Controller und Screenshots.
7. **Weitere Spiel-APIs:** Spiele, die ausschließlich DirectInput/Raw Input nutzen, wurden nicht geprüft.
