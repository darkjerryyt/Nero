import { uid } from '@nero/platform';
import {
  createPage,
  makeChecklistBlock,
  makeTableBlock,
  makeTextBlock,
  newChecklistItem,
} from './notebook';
import type { BackgroundType, Block, CustomTemplate, Page, Stroke } from './types';

export interface PageTemplate {
  id: string;
  name: string;
  description: string;
  background: BackgroundType;
  build: () => Pick<Page, 'blocks' | 'strokes'>;
}

function todayLabel(): string {
  try {
    return new Date().toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export const PAGE_TEMPLATES: PageTemplate[] = [
  {
    id: 'blank',
    name: 'Leer',
    description: 'Freie weiße Seite',
    background: 'blank',
    build: () => ({ blocks: [], strokes: [] }),
  },
  {
    id: 'lined',
    name: 'Liniert',
    description: 'Seite mit Linien',
    background: 'lined',
    build: () => ({ blocks: [], strokes: [] }),
  },
  {
    id: 'grid',
    name: 'Kariert',
    description: 'Seite mit Karoraster',
    background: 'grid',
    build: () => ({ blocks: [], strokes: [] }),
  },
  {
    id: 'dots',
    name: 'Punktraster',
    description: 'Seite mit Punkten',
    background: 'dots',
    build: () => ({ blocks: [], strokes: [] }),
  },
  {
    id: 'daily',
    name: 'Tagesnotiz',
    description: 'Datum, Notizfeld, Aufgaben und Termine',
    background: 'lined',
    build: () => ({
      blocks: [
        makeTextBlock(
          40,
          32,
          `<h1>Tagesnotiz</h1><p style="color:#8ba295">${todayLabel()}</p>`,
          740,
          104,
        ),
        makeTextBlock(40, 152, '<p><strong>Notizen</strong></p><p><br></p><p><br></p><p><br></p>', 740, 230),
        makeChecklistBlock(40, 400, 'Aufgaben', ['', '', ''], 360, 230),
        makeTextBlock(430, 400, '<p><strong>Termine</strong></p><p><br></p><p><br></p>', 350, 230),
      ],
      strokes: [],
    }),
  },
  {
    id: 'tasks',
    name: 'Aufgabenliste',
    description: 'Überschrift und Checkliste',
    background: 'blank',
    build: () => ({
      blocks: [
        makeTextBlock(40, 32, '<h1>Aufgaben</h1>', 740, 76),
        makeChecklistBlock(40, 128, 'Zu erledigen', ['', '', '', '', '', ''], 740, 520),
      ],
      strokes: [],
    }),
  },
  {
    id: 'meeting',
    name: 'Meeting',
    description: 'Überschrift, Themen-Tabelle und Aufgaben',
    background: 'lined',
    build: () => ({
      blocks: [
        makeTextBlock(40, 32, `<h1>Meeting</h1><p style="color:#8ba295">${todayLabel()}</p>`, 740, 104),
        makeTextBlock(40, 152, '<p><strong>Teilnehmer &amp; Ziele</strong></p><p><br></p>', 740, 120),
        makeTableBlock(40, 288, 4, 3, ['Thema', 'Verantwortlich', 'Frist'], 740, 220),
        makeChecklistBlock(40, 530, 'Aufgaben', Array.from({ length: 5 }, () => ''), 740, 300),
      ],
      strokes: [],
    }),
  },
  {
    id: 'cornell',
    name: 'Cornell-Notizen',
    description: 'Fragen-Spalte, Notizen und Zusammenfassung',
    background: 'lined',
    build: () => ({
      blocks: [
        makeTextBlock(40, 28, `<h1>Cornell-Notizen</h1><p style="color:#8ba295">${todayLabel()}</p>`, 740, 90),
        makeTextBlock(40, 134, '<p><strong>Fragen / Schlüsselbegriffe</strong></p>', 220, 470),
        makeTextBlock(286, 134, '<p><strong>Notizen</strong></p><p><br></p><p><br></p>', 494, 470),
        makeTextBlock(40, 630, '<p><strong>Zusammenfassung</strong></p><p><br></p>', 740, 180),
      ],
      strokes: [],
    }),
  },
  {
    id: 'weekly',
    name: 'Wochenplan',
    description: 'Woche auf einen Blick mit Aufgaben',
    background: 'grid',
    build: () => ({
      blocks: [
        makeTextBlock(40, 28, `<h1>Wochenplan</h1><p style="color:#8ba295">${todayLabel()}</p>`, 740, 90),
        makeTableBlock(40, 132, 4, 7, ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'], 740, 320),
        makeChecklistBlock(40, 480, 'Wochenziele', ['', '', '', '', ''], 740, 300),
      ],
      strokes: [],
    }),
  },
  {
    id: 'project',
    name: 'Projektplan',
    description: 'Ziele, Meilensteine und Aufgaben',
    background: 'blank',
    build: () => ({
      blocks: [
        makeTextBlock(40, 28, '<h1>Projektplan</h1>', 740, 70),
        makeTextBlock(40, 112, '<p><strong>Ziel &amp; Umfang</strong></p><p><br></p>', 740, 120),
        makeTextBlock(40, 258, '<p><strong>Meilensteine</strong></p>', 740, 44),
        makeTableBlock(40, 312, 4, 4, ['Meilenstein', 'Verantwortlich', 'Fällig', 'Status'], 740, 200),
        makeChecklistBlock(40, 540, 'Nächste Schritte', ['', '', '', ''], 740, 260),
      ],
      strokes: [],
    }),
  },
  {
    id: 'recipe',
    name: 'Rezept',
    description: 'Zutaten-Checkliste und Zubereitung',
    background: 'lined',
    build: () => ({
      blocks: [
        makeTextBlock(40, 28, '<h1>Rezept</h1>', 740, 70),
        makeChecklistBlock(40, 122, 'Zutaten', ['', '', '', '', '', ''], 300, 340),
        makeTextBlock(370, 122, '<p><strong>Zubereitung</strong></p><p>1. </p><p>2. </p><p>3. </p>', 410, 340),
        makeTextBlock(40, 500, '<p><strong>Notizen &amp; Varianten</strong></p><p><br></p>', 740, 160),
      ],
      strokes: [],
    }),
  },
];

export function getTemplate(id: string): PageTemplate {
  return PAGE_TEMPLATES.find((t) => t.id === id) ?? PAGE_TEMPLATES[0];
}

/** Erzeugt eine neue Seite aus einer Vorlage. */
export function createPageFromTemplate(templateId: string, title?: string): Page {
  const tpl = getTemplate(templateId);
  const page = createPage(title ?? tpl.name, tpl.background);
  const content = tpl.build();
  page.blocks = content.blocks;
  page.strokes = content.strokes;
  return page;
}

/** Wendet eine Vorlage auf eine bestehende Seite an (ersetzt Blöcke/Zeichnungen). */
export function applyTemplateToPage(page: Page, templateId: string): Page {
  const tpl = getTemplate(templateId);
  const content = tpl.build();
  return {
    ...page,
    background: tpl.background,
    blocks: content.blocks,
    strokes: content.strokes,
    updatedAt: Date.now(),
  };
}

export function newEmptyChecklistItem() {
  return newChecklistItem('');
}

/* ------------------------------------------------------------------ */
/* Eigene Vorlagen (aus bestehenden Seiten)                            */
/* ------------------------------------------------------------------ */

export const CUSTOM_TEMPLATE_PREFIX = 'custom:';

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function renewBlocks(blocks: Block[]): Block[] {
  return deepClone(blocks).map((b) => {
    const nb: Block = { ...b, id: uid(b.type) };
    if (nb.type === 'checklist') nb.items = nb.items.map((it) => ({ ...it, id: uid('item') }));
    return nb;
  });
}

function renewStrokes(strokes: Stroke[]): Stroke[] {
  return deepClone(strokes).map((s) => ({
    ...s,
    id: uid('stroke'),
    points: s.points.map((p) => ({ ...p })),
  }));
}

/** Erstellt eine eigene Vorlage aus einer Seite (Kopie ohne Verlauf/Papierkorb). */
export function customTemplateFromPage(page: Page, name: string, description = ''): CustomTemplate {
  return {
    id: uid('ctpl'),
    name: name.trim().slice(0, 60) || 'Eigene Vorlage',
    description: description.trim().slice(0, 120) || undefined,
    background: page.background,
    blocks: deepClone(page.blocks),
    strokes: deepClone(page.strokes),
    createdAt: Date.now(),
  };
}

/** Erzeugt eine Seite aus einer eigenen Vorlage (frische IDs). */
export function createPageFromCustomTemplate(tpl: CustomTemplate, title?: string): Page {
  const page = createPage(title ?? tpl.name, tpl.background);
  page.blocks = renewBlocks(tpl.blocks);
  page.strokes = renewStrokes(tpl.strokes);
  return page;
}

/** Wendet eine eigene Vorlage auf eine Seite an (ersetzt Blöcke/Zeichnungen). */
export function applyCustomTemplateToPage(page: Page, tpl: CustomTemplate): Page {
  return {
    ...page,
    background: tpl.background,
    blocks: renewBlocks(tpl.blocks),
    strokes: renewStrokes(tpl.strokes),
    updatedAt: Date.now(),
  };
}
