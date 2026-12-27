import { createEmptyDocument, normalizeDocument, type DocumentContent } from './model';

export interface DocumentTemplate {
  id: string;
  name: string;
  description: string;
  category: 'Geschäft' | 'Wissenschaft' | 'Persönlich' | 'Serienbrief';
  build: () => DocumentContent;
}

function tocPlaceholder(): string {
  return '<div class="nero-toc" data-nero-toc="1" contenteditable="false"><div class="nero-toc-title">Inhaltsverzeichnis</div><div class="nero-toc-entries"><div class="toc-empty">Wird beim Öffnen der Vorschau bzw. beim Export aktualisiert.</div></div></div><p><br></p>';
}

function doc(partial: Partial<DocumentContent>): DocumentContent {
  return normalizeDocument({ ...createEmptyDocument(), ...partial });
}

export const DOCUMENT_TEMPLATES: DocumentTemplate[] = [
  {
    id: 'blank',
    name: 'Leeres Dokument',
    description: 'A4, Hochformat, Standardränder',
    category: 'Geschäft',
    build: () => createEmptyDocument(),
  },
  {
    id: 'letter-din',
    name: 'Geschäftsbrief (DIN 5008)',
    description: 'Absender, Empfängerfeld, Datum, Betreff und Anrede auf A4',
    category: 'Geschäft',
    build: () =>
      doc({
        title: 'Geschäftsbrief',
        page: { format: 'A4', orientation: 'portrait', marginMm: { top: 25, right: 20, bottom: 20, left: 25 } },
        footer: 'Nero Muster GmbH · Musterstraße 1 · 12345 Musterstadt',
        html:
          '<p style="font-size:11px;color:#555;">Nero Muster GmbH · Musterstraße 1 · 12345 Musterstadt</p>' +
          '<p><br></p><p>Empfängerfirma<br>Ansprechpartner<br>Straße Hausnummer<br>PLZ Ort</p>' +
          '<p style="text-align:right;">Musterstadt, den {{Datum}}</p>' +
          '<p><strong>Betreff: Ihr Anliegen – Angebot Nr. 2026-001</strong></p>' +
          '<p>Sehr geehrte Damen und Herren,</p>' +
          '<p>vielen Dank für Ihre Anfrage. Hiermit erhalten Sie unser Angebot über die besprochenen Leistungen.</p>' +
          '<p>Für Rückfragen stehe ich Ihnen gern zur Verfügung.</p>' +
          '<p>Mit freundlichen Grüßen</p><p><br></p><p>Max Mustermann<br>Geschäftsführung</p>',
      }),
  },
  {
    id: 'report',
    name: 'Projektbericht',
    description: 'Titel, Inhaltsverzeichnis, nummerierte Abschnitte und Anhang',
    category: 'Geschäft',
    build: () =>
      doc({
        title: 'Projektbericht',
        showPageNumbers: true,
        header: 'Projektbericht',
        html:
          '<h1 style="text-align:center;">Projektbericht</h1>' +
          '<p style="text-align:center;font-style:italic;">Projektname · Zeitraum · Auftraggeber</p>' +
          tocPlaceholder() +
          '<h1>1. Zusammenfassung</h1><p>Fassen Sie hier Ziel, Vorgehen und Ergebnis auf einer halben Seite zusammen.</p>' +
          '<h1>2. Ausgangslage</h1><h2>2.1 Ziele</h2><p>Beschreiben Sie die Projektziele und Rahmenbedingungen.</p>' +
          '<h2>2.2 Vorgehen</h2><ul><li>Analyse</li><li>Umsetzung</li><li>Abnahme</li></ul>' +
          '<h1>3. Ergebnisse</h1><p>Stellen Sie Ergebnisse mit Tabellen und Abbildungen dar.</p>' +
          '<h1>4. Fazit und Empfehlungen</h1><p>Leiten Sie konkrete Empfehlungen ab.</p>' +
          '<h1>Anhang</h1><p>Quellen, Anlagen und Glossar.</p>',
      }),
  },
  {
    id: 'resume',
    name: 'Lebenslauf',
    description: 'Kontaktdaten, Profil, Werdegang und Kenntnisse',
    category: 'Persönlich',
    build: () =>
      doc({
        title: 'Lebenslauf',
        page: { format: 'A4', orientation: 'portrait', marginMm: { top: 18, right: 20, bottom: 18, left: 20 } },
        html:
          '<h1 style="margin-bottom:0;">Vorname Nachname</h1>' +
          '<p style="color:#555;">Straße Hausnummer · PLZ Ort · Telefon · E-Mail</p>' +
          '<h2>Profil</h2><p>Kurzprofil mit Schwerpunkten, Erfahrung und Zielsetzung (2–3 Sätze).</p>' +
          '<h2>Berufserfahrung</h2>' +
          '<table class="nero-table"><tbody><tr><th>Zeitraum</th><th>Position</th><th>Unternehmen</th></tr>' +
          '<tr><td>2023 – heute</td><td>Position</td><td>Unternehmen, Ort</td></tr>' +
          '<tr><td>2020 – 2023</td><td>Position</td><td>Unternehmen, Ort</td></tr></tbody></table>' +
          '<h2>Ausbildung</h2><table class="nero-table"><tbody><tr><th>Zeitraum</th><th>Abschluss</th><th>Einrichtung</th></tr>' +
          '<tr><td>2017 – 2020</td><td>Studium</td><td>Hochschule, Ort</td></tr></tbody></table>' +
          '<h2>Kenntnisse</h2><ul><li>Sprachen: Deutsch (Muttersprache), Englisch (verhandlungssicher)</li><li>Software: …</li></ul>',
      }),
  },
  {
    id: 'minutes',
    name: 'Besprechungsprotokoll',
    description: 'Teilnehmer, Tagesordnung, Beschlüsse und Aufgaben',
    category: 'Geschäft',
    build: () =>
      doc({
        title: 'Besprechungsprotokoll',
        showPageNumbers: true,
        html:
          '<h1>Protokoll der Besprechung</h1>' +
          '<table class="nero-table"><tbody><tr><th>Thema</th><td>…</td></tr><tr><th>Datum</th><td>…</td></tr>' +
          '<tr><th>Ort</th><td>…</td></tr><tr><th>Leitung</th><td>…</td></tr><tr><th>Teilnehmende</th><td>…</td></tr></tbody></table>' +
          '<h2>1. Tagesordnung</h2><ol><li>Punkt 1</li><li>Punkt 2</li></ol>' +
          '<h2>2. Beschlüsse</h2><ul><li>Beschluss 1</li></ul>' +
          '<h2>3. Aufgaben</h2><table class="nero-table"><tbody><tr><th>Aufgabe</th><th>Verantwortlich</th><th>Frist</th></tr>' +
          '<tr><td>…</td><td>…</td><td>…</td></tr></tbody></table>' +
          '<h2>4. Nächster Termin</h2><p>…</p>',
      }),
  },
  {
    id: 'academic',
    name: 'Wissenschaftliche Arbeit',
    description: 'Titelblatt, Abstract, Gliederung, Zitierhinweis und Literaturverzeichnis',
    category: 'Wissenschaft',
    build: () =>
      doc({
        title: 'Wissenschaftliche Arbeit',
        showPageNumbers: true,
        firstPageHeader: '',
        differentFirstPage: true,
        header: 'Titel der Arbeit',
        html:
          '<p><br></p><p style="text-align:center;font-size:30px;font-weight:bold;">Titel der wissenschaftlichen Arbeit</p>' +
          '<p style="text-align:center;font-style:italic;">Untertitel</p><p><br></p>' +
          '<p style="text-align:center;">Hochschule · Fachbereich · Seminar</p>' +
          '<p style="text-align:center;">Vorgelegt von: Vorname Nachname</p>' +
          '<p style="text-align:center;">Betreuung: … · Abgabedatum: …</p>' +
          '<div class="nero-page-break" contenteditable="false"></div><p><br></p>' +
          '<h1>Abstract</h1><p>Fassen Sie Forschungsfrage, Methode, Ergebnisse und Schlussfolgerung auf 150–250 Wörtern zusammen.</p>' +
          tocPlaceholder() +
          '<h1>1. Einleitung</h1><p>Problemstellung, Zielsetzung und Aufbau der Arbeit.</p>' +
          '<h1>2. Theoretischer Hintergrund</h1><h2>2.1 Forschungsstand</h2><p>Darstellung relevanter Literatur.</p>' +
          '<h1>3. Methodik</h1><p>Untersuchungsdesign, Stichprobe, Instrumente und Auswertung.</p>' +
          '<h1>4. Ergebnisse</h1><p>Darstellung der Ergebnisse mit Abbildungen und Tabellen.</p>' +
          '<h1>5. Diskussion</h1><p>Einordnung, Limitationen und Ausblick.</p>' +
          '<h1>Literaturverzeichnis</h1><p>Nutzen Sie den Quellenmanager (Extras → Quellen &amp; Zitate), um Einträge nach APA, MLA oder Chicago einzufügen.</p>',
      }),
  },
  {
    id: 'mailmerge',
    name: 'Serienbrief',
    description: 'Brief mit Platzhaltern {{Anrede}}, {{Name}}, {{Firma}}, {{Ort}}',
    category: 'Serienbrief',
    build: () =>
      doc({
        title: 'Serienbrief',
        page: { format: 'A4', orientation: 'portrait', marginMm: { top: 25, right: 20, bottom: 20, left: 25 } },
        html:
          '<p style="font-size:11px;color:#555;">Nero Muster GmbH · Musterstraße 1 · 12345 Musterstadt</p>' +
          '<p><br></p><p><strong>{{Anrede}}</strong><br>{{Name}}<br>{{Firma}}<br>{{Ort}}</p>' +
          '<p style="text-align:right;">Musterstadt, den 1. Januar 2026</p>' +
          '<p><strong>Betreff: Einladung zur Nero-Produktvorstellung</strong></p>' +
          '<p>Sehr geehrte Damen und Herren,</p>' +
          '<p>hiermit laden wir Sie herzlich zur Vorstellung unserer neuen Nero-Produkte ein.</p>' +
          '<p>Über Ihre Teilnahme freuen wir uns sehr.</p>' +
          '<p>Mit freundlichen Grüßen</p><p><br></p><p>Max Mustermann</p>',
      }),
  },
];

export function getDocumentTemplate(id: string): DocumentTemplate {
  return DOCUMENT_TEMPLATES.find((t) => t.id === id) ?? DOCUMENT_TEMPLATES[0];
}

/** Erzeugt ein neues Dokument aus einer Vorlage. */
export function newDocumentFromTemplate(id: string): DocumentContent {
  const template = getDocumentTemplate(id);
  const built = template.build();
  return normalizeDocument({ ...built, title: template.id === 'blank' ? 'Unbenannt' : template.name });
}
