# NERO GAMING SUITE – Roadmap

Stand: Dezember 2026 · Version 1.0.0

## Erreicht in 1.0.0 (Windows)

- Phase 0: Bestandsaufnahme, Backup, Architektur- und Risikoprüfung.
- Phase 1: Gemeinsamer Gaming-Core (`Shared/src/gaming`, `Shared/electron/gaming-core.cjs`),
  Designsystem, Icons, Shared-Sync, `Tools/apps.json`-Gaming-Liste.
- Phase 2–8: Alle sieben Programme als eigenständige Electron-Apps mit Unit-Tests,
  Typprüfung, Vite-Build und NSIS-Installer (Details in `NERO-GAMING-FEATURE-MATRIX.md`).
- Phase 9: Launcher 2.1.0 mit Hauptkategorie GAMING, Dashboard, Programmkarten,
  Schnellzugriffen und Update-Center-Einträgen.
- Phase 10: Gesamttests, Installer-Build, Prüfsummen, Release-Notizen, Dokumentation.

## Kurzfristig (1.1.x) – nach realer Hardwareprüfung

1. **NeroControl (1.1.0 umgesetzt, Nachweise offen):** virtuelle Ausgabe über ViGEmBus/XInput, Ruhe-Kalibrierung, dynamische Deadzone und Live-Diagramme sind eingebaut und automatisiert geprüft (32 Tests, Helfer/XInput 10/10, Electron-Smoke 20/20). Offen: Nachweis der Drift-Korrektur in einem externen Spiel mit realem Controller, HidHide-Ausblendung, Klärung der Installer-Stillinstallation (Exit 2). Danach Tests mit realen Xbox-, DualSense-, DualShock-4-, Switch-Pro- und
   8BitDo-Geräten; Gyro-Unterstützung dort, wo die Plattform sie liefert; belastbarere
   USB-/Bluetooth-Latenzvergleiche mit dokumentierten Messreihen; Firmware-Anzeige für
   Geräte mit standardisiertem Zugriff.
2. **NeroInput:** Polling-Raten-Messung mit realen Gaming-Mäusen verifizieren;
   Ghosting-Tests mit mehreren Tastaturen; Gerätevergleich aus realen Testberichten.
3. **NeroMonitor:** Sensoren für AMD/Intel-GPU-Temperaturen und Lüfterdrehzahlen prüfen
   (soweit ohne Treiber/Kernelzugriff über CIM verfügbar); weitere Overlay-Profile.
4. **NeroPing:** Langzeitmessungen über Stunden, Vergleich mit `ping`/`pathping` und
   Spielserver-Adressen; WLAN-Signalstärke an mehreren Adaptern verifizieren.
5. **NeroStorage:** Echte Scans auf mehreren Laufwerken, Papierkorb-Wiederherstellung und
   Speicherentwicklung über Zeitpunkte; genauere Launcher-Cache-Erkennung.
6. **NeroReplay:** Reale Aufnahmen mit Ton (Mikrofon/System), Hotkeys, Trimmen, Export
   und Encoder-Auswahl testen; Webcam-Input optional ergänzen; Hardware-Encoder-Qualität
   und Leistungsaufnahme messen.
7. **NeroGameHub:** Weitere Launcher-Installationsvarianten (Battle.net, Riot, EA, Xbox)
   an realen Installationen prüfen; Zuverlässigkeit der Exe-Heuristik verbessern.

## Mittelfristig (1.2–2.0)

- Gemeinsame Profil-Synchronisation zwischen NeroControl/NeroInput/NeroReplay
  (lokal, exportierbar).
- NeroMonitor: optionales Aufzeichnen von Hardware-Sessions mit Vergleichsansicht über
  mehrere Spiele; klar gekennzeichnete Schätzung der Speicherplatzanforderungen für
  Updates in NeroStorage.
- NeroGameHub: Verknüpfung von Spielprofilen mit Suite-Programmen (z. B. Replay-Profil
  und Monitor-Overlay je Spiel), bessere Cover-Verwaltung.
- NeroReplay: erweiterte Highlight-Markierungen, automatische Clip-Markierungen über
  Prozessereignisse, optionales Webcam-Overlay.
- Barrierefreiheit: Tastaturnavigation und Screenreader-Texte in allen Gaming-Apps
  systematisch prüfen und ergänzen.

## Langfristig

- Optionale Android-Begleiter nur dort, wo es fachlich sinnvoll ist (z. B.
  Dokumentation/Notizen zu Spielen), keine erzwungene Kopie von Desktop-Funktionen.
- Weitere Hardware- und Sensorquellen nur ohne unnötige Treiber oder Kernel-Eingriffe.
- Cloud-Synchronisation bleibt optional und freiwillig; lokale Verarbeitung bleibt
  Standard.

## Offene Punkte aus 1.0.0

Siehe `NERO-GAMING-TEST-REPORT.md` und `NERO-GAMING-DEVICE-COMPATIBILITY.md`:
keine realen Controller-/Maus-/Tastatur-Hardwaretests, keine interaktive Aufnahmeprüfung,
keine echten Laufwerkslöschungen, keine visuelle UI-Prüfung, keine echten
Spielinstallationen für alle Launcher-Quellen.
