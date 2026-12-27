import {
  documentSections,
  ensureSectionSpecs,
  mmToPx,
  pageSizePx,
  sectionZero,
  type DocumentContent,
  type SectionSpec,
} from './model';

export interface PageMetrics {
  pageW: number;
  pageH: number;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
  contentWidth: number;
  contentHeight: number;
  headerReserve: number;
  footerReserve: number;
}

const COLUMN_GAP_PX = 26;

export function effectiveHeader(section: SectionSpec, indexInSection: number): string {
  if (section.differentFirstPage) return indexInSection === 0 ? section.firstPageHeader : section.header;
  return section.header;
}

export function sectionPageMetrics(section: SectionSpec, indexInSection = 1): PageMetrics {
  const size = pageSizePx(section.page);
  const m = section.page.marginMm;
  const marginTop = mmToPx(m.top);
  const marginRight = mmToPx(m.right);
  const marginBottom = mmToPx(m.bottom);
  const marginLeft = mmToPx(m.left);
  const headerText = effectiveHeader(section, indexInSection);
  const headerReserve = headerText.trim() ? 26 : 0;
  const footerReserve = section.footer.trim() || section.showPageNumbers ? 26 : 0;
  const contentWidth = Math.max(100, size.w - marginLeft - marginRight);
  const contentHeight = Math.max(100, size.h - marginTop - marginBottom - headerReserve - footerReserve);
  return {
    pageW: size.w,
    pageH: size.h,
    marginTop,
    marginRight,
    marginBottom,
    marginLeft,
    contentWidth,
    contentHeight,
    headerReserve,
    footerReserve,
  };
}

/** Metriken des ersten Abschnitts (Abwärtskompatibilität). */
export function pageMetrics(content: DocumentContent): PageMetrics {
  return sectionPageMetrics(sectionZero(content));
}

export interface PageBox {
  sectionIndex: number;
  section: SectionSpec;
  /** Inhalt je Spalte; bei einspaltigen Seiten genau ein Eintrag. */
  columns: string[][];
  /** Alle Blöcke in Lesereihenfolge (Spalte 1, dann Spalte 2 …). */
  blocks: string[];
  /** 0-basierter Seitenindex innerhalb des Abschnitts. */
  indexInSection: number;
}

type Item = { type: 'block' | 'pagebreak' | 'sectionbreak'; html: string };

function splitTopLevel(html: string): Item[] {
  const items: Item[] = [];
  if (typeof document === 'undefined' || !document.body) {
    return [{ type: 'block', html: html || '<p><br></p>' }];
  }
  const wrapper = document.createElement('div');
  wrapper.innerHTML = html || '<p><br></p>';
  for (const node of Array.from(wrapper.childNodes)) {
    if (node.nodeType === 3) {
      const text = (node.textContent || '').trim();
      if (text) items.push({ type: 'block', html: `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>` });
      continue;
    }
    if (node.nodeType !== 1) continue;
    const el = node as HTMLElement;
    const tmp = document.createElement('div');
    tmp.appendChild(node.cloneNode(true));
    const outer = tmp.innerHTML;
    if (!outer.trim()) continue;
    if (el.classList.contains('nero-section-break') || el.hasAttribute('data-section-break')) {
      items.push({ type: 'sectionbreak', html: outer });
    } else if (el.classList.contains('nero-page-break')) {
      items.push({ type: 'pagebreak', html: outer });
    } else {
      // Falls ein Abschnittswechsel in einem Absatz steckt (z. B. nach Einfügen per Tastatur)
      if (el.querySelector('.nero-section-break[data-section-break]')) {
        const inner = Array.from(el.childNodes);
        for (const child of inner) {
          if (child.nodeType === 1 && (child as HTMLElement).classList.contains('nero-section-break')) {
            items.push({ type: 'sectionbreak', html: '' });
          }
        }
        continue;
      }
      items.push({ type: 'block', html: outer });
    }
  }
  return items;
}

function sectionForIndex(specs: SectionSpec[], index: number): SectionSpec {
  return specs[Math.min(index, specs.length - 1)] ?? sectionZero({
    page: { format: 'A4', orientation: 'portrait', marginMm: { top: 20, right: 20, bottom: 20, left: 20 } },
    header: '',
    footer: '',
    showPageNumbers: false,
  });
}

/**
 * Teilt das Dokument in Seiten mit Abschnitts- und Spaltenlayout auf (Messung im DOM).
 * Abschnittswechsel (`data-section-break`) starten einen neuen Abschnitt mit eigenem Layout,
 * Seitenumbrüche (`nero-page-break`) eine neue Seite. Bei mehrspaltigen Abschnitten werden
 * Blöcke erst spaltenweise gefüllt, bevor eine neue Seite beginnt.
 */
export function paginateLayout(contentInput: DocumentContent): PageBox[] {
  const content = ensureSectionSpecs(contentInput);
  const specs = documentSections(content);
  if (typeof document === 'undefined' || !document.body) {
    const section = specs[0];
    return [
      {
        sectionIndex: 0,
        section,
        columns: [[content.html || '<p><br></p>']],
        blocks: [content.html || '<p><br></p>'],
        indexInSection: 0,
      },
    ];
  }

  const items = splitTopLevel(content.html || '<p><br></p>');
  if (!items.some((i) => i.type === 'block')) items.push({ type: 'block', html: '<p><br></p>' });

  const measure = document.createElement('div');
  measure.setAttribute('aria-hidden', 'true');
  measure.style.position = 'fixed';
  measure.style.left = '-100000px';
  measure.style.top = '0';
  measure.style.visibility = 'hidden';
  measure.style.pointerEvents = 'none';
  measure.style.background = '#ffffff';
  measure.className = 'nero-paper-content nero-measure';
  document.body.appendChild(measure);

  const pages: PageBox[] = [];
  let sectionIndex = 0;
  let spec = sectionForIndex(specs, sectionIndex);
  let metrics = sectionPageMetrics(spec);
  let columnWidth = metrics.contentWidth;
  const setMeasureWidth = () => {
    const cols = Math.max(1, Math.min(3, spec.columns || 1));
    columnWidth = Math.max(60, (metrics.contentWidth - COLUMN_GAP_PX * (cols - 1)) / cols);
    measure.style.width = `${columnWidth}px`;
  };
  setMeasureWidth();

  let columnBlocks: string[][] = [[]];
  let colIndex = 0;
  let used = 0;
  let hasContent = false;
  let sectionHasPage = false;

  const ensureColumns = () => {
    const count = Math.max(1, Math.min(3, spec.columns || 1));
    while (columnBlocks.length < count) columnBlocks.push([]);
    if (columnBlocks.length > count) columnBlocks = columnBlocks.slice(0, count);
  };

  const pushPage = () => {
    ensureColumns();
    const sectionPages = pages.filter((p) => p.sectionIndex === sectionIndex);
    const cols = columnBlocks.map((c) => c.slice());
    pages.push({
      sectionIndex,
      section: spec,
      columns: cols,
      blocks: cols.flat(),
      indexInSection: sectionPages.length,
    });
    sectionHasPage = true;
    columnBlocks = Array.from({ length: Math.max(1, Math.min(3, spec.columns || 1)) }, () => []);
    colIndex = 0;
    used = 0;
    hasContent = false;
  };

  const nextColumn = () => {
    const count = Math.max(1, Math.min(3, spec.columns || 1));
    if (colIndex + 1 < count) {
      colIndex += 1;
      used = 0;
    } else {
      pushPage();
    }
  };

  const measureHeight = (html: string): number => {
    measure.innerHTML = html;
    const el = measure.firstElementChild as HTMLElement | null;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cs = window.getComputedStyle(el);
    const mt = parseFloat(cs.marginTop) || 0;
    const mb = parseFloat(cs.marginBottom) || 0;
    return rect.height + mt + mb;
  };

  const splitLongBlock = (html: string, maxHeight: number): string[] => {
    const m = /^<p([^>]*)>([^<]*)<\/p>$/i.exec(html.trim());
    if (!m) return [html];
    const attrs = m[1];
    const text = m[2].replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length < 2) return [html];
    const chunks: string[] = [];
    let current: string[] = [];
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    for (const word of words) {
      current.push(word);
      const candidate = `<p${attrs}>${esc(current.join(' '))}</p>`;
      if (measureHeight(candidate) > maxHeight && current.length > 1) {
        current.pop();
        chunks.push(`<p${attrs}>${esc(current.join(' '))}</p>`);
        current = [word];
      }
    }
    if (current.length) chunks.push(`<p${attrs}>${esc(current.join(' '))}</p>`);
    return chunks.length ? chunks : [html];
  };

  for (const item of items) {
    if (item.type === 'sectionbreak') {
      if (hasContent || !sectionHasPage) pushPage();
      sectionIndex += 1;
      spec = sectionForIndex(specs, sectionIndex);
      metrics = sectionPageMetrics(spec);
      setMeasureWidth();
      ensureColumns();
      colIndex = 0;
      used = 0;
      hasContent = false;
      sectionHasPage = false;
      continue;
    }
    if (item.type === 'pagebreak') {
      if (hasContent) pushPage();
      continue;
    }
    const pageH = metrics.contentHeight;
    let pieces = [item.html];
    let h = measureHeight(item.html);
    if (h > pageH) {
      const split = splitLongBlock(item.html, pageH);
      if (split.length > 1) pieces = split;
    }
    for (const piece of pieces) {
      const ph = measureHeight(piece);
      if (used > 0 && used + ph > pageH + 0.5) {
        nextColumn();
      }
      ensureColumns();
      columnBlocks[colIndex].push(piece);
      used += ph;
      hasContent = true;
    }
  }

  if (hasContent || !sectionHasPage || pages.length === 0) pushPage();
  measure.remove();
  return pages;
}

/** Wie paginateLayout, liefert aber nur die Blöcke je Seite (Alt-Signatur). */
export function paginateDocument(content: DocumentContent): string[][] {
  return paginateLayout(content).map((p) => p.blocks);
}
