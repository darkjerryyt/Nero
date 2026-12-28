# NERO GAMING SUITE – Geräte- und Hardwarekompatibilität

Stand: Dezember 2026 · Version 1.0.0

## Testhardware (tatsächlich vorhanden)

Auf dem Entwicklungs-PC wurden für die Gaming-Programme folgende **realen** Werte
erhoben (siehe auch Testbericht):

- CPU: AMD Ryzen 5 5600 (CIM)
- GPU: NVIDIA GeForce RTX 3050 (nvidia-smi: GPU-Auslastung, Temperatur, `power.draw` je
  nach Treiber `[N/A]`)
- RAM: 66,3 % Auslastung (CIM) im Messzeitpunkt
- Netzwerk: `ping.exe` gegen 127.0.0.1 (0,5 ms) und 1.1.1.1 (17 ms), DNS localhost
  (`::1`, `127.0.0.1`), TCP-Test gegen geschlossenen Port (`ECONNREFUSED`)
- Spielebibliotheken: Steam (49 Spiele aus 3 Bibliotheken), Xbox-Ordnererkennung (3),
  Ubisoft (1); Epic/GOG/EA/Battle.net/Riot nicht gefunden
- Windows-PnP-Geräteabfrage für Controller-Kandidaten (nur Gerätenamen, siehe unten)

**Nicht vorhanden / nicht getestet:**

- Kein realer Controller (Xbox, DualSense, DualShock 4, Switch Pro, Joy-Con, 8BitDo,
  Logitech oder generischer HID-Controller) für Live-Tests von Achsen, Buttons, Triggern,
  Vibration, Gyro oder Latenz.
- Keine reale Gaming-Maus und keine reale Tastatur für Polling-, Ghosting- oder
  Doppelklick-Hardwaretests.
- Kein zweites Netzwerkgerät/WLAN-Adapter für WLAN-Signalstärke- und
  Verbindungsabbruch-Langzeittests.
- Keine reale Bildschirmaufnahme mit Audio, kein realer Hotkey-/Trim-/Export-Test.
- Keine realen Laufwerkslöschungen oder Papierkorb-Wiederherstellungen.
- Keine sichtbare visuelle Prüfung der Oberflächen (nur Build/Typprüfung/Unit-Tests,
  soweit nicht anders angegeben).

## Controller (NeroControl 1.1.0)

Unterstützt werden Geräte, die Windows als Gamecontroller meldet und die von der
Chromium/Electron-Gamepad-API (Standard-Mapping) erkannt werden. Als **virtuelle Ausgabe**
(seit 1.1.0) kann NeroControl einen generischen Xbox-360-Controller über ViGEmBus (XInput)
bereitstellen. Voraussetzung: ViGEmBus ist installiert (getestet mit 1.22.0, nicht gebündelt);
auf dem Test-PC war kein physischer Controller angeschlossen, geprüft wurde der virtuelle
Controller über XInput (10/10). HidHide wird nur erkannt/dokumentiert, nicht installiert.

| Gerätefamilie | Erkennung | Achsen/Buttons/Trigger | Vibration | Gyro | Real getestet |
| --- | --- | --- | --- | --- | --- |
| Xbox One / Series X\|S | Gamepad-API + PnP | ja (Standard-Mapping) | ja, wenn API unterstützt | nein | nein |
| PlayStation DualShock 4 | Gamepad-API + PnP | ja, soweit vom Treiber gemappt | geräteabhängig | nein | nein |
| PlayStation DualSense | Gamepad-API + PnP | ja, soweit vom Treiber gemappt | geräteabhängig | nur wenn API Werte liefert | nein |
| Switch Pro Controller | Gamepad-API + PnP | ja, soweit vom Treiber gemappt | geräteabhängig | nein | nein |
| Joy-Con | Gamepad-API + PnP | je nach Einzel-/Paarbetrieb | geräteabhängig | nein | nein |
| 8BitDo | Gamepad-API + PnP | je nach Modus (XInput/DirectInput) | geräteabhängig | nein | nein |
| Logitech | Gamepad-API + PnP | ja, soweit Standard-Mapping | geräteabhängig | nein | nein |
| Generische HID/XInput/DirectInput | Gamepad-API + PnP | abhängig vom Windows-Treiber | nur wenn API unterstützt | nur wenn gemeldet | nein |

Wichtig:

- **Virtuelles Gerät:** Spiele sehen einen Xbox-360-Controller (`045e:028e`-Klasse), nicht das
  Originalgerät. Herstellerspezifische Funktionen (DualSense-Haptik, Gyro, Touchpad) werden
  nicht übertragen; Rumble-Rückkanal vom Spiel zum physischen Controller ist nicht implementiert.
  Ohne HidHide sehen Spiele Original und virtuellen Controller gleichzeitig (mögliche
  Doppel-Eingaben). Die Korrektur in einem externen Spiel wurde nicht nachgewiesen.
- Die Gamepad-API liefert **keine** Rohwerte unterhalb der Windows-/Browser-Deadzone.
  NeroControl kann daher nur die sichtbaren Werte diagnostizieren und per Software
  korrigieren; echte Hardware-Kalibrierung (z. B. im Controller selbst) wird nicht
  vorgenommen und nicht behauptet.
- Gyroskop- und Firmwarewerte werden nur angezeigt, wenn das Gerät sie tatsächlich über
  eine verfügbare Schnittstelle meldet; sonst erscheint ein klarer Hinweis.
- Der Simulationsmodus ist jederzeit als **SIMULATION** gekennzeichnet und erzeugt
  synthetische Testdaten, keine realen Messwerte.
- DirectInput/GameInput-SDKs und SDL wurden nicht eingebunden (keine neuen
  Abhängigkeiten, keine Treiber). Die Erkennung stützt sich auf die in Electron
  verfügbare Gamepad-API und Windows-PnP.

## Maus und Tastatur (NeroInput)

- Tastatur: alle Tasten, die als DOM-`KeyboardEvent` im eigenen Fenster ankommen,
  inklusive gleichzeitiger Drücke; Ghosting lässt sich nur insoweit erkennen, wie das
  Betriebssystem/der Browser Ereignisse weiterliefert.
- Maus: Klicks, Doppelklicks, Radschritte, Seitentasten (soweit DOM-Ereignisse),
  Bewegungsverlauf und Klickfrequenz; Polling-Rate nur als Software-Messung im
  Ereignispfad, nicht als Hardwareabfrage.
- Reaktionszeit: Messung vom sichtbaren Reiz bis zum DOM-Ereignis; die Methodik wird in
  der App dokumentiert. Keine Aussage über physische Gesamtlatenz von Hardware.
- Keine Makros, keine globalen Hooks, keine Anti-Cheat-Umgehung.

## Monitoring (NeroMonitor)

| Wert | Quelle | Verfügbarkeit |
| --- | --- | --- |
| CPU-Auslastung | Windows-CIM (`Win32_Processor`) | Windows 10/11, real geprüft |
| RAM-Auslastung | Windows-CIM (`Win32_OperatingSystem`) | real geprüft |
| GPU-Auslastung, -Temperatur, -Takt, VRAM, Energie | `nvidia-smi` | nur NVIDIA mit installiertem Treiber; `power.draw` ggf. `[N/A]` |
| CPU-Temperatur | ohne Treiber/Kernelzugriff nicht verfügbar | wird als nicht verfügbar angezeigt |
| Lüfterdrehzahlen | ohne Treiber nicht zuverlässig verfügbar | nur wenn CIM/Hersteller sie liefert |
| Laufwerksauslastung, Netzwerkaktivität | Windows-CIM | real nutzbar |
| FPS/Frametime | eigener Draw-Loop im Monitor-/Overlay-Fenster | keine Erfassung fremder Spiele |
| Prozesse | `tasklist` | Windows |

## Netzwerk (NeroPing)

- Ping über Windows `ping.exe` (IPv4/IPv6 je nach Zielauflösung); Parser für deutsche
  und englische Ausgabe sowie `<1ms`.
- DNS über Node-`dns`, TCP über Node-`net`, Adapter/WLAN über `netsh`/CIM.
- Keine Firewall-/Registry-/Adapter-Änderungen, kein Ping-Boost.
- Keine echten Langzeit-/Abbruchmessungen über Stunden; die Verlaufslogik ist
  implementiert und getestet, reale Netzwerkstörungen wurden nicht simuliert.

## Spielebibliotheken (NeroGameHub)

| Plattform | Quelle | Status auf diesem PC |
| --- | --- | --- |
| Steam | Registry/Standardpfad, `libraryfolders.vdf`, `appmanifest_*.acf` | 49 Spiele aus 3 Bibliotheken erkannt |
| Epic Games | `%PROGRAMDATA%/Epic/EpicGamesLauncher/Data/Manifests/*.item` | nicht gefunden/nicht vorhanden |
| GOG | Registry + Standardordner | nicht gefunden/nicht vorhanden |
| Ubisoft Connect | Registry/Standardordner | 1 Spiel erkannt (Ordner/Registry) |
| EA App | Registry/Standardordner | nicht gefunden/nicht vorhanden |
| Xbox App | `XboxGames`-Ordner (und Registry, soweit vorhanden) | 3 Spiele per Ordnererkennung |
| Battle.net | Deinstallations-Registry/Standardordner | nicht gefunden/nicht vorhanden |
| Riot Client | Standardordner/Registry | nicht gefunden/nicht vorhanden |
| Manuell | Exe-Auswahl durch Benutzer | Funktion vorhanden, nicht mit realem Spielstart geprüft |

Die Erkennung ist read-only und best-effort für Launcher ohne einheitliches lokales
Manifest (Xbox, Battle.net, Riot). Es werden keine Spiele verschoben, gelöscht oder
verändert; Desktop-Verknüpfungen entstehen nur auf ausdrückliche Aktion.

## Speicher (NeroStorage)

- Laufwerke über CIM mit Fallback; Scan über Node-Dateisystem im Main-Prozess.
- Geschützte Pfade und Ausschlüsse verhindern Bereinigungsvorschläge für Windows-Systemordner
  sowie typische Spielstände-/Konfigurationsordner (Saved Games, My Games, Saved, SaveGames,
  Config; eigene Ordner über Ausschlüsse ergänzbar). Die Liste kann nicht jeden denkbaren
  eigenen Speicherort kennen; deshalb bleibt jede Löschung vorschau- und bestätigungspflichtig.
- Löschungen sind nur nach Vorschau und Bestätigung über `shell.trashItem` möglich;
  im Test wurden keine Dateien gelöscht.

## Aufnahme (NeroReplay)

- Aufnahme über Chromium `getDisplayMedia`/`MediaRecorder` (WebM/VP8/VP9/AV1 je nach
  Chromium und Hardware) im Main-/Renderer-Prozess; Quellenauswahl über Electron.
- Systemaudio-Loopback über `setDisplayMediaRequestHandler` (Windows), Mikrofon als
  zusätzliche Spur, gemischt über Web Audio.
- Hardware-Encoder (NVENC/AMF/QSV) werden nur genutzt, wenn Chromium sie über
  `MediaRecorder` anbietet; eine erzwungene Encoder-Auswahl oder Bitratengarantie gibt
  es nicht.
- Keine heimliche Aufnahme: Start nur durch sichtbare Benutzeraktion oder bewusst
  aktivierte Einstellung.

## Windows-Versionen

Entwickelt und geprüft auf Windows 10/11 x64 mit Electron 38. Andere Architekturen
(ARM64) und Windows-Versionen außerhalb Windows 10/11 x64 sind nicht geprüft.
