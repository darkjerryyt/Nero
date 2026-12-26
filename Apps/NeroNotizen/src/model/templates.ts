import {
  createPage,
  makeChecklistBlock,
  makeTableBlock,
  makeTextBlock,
  newChecklistItem,
} from './notebook';
import type { BackgroundType, Page } from './types';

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
