import { escapeHtml } from '@nero/platform';
import {
  PAGE_DIMENSIONS_MM,
  documentSections,
  ensureSectionSpecs,
  formatParagraphText,
  normalizeSectionSpec,
  sectionZero,
  type DocumentContent,
  type SectionSpec,
} from './model';
import { effectiveHeader, type PageBox } from './paginate';
import { analyzeFootnotes, applyFootnoteNumbers, escapeHtmlLocal, type ResolvedFootnote } from './academic';

const PAPER_CSS = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #ffffff; color: #111111; }
  body { font-family: 'Segoe UI', Calibri, system-ui, -apple-system, Arial, sans-serif; font-size: 11pt; line-height: 1.55; }
  .nero-page { position: relative; overflow: hidden; background: #ffffff; display: flex; flex-direction: column; page-break-after: always; break-after: page; }
  .nero-page:last-child { page-break-after: auto; break-after: auto; }
  .nero-page-header { flex: none; height: 26px; font-size: 9pt; color: #555; border-bottom: 1px solid #ccc; margin-bottom: 6px; overflow: hidden; white-space: pre-wrap; }
  .nero-page-body { flex: 1; min-height: 0; overflow: hidden; display: flex; gap: 7mm; }
  .nero-page-col { flex: 1 1 0; min-width: 0; overflow: hidden; }
  .nero-page-cols-1 .nero-page-col { columns: 1; }
  .nero-page-footnotes { flex: none; border-top: 1px solid #bbb; margin-top: 4px; padding-top: 3px; font-size: 8.5pt; line-height: 1.35; color: #222; }
  .nero-page-footnotes .fn-item { margin: 1px 0; }
  .nero-page-footnotes .fn-num { font-weight: 700; margin-right: 4px; vertical-align: super; font-size: 80%; }
  .nero-page-footer { flex: none; height: 22px; margin-top: 6px; padding-top: 4px; border-top: 1px solid #ccc; font-size: 9pt; color: #555; display: flex; align-items: center; justify-content: space-between; gap: 12px; overflow: hidden; }
  .nero-page-footer .ftr-pages { margin-left: auto; white-space: nowrap; }
  .nero-page-body > :first-child, .nero-page-col > :first-child { margin-top: 0; }
  .nero-watermark { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%) rotate(-42deg); font-size: 78pt; font-weight: 800; letter-spacing: 0.06em; white-space: nowrap; pointer-events: none; z-index: 0; user-select: none; }
  .nero-page-border { position: absolute; left: 7mm; top: 7mm; right: 7mm; bottom: 7mm; pointer-events: none; z-index: 0; }
  .nero-page-header, .nero-page-body, .nero-page-footer, .nero-page-footnotes { position: relative; z-index: 1; }
  .nero-paper-content h1, .nero-page-body h1 { font-size: 2em; font-weight: 700; margin: 0.55em 0 0.3em; line-height: 1.2; }
  .nero-paper-content h2, .nero-page-body h2 { font-size: 1.5em; font-weight: 700; margin: 0.6em 0 0.3em; line-height: 1.25; }
  .nero-paper-content h3, .nero-page-body h3 { font-size: 1.22em; font-weight: 700; margin: 0.65em 0 0.28em; line-height: 1.3; }
  .nero-paper-content p, .nero-page-body p { margin: 0 0 0.62em; }
  .nero-paper-content ul, .nero-page-body ul, .nero-paper-content ol, .nero-page-body ol { margin: 0 0 0.62em; padding-left: 1.6em; }
  .nero-paper-content li, .nero-page-body li { margin: 0.14em 0; }
  .nero-paper-content blockquote, .nero-page-body blockquote { margin: 0.5em 0 0.7em; padding: 0.1em 0 0.1em 1em; border-left: 3px solid #00a000; color: #444; font-style: italic; }
  .nero-paper-content pre, .nero-page-body pre { font-family: Consolas, 'Courier New', monospace; font-size: 0.9em; background: #f4f6f5; padding: 8px 10px; border-radius: 6px; white-space: pre-wrap; }
  .nero-paper-content table, .nero-page-body table { border-collapse: collapse; width: 100%; margin: 0.4em 0 0.8em; }
  .nero-paper-content td, .nero-page-body td, .nero-paper-content th, .nero-page-body th { border: 1px solid #9aa5a0; padding: 5px 8px; vertical-align: top; min-width: 24px; }
  .nero-paper-content img, .nero-page-body img { max-width: 100%; height: auto; }
  .nero-paper-content hr, .nero-page-body hr { border: none; border-top: 1px solid #7a867f; margin: 1em 0; }
  .nero-paper-content ins.nero-ins, .nero-page-body ins.nero-ins { text-decoration: underline; text-decoration-color: #00a000; text-decoration-thickness: 2px; }
  .nero-paper-content del.nero-del, .nero-page-body del.nero-del { color: #c22; text-decoration: line-through; }
  .nero-paper-content span.nero-comment, .nero-page-body span.nero-comment { background: rgba(255, 210, 0, 0.28); border-bottom: 1px dotted #b58b00; }
  .nero-paper-content sup.nero-footnote-ref, .nero-page-body sup.nero-footnote-ref { font-size: 0.72em; vertical-align: super; color: #067a06; font-weight: 700; }
  .nero-paper-content .nero-citation, .nero-page-body .nero-citation { color: #0a5c2a; }
  .nero-paper-content .nero-caption, .nero-page-body .nero-caption { font-size: 0.86em; color: #4a5a50; margin: 0.3em 0 0.9em; text-align: center; }
  .nero-paper-content .nero-bibliography, .nero-page-body .nero-bibliography { margin: 0.8em 0; }
  .nero-toc { border: 1px solid #c9d2cd; border-radius: 8px; padding: 10px 14px; margin: 0.6em 0 1em; }
  .nero-toc-title { font-weight: 700; margin-bottom: 6px; }
  .toc-item { display: flex; align-items: baseline; gap: 6px; font-size: 0.95em; line-height: 1.7; }
  .toc-level-2 { padding-left: 1.4em; }
  .toc-level-3 { padding-left: 2.8em; }
  .toc-dots { flex: 1; border-bottom: 1px dotted #9aa5a0; transform: translateY(-3px); }
  .toc-empty { color: #777; font-size: 0.9em; }
  .nero-endnotes { margin-top: 14px; border-top: 1px solid #bbb; padding-top: 6px; font-size: 0.9em; }
  .nero-endnotes .en-item { margin: 2px 0; }
`;

function asPageBoxes(content: DocumentContent, pages: string[][] | PageBox[]): PageBox[] {
  const norm = ensureSectionSpecs(content);
  const specs: SectionSpec[] = documentSections(norm);
  const first = specs[0];
  const out: PageBox[] = [];
  let sectionIdx = 0;
  let lastSpec = first;
  let sectionPageCount = 0;
  for (const p of pages) {
    if (Array.isArray(p)) {
      // Alt-Signatur: Abschnittswechsel ggf. anhand der Anzahl erkennen
      const containsBreak = p.some((b) => /data-section-break=/.test(b));
      out.push({
        sectionIndex: sectionIdx,
        section: lastSpec,
        columns: [p],
        blocks: p,
        indexInSection: sectionPageCount,
      });
      sectionPageCount += 1;
      if (containsBreak && sectionIdx + 1 < specs.length) {
        sectionIdx += 1;
        lastSpec = normalizeSectionSpec(specs[sectionIdx]);
        sectionPageCount = 0;
      }
    } else {
      out.push(p);
    }
  }
  return out;
}

function borderCss(border: DocumentContent['pageBorder']): string {
  switch (border.style) {
    case 'line':
      return `1px solid ${border.color}`;
    case 'double':
      return `${Math.max(3, border.width + 2)}px double ${border.color}`;
    case 'dashed':
      return `${border.width}px dashed ${border.color}`;
    case 'dotted':
      return `${border.width}px dotted ${border.color}`;
    default:
      return '';
  }
}

/**
 * Baut eine eigenständige HTML-Datei mit allen Seiten (für Vorschau und PDF).
 * Unterstützt Abschnitte mit eigenem Format/Ausrichtung/Rändern/Spalten sowie
 * Wasserzeichen, Seitenhintergrund, Seitenrahmen, Fuß-/Endnoten, Kopf- und Fußzeilen.
 */
export function buildPrintHtml(contentInput: DocumentContent, pagesInput: string[][] | PageBox[]): string {
  const content = ensureSectionSpecs(contentInput);
  const boxes = asPageBoxes(content, pagesInput);
  const firstSpec = boxes[0]?.section ?? sectionZero(content);
  const firstDim = PAGE_DIMENSIONS_MM[firstSpec.page.format] ?? PAGE_DIMENSIONS_MM.A4;
  const firstLandscape = firstSpec.page.orientation === 'landscape';
  const wmm = firstLandscape ? firstDim.h : firstDim.w;
  const hmm = firstLandscape ? firstDim.w : firstDim.h;
  const total = Math.max(1, boxes.length);

  // Noten global nummerieren und den Seiten zuordnen
  const analysis = analyzeFootnotes(
    boxes.map((b) => b.blocks),
    content.footnotes || [],
  );
  const border = borderCss(content.pageBorder);

  const pagesHtml = boxes
    .map((box, i) => {
      const spec = box.section;
      const dim = PAGE_DIMENSIONS_MM[spec.page.format] ?? PAGE_DIMENSIONS_MM.A4;
      const landscape = spec.page.orientation === 'landscape';
      const pageWmm = landscape ? dim.h : dim.w;
      const pageHmm = landscape ? dim.w : dim.h;
      const m = spec.page.marginMm;
      const headerText = effectiveHeader(spec, box.indexInSection);
      const header = headerText.trim() ? `<div class="nero-page-header">${formatParagraphText(headerText)}</div>` : '';
      const footerBits: string[] = [];
      if (spec.footer.trim()) footerBits.push(`<span class="ftr-text">${formatParagraphText(spec.footer)}</span>`);
      if (spec.showPageNumbers) footerBits.push(`<span class="ftr-pages">Seite ${i + 1} von ${total}</span>`);
      const footer = footerBits.length ? `<div class="nero-page-footer">${footerBits.join('')}</div>` : '';

      const colsHtml = box.columns
        .map(
          (col) =>
            `<div class="nero-page-col">${col
              .map((b) => applyFootnoteNumbers(b, analysis.markers))
              .join('')}</div>`,
        )
        .join('');
      const body = `<div class="nero-page-body nero-paper-content nero-page-cols-${box.columns.length}">${colsHtml}</div>`;

      const pageFootnotes = analysis.pageFootnotes[i] ?? [];
      const footnotesHtml = pageFootnotes.length
        ? `<div class="nero-page-footnotes">${pageFootnotes
            .map((f: ResolvedFootnote) => `<div class="fn-item"><span class="fn-num">${f.num}</span>${escapeHtmlLocal(f.text)}</div>`)
            .join('')}</div>`
        : '';

      const isLast = i === boxes.length - 1;
      const endnotesHtml =
        isLast && analysis.endnotes.length
          ? `<div class="nero-endnotes"><div class="nero-toc-title">Endnoten</div>${analysis.endnotes
              .map((f: ResolvedFootnote) => `<div class="en-item"><span class="fn-num">${f.num}</span> ${escapeHtmlLocal(f.text)}</div>`)
              .join('')}</div>`
          : '';

      const watermark = content.watermark.text.trim()
        ? `<div class="nero-watermark" style="opacity:${content.watermark.opacity};color:${content.watermark.color};">${escapeHtml(content.watermark.text)}</div>`
        : '';
      const borderEl = border ? `<div class="nero-page-border" style="border:${border};"></div>` : '';
      const bg = content.background ? `background:${content.background};` : '';
      return `<section class="nero-page" style="width:${pageWmm}mm;height:${pageHmm}mm;padding:${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm;${bg}">${watermark}${borderEl}${header}${body}${footnotesHtml}${endnotesHtml}${footer}</section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<title>${escapeHtml(content.title || 'NeroText-Dokument')}</title>
<style>
@page { size: ${wmm}mm ${hmm}mm; margin: 0; }
${PAPER_CSS}
@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style>
</head>
<body>${pagesHtml}</body>
</html>`;
}
