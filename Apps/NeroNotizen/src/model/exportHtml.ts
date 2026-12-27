import { escapeHtml } from '@nero/platform';
import { linkifyHtmlForExport } from './links';
import { allPages } from './notebook';
import { formatDueLabel, formatReminderLabel, priorityOf } from './tasks';
import type { Block, Notebook, Page, Stroke } from './types';

export interface ExportTheme {
  /** Seitenhintergrund der Notizseite. */
  paper: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  pageBg: string;
}

const FALLBACK_THEME: ExportTheme = {
  paper: '#101815',
  ink: '#e7f0ea',
  muted: '#8ba295',
  line: '#27392f',
  accent: '#00FF00',
  pageBg: '#070a09',
};

/** Liest die aktuellen Designfarben aus dem Dokument (für PDF-/HTML-Export). */
export function readExportTheme(): ExportTheme {
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') return FALLBACK_THEME;
  const cs = getComputedStyle(document.documentElement);
  const get = (name: string, fallback: string) => (cs.getPropertyValue(name) || '').trim() || fallback;
  return {
    paper: get('--nn-sheet', FALLBACK_THEME.paper),
    ink: get('--nn-ink', FALLBACK_THEME.ink),
    muted: get('--muted', FALLBACK_THEME.muted),
    line: get('--nn-rule', FALLBACK_THEME.line),
    accent: get('--accent', FALLBACK_THEME.accent),
    pageBg: get('--bg2', FALLBACK_THEME.pageBg),
  };
}

type AssetAccess = (id: string) => string | null;

function pathFromPoints(points: { x: number; y: number }[]): string {
  if (!points.length) return '';
  if (points.length === 1) return `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} l0.01 0`;
  let d = `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

function arrowHeadPath(a: { x: number; y: number }, b: { x: number; y: number }, width: number): string {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const len = Math.max(10, width * 3);
  const spread = Math.PI / 7;
  const p1 = { x: b.x - len * Math.cos(angle - spread), y: b.y - len * Math.sin(angle - spread) };
  const p2 = { x: b.x - len * Math.cos(angle + spread), y: b.y - len * Math.sin(angle + spread) };
  return `M${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L${b.x.toFixed(1)} ${b.y.toFixed(1)} L${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
}

function shapeSvg(s: Stroke): string {
  const pts = s.points;
  if (pts.length < 2) return '';
  const a = pts[0];
  const b = pts[pts.length - 1];
  const color = escapeHtml(s.color);
  const common = `fill="none" stroke="${color}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round"`;
  switch (s.shape) {
    case 'rect': {
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      const w = Math.max(1, Math.abs(b.x - a.x));
      const h = Math.max(1, Math.abs(b.y - a.y));
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2" ${common}/>`;
    }
    case 'ellipse': {
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const rx = Math.max(1, Math.abs(b.x - a.x) / 2);
      const ry = Math.max(1, Math.abs(b.y - a.y) / 2);
      return `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" ${common}/>`;
    }
    case 'arrow':
      return `<path d="M${a.x.toFixed(1)} ${a.y.toFixed(1)} L${b.x.toFixed(1)} ${b.y.toFixed(1)}" ${common}/><path d="${arrowHeadPath(a, b, s.width)}" ${common}/>`;
    case 'line':
    default:
      return `<path d="M${a.x.toFixed(1)} ${a.y.toFixed(1)} L${b.x.toFixed(1)} ${b.y.toFixed(1)}" ${common}/>`;
  }
}

function strokesSvg(strokes: Stroke[]): string {
  if (!strokes.length) return '';
  const parts = strokes.map((s) => {
    if (s.tool === 'shape') return shapeSvg(s);
    const opacity = s.tool === 'highlighter' ? 0.35 : 1;
    const width = s.tool === 'highlighter' ? s.width * 2.2 : s.width;
    return `<path d="${pathFromPoints(s.points)}" fill="none" stroke="${escapeHtml(s.color)}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"/>`;
  });
  return `<svg class="strokes" viewBox="0 0 820 1160" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
}

function checklistItemMeta(it: { priority?: string; dueAt?: number | null; reminderAt?: number | null }): string {
  const bits: string[] = [];
  const prio = priorityOf({ id: '', text: '', done: false, priority: it.priority as any });
  if (it.priority && prio !== 'medium') bits.push(prio === 'high' ? 'Priorität: Hoch' : 'Priorität: Niedrig');
  if (it.dueAt) bits.push(`Fällig: ${formatDueLabel(it.dueAt)}`);
  if (it.reminderAt) bits.push(`Erinnerung: ${formatReminderLabel(it.reminderAt)}`);
  return bits.length ? `<span class="chk-meta">${bits.map((b) => escapeHtml(b)).join(' · ')}</span>` : '';
}

function blockToHtml(block: Block, getAssetDataUrl: AssetAccess, knownTitles?: Set<string>): string {
  const style = `left:${block.x}px;top:${block.y}px;width:${block.w}px;height:${block.h}px;`;
  switch (block.type) {
    case 'text':
      return `<div class="blk txt" style="${style}">${linkifyHtmlForExport(block.html || '', knownTitles)}</div>`;
    case 'image': {
      const src = getAssetDataUrl(block.assetId);
      if (!src) {
        return `<div class="blk img missing" style="${style}">Bild nicht verfügbar</div>`;
      }
      return `<div class="blk img" style="${style}"><img src="${src}" alt="${escapeHtml(block.alt ?? '')}"/></div>`;
    }
    case 'table': {
      const rows = block.rows
        .map(
          (row, r) =>
            `<tr>${row
              .map((cell) => `<${r === 0 ? 'th' : 'td'}>${escapeHtml(cell ?? '')}</${r === 0 ? 'th' : 'td'}>`)
              .join('')}</tr>`,
        )
        .join('');
      return `<div class="blk table" style="${style}"><table>${rows}</table></div>`;
    }
    case 'checklist': {
      const items = block.items
        .map(
          (it) =>
            `<div class="chk-item"><span class="chk-box">${it.done ? '☑' : '☐'}</span><span class="chk-body"><span class="${it.done ? 'chk-done' : ''}">${escapeHtml(it.text)}</span>${checklistItemMeta(it)}</span></div>`,
        )
        .join('');
      return `<div class="blk chk" style="${style}">${block.title ? `<div class="chk-title">${escapeHtml(block.title)}</div>` : ''}${items}</div>`;
    }
    case 'attachment':
      return `<div class="blk att" style="${style}"><span class="att-icon">📎</span><span>${escapeHtml(block.name)}</span></div>`;
    case 'link':
      return `<div class="blk lnk" style="${style}"><span class="lnk-label">${escapeHtml(block.label)}</span><span class="lnk-url">${escapeHtml(block.url ?? '')}</span></div>`;
    default:
      return '';
  }
}

function pageBody(page: Page, getAssetDataUrl: AssetAccess, knownTitles?: Set<string>): string {
  const blocks = page.blocks.map((b) => blockToHtml(b, getAssetDataUrl, knownTitles)).join('\n');
  return `<div class="pageInner bg-${page.background}">
<div class="page-title-tag">${escapeHtml(page.title)}</div>
${blocks}
${strokesSvg(page.strokes)}
</div>`;
}

function documentShell(title: string, pagesHtml: string, theme: ExportTheme): string {
  const css = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { background: ${theme.pageBg}; color: ${theme.ink}; font-family: 'Segoe UI', system-ui, -apple-system, Arial, sans-serif; font-size: 15px; line-height: 1.45; }
  .page { position: relative; width: 794px; height: 1123px; overflow: hidden; background: ${theme.paper}; margin: 18px auto; box-shadow: 0 8px 30px rgba(0,0,0,.35); page-break-after: always; break-after: page; }
  .page:last-child { page-break-after: auto; break-after: auto; }
  .pageInner { position: relative; width: 820px; height: 1160px; transform: scale(0.96829); transform-origin: top left; color: ${theme.ink}; }
  .bg-lined { background-image: repeating-linear-gradient(to bottom, transparent 0, transparent 31px, ${theme.line} 32px); }
  .bg-grid { background-image: repeating-linear-gradient(to bottom, transparent 0, transparent 23px, ${theme.line} 24px), repeating-linear-gradient(to right, transparent 0, transparent 23px, ${theme.line} 24px); }
  .bg-dots { background-image: radial-gradient(circle, ${theme.line} 1.3px, transparent 1.4px); background-size: 20px 20px; }
  .blk { position: absolute; overflow: hidden; }
  .txt { padding: 2px 4px; font-size: 15px; }
  .txt h1 { font-size: 30px; margin: 0 0 6px; }
  .txt h2 { font-size: 23px; margin: 0 0 6px; }
  .txt h3 { font-size: 18px; margin: 0 0 4px; }
  .txt p { margin: 0 0 8px; }
  .txt ul, .txt ol { margin: 0 0 8px; padding-left: 22px; }
  .wiki-link { color: ${theme.accent}; border-bottom: 1px dotted ${theme.accent}; }
  .wiki-link.unresolved { color: ${theme.muted}; border-bottom-color: ${theme.muted}; }
  .img img { width: 100%; height: 100%; object-fit: contain; display: block; }
  .img.missing { color: ${theme.muted}; border: 1px dashed ${theme.line}; display: flex; align-items: center; justify-content: center; font-size: 12px; }
  .table table { width: 100%; border-collapse: collapse; font-size: 13px; }
  .table th, .table td { border: 1px solid ${theme.line}; padding: 5px 7px; text-align: left; vertical-align: top; }
  .table th { background: rgba(255,255,255,.04); font-weight: 600; }
  .chk { padding: 4px; font-size: 14px; }
  .chk-title { font-weight: 700; margin-bottom: 6px; }
  .chk-item { display: flex; gap: 8px; padding: 3px 0; align-items: flex-start; }
  .chk-body { display: flex; flex-direction: column; gap: 1px; }
  .chk-box { color: ${theme.accent}; font-size: 16px; line-height: 1.2; }
  .chk-done { text-decoration: line-through; opacity: .6; }
  .chk-meta { color: ${theme.muted}; font-size: 10.5px; }
  .att { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border: 1px solid ${theme.line}; border-radius: 10px; font-size: 13px; }
  .lnk { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border: 1px solid ${theme.line}; border-radius: 10px; font-size: 13px; }
  .lnk-label { font-weight: 600; color: ${theme.accent}; }
  .lnk-url { color: ${theme.muted}; font-size: 12px; word-break: break-all; }
  .strokes { position: absolute; left: 0; top: 0; width: 820px; height: 1160px; pointer-events: none; }
  .page-title-tag { position: absolute; right: 14px; top: 6px; font-size: 10px; letter-spacing: .02em; opacity: .45; z-index: 5; max-width: 60%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  @page { size: A4; margin: 0; }
  @media print {
    body { background: transparent; }
    .page { margin: 0; box-shadow: none; }
  }`;
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${escapeHtml(title)}</title>
<style>${css}</style>
</head>
<body>
${pagesHtml}
</body>
</html>`;
}

export function buildPageDocument(page: Page, theme: ExportTheme, getAssetDataUrl: AssetAccess): string {
  return documentShell(page.title, `<section class="page">${pageBody(page, getAssetDataUrl)}</section>`, theme);
}

export function buildNotebookDocument(
  notebook: Notebook,
  pages: Page[],
  theme: ExportTheme,
  getAssetDataUrl: AssetAccess,
): string {
  const list = pages.length ? pages : allPages(notebook).map((p) => p.page);
  const knownTitles = new Set(list.map((p) => p.title.trim().toLowerCase()));
  const html = list
    .map((p) => `<section class="page">${pageBody(p, getAssetDataUrl, knownTitles)}</section>`)
    .join('\n');
  return documentShell(notebook.title, html, theme);
}
