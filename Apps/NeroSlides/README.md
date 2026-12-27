# NeroSlides 2.0.0

Präsentationsprogramm im Nero Ecosystem (Windows/Electron + Android/WebView, gleicher Code, gleiche Dateiformate).

## Starten (Entwicklung)

```bash
npm install
npm run dev            # Vite-Weboberfläche
npm run electron       # Windows-App (baut vorher)
npm run typecheck
npm test               # 86 Tests (Vitest)
```

## Builds / Releases

| Plattform | Befehl | Ergebnis |
| --- | --- | --- |
| Windows-Installer (NSIS, x64) | `npm run dist:win` | `release/NeroSlides-Setup-2.0.0.exe` → kopiert nach `NeroEcosystem/Releases/Windows/` |
| Android-APK (signiert, Debug-Schlüssel) | `node ../../Tools/build-apk.mjs --app neroslides` | `NeroEcosystem/Releases/Android/NeroSlides-2.0.0-android.apk` |

Hinweise zum Android-Build:
- `scripts/build-apk.mjs` und `android/MainActivity.java` sind lokale Kopien des gemeinsamen Builders ( korrigierter `PrintManager.print`-Aufruf).
- `scripts/inline-html.mjs` bettet das Mobile-Bundle in eine einzelne `dist-mobile/index.html` ein und
  maskiert `src="`/`href="` in JavaScript-Template-Strings als `\x22`, damit der APK-Builder keine
  externen Referenzen erkennt (zur Laufzeit identisch).

## Dateiformat

- `.neroslides`: ZIP-Container (`packNeroFile`, Header-Version 2): `nero.json` + `assets/<key>` (Bilder, Videos, Audio).
- `content`: `{ title, theme, master?, slides }`.
  - `theme`: `{ name, bg, panel, text, muted, accent, headingFont, bodyFont }`.
  - `master`: `{ background?, elements: SlideElement[], brandText?, showSlideNumber, showFooter, showDate, footerText?, dateFormat }`.
  - `slides[]`: `{ id, layout, background?, elements, notes, transition, section?, fields?, rehearsalMs? }`.
  - `fields`: `{ showSlideNumber?, showFooter?, showDate?, footerText? }` überschreibt den Master je Folie.
- Elemente (Koordinatensystem 1280×720): `text`, `image`, `shape` (Rechteck, abgerundet, Ellipse, Dreieck, Raute, Stern, Sprechblase, Linie, Pfeil),
  `chart` (ChartSpec aus `@nero/platform`: Säulen, Balken, Linie, Fläche, Kreis, Ring, Punkte; Datenbeschriftungen/Trendlinie),
  `table`, `ink` (Freihand: normierte Punkte, Farbe, Stärke), `media` (Video/Audio als Asset).
  Gemeinsame Felder: `x, y, w, h, rotation?, opacity?`, `animation?` (erste Animation) und `animations?` (Liste).
- Kompatibilität: Dateien der Version 1.x lassen sich weiter öffnen; alte Einzelanimationen werden übernommen.

## Funktionen (Version 2.0)

- **Folien & Abschnitte:** 8 Layouts (inkl. Zitat und Diagramm im Fokus), Folien hinzufügen/duplizieren/löschen/verschieben,
  Abschnitte je Folie, Gruppierung in Seitenleiste und Übersicht, Abschnitt umbenennen, Folien aus anderen `.neroslides`
  einfügen oder ganze Präsentationen zusammenführen (inkl. Assets).
- **Folienmaster & Felder:** Master-Hintergrund, Master-Elemente (z. B. Logo/Formen), Markentext, Fußzeile, Datum und
  Foliennummer mit Platzhaltern `{{nr}}`, `{{datum}}`, `{{fuss}}`, `{{titel}}`; pro Folie überschreibbar; Vorschau im Dialog.
  Master/Felder werden in Vorschau, Präsentation, PDF und PPTX gerendert.
- **Vorlagenbibliothek:** Kategorien Standard, Business, Schule, Wissenschaft, Technik, Kreativ, Minimal; 10 Vorlagen/Designs
  inkl. Zitat- und Diagrammfolien; Filter im Dialog „Neue Präsentation“.
- **Elemente:** Text, Bilder, Formen (neu: Raute, Stern, Sprechblase), Tabellen, Diagramme (7 Typen, Datenbeschriftungen,
  Trendlinien), Freihandstift (Werkzeugleiste, Farbe/Stärke im Eigenschaften-Panel), Video/Audio (lokale Dateien, Wiedergabe
  im Präsentationsmodus), SmartArt-ähnliche Grafiken (Prozess, Zyklus, Liste – echte Formen und Textfelder).
- **Animationen:** Erscheinen, Einblenden, Hereinfliegen, Wischen, Zoomen (Eingang); Verschwinden, Ausblenden (Ausgang);
  Puls (Hervorhebung); mehrere Animationen pro Objekt, Reihenfolge, Dauer, Verzögerung, Start „Bei Klick / Mit vorheriger /
  Nach vorheriger“; Zeitachse in `animations.ts`, Abspielen im Präsentationsmodus.
- **Übergänge:** Überblenden, Schieben, Drücken, Wischen, Zoomen, Morph-ähnlich, Aufdecken, Auflösen mit Dauer.
- **Präsentationsmodus:** Vollbild, Laserpointer (L), virtueller Stift (P) mit Radierer je Folie, Bildschirm schwärzen (B),
  Zoom (Z), Folienübersicht (O), Untertitel aus Notizen (C), Fortschritt, Tastatur/Touch, Messung der Probenzeit je Folie.
- **Referentenansicht:** aktuelle/nächste Folie, Notizen, Timer mit Pause/Reset, Probenzeit je Folie speichern und Gesamtzeit.
- **Präsentationscoach:** Design-Score, Hinweise zu Textmenge, kleiner Schrift, Kontrast, fehlenden Titeln, Lesezeit,
  inkonsistenten Schriftgrößen/Schriftarten/Farben; Ein-Klick-Korrekturen (Text aufteilen, Schrift vergrößern, Titel ergänzen),
  Sprechernotizen generieren, Zusammenfassung als Folie, Zusammenfassung kopieren; regelbasierte Textzusammenfassung.
- **Import/Export:** `.neroslides`, `.pptx` (Import/Export), Import aus `.nerotext` (Gliederung) und `.nerochart.json`,
  PDF-Export (eine 16:9-Seite pro Folie, Master/Felder, Vektor-Formen, Freihand, Medien).
- **Import/Export-Grenzen (ehrlich):** Freihandzeichnungen und Video/Audio werden **nicht** als PowerPoint-Objekt exportiert
  (PPTX enthält sie nicht); Animationen werden nicht nach PPTX exportiert; PPTX-Übergänge werden nur als Fade/Push/Wipe/Zoom
  geschrieben; ODP, alte Binärformate (.ppt), MP4-Videoexport, Übergangstöne, Kameraaufnahme und echte
  Bildschirmaufzeichnung sind nicht implementiert.

## Tastenkürzel

`Strg+S` Speichern · `Strg+O` Öffnen · `Strg+N` Neu · `Strg+Z/Y` Rückgängig/Wiederholen · `Strg+D` Duplizieren ·
`Entf` Element löschen · Pfeiltasten verschieben (mit `Umschalt` 10 px) · `Esc` Auswahl/Stift beenden ·
`F5` von Anfang präsentieren · `Umschalt+F5` ab aktueller Folie.
Im Präsentationsmodus: Pfeile/Leertaste, `S` Referent, `L` Laser, `P` Stift, `B` schwärzen, `Z` Zoom, `O` Übersicht,
`C` Untertitel, `Esc` beenden.

## Ehrliche Grenzen

- Oberfläche wurde nicht visuell durchgeklickt; Logik, Format-Roundtrips und Rendering sind automatisiert getestet
  (86 Tests), die Bedienung im Fenster nicht.
- PPTX-Interoperabilität mit Microsoft PowerPoint wurde nicht gegen PowerPoint selbst geprüft.
- Schriftarten werden nicht eingebettet; es werden Systemschriften verwendet.
- Die Android-App wurde nicht auf einem Gerät/Emulator gestartet.
