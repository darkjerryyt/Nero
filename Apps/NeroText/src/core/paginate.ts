import { mmToPx, pageSizePx, type DocumentContent } from './model';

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

export function pageMetrics(content: DocumentContent): PageMetrics {
  const size = pageSizePx(content.page);
  const m = content.page.marginMm;
  const marginTop = mmToPx(m.top);
  const marginRight = mmToPx(m.right);
  const marginBottom = mmToPx(m.bottom);
  const marginLeft = mmToPx(m.left);
  const headerReserve = content.header.trim() ? 26 : 0;
  const footerReserve = content.footer.trim() || content.showPageNumbers ? 26 : 0;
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

/**
 * Teilt die Top-Level-Blöcke des Dokuments auf Seiten auf (Messung im DOM).
 * Liefert pro Seite eine Liste von HTML-Blöcken.
 */
export function paginateDocument(content: DocumentContent): string[][] {
  const metrics = pageMetrics(content);
  if (typeof document === 'undefined' || !document.body) {
    return [[content.html || '<p><br></p>']];
  }

  // Messcontainer mit identischen Textstilen wie die Papieransicht
  const measure = document.createElement('div');
  measure.setAttribute('aria-hidden', 'true');
  measure.style.position = 'fixed';
  measure.style.left = '-100000px';
  measure.style.top = '0';
  measure.style.visibility = 'hidden';
  measure.style.pointerEvents = 'none';
  measure.style.width = `${metrics.contentWidth}px`;
  measure.style.background = '#ffffff';
  measure.className = 'nero-paper-content nero-measure';
  document.body.appendChild(measure);

  const wrapper = document.createElement('div');
  wrapper.innerHTML = content.html || '<p><br></p>';
  const rawBlocks = Array.from(wrapper.childNodes)
    .map((n) => {
      const tmp = document.createElement('div');
      tmp.appendChild(n.cloneNode(true));
      return tmp.innerHTML;
    })
    .filter((h) => h.length > 0 && h.trim() !== '');

  const blocks = rawBlocks.length ? rawBlocks : ['<p><br></p>'];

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

  // Nur einfache Absätze (reiner Text) werden bei Überlänge an Wortgrenzen geteilt.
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

  const pages: string[][] = [];
  let currentPage: string[] = [];
  let used = 0;
  const pageH = metrics.contentHeight;

  for (const block of blocks) {
    if (/class="[^"]*nero-page-break/.test(block)) {
      if (currentPage.length) {
        pages.push(currentPage);
        currentPage = [];
        used = 0;
      }
      continue;
    }
    let pieces = [block];
    let h = measureHeight(block);
    if (h > pageH) {
      const split = splitLongBlock(block, pageH);
      if (split.length > 1) {
        pieces = split;
      }
    }
    for (const piece of pieces) {
      const ph = measureHeight(piece);
      if (used > 0 && used + ph > pageH + 0.5) {
        pages.push(currentPage);
        currentPage = [];
        used = 0;
      }
      currentPage.push(piece);
      used += ph;
    }
  }
  if (currentPage.length || pages.length === 0) pages.push(currentPage);

  measure.remove();
  return pages;
}
