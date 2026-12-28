'use strict';
/** Versionshistorie und Änderungsprotokoll für das Update-Center (offline, eingebettet). */

module.exports = {
  nerolauncher: [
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
  nerotext: [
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
};
