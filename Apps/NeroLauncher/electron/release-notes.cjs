'use strict';
/** Versionshistorie und Änderungsprotokoll für das Update-Center (offline, eingebettet). */

module.exports = {
  nerolauncher: [
    {
      version: '2.7.0',
      date: 'Dezember 2026',
      title: 'Nero Launcher 2.7.0 – NeroLight integriert',
      notes: [
        'NeroLight 1.0.0 ist neu im Ecosystem: Lichtsteuerung für Govee (LAN und Cloud), WLED, Philips Hue und Home Assistant – mit Mehrfachauswahl, Szenen und Bildschirm-Farbsync.',
        'Die frühere Govee-Lichtsteuerung geht in NeroLight auf; Govee-Geräte werden per LAN (ohne Govee Desktop) oder über die Govee Cloud OpenAPI angesteuert.',
        'NeroLight erscheint als eigenständiges Windows-Programm (kein Android-APK) im Launcher und Update-Center.',
        'Enthält alle Funktionen aus 2.6.0 (NeroRetro integriert) unverändert.',
      ],
    },
    {
      version: '2.6.0',
      date: 'Dezember 2026',
      title: 'Nero Launcher 2.6.0 – NeroRetro integriert',
      notes: [
        'NeroRetro 1.0.0 ist Teil der GAMING-Suite: Retro-Gaming-Emulatorplattform mit Spielebibliothek, Plattform-Erkennung, Systemprofilen, Emulatorverwaltung und Spielstandssicherung.',
        'Gaming-Seite zeigt jetzt acht Programmkarten; NeroRetro erscheint außerdem als Schnellzugriff „Alte Spiele starten“.',
        'NeroRetro wird als Windows-Programm verteilt (kein Android-APK); die Gaming-Seite zählt die Karten dynamisch.',
        'Update-Quelle umgestellt: Die Updates werden über GitHub Releases bereitgestellt (https://github.com/darkjerryyt/Nero/releases); die Adresse ist im Update-Center voreingestellt und bleibt änderbar. Eine gespeicherte frühere Freebuff-Standardadresse wird automatisch durch die GitHub-Adresse ersetzt.',
        'Enthält alle Funktionen aus 2.5.0 (Design & Hintergrund für alle Programme) unverändert.',
      ],
    },
    {
      version: '2.5.0',
      date: 'Dezember 2026',
      title: 'Nero Launcher 2.5.0 – Design & Hintergrund für alle Programme',
      notes: [
        'Farben, Abdunklung und Hintergrundbild werden jetzt zentral in %APPDATA%\\NeroEcosystem gespeichert und bleiben nach Updates, nach dem Schließen und in allen Nero-Programmen erhalten.',
        'Bestehende Launcher-Farben und das bisherige Hintergrundbild werden beim ersten Start automatisch übernommen.',
        'Enthält die Leistungsverbesserungen aus 2.4.0: Statusabfragen und Update-Fortschritt laufen flüssiger, Scrollen ohne Unschärfe-Ruckler.',
        'Enthält außerdem die Funktionen aus 2.4.0 (eigene Farben, Hintergrundbild, Cloud-Downloads) sowie aktualisierte Versionen aller mitgelieferten Programme.',
      ],
    },
    {
      version: '2.4.0',
      date: 'Dezember 2026',
      title: 'Nero Launcher 2.4.0 – Eigene Farben und Hintergrundbild',
      notes: [
        'Akzentfarbe, Hintergrundfarbe und Flächenfarbe lassen sich im Bereich Design frei wählen; mehrere Vorlagen (Nero-Grün, Blau, Violett, Rot, Amber) sind enthalten.',
        'Akzentfarben wirken jetzt auf die gesamte Launcher-Oberfläche statt nur auf einzelne Elemente; Grün ist nicht mehr fest vorgegeben.',
        'Eigenes Hintergrundbild (PNG, JPG, WebP, BMP, GIF; max. 10 MB) mit einstellbarer Abdunklung; Panels und Seitenleiste werden dafür leicht transparent.',
        'Enthält außerdem das Herunterladen fehlender Programme direkt unter „Programme“ und „Gaming“, auch ohne lokalen Release-Ordner.',
      ],
    },
    {
      version: '2.3.0',
      date: 'Dezember 2026',
      title: 'Nero Launcher 2.3.0 – Fehlende Programme direkt im Launcher herunterladen',
      notes: [
        'Unter „Programme“ und auf der Gaming-Seite haben fehlende Programme jetzt einen Knopf „Herunterladen & installieren“ bzw. „Herunterladen“, auch wenn kein lokaler Release-Ordner vorhanden ist.',
        'Der Launcher lud das Paket bisher nur im Update-Center an; jetzt nutzen auch Programmseite, Programmliste und Gaming-Karten die Cloud-Update-Quelle mit SHA-256-Prüfung.',
        'Die Update-Quelle bleibt voreingestellt; lokaler Release-Ordner ist nur noch für Offline-Reparatur nötig.',
      ],
    },
    {
      version: '2.2.0',
      date: 'Dezember 2026',
      title: 'Nero Launcher 2.2.0 – Update-Quelle voreingestellt, Cloud-Installationen für alle Programme',
      notes: [
        'Die öffentliche Update-Quelle ist jetzt voreingestellt (änderbar im Update-Center); neue Programme lassen sich direkt aus dem Launcher herunterladen und installieren.',
        'Tägliche Updateprüfung ist voreingestellt; automatische Installation bleibt aus, bis sie eingeschaltet wird.',
        'NeroControl 1.1.0 im Manifest mit virtueller Controller-Ausgabe, Ruhe-Kalibrierung, dynamischer Deadzone und Live-Diagrammen.',
        'Hinweis: Die Installer sind nicht digital signiert; Windows SmartScreen kann beim ersten Start nachfragen. SHA-256-Prüfsummen werden weiterhin vor jeder Installation geprüft.',
      ],
    },
    {
      version: '2.1.0',
      date: 'Dezember 2026',
      title: 'Nero Launcher 2.1.0 – NERO GAMING SUITE integriert',
      notes: [
        'Neue Hauptkategorie GAMING mit Dashboard und sieben Programmen: NeroControl, NeroMonitor, NeroPing, NeroInput, NeroGameHub, NeroStorage und NeroReplay (jeweils 1.0.0).',
        'Gaming-Dashboard zeigt echten Status aus den Apps: verbundene Gamepads/PnP-Geräte, Systemstatus, letzte Diagnose, laufende Aufnahme, Monitoring, Ping und installierte Spiele; ohne Messung erscheint ein ehrlicher Hinweis.',
        'Programmkarten mit Icon, Beschreibung, Installationsstatus, Version, Start, Update-Status und Verwaltung (Installieren, Aktualisieren, Reparieren, Deinstallieren, Backup, Fehlerprotokolle, Versionshistorie).',
        'Bestehende Funktionen (Office-Programme, NeroSwitch, PC-Erkennung, Update-Center, Cloud-Updates, Rollback, Backup) bleiben unverändert; Update-Center enthält Versionhinweise für 2.1.0 und alle Gaming-Apps 1.0.0.',
      ],
    },
    {
      version: '2.0.3',
      date: 'Dezember 2026',
      title: 'Nero Launcher 2.0.3 – Office-Kompatibilität: DOCX, XLSX und PPTX erweitert',
      notes: [
        'NeroSwitch und die Office-Programme exportieren jetzt echte Word-Hyperlinks, Seitenumbrüche und Listen (DOCX), dynamische Array-Formeln mit Excel-Metadaten, fixierte Bereiche, Filter, Datenüberprüfung, bedingte Formatierung, Blattfarben und benannte Bereiche (XLSX) sowie Schriftarten und echte Aufzählungen (PPTX).',
        'Schemafehler aus 2.0.2 (DOCX-Zeichenformate, PPTX-Notizen) sind behoben; alle Proben sind mit dem Open XML SDK fehlerfrei.',
        'Grenzen: Diagramme, Sparklines und Pivot-Tabellen fehlen weiterhin im XLSX; echte PowerPoint-Diagramme werden als Tabelle exportiert; echtes Word/Excel/PowerPoint ist nicht geprüft (nicht installiert).',
      ],
    },
    {
      version: '2.0.2',
      date: 'Dezember 2026',
      title: 'Nero Launcher 2.0.2 – NeroSwitch: Datei-Konverter im Launcher',
      notes: [
        'NeroSwitch wandelt Dateien direkt im Launcher um: .nerotext → .docx (Word), .nerotabelle → .xlsx (Excel), .neroslides → .pptx (PowerPoint), .neronotizen → .docx oder .html.',
        'Dokumente (NeroText, DOCX, ODT, RTF, HTML, TXT, Markdown), Tabellen (NeroTabelle, XLSX, ODS, CSV, TSV, JSON, XML), Präsentationen (NeroSlides, PPTX) und Bilder (PNG, JPG, WebP, BMP, GIF → PNG, JPG, WebP) ineinander umwandeln.',
        'Mehrere Dateien gleichzeitig, Ziehen und Ablegen, Speichern einzeln oder gesammelt in einen Ordner; Originale bleiben unverändert, gleiche Endung wird bytegenau kopiert.',
        'Grenzen: Audio/Video, NeroCut, NeroPrint, NeroEdit und unbekannte Endungen werden abgelehnt; Textziele (TXT, MD, CSV) verlieren Layout.',
      ],
    },
    {
      version: '2.0.1',
      date: 'Dezember 2026',
      title: 'Nero Launcher 2.0.1 – Suche & Sortierung, Cloud-Updates für alle Programme, Rollback aus der Cloud',
      notes: [
        'Suche und Sortierung in „Programme“ und „Spiele & Programme“ (Name, Beschreibung, Favoriten, Art, zuletzt gestartet u. a.).',
        'Alle Programme aktualisieren sich über die Cloud-Update-Quelle: Manifest, Download mit Fortschritt, SHA-256-Prüfung, Installer.',
        'Rollback nutzt jetzt auch die Vorgängerversion aus der Cloud-Quelle; die Update-Notizen der neuen Version werden angezeigt.',
      ],
    },
    {
      version: '2.0.0',
      date: 'Dezember 2026',
      title: 'Nero Launcher 2.0 – Premium-Oberfläche, PC-Erkennung & Update-Center',
      notes: [
        'Neues Markendesign mit Sidebar, Splash-Animation, Kommandosuche (Strg+K) und eigenen Programmseiten.',
        'NERO PC Discovery: findet vorhandene Nero-Programme, Projekte, Konfigurationen und Installationspakete – ohne Dateien zu löschen oder zu verschieben.',
        'Update-Center: Updateprüfung, SHA-256-Prüfsummen, Rollback auf frühere Versionen, Update-Verlauf und Updateplanung.',
        'Einstellungen für Autostart, Benachrichtigungen, Sicherungsplan und Scan-Ordner.',
      ],
    },
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NERO ECOSYSTEM 1.0',
      notes: [
        'Programmverwaltung für die gesamte Suite (Installieren, Starten, Schließen, Reparieren, Deinstallieren).',
        'Backup und Wiederherstellung, Dateisuche, Spiele- & Programm-Launcher.',
      ],
    },
  ],
  neroretro: [
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroRetro 1.0.0 – Retro-Gaming-Emulatorplattform',
      notes: [
        'Spielebibliothek mit Import per Datei, Ordner, ZIP, ISO/IMG/CUE, APK und Drag-and-drop; Originaldateien bleiben unverändert.',
        'Automatische Analyse (Plattform, Architektur, Startdatei, Laufzeiten, DirectX-, Kopierschutz- und CD-Hinweise) mit ausdrücklicher Bestätigung bei unklaren Fällen.',
        'Emulatorverwaltung für DOSBox Staging, DOSBox-X, 86Box, QEMU und Android-Emulator (Erkennung, winget-Installation, eigene Pfade, AVD-Liste und -Anlage) sowie Windows-Kompatibilitätsschicht.',
        'Systemprofile je Spiel: Vorschläge, Anpassen, Duplizieren, Zurücksetzen, mehrere Profile, alternative Technik, automatische Profil-Sicherungen.',
        'Eigene, von NeroRetro verwaltete Emulatorfenster (Fokus, Größe, randloses Vollbild, Screenshot, Beenden) mit ehrlicher Startprüfung; keine vorgetäuschte Einbettung, keine erfundenen FPS.',
        'Spielstände und Snapshots: Dateisicherungen, QEMU-qcow2-Snapshots, Android-AVD-Snapshots, Sicherung vor Wiederherstellung und Profiländerung.',
        'Lokale Kompatibilitätsdatenbank mit Emulatorversion, Ergebnis, Fehlerbericht und Alternativvorschlägen; Eingabe- und Controllerübersicht.',
        'Grenzen: Windows-Installationsmedien und Android-Systemabbilder werden nicht mitgeliefert; DOSBox/86Box/QEMU-Startwege sind ohne echte Spiele getestet (Unit-Tests und Laufzeitprüfung der Fensterverwaltung).',
      ],
    },
  ],
  nerolight: [
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroLight 1.0.0 – Lichtsteuerung für viele Geräte',
      notes: [
        'Govee LAN (UDP-Suche und Steuerung ohne Konto, kein Govee Desktop nötig) und Govee Cloud OpenAPI mit automatischer Fähigkeitserkennung und Ratenlimits.',
        'WLED, Philips Hue (Bridge-Kopplung per Taste, Lichtgruppen als Raum) und Home Assistant (alle light.*-Entitäten, damit auch LIFX, Nanoleaf, Tuya, Shelly, Matter und Zigbee).',
        'Mehrfachauswahl und gemeinsame Steuerung (Ein/Aus, Helligkeit, Farbe, Weißton), 12 Szenen, Suche und Filter nach Quelle, gespeicherte Auswahl.',
        'Bildschirm-Farbsync: Durchschnitts- oder Dominanzfarbe des Bildschirms wird live an farbfähige Geräte gesendet (lokal analysiert, einstellbares Intervall).',
        'Grenzen: Reale Geräte, WLED-Controller, Hue-Bridges und Home-Assistant-Instanzen wurden nicht im Testnetz angesprochen; die Quellen sind über lokale Testserver und Parser-Unit-Tests geprüft. Kein Android-APK, keine LIFX-/Nanoleaf-Direktprotokolle (über Home Assistant).',
      ],
    },
  ],
  nerotext: [
    {
      version: '2.1.0',
      date: 'Dezember 2026',
      title: 'NeroText 2.1.0 – Design & Hintergrund',
      notes: [
        'Neue Schaltfläche „Design & Hintergrund“ in der Werkzeugleiste: Akzent-, Hintergrund- und Flächenfarbe sowie Hintergrundbild und Abdunklung gelten für alle Nero-Programme.',
        'Einstellungen werden zentral gespeichert und bleiben nach Updates und nach dem Schließen erhalten.',
      ],
    },
    {
      version: '2.0.3',
      date: 'Dezember 2026',
      title: 'NeroText 2.0.3 – DOCX mit Hyperlinks, Seitenumbrüchen und echten Listen',
      notes: [
        'DOCX-Export schreibt externe Hyperlinks als echte Word-Hyperlinks, Seitenumbrüche als Seitenwechsel und Listen mit Word-Nummerierungsdefinitionen (inklusive verschachtelter Listen).',
        'Tabellenkopfzellen werden fett exportiert; Dokumenteigenschaften (Titel, Autor) ergänzt; Import erkennt Hyperlinks, Listen und Seitenumbrüche.',
        'Der Exporter erfüllt die Prüfung mit dem Open XML SDK (Office 2019); echtes Microsoft Word ist nicht installiert und daher nicht geprüft.',
      ],
    },
    {
      version: '2.0.0',
      date: 'Dezember 2026',
      title: 'NeroText 2.0 – Abschnitte, Wissenschaft, Serienbrief & Formate',
      notes: [
        'Abschnitte mit eigenem Layout, Spalten, Wasserzeichen, Seitenhintergrund und Seitenrahmen.',
        'Eigene Formatvorlagen, Fuß- und Endnoten, Quellenverwaltung (APA/MLA/Chicago), Abbildungs- und Tabellenverzeichnisse.',
        'Dokumentvergleich und -zusammenführung, Lesbarkeitsanalyse, Barrierefreiheitsprüfung, Vorlesen.',
        'Serienbrief mit CSV/JSON-Empfängern, ODT/RTF/HTML/TXT/Markdown, Passwortschutz.',
      ],
    },
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroText 1.0',
      notes: ['Rich-Text-Editor, Tabellen, Bilder, Inhaltsverzeichnis, Kommentare, Änderungsverfolgung, DOCX und PDF.'],
    },
  ],
  nerotabelle: [
    {
      version: '2.1.0',
      date: 'Dezember 2026',
      title: 'NeroTabelle 2.1.0 – Design & Hintergrund',
      notes: [
        'Neue Schaltfläche „Design & Hintergrund“ in der Titelleiste: Farben, Hintergrundbild und Abdunklung gelten für alle Nero-Programme.',
        'Einstellungen werden zentral gespeichert und bleiben nach Updates und nach dem Schließen erhalten.',
      ],
    },
    {
      version: '2.0.3',
      date: 'Dezember 2026',
      title: 'NeroTabelle 2.0.3 – dynamische Arrays, Fixierung, Filter und Validierung in XLSX',
      notes: [
        'XLSX-Export nutzt die korrekten Excel-Präfixe _xlfn._xlws.FILTER und _xlfn._xlws.SORT und schreibt Metadaten für dynamische Arrays (cm="1", xl/metadata.xml) sowie gecachte Spill-Werte.',
        'Neu im XLSX-Export und -Import: fixierte Zeilen/Spalten, AutoFilter mit Kriterium, Datenüberprüfung, bedingte Formatierung, Blattfarbe und benannte Bereiche.',
        'Der XLSX-Import überspringt gecachte Spill-Zellen, damit dynamische Arrays nicht als blockiert gelten; Diagramme, Sparklines, Blattschutz und Pivot-Tabellen werden weiterhin nicht als XLSX exportiert.',
      ],
    },
    {
      version: '2.0.0',
      date: 'Dezember 2026',
      title: 'NeroTabelle 2.0 – Formel-Engine, Analysen & Schutz',
      notes: [
        'Über 100 Funktionen auf Deutsch und Englisch, dynamische Arrays (FILTER, SORTIEREN, EINDEUTIG, SEQUENZ), Namensmanager.',
        'Zielwertsuche, Szenariomanager, Prognose, automatische Datenanalyse, Text-zu-Formel, Datenbereinigung und Blitzvorschau.',
        'Fixierte Zeilen/Spalten, Blattschutz, Passwortschutz, benutzerdefinierte Zahlenformate, neue Diagrammtypen.',
        'Import von JSON, TSV, XML und ODS; Export von ODS.',
      ],
    },
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroTabelle 1.0',
      notes: ['Raster, Formeln, Formatierung, Diagramme, Pivot, XLSX/CSV, Druck und PDF.'],
    },
  ],
  neronotizen: [
    {
      version: '2.1.0',
      date: 'Dezember 2026',
      title: 'NeroNotizen 2.1.0 – Design & Hintergrund',
      notes: [
        'Neue Schaltfläche „Design & Hintergrund“ in der Titelleiste: Farben, Hintergrundbild und Abdunklung gelten für alle Nero-Programme.',
        'Einstellungen werden zentral gespeichert und bleiben nach Updates und nach dem Schließen erhalten.',
      ],
    },
    {
      version: '2.0.0',
      date: 'Dezember 2026',
      title: 'NeroNotizen 2.0 – Aufgaben, Papierkorb, Lernkarten & Schutz',
      notes: [
        'Aufgaben mit Priorität, Fälligkeit und Erinnerungen, Aufgabenübersicht über alle Notizbücher.',
        'Papierkorb, Favoriten, Unterseiten, Schnellzugriff und Seiten-Versionsverlauf.',
        'Lernkarten mit Leitner-Fächern und Lernmodus, Wiki-Links mit Backlinks, verwandte Notizen.',
        'Passwortgeschützte Notizbücher, eigene Vorlagen, Formwerkzeuge, Raster und Zoom.',
      ],
    },
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroNotizen 1.0',
      notes: ['Notizbücher, freie Seiten, Zeichnen, Checklisten, Suche, Anhänge, PDF/HTML-Export.'],
    },
  ],
  neroslides: [
    {
      version: '2.1.0',
      date: 'Dezember 2026',
      title: 'NeroSlides 2.1.0 – Design & Hintergrund',
      notes: [
        'Neue Schaltfläche „Design & Hintergrund“ in der Titelleiste: Farben, Hintergrundbild und Abdunklung gelten für alle Nero-Programme.',
        'Einstellungen werden zentral gespeichert und bleiben nach Updates und nach dem Schließen erhalten.',
      ],
    },
    {
      version: '2.0.3',
      date: 'Dezember 2026',
      title: 'NeroSlides 2.0.3 – echte Schriftarten und Aufzählungen in PPTX',
      notes: [
        'PPTX-Export schreibt Schriftarten als a:latin und Aufzählungen als echte PowerPoint-Bullets (a:buChar) statt Text-Präfixen.',
        'PPTX-Import erkennt Schriftarten und Aufzählungen wieder; Foliennotizen, Tabellen, Bilder und Formen bleiben erhalten.',
        'Echte PowerPoint-Diagramme werden ohne Vorrenderbild weiterhin als Tabelle exportiert; Freihand, Medien und Animationen werden nicht als PPTX-Objekt exportiert.',
      ],
    },
    {
      version: '2.0.0',
      date: 'Dezember 2026',
      title: 'NeroSlides 2.0 – Master, Vorlagen, Animationen & Coach',
      notes: [
        'Folienabschnitte, Folienimport und Zusammenführen, Folienmaster mit Feldern für Nummer, Datum und Fußzeile.',
        'Vorlagenbibliothek mit Kategorien, Freihandzeichnung, Video/Audio, SmartArt-Generator und neue Formen.',
        'Erweiterte Animationen und Übergänge, Laserpointer, Stift, Bildschirm schwärzen, Zoom und Probenzeiten.',
        'Nero-Coach: Designanalyse, Lesbarkeit, Sprechernotizen und Zusammenfassung.',
      ],
    },
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroSlides 1.0',
      notes: ['Folien, Designs, Elemente, Diagramme, Animationen, Präsentationsmodus, PPTX und PDF.'],
    },
  ],
  neroedit: [
    {
      version: '1.1.0',
      date: 'Dezember 2026',
      title: 'NeroEdit 1.1.0 – Design & Hintergrund',
      notes: [
        'Neue Schaltfläche „Design & Hintergrund“ in der Titelleiste: Farben, Hintergrundbild und Abdunklung gelten für alle Nero-Programme.',
        'Einstellungen werden zentral gespeichert und bleiben nach Updates und nach dem Schließen erhalten.',
      ],
    },
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroEdit 1.0',
      notes: ['Bildbearbeitung mit Ebenen, Auswahlwerkzeugen, Pinseln, Filtern und .neroedit-Format.'],
    },
  ],
  nerocut: [
    {
      version: '0.3.1',
      date: 'Bestand',
      title: 'NeroCut 0.3.1 (Windows)',
      notes: ['Bestehendes KI-Videoschnittprogramm, unverändert in das Ökosystem integriert.'],
    },
  ],
  neroprint: [
    {
      version: '1.1.0',
      date: 'Bestand',
      title: 'NeroPrint 1.1.0',
      notes: ['Bestehendes Foto-zu-3D-Programm, unverändert in das Ökosystem integriert.'],
    },
  ],
  nerocontrol: [
    {
      version: '1.2.0',
      date: 'Dezember 2026',
      title: 'NeroControl 1.2.0 – Design & Hintergrund',
      notes: [
        'Neue Schaltfläche „Design“ in der Seitenleiste: Farben, Hintergrundbild und Abdunklung gelten für alle Nero-Programme.',
        'Einstellungen werden zentral gespeichert und bleiben nach Updates und nach dem Schließen erhalten.',
      ],
    },
    {
      version: '1.1.0',
      date: 'Dezember 2026',
      title: 'NeroControl 1.1.0 – Systemweite Stick-Drift-Korrektur und erweiterte Kalibrierung',
      notes: [
        'Virtueller Xbox-360-Controller über den separat installierten ViGEmBus (keine Treiberinstallation, keine Adminrechte), Not-Aus per Strg+Alt+F12, Watchdog und sicherer Rückfall.',
        'Automatische Ruhe-Kalibrierung über mehrere Zeiträume, dynamische Deadzone, Vorher/Nachher-Vergleich, Bewegungsbereichstest, zwei große Live-Diagramme (Original/Korrigiert).',
        'Neue Bereiche Übersicht, Drift-Diagnose, Kalibrierung, Virtueller Controller, Profile, Gerätetest, Einstellungen. Drift-Korrektur in einem externen Spiel ist noch nicht nachgewiesen.',
      ],
    },
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroControl 1.0 – Controller-Toolkit',
      notes: [
        'Controller-Erkennung über Gamepad-API und Windows-PnP, Drift-Diagnose mit nachvollziehbarem Rechenweg und wählbarer Testdauer, Software-Kalibrierung mit Vorher/Nachher-Vergleich.',
        'Button-, Trigger-, Vibrations- und Software-Latenztest, Profile (FPS, Racing, Plattform, Simulation, Fighting, Allgemein, eigene) mit Import/Export und Spielzuordnung per Prozesserkennung.',
        'Simulationsmodus ist deutlich gekennzeichnet; Gyroskop/Firmware werden nur angezeigt, wenn das Gerät sie tatsächlich liefert. Reale Hardwaretests mit verschiedenen Controllern stehen aus.',
      ],
    },
  ],
  neromonitor: [
    {
      version: '1.2.0',
      date: 'Dezember 2026',
      title: 'NeroMonitor 1.2.0 – Design & Hintergrund',
      notes: [
        'Neue Schaltfläche „Design“ in der Seitenleiste: Farben, Hintergrundbild und Abdunklung gelten für alle Nero-Programme.',
        'Einstellungen werden zentral gespeichert und bleiben nach Updates und nach dem Schließen erhalten.',
      ],
    },
    {
      version: '1.1.0',
      date: 'Dezember 2026',
      title: 'NeroMonitor 1.1.0 – Kombiniertes Overlay (Steam-/Discord-/Xbox-Stil)',
      notes: [
        'Neuer Overlay-Modus „Kombiniert“: Performance-Werte plus Uhrzeit/Datum, eigene Notizen und App-Status für Steam, Discord und Xbox.',
        'Der App-Status zeigt nur, ob die Prozesse laufen; NeroMonitor steuert Steam, Discord oder die Xbox Game Bar nicht und liest keinen Sprachchat.',
        'Weiterhin keine Spiel-Hooks: FPS/Frametime beziehen sich nur auf das Overlay-Fenster selbst.',
      ],
    },
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroMonitor 1.0 – PC-Performance-Monitoring',
      notes: [
        'Live-Monitoring von CPU, GPU, RAM, VRAM, Temperaturen, Takten und Prozessen über Windows-CIM und nvidia-smi; nicht verfügbare Sensoren werden als nicht verfügbar angezeigt.',
        'FPS/Frametime nur für das eigene Darstellungsfenster (keine Injektion in Spiele), 1%-/0,1%-Low-Werte, Verlaufsdiagramme, Sessions, Benchmark-Modus, CSV-Export und Schwellwertwarnungen.',
        'Konfigurierbares Overlay-Fenster mit Hotkeys; echte Spiel-Overlay-Erfassung externer Spiele wird nicht unterstützt.',
      ],
    },
  ],
  neroping: [
    {
      version: '1.1.0',
      date: 'Dezember 2026',
      title: 'NeroPing 1.1.0 – Design & Hintergrund',
      notes: [
        'Neue Schaltfläche „Design“ in der Seitenleiste: Farben, Hintergrundbild und Abdunklung gelten für alle Nero-Programme.',
        'Einstellungen werden zentral gespeichert und bleiben nach Updates und nach dem Schließen erhalten.',
      ],
    },
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroPing 1.0 – Netzwerkdiagnose',
      notes: [
        'Live-Ping, Jitter, Paketverlust, Min/Max/Durchschnitt und Verlaufsgrafik über Windows ping.exe mit deutschem und englischem Parser.',
        'DNS-, TCP- und Verbindungstests, Adapter- und WLAN-Informationen, Serververgleich, Spielprofile, Verlaufsdoku und Export.',
        'Das Programm erkennt Probleme und zeigt nachvollziehbare Hinweise; es verspricht keine Ping-Verbesserung und verändert keine Netzwerkeinstellungen.',
      ],
    },
  ],
  neroinput: [
    {
      version: '1.1.0',
      date: 'Dezember 2026',
      title: 'NeroInput 1.1.0 – Design & Hintergrund',
      notes: [
        'Neue Schaltfläche „Design“ in der Seitenleiste: Farben, Hintergrundbild und Abdunklung gelten für alle Nero-Programme.',
        'Einstellungen werden zentral gespeichert und bleiben nach Updates und nach dem Schließen erhalten.',
      ],
    },
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroInput 1.0 – Maus- und Tastaturdiagnose',
      notes: [
        'Interaktive Tastaturansicht, Einzeltasten- und Gleichzeitigtest, Ghosting- und Aussetzererkennung, Reaktionszeitmessung mit dokumentierter Methodik.',
        'Maus-Klick-, Doppelklick-, Rad-, Seitentasten-, Polling- und Bewegungsanalyse, Geräteübersicht, Profile, Testberichte und Gerätevergleich.',
        'Simulationsmodus ist deutlich gekennzeichnet; keine Makros und keine Anti-Cheat-Umgehung. Reale Tests mit verschiedener Maus-/Tastatur-Hardware stehen aus.',
      ],
    },
  ],
  nerogamehub: [
    {
      version: '1.1.0',
      date: 'Dezember 2026',
      title: 'NeroGameHub 1.1.0 – Design & Hintergrund',
      notes: [
        'Neue Schaltfläche „Design“ in der Seitenleiste: Farben, Hintergrundbild und Abdunklung gelten für alle Nero-Programme.',
        'Einstellungen werden zentral gespeichert und bleiben nach Updates und nach dem Schließen erhalten.',
      ],
    },
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroGameHub 1.0 – Spielebibliothek',
      notes: [
        'Read-only-Erkennung installierter Spiele aus Steam-, Epic-, GOG-, Ubisoft-, EA-, Xbox-, Battle.net- und Riot-Quellen sowie manuelle Spiele; Quellenübersicht zeigt gefundene und fehlende Launcher.',
        'Spielkarten mit Cover(-Import), Plattform, Installationsstatus, Pfad, Größe, Favoriten, Kategorien/Tags, Suche, Filter, Sortierung, Notizen, Startparametern und eigenem Cover.',
        'Spielstart, Installationsordner, Desktop-Verknüpfung, Spielzeit-Erfassung per Prozessabfrage und Start von NeroControl/NeroMonitor/NeroPing/NeroReplay; keine Spiele werden ohne Bestätigung verändert, verschoben oder gelöscht.',
      ],
    },
  ],
  nerostorage: [
    {
      version: '1.1.0',
      date: 'Dezember 2026',
      title: 'NeroStorage 1.1.0 – Design & Hintergrund',
      notes: [
        'Neue Schaltfläche „Design“ in der Seitenleiste: Farben, Hintergrundbild und Abdunklung gelten für alle Nero-Programme.',
        'Einstellungen werden zentral gespeichert und bleiben nach Updates und nach dem Schließen erhalten.',
      ],
    },
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroStorage 1.0 – Speicheranalyse',
      notes: [
        'Laufwerksübersicht, Ordner- und Dateigrößenanalyse mit Fortschritt und Abbruch, Klassifizierung in große Dateien, Caches, Temp-, Download- und Installationsreste, Filter und Berichte.',
        'Geschützte Pfade (Spielstände, Konfigurationen, Systemordner) sind von der Bereinigungsvorschau ausgeschlossen; jede Löschung erfordert Vorschau und Bestätigung und nutzt den Papierkorb.',
        'Reale Laufwerkslöschungen und Papierkorb-Wiederherstellung wurden nicht im UI getestet.',
      ],
    },
  ],
  neroreplay: [
    {
      version: '1.1.0',
      date: 'Dezember 2026',
      title: 'NeroReplay 1.1.0 – Design & Hintergrund',
      notes: [
        'Neue Schaltfläche „Design“ in der Seitenleiste: Farben, Hintergrundbild und Abdunklung gelten für alle Nero-Programme.',
        'Einstellungen werden zentral gespeichert und bleiben nach Updates und nach dem Schließen erhalten.',
      ],
    },
    {
      version: '1.0.0',
      date: 'Dezember 2026',
      title: 'NeroReplay 1.0 – Gameplay-Aufnahme und Instant Replay',
      notes: [
        'Bildschirm-/Fenster-/Spielaufnahme über getDisplayMedia und MediaRecorder (WebM) mit Mikrofon- und Systemaudio-Mix, Screenshot und konfigurierbarem Instant-Replay-Puffer.',
        'Clip-Verwaltung mit Vorschau, Timeline, Trimmen, Screenshots, Umbenennen, Tags, Favoriten, Export und Papierkorb; Hotkeys und Spielprofile.',
        'Aufnahme startet nur sichtbar durch den Benutzer (keine heimliche Aufnahme). Echte Aufnahmequalität, Hotkeys, Trimmen und Hardware-Encoder wurden nicht interaktiv geprüft.',
      ],
    },
  ],
};
