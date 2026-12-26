# NeroSlides 1.0.0

Präsentationsprogramm im Nero Ecosystem (Windows/Electron + Android/WebView, gleicher Code, gleiche Dateiformate).

## Starten (Entwicklung)

```bash
npm install
npm run dev            # Vite-Weboberfläche
npm run electron       # Windows-App (baut vorher)
npm run typecheck
npm test               # 33 Tests (Vitest)
```

## Builds / Releases

| Plattform | Befehl | Ergebnis |
| --- | --- | --- |
| Windows-Installer (NSIS, x64) | `npm run dist:win` | `release/NeroSlides-Setup-1.0.0.exe` → kopiert nach `NeroEcosystem/Releases/Windows/` |
| Android-APK (signiert, Debug-Schlüssel) | `node scripts/build-apk.mjs --app neroslides` | `NeroEcosystem/Releases/Android/NeroSlides-1.0.0-android.apk` |

Hinweise zum Android-Build:
- `scripts/build-apk.mjs` und `android/MainActivity.java` sind lokale Kopien des gemeinsamen Builders.
  Grund: `Tools/android/MainActivity.java` rief `PrintManager.print(job, adapter)` mit zwei Argumenten auf
  und kompiliert deshalb nicht. Die lokale Kopie ergänzt `PrintAttributes.Builder().build()`.
  Sobald der gemeinsame Builder korrigiert ist, kann wieder `node Tools/build-apk.mjs --app neroslides` genutzt werden.
- `scripts/inline-html.mjs` bettet das Mobile-Bundle in eine einzelne `dist-mobile/index.html` ein und
  maskiert `src="`/`href="` in JavaScript-Template-Strings als `\x22`, damit der APK-Builder keine
  externen Referenzen erkennt (zur Laufzeit identisch).

## Dateiformat

- `.neroslides`: ZIP-Container (`packNeroFile`): `nero.json` = `{ header: {nero, app:'neroslides', kind:'presentation', version, savedAt}, content: Presentation }` + `assets/<key>` (Bilder).
- `content`: `{ title, theme: {name, bg, panel, text, muted, accent, headingFont, bodyFont}, slides: [{ id, layout, background?, elements: [...], notes, transition: {type, durationMs} }] }`.
- Elemente (Koordinatensystem 1280×720): `text`, `image`, `shape`, `chart` (ChartSpec aus `@nero/platform`), `table`; gemeinsame Felder `x, y, w, h, rotation?, opacity?, animation?`.
- Assets werden aus `.neroslides` und `.pptx` in einer `AssetMap` gehalten; `assets.ts` liefert Data-URLs (mit Cache).

## Funktionen

- Folien: Layouts (Titel, Titel+Inhalt, Zwei Spalten, Bild+Text, Abschnitt, Leer), hinzufügen, duplizieren, löschen,
  verschieben (Buttons und Drag&Drop in der Übersicht), Live-Miniaturen, Folienübersicht.
- Editor: Elemente auswählen, verschieben, an vier Ecken skalieren (Pointer Events, Touch), drehen, Deckkraft,
  Ebenen (vor/zurück/ganz vorn/hinten), löschen, duplizieren, Rückgängig/Wiederholen (max. 100 Schritte).
- Text: direkte Bearbeitung per Doppelklick, Schriftgröße, Schriftart, fett/kursiv/unterstrichen, Farbe,
  Ausrichtung, vertikale Ausrichtung, Aufzählung.
- Formen: Rechteck, abgerundetes Rechteck, Ellipse, Dreieck, Linie, Pfeil (Füllung/Kontur/Stärke).
- Bild einfügen (PNG/JPG/GIF direkt, WebP/BMP/SVG werden per Canvas nach PNG gewandelt; maximal 2400 px).
- Tabelle einfügen, Zellen im Eigenschaften-Panel bearbeiten, Zeilen/Spalten hinzufügen/entfernen, Kopfzeile.
- Diagramme: Dialog für Typ (Balken/Linie/Kreis), Titel, Kategorien, Reihen mit Live-Vorschau;
  Darstellung mit gemeinsamem `chartToSvg`; „Daten bearbeiten“ für vorhandene Diagramme.
- Designs: 5 Paletten/Vorlagen (Neon Dunkel, Business Hell, Minimal, Bildung, Nachtblau), eigene Farben
  (Hintergrund, Text, Akzent, Flächen, Sekundärtext) und Überschriftenschrift; 5 Vorlagen beim Erstellen + „Leer“.
- Animationen je Element: Erscheinen, Einblenden, Hereinfliegen (4 Richtungen) mit Dauer/Verzögerung;
  Folienübergänge: Überblenden, Schieben, Zoomen mit Dauer.
- Präsentationsmodus: Vollbild (Fullscreen-API, Fallback Fenster), Klick/Leertaste/Pfeile/Touch, schrittweises
  Aufdecken animierter Elemente, Fortschrittsbalken, Esc beendet.
- Referentenansicht: im selben Fenster (aktuelle Folie, nächste Folie, Notizen, Timer mit Start/Pause/Reset),
  damit auch auf Android nutzbar; Notizen-Ansicht zum Bearbeiten.
- Import/Export: PDF über `host.savePdf` (eine 16:9-Seite pro Folie, Vektor-Formen/Texte/SVG-Diagramme, Bilder als Data-URL),
  PPTX-Export (OOXML-ZIP mit Master, Layout, Theme, Notizen, Medien; Diagramme als PNG oder Tabelle),
  PPTX-Import (Texte, Formen, Tabellen, Bilder, Diagramme aus zwischengespeicherten Werten, Notizen, Hintergrund, Foliengröße),
  Import aus NeroText (`.nerotext` → `outlineFromHtml`), Diagramm aus NeroTabelle (`.nerochart.json`/JSON).
- Speichern/Öffnen über `host`-Dialoge, Autosave (Intervall aus gemeinsamen Einstellungen) mit Wiederherstellung
  nach Absturz, Verlauf (`recordRecent`/`loadRecent`), Startargumente `--recent=`/`--open=`.
- Gemeinsames Design-System (`Shared/theme.css`): dunkel/hell/System, Akzentfarbe, Einstellungsdialog (profilweit).

## Bekannte Einschränkungen / nicht geprüft

- Nicht in einem echten Electron-Fenster und nicht auf einem Android-Gerät/Emulator interaktiv geprüft
  (laut Vorgabe kein GUI-Start). Geprüft wurden TypeScript, 33 automatisierte Tests, Produktions- und
  Mobile-Build, Inhalt von ASAR/APK, APK-Signatur.
- PowerPoint-Gruppen (`p:grpSp`), SmartArt, eingebettete OLE-Objekte und Medien (Audio/Video) werden nicht importiert;
  nicht interpretierbare Objekte erscheinen als Hinweistext. Native PowerPoint-Diagramme werden nur eingeschränkt
  (zwischengespeicherte Reihen/Kategorien) übernommen.
- PPTX-Textformatierung wird pro Textfeld übernommen (nicht pro Textabschnitt); Aufzählungen werden als „• “ exportiert.
- Tabellenkopf-Bilder und Tabellenstile aus fremden PPTX-Dateien werden vereinfacht dargestellt.
- PDF-Export auf Android öffnet den System-Druckdialog („Als PDF speichern“), nicht direkt eine Datei – nicht auf Gerät geprüft.
- Folienhintergrund unterstützt nur Volltonfarben (keine Verläufe/Bilder als Hintergrund).
