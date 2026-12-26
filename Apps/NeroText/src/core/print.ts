import { escapeHtml } from '@nero/platform';
import { PAGE_DIMENSIONS_MM, formatParagraphText, type DocumentContent } from './model';

const PAPER_CSS = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #ffffff; color: #111111; }
  body { font-family: 'Segoe UI', Calibri, system-ui, -apple-system, Arial, sans-serif; font-size: 11pt; line-height: 1.55; }
  .nero-page { position: relative; overflow: hidden; background: #ffffff; display: flex; flex-direction: column; page-break-after: always; break-after: page; }
  .nero-page:last-child { page-break-after: auto; break-after: auto; }
  .nero-page-header { flex: none; height: 26px; font-size: 9pt; color: #555; border-bottom: 1px solid #ccc; margin-bottom: 6px; overflow: hidden; white-space: pre-wrap; }
  .nero-page-body { flex: 1; min-height: 0; overflow: hidden; }
  .nero-page-footer { flex: none; height: 22px; margin-top: 6px; padding-top: 4px; border-top: 1px solid #ccc; font-size: 9pt; color: #555; display: flex; align-items: center; justify-content: space-between; gap: 12px; overflow: hidden; }
  .nero-page-footer .ftr-pages { margin-left: auto; white-space: nowrap; }
  .nero-page-body > :first-child { margin-top: 0; }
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
  .nero-toc { border: 1px solid #c9d2cd; border-radius: 8px; padding: 10px 14px; margin: 0.6em 0 1em; }
  .nero-toc-title { font-weight: 700; margin-bottom: 6px; }
  .toc-item { display: flex; align-items: baseline; gap: 6px; font-size: 0.95em; line-height: 1.7; }
  .toc-level-2 { padding-left: 1.4em; }
  .toc-level-3 { padding-left: 2.8em; }
  .toc-dots { flex: 1; border-bottom: 1px dotted #9aa5a0; transform: translateY(-3px); }
  .toc-empty { color: #777; font-size: 0.9em; }
`;

/** Baut eine eigenständige HTML-Datei mit allen Seiten (für Vorschau und PDF). */
export function buildPrintHtml(content: DocumentContent, pages: string[][]): string {
  const dim = PAGE_DIMENSIONS_MM[content.page.format] ?? PAGE_DIMENSIONS_MM.A4;
  const landscape = content.page.orientation === 'landscape';
  const wmm = landscape ? dim.h : dim.w;
  const hmm = landscape ? dim.w : dim.h;
  const m = content.page.marginMm;
  const total = Math.max(1, pages.length);

  const pagesHtml = pages
    .map((blocks, i) => {
      const header = content.header.trim()
        ? `<div class="nero-page-header">${formatParagraphText(content.header)}</div>`
        : '';
      const footerBits: string[] = [];
      if (content.footer.trim()) footerBits.push(`<span class="ftr-text">${formatParagraphText(content.footer)}</span>`);
      if (content.showPageNumbers) footerBits.push(`<span class="ftr-pages">Seite ${i + 1} von ${total}</span>`);
      const footer = footerBits.length ? `<div class="nero-page-footer">${footerBits.join('')}</div>` : '';
      return `<section class="nero-page" style="width:${wmm}mm;height:${hmm}mm;padding:${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm;">${header}<div class="nero-page-body nero-paper-content">${blocks.join('')}</div>${footer}</section>`;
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
