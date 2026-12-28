import {
  bytesToDataUrl,
  dataUrlToBytes,
  escapeXml,
  strFromU8,
  strToU8,
  unzipSync,
  zipSync,
} from '@nero/platform';
import { defaultPageLayout, normalizeDocument, pageSizePx, type DocumentContent, type Footnote, type PageLayout } from './model';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const EMU_PER_PX = 9525;
const TWIPS_PER_MM = 56.6929;

/* ------------------------------------------------------------------ */
/* Hilfsfunktionen Farbe / Stil                                        */
/* ------------------------------------------------------------------ */

const NAMED_COLORS: Record<string, string> = {
  black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF',
  yellow: 'FFFF00', orange: 'FFA500', purple: '800080', gray: '808080', grey: '808080',
  cyan: '00FFFF', magenta: 'FF00FF', silver: 'C0C0C0', maroon: '800000', navy: '000080',
};

export function cssColorToHex(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) return (m[1][0] + m[1][0] + m[1][1] + m[1][1] + m[1][2] + m[1][2]).toUpperCase();
  m = /^#([0-9a-f]{6})$/.exec(v);
  if (m) return m[1].toUpperCase();
  m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(v);
  if (m) {
    const h = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
    return (h(Number(m[1])) + h(Number(m[2])) + h(Number(m[3]))).toUpperCase();
  }
  if (NAMED_COLORS[v]) return NAMED_COLORS[v];
  return null;
}

function parseStyleAttr(el: Element): Record<string, string> {
  const style = el.getAttribute('style') || '';
  const out: Record<string, string> = {};
  for (const part of style.split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    out[part.slice(0, idx).trim().toLowerCase()] = part.slice(idx + 1).trim();
  }
  return out;
}

function fontSizePxToHalfPt(value: string | undefined): number | null {
  if (!value) return null;
  const m = /^([\d.]+)\s*(px|pt|em|rem)?$/i.exec(value.trim());
  if (!m) return null;
  let px = Number(m[1]);
  const unit = (m[2] || 'px').toLowerCase();
  if (unit === 'pt') px = px * (96 / 72);
  else if (unit === 'em' || unit === 'rem') px = px * 16;
  if (!Number.isFinite(px) || px < 4) return null;
  // 1 px = 0,75 pt; halbe Punkte = px * 1.5
  return Math.round(px * 1.5);
}

/* ------------------------------------------------------------------ */
/* DOCX-Export                                                         */
/* ------------------------------------------------------------------ */

interface RunCtx {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  sizeHalfPt?: number;
  font?: string;
  vertAlign?: 'superscript' | 'subscript';
  skip?: boolean;
}

interface ExporterState {
  relCounter: number;
  media: { relId: string; name: string; bytes: Uint8Array; mime: string }[];
  drawingCounter: number;
  footnotes: { id: string; text: string }[];
  footnoteMap: Map<string, string>;
  footnoteIds: Set<string>;
  hyperlinks: { relId: string; url: string }[];
  nums: { numId: number; ordered: boolean }[];
}

function runXml(text: string, ctx: RunCtx): string {
  if (ctx.skip || text === '') return '';
  let rPr = '';
  // OOXML-Reihenfolge (CT_RPr): rFonts, b, bCs, i, iCs, strike, color, sz, szCs, u, vertAlign.
  if (ctx.font) rPr += `<w:rFonts w:ascii="${escapeXml(ctx.font)}" w:hAnsi="${escapeXml(ctx.font)}"/>`;
  if (ctx.bold) rPr += '<w:b/><w:bCs/>';
  if (ctx.italic) rPr += '<w:i/><w:iCs/>';
  if (ctx.strike) rPr += '<w:strike/>';
  if (ctx.color) rPr += `<w:color w:val="${ctx.color}"/>`;
  if (ctx.sizeHalfPt) rPr += `<w:sz w:val="${ctx.sizeHalfPt}"/><w:szCs w:val="${ctx.sizeHalfPt}"/>`;
  if (ctx.underline) rPr += '<w:u w:val="single"/>';
  if (ctx.vertAlign) rPr += `<w:vertAlign w:val="${ctx.vertAlign}"/>`;
  const pieces = text.split(/\r?\n/);
  const content = pieces
    .map((p, i) => `${i > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${escapeXml(p)}</w:t>`)
    .join('');
  return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${content}</w:r>`;
}

function mimeToExt(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpeg';
  if (m.includes('gif')) return 'gif';
  if (m.includes('bmp')) return 'bmp';
  if (m.includes('webp')) return 'webp';
  if (m.includes('svg')) return 'svg';
  return 'png';
}

function memoryImageSize(dataUrl: string): { w: number; h: number } {
  // SVG: viewBox oder width/height aus dem Text lesen
  if (dataUrl.startsWith('data:image/svg')) {
    try {
      const comma = dataUrl.indexOf(',');
      const raw = decodeURIComponent(dataUrl.slice(comma + 1));
      const vb = /viewBox="([\d.\s-]+)"/.exec(raw);
      if (vb) {
        const parts = vb[1].split(/\s+/).map(Number);
        if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
          return { w: parts[2], h: parts[3] };
        }
      }
    } catch {
      /* ignore */
    }
  }
  return { w: 480, h: 320 };
}

function imageRunXml(el: Element, state: ExporterState, maxWidthPx: number): string {
  const src = el.getAttribute('src') || '';
  if (!src.startsWith('data:image/')) return '';
  let decoded: { mime: string; data: Uint8Array };
  try {
    decoded = dataUrlToBytes(src);
  } catch {
    return '';
  }
  const ext = mimeToExt(decoded.mime);
  const name = `image${++state.drawingCounter}.${ext}`;
  const relId = `rId${++state.relCounter}`;
  state.media.push({ relId, name, bytes: decoded.data, mime: decoded.mime });

  const style = parseStyleAttr(el);
  let w = Number(el.getAttribute('width')) || 0;
  let h = Number(el.getAttribute('height')) || 0;
  if (!w || !h) {
    const dims = memoryImageSize(src);
    if (!w) w = dims.w;
    if (!h) h = dims.h;
    if (style.width && /px$/.test(style.width)) w = parseFloat(style.width);
    if (style.height && /px$/.test(style.height)) h = parseFloat(style.height);
    if (!h && w) h = Math.round((w * 3) / 4);
  }
  if (w > maxWidthPx && maxWidthPx > 0) {
    h = Math.round((h * maxWidthPx) / w);
    w = maxWidthPx;
  }
  const cx = Math.round(w * EMU_PER_PX);
  const cy = Math.round(h * EMU_PER_PX);
  const drawId = state.drawingCounter;
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${drawId}" name="${name}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${drawId}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

function inlineToXml(node: Node, ctx: RunCtx, out: string[], state: ExporterState, maxWidthPx: number): void {
  if (ctx.skip) return;
  if (node.nodeType === 3) {
    const text = (node.textContent || '').replace(/\u00a0/g, ' ');
    out.push(runXml(text, ctx));
    return;
  }
  if (node.nodeType !== 1) return;
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === 'br') {
    out.push('<w:r><w:br/></w:r>');
    return;
  }
  if (tag === 'img') {
    out.push(imageRunXml(el, state, maxWidthPx));
    return;
  }
  if (tag === 'del' && el.classList.contains('nero-del')) return;
  if (tag === 'script' || tag === 'style') return;

  // Fußnoten-Markierung → echte Word-Fußnote (w:footnoteReference)
  if (tag === 'sup' && (el.getAttribute('class') || '').includes('nero-footnote-ref')) {
    const fnId = el.getAttribute('data-footnote-id') || '';
    const text = fnId ? state.footnoteMap.get(fnId) : undefined;
    if (fnId && text !== undefined) {
      let num = state.footnotes.findIndex((f) => f.id === fnId) + 1;
      if (!num) {
        state.footnotes.push({ id: fnId, text });
        state.footnoteIds.add(fnId);
        num = state.footnotes.length;
      }
      out.push(`<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${num}"/></w:r>`);
    }
    return;
  }

  // Externe Hyperlinks als echte Word-Hyperlinks mit Beziehung
  if (tag === 'a') {
    const href = (el.getAttribute('href') || '').trim();
    if (/^(https?:|mailto:|tel:)/i.test(href)) {
      const relId = `rId${++state.relCounter}`;
      state.hyperlinks.push({ relId, url: href });
      const runs: string[] = [];
      const linkCtx: RunCtx = { ...ctx, underline: true };
      for (const child of Array.from(el.childNodes)) inlineToXml(child, linkCtx, runs, state, maxWidthPx);
      if (runs.length) {
        out.push(`<w:hyperlink r:id="${relId}" w:history="1">${runs.join('')}</w:hyperlink>`);
        return;
      }
      state.hyperlinks.pop();
    }
  }

  const next: RunCtx = { ...ctx };
  const cls = el.getAttribute('class') || '';
  if (tag === 'b' || tag === 'strong') next.bold = true;
  if (tag === 'i' || tag === 'em') next.italic = true;
  if (tag === 'u' || tag === 'ins') next.underline = next.underline || tag === 'u';
  if (tag === 's' || tag === 'strike') next.strike = true;
  if (tag === 'sub') next.vertAlign = 'subscript';
  if (tag === 'sup') next.vertAlign = 'superscript';
  if (tag === 'code') next.font = 'Consolas';
  if (tag === 'font') {
    const face = el.getAttribute('face');
    if (face) next.font = face;
    const color = cssColorToHex(el.getAttribute('color'));
    if (color) next.color = color;
    if (el.getAttribute('size')) {
      const map: Record<string, number> = { '1': 16, '2': 20, '3': 24, '4': 28, '5': 36, '6': 48, '7': 72 };
      const sz = map[el.getAttribute('size') || ''];
      if (sz) next.sizeHalfPt = sz;
    }
  }
  if (tag === 'span' || tag === 'div' || tag === 'p' || tag === 'font') {
    const style = parseStyleAttr(el);
    if (style.color) {
      const c = cssColorToHex(style.color);
      if (c) next.color = c;
    }
    if (style['font-size']) {
      const sz = fontSizePxToHalfPt(style['font-size']);
      if (sz) next.sizeHalfPt = sz;
    }
    if (style['font-family']) next.font = style['font-family'].split(',')[0].replace(/["']/g, '').trim();
    if (style['font-weight'] && (style['font-weight'] === 'bold' || Number(style['font-weight']) >= 600)) next.bold = true;
    if (style['font-style'] === 'italic') next.italic = true;
    const deco = style['text-decoration'] || '';
    if (deco.includes('underline')) next.underline = true;
    if (deco.includes('line-through')) next.strike = true;
  }
  if (cls.includes('nero-ins')) next.underline = next.underline || false;
  if (tag === 'a') next.underline = true;

  for (const child of Array.from(el.childNodes)) {
    inlineToXml(child, next, out, state, maxWidthPx);
  }
}

const BLOCK_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'table', 'blockquote', 'pre', 'hr', 'section', 'article']);

function alignmentOf(el: Element): string | null {
  const style = parseStyleAttr(el);
  const ta = (style['text-align'] || el.getAttribute('align') || '').toLowerCase();
  if (ta === 'center') return 'center';
  if (ta === 'right' || ta === 'end') return 'right';
  if (ta === 'justify') return 'both';
  return null;
}

function paraXml(runs: string, opts: { style?: string; indLeft?: number; jc?: string | null; numPr?: string } = {}): string {
  let pPr = '';
  if (opts.style) pPr += `<w:pStyle w:val="${opts.style}"/>`;
  if (opts.numPr) pPr += opts.numPr;
  if (opts.indLeft) pPr += `<w:ind w:left="${opts.indLeft}"/>`;
  if (opts.jc) pPr += `<w:jc w:val="${opts.jc}"/>`;
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${runs}</w:p>`;
}

function isBlockElement(el: Element): boolean {
  return BLOCK_TAGS.has(el.tagName.toLowerCase());
}

function cellParagraphsXml(td: Element, state: ExporterState, maxWidthPx: number, baseCtx: RunCtx = {}): string {
  const paras: string[] = [];
  let current: string[] = [];
  const flush = () => {
    paras.push(paraXml(current.join('')));
    current = [];
  };
  const visit = (node: Node) => {
    if (node.nodeType === 3) {
      const t = (node.textContent || '').replace(/\u00a0/g, ' ');
      if (t) current.push(runXml(t, baseCtx));
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === 'br') {
      flush();
      return;
    }
    if (tag === 'p' || tag === 'div') {
      if (current.length) flush();
      for (const c of Array.from(el.childNodes)) visit(c);
      flush();
      return;
    }
    inlineToXml(el, baseCtx, current, state, maxWidthPx);
  };
  for (const c of Array.from(td.childNodes)) visit(c);
  if (current.length || paras.length === 0) flush();
  return paras.join('') || '<w:p/>';
}

function tableXml(table: Element, state: ExporterState, maxWidthPx: number): string {
  const rows = Array.from(table.querySelectorAll('tr')).filter(
    (tr) => tr.closest('table') === table,
  );
  if (!rows.length) return '';
  const cols = Math.max(1, ...rows.map((r) => Array.from(r.children).filter((c) => /^(TD|TH)$/i.test(c.tagName)).length));
  let grid = '';
  for (let i = 0; i < cols; i++) grid += '<w:gridCol w:w="2400"/>';
  let body = '';
  for (const tr of rows) {
    let row = '<w:tr>';
    const cells = Array.from(tr.children).filter((c) => /^(TD|TH)$/i.test(c.tagName));
    for (const cell of cells) {
      const header = cell.tagName.toUpperCase() === 'TH';
      row += `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${cellParagraphsXml(cell, state, maxWidthPx, header ? { bold: true } : {})}</w:tc>`;
    }
    row += '</w:tr>';
    body += row;
  }
  const borders =
    '<w:tblBorders>' +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
      .map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="999999"/>`)
      .join('') +
    '</w:tblBorders>';
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${borders}</w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>`;
}

function blockToXml(el: Element, state: ExporterState, maxWidthPx: number, listLevel = 0): string {
  const tag = el.tagName.toLowerCase();
  const maxW = Math.max(120, maxWidthPx);

  if (el.classList.contains('nero-page-break')) return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

  if (el.hasAttribute('data-nero-toc')) {
    const items = Array.from(el.querySelectorAll('.toc-item'));
    return items
      .map((item) => {
        const text = Array.from(item.querySelectorAll('.toc-text')).map((n) => n.textContent || '').join('');
        const page = Array.from(item.querySelectorAll('.toc-page')).map((n) => n.textContent || '').join('');
        return paraXml(runXml(`${text}${page ? `  ....  ${page}` : ''}`, { sizeHalfPt: 22 }), {});
      })
      .join('');
  }

  if (/^h[1-6]$/.test(tag)) {
    const level = Math.min(3, Number(tag[1]));
    const runs: string[] = [];
    for (const c of Array.from(el.childNodes)) inlineToXml(c, {}, runs, state, maxW);
    return paraXml(runs.join(''), { style: `Heading${level}` });
  }

  if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article') {
    const children = Array.from(el.childNodes);
    const hasBlockChild = children.some((c) => c.nodeType === 1 && isBlockElement(c as Element));
    if (hasBlockChild) {
      const parts: string[] = [];
      let inlineBuffer: string[] = [];
      const flushInline = () => {
        if (inlineBuffer.length) {
          parts.push(paraXml(inlineBuffer.join(''), { jc: alignmentOf(el) }));
          inlineBuffer = [];
        }
      };
      for (const c of children) {
        if (c.nodeType === 1 && isBlockElement(c as Element)) {
          flushInline();
          parts.push(blockToXml(c as Element, state, maxW));
        } else {
          inlineToXml(c, {}, inlineBuffer, state, maxW);
        }
      }
      flushInline();
      return parts.join('');
    }
    const runs: string[] = [];
    for (const c of children) inlineToXml(c, {}, runs, state, maxW);
    const jc = alignmentOf(el);
    return paraXml(runs.join(''), { jc });
  }

  if (tag === 'ul' || tag === 'ol') {
    const ordered = tag === 'ol';
    const numId = state.nums.length + 1;
    state.nums.push({ numId, ordered });
    const level = Math.min(8, Math.max(0, listLevel));
    const numPr = `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`;
    const parts: string[] = [];
    const items = Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'li');
    for (const li of items) {
      const nested: Element[] = [];
      const runs: string[] = [];
      for (const c of Array.from(li.childNodes)) {
        if (c.nodeType === 1 && /^(UL|OL)$/i.test((c as Element).tagName)) {
          nested.push(c as Element);
        } else if (c.nodeType === 1 && isBlockElement(c as Element) && (c as Element).tagName.toLowerCase() !== 'p') {
          inlineToXml(c, {}, runs, state, maxW);
        } else if (c.nodeType === 1 && (c as Element).tagName.toLowerCase() === 'p') {
          for (const cc of Array.from(c.childNodes)) inlineToXml(cc, {}, runs, state, maxW);
        } else {
          inlineToXml(c, {}, runs, state, maxW);
        }
      }
      parts.push(paraXml(runs.join(''), { numPr }));
      for (const n of nested) parts.push(blockToXml(n, state, maxW, level + 1));
    }
    return parts.join('');
  }

  if (tag === 'table') return tableXml(el, state, maxW);

  if (tag === 'blockquote') {
    const runs: string[] = [];
    for (const c of Array.from(el.childNodes)) inlineToXml(c, { italic: true }, runs, state, maxW);
    return paraXml(runs.join(''), { style: 'Quote', indLeft: 720 });
  }

  if (tag === 'pre') {
    const text = el.textContent || '';
    return paraXml(runXml(text, { font: 'Consolas', sizeHalfPt: 20 }), { style: 'Code' });
  }

  if (tag === 'hr') {
    return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr></w:pPr></w:p>';
  }

  const runs: string[] = [];
  for (const c of Array.from(el.childNodes)) inlineToXml(c, {}, runs, state, maxW);
  return paraXml(runs.join(''), {});
}

function inlineBlockXml(nodes: Node[], state: ExporterState, maxWidthPx: number): string {
  const runs: string[] = [];
  for (const c of nodes) inlineToXml(c, {}, runs, state, maxWidthPx);
  return paraXml(runs.join(''), {});
}

export function htmlToDocxBody(
  html: string,
  layout: PageLayout = defaultPageLayout(),
  footnotes: Footnote[] = [],
): { bodyXml: string; state: ExporterState } {
  const size = pageSizePx(layout);
  const maxWidthPx = Math.max(120, size.w - (layout.marginMm.left + layout.marginMm.right) * (96 / 25.4));
  const state: ExporterState = {
    relCounter: 1,
    media: [],
    drawingCounter: 0,
    footnotes: [],
    footnoteMap: new Map(footnotes.map((f) => [f.id, f.text])),
    footnoteIds: new Set(),
    hyperlinks: [],
    nums: [],
  };
  const doc = new DOMParser().parseFromString(`<div id="docx-root">${html || ''}</div>`, 'text/html');
  const root = doc.getElementById('docx-root');
  if (!root) return { bodyXml: '', state };
  const parts: string[] = [];
  let inlineNodes: Node[] = [];
  const flushInline = () => {
    if (inlineNodes.length) {
      parts.push(inlineBlockXml(inlineNodes, state, maxWidthPx));
      inlineNodes = [];
    }
  };
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === 1 && isBlockElement(node as Element)) {
      flushInline();
      const xml = blockToXml(node as Element, state, maxWidthPx);
      if (xml) parts.push(xml);
    } else if (node.nodeType === 1 || (node.nodeType === 3 && (node.textContent || '').trim())) {
      inlineNodes.push(node);
    }
  }
  flushInline();
  return { bodyXml: parts.join(''), state };
}

function stylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W_NS}">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="140"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="260" w:after="110"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="220" w:after="90"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/><w:color w:val="555555"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/></w:rPr></w:style>
</w:styles>`;
}

function headerFooterXml(kind: 'hdr' | 'ftr', text: string): string {
  const runs = text
    .split(/\r?\n/)
    .map((line, i) => `${i > 0 ? '<w:r><w:br/></w:r>' : ''}${runXml(line, { sizeHalfPt: 18, color: '555555' })}`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:${kind} xmlns:w="${W_NS}" xmlns:r="${REL_NS}"><w:p>${runs}</w:p></w:${kind}>`;
}

function numberingXml(state: ExporterState): string {
  const bulletLevels = Array.from({ length: 9 }, (_, lvl) =>
    `<w:lvl w:ilvl="${lvl}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (lvl + 1)}" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol" w:hint="default"/></w:rPr></w:lvl>`,
  ).join('');
  const decimalLevels = Array.from({ length: 9 }, (_, lvl) =>
    `<w:lvl w:ilvl="${lvl}"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%${lvl + 1}."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (lvl + 1)}" w:hanging="360"/></w:pPr></w:lvl>`,
  ).join('');
  const abstracts =
    `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${bulletLevels}</w:abstractNum>` +
    `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${decimalLevels}</w:abstractNum>`;
  const nums = state.nums
    .map((n) => `<w:num w:numId="${n.numId}"><w:abstractNumId w:val="${n.ordered ? 1 : 0}"/></w:num>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering xmlns:w="${W_NS}">${abstracts}${nums}</w:numbering>`;
}

export function buildDocx(content: DocumentContent): Uint8Array {
  const layout = content.page ?? defaultPageLayout();
  const { bodyXml, state } = htmlToDocxBody(content.html || '', layout, content.footnotes ?? []);
  const hasFootnotes = state.footnotes.length > 0;
  const size = pageSizePx(layout);
  const landscape = layout.orientation === 'landscape';
  // A4/Letter in Twips
  const pageW = Math.round(size.w * 15); // 96 dpi px → twips (1440/96 = 15)
  const pageH = Math.round(size.h * 15);
  const margin = (mm: number) => Math.round(mm * TWIPS_PER_MM);
  const m = layout.marginMm;

  const hasHeader = !!(content.header || '').trim();
  const hasFooter = !!(content.footer || '').trim();
  const hasNumbering = state.nums.length > 0;

  let headerRel = '';
  let footerRel = '';
  let numberingRel = '';
  if (hasHeader) headerRel = `rId${++state.relCounter}`;
  if (hasFooter) footerRel = `rId${++state.relCounter}`;
  if (hasNumbering) numberingRel = `rId${++state.relCounter}`;

  const sectPr = `<w:sectPr>${hasHeader ? `<w:headerReference w:type="default" r:id="${headerRel}"/>` : ''}${hasFooter ? `<w:footerReference w:type="default" r:id="${footerRel}"/>` : ''}<w:pgSz w:w="${pageW}" w:h="${pageH}"${landscape ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${margin(m.top)}" w:right="${margin(m.right)}" w:bottom="${margin(m.bottom)}" w:left="${margin(m.left)}" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}" xmlns:r="${REL_NS}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${bodyXml || '<w:p/>'}${sectPr}</w:body></w:document>`;

  const relItems: string[] = [
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
  ];
  let footnoteRel = '';
  if (hasFootnotes) {
    footnoteRel = `rId${++state.relCounter}`;
    relItems.push(
      `<Relationship Id="${footnoteRel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>`,
    );
  }
  for (const img of state.media) {
    relItems.push(
      `<Relationship Id="${img.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${img.name}"/>`,
    );
  }
  if (hasHeader) {
    relItems.push(
      `<Relationship Id="${headerRel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>`,
    );
  }
  if (hasFooter) {
    relItems.push(
      `<Relationship Id="${footerRel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>`,
    );
  }
  for (const link of state.hyperlinks) {
    relItems.push(
      `<Relationship Id="${link.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(link.url)}" TargetMode="External"/>`,
    );
  }
  if (hasNumbering) {
    relItems.push(
      `<Relationship Id="${numberingRel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>`,
    );
  }
  const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relItems.join('')}</Relationships>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Default Extension="bmp" ContentType="image/bmp"/><Default Extension="webp" ContentType="image/webp"/><Default Extension="svg" ContentType="image/svg+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${hasFootnotes ? '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>' : ''}${hasHeader ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}${hasFooter ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}${hasNumbering ? '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;

  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(content.title || '')}</dc:title><dc:creator>NeroText</dc:creator><cp:lastModifiedBy>NeroText</cp:lastModifiedBy></cp:coreProperties>`;

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rootRels),
    'docProps/core.xml': strToU8(coreXml),
    'word/document.xml': strToU8(documentXml),
    'word/styles.xml': strToU8(stylesXml()),
    'word/_rels/document.xml.rels': strToU8(documentRels),
  };
  for (const img of state.media) files[`word/media/${img.name}`] = img.bytes;
  if (hasHeader) files['word/header1.xml'] = strToU8(headerFooterXml('hdr', content.header));
  if (hasFooter) files['word/footer1.xml'] = strToU8(headerFooterXml('ftr', content.footer));
  if (hasNumbering) files['word/numbering.xml'] = strToU8(numberingXml(state));
  if (hasFootnotes) {
    const fnBody = state.footnotes
      .map(
        (f, i) =>
          `<w:footnote w:id="${i + 1}"><w:p><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>${runXml(` ${f.text}`, {})}</w:p></w:footnote>`,
      )
      .join('');
    const footnotesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:footnotes xmlns:w="${W_NS}"><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${fnBody}</w:footnotes>`;
    files['word/footnotes.xml'] = strToU8(footnotesXml);
  }
  return zipSync(files, { level: 6 });
}

/* ------------------------------------------------------------------ */
/* DOCX-Import                                                         */
/* ------------------------------------------------------------------ */

function wAttr(el: Element | null, name: string): string | null {
  if (!el) return null;
  return el.getAttributeNS(W_NS, name) ?? el.getAttribute(`w:${name}`) ?? el.getAttribute(name);
}

function relAttr(el: Element): string | null {
  return el.getAttributeNS(REL_NS, 'embed') ?? el.getAttribute('r:embed') ?? el.getAttribute('embed');
}

function childByName(el: Element, local: string): Element | null {
  for (const c of Array.from(el.children)) {
    if (c.localName === local) return c;
  }
  return null;
}

function childrenByName(el: Element, local: string): Element[] {
  return Array.from(el.children).filter((c) => c.localName === local);
}

function parseRels(xml: string | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!xml) return map;
  try {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    for (const rel of Array.from(doc.getElementsByTagName('*'))) {
      if (rel.localName !== 'Relationship') continue;
      const id = rel.getAttribute('Id');
      const target = rel.getAttribute('Target');
      if (id && target) map[id] = target;
    }
  } catch {
    /* ignore */
  }
  return map;
}

type ListFormat = 'bullet' | 'decimal' | 'other';

function parseNumbering(xml: string | undefined): Map<number, Map<number, ListFormat>> {
  const out = new Map<number, Map<number, ListFormat>>();
  if (!xml) return out;
  try {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const absMap = new Map<number, Map<number, ListFormat>>();
    for (const el of Array.from(doc.getElementsByTagName('*'))) {
      if (el.localName !== 'abstractNum') continue;
      const idRaw = wAttr(el, 'abstractNumId');
      const id = idRaw != null ? Number(idRaw) : NaN;
      if (!Number.isFinite(id)) continue;
      const levels = new Map<number, ListFormat>();
      for (const lvl of Array.from(el.children)) {
        if (lvl.localName !== 'lvl') continue;
        const ilvl = Number(wAttr(lvl, 'ilvl') ?? 0) || 0;
        const fmt = childByName(lvl, 'numFmt');
        const val = fmt ? wAttr(fmt, 'val') || '' : '';
        levels.set(ilvl, val === 'bullet' ? 'bullet' : val === 'decimal' ? 'decimal' : 'other');
      }
      absMap.set(id, levels);
    }
    for (const el of Array.from(doc.getElementsByTagName('*'))) {
      if (el.localName !== 'num') continue;
      const numRaw = wAttr(el, 'numId');
      const numId = numRaw != null ? Number(numRaw) : NaN;
      if (!Number.isFinite(numId)) continue;
      const abs = childByName(el, 'abstractNumId');
      const absRaw = abs ? wAttr(abs, 'val') : null;
      const absId = absRaw != null ? Number(absRaw) : NaN;
      const levels = absMap.get(absId);
      if (levels) out.set(numId, levels);
    }
  } catch {
    /* Nummerierung ist optional */
  }
  return out;
}

function parseRun(r: Element, media: Map<string, string>, rels: Record<string, string>, files: Record<string, Uint8Array>): string {
  let html = '';
  let style = '';
  const rPr = childByName(r, 'rPr');
  if (rPr) {
    const b = childByName(rPr, 'b');
    const i = childByName(rPr, 'i');
    const u = childByName(rPr, 'u');
    const strike = childByName(rPr, 'strike');
    const color = childByName(rPr, 'color');
    const sz = childByName(rPr, 'sz');
    const va = childByName(rPr, 'vertAlign');
    if (b && wAttr(b, 'val') !== '0' && wAttr(b, 'val') !== 'false') style += 'font-weight:bold;';
    if (i && wAttr(i, 'val') !== '0' && wAttr(i, 'val') !== 'false') style += 'font-style:italic;';
    if (u && wAttr(u, 'val') !== 'none') style += 'text-decoration:underline;';
    if (strike && wAttr(strike, 'val') !== '0' && wAttr(strike, 'val') !== 'false') style += 'text-decoration:line-through;';
    const c = wAttr(color, 'val');
    if (c && /^[0-9A-Fa-f]{6}$/.test(c)) style += `color:#${c};`;
    const s = wAttr(sz, 'val');
    if (s && Number(s) > 0) style += `font-size:${Math.round(Number(s) / 1.5)}px;`;
  }
  const vaEl = rPr ? childByName(rPr, 'vertAlign') : null;
  const vertAlign = vaEl ? wAttr(vaEl, 'val') : null;
  const openTag = style ? `<span style="${style}">` : '';
  const closeTag = style ? '</span>' : '';

  for (const c of Array.from(r.children)) {
    if (c.localName === 't') {
      html += escapeXml(c.textContent || '');
    } else if (c.localName === 'tab') {
      html += '&emsp;';
    } else if (c.localName === 'br') {
      html += '<br>';
    } else if (c.localName === 'footnoteReference') {
      const fid = wAttr(c, 'id');
      if (fid && fid !== '-1' && fid !== '0') {
        html += `<sup class="nero-footnote-ref" data-footnote-id="fn-docx-${fid}" data-footnote-kind="foot" contenteditable="false">?</sup>`;
      }
    } else if (c.localName === 'drawing') {
      const blip = c.getElementsByTagName('*');
      for (const node of Array.from(blip)) {
        if (node.localName === 'blip') {
          const embed = relAttr(node);
          if (embed && rels[embed]) {
            let target = rels[embed].replace(/^\/?word\//, '').replace(/^\.\.\//, '');
            if (!files[`word/${target}`]) target = rels[embed].replace(/^\/+/, '');
            const bytes = files[`word/${target}`] ?? files[target];
            if (bytes) {
              const mime = /\.jpe?g$/i.test(target)
                ? 'image/jpeg'
                : /\.gif$/i.test(target)
                  ? 'image/gif'
                  : /\.svg$/i.test(target)
                    ? 'image/svg+xml'
                    : /\.webp$/i.test(target)
                      ? 'image/webp'
                      : 'image/png';
              const url = bytesToDataUrl(bytes, mime);
              media.set(embed, url);
              html += `<img src="${url}" alt="Bild" style="max-width:100%;height:auto;">`;
            }
          }
        }
      }
    }
  }
  if (!html) return '';
  let wrapped = html;
  if (vertAlign === 'superscript') wrapped = `<sup>${wrapped}</sup>`;
  else if (vertAlign === 'subscript') wrapped = `<sub>${wrapped}</sub>`;
  return `${openTag}${wrapped}${closeTag}`;
}

function parseParagraph(
  p: Element,
  media: Map<string, string>,
  rels: Record<string, string>,
  files: Record<string, Uint8Array>,
  numbering: Map<number, Map<number, ListFormat>> = new Map(),
): { tag: string; inner: string; style: string; list?: { level: number; ordered: boolean } } {
  const pPr = childByName(p, 'pPr');
  let headingLevel = 0;
  let jc = '';
  let indLeft: number | null = null;
  let listPrefix = '';
  let listInfo: { level: number; ordered: boolean } | undefined;
  if (pPr) {
    const pStyle = childByName(pPr, 'pStyle');
    const styleId = pStyle ? wAttr(pStyle, 'val') || '' : '';
    const hm = /^Heading(\d)$/i.exec(styleId);
    if (hm) headingLevel = Math.min(3, Number(hm[1]));
    const ol = childByName(pPr, 'outlineLvl');
    if (ol && !headingLevel) {
      const lvl = Number(wAttr(ol, 'val'));
      if (Number.isFinite(lvl) && lvl >= 0 && lvl <= 2) headingLevel = lvl + 1;
    }
    const jcEl = childByName(pPr, 'jc');
    if (jcEl) {
      const v = wAttr(jcEl, 'val');
      if (v === 'center') jc = 'center';
      else if (v === 'right' || v === 'end') jc = 'right';
      else if (v === 'both') jc = 'justify';
    }
    const ind = childByName(pPr, 'ind');
    if (ind) {
      const left = Number(wAttr(ind, 'left') ?? wAttr(ind, 'start') ?? 0);
      if (left > 0) indLeft = left;
    }
    const numPr = childByName(pPr, 'numPr');
    if (numPr) {
      const ilvlEl = childByName(numPr, 'ilvl');
      const numIdEl = childByName(numPr, 'numId');
      const levelRaw = ilvlEl ? Number(wAttr(ilvlEl, 'val') ?? 0) : 0;
      const level = Number.isFinite(levelRaw) ? Math.max(0, Math.min(8, Math.round(levelRaw))) : 0;
      const numIdRaw = numIdEl ? Number(wAttr(numIdEl, 'val') ?? 0) : 0;
      const numId = Number.isFinite(numIdRaw) ? Math.round(numIdRaw) : 0;
      if (numId > 0) {
        const fmt = numbering.get(numId)?.get(level);
        listInfo = { level, ordered: fmt === 'decimal' };
        listPrefix = listInfo.ordered ? '' : '• ';
      }
    }
  }

  const innerParts: string[] = [];
  const visit = (el: Element) => {
    for (const c of Array.from(el.children)) {
      if (c.localName === 'r') innerParts.push(parseRun(c, media, rels, files));
      else if (c.localName === 'hyperlink') {
        const rid = c.getAttributeNS(REL_NS, 'id') ?? c.getAttribute('r:id') ?? c.getAttribute('id');
        const target = rid ? rels[rid] : undefined;
        const before = innerParts.length;
        visit(c);
        const linked = innerParts.splice(before);
        if (target && linked.length) innerParts.push(`<a href="${escapeXml(target)}">${linked.join('')}</a>`);
        else innerParts.push(...linked);
      } else if (c.localName === 'ins' || c.localName === 'smartTag' || c.localName === 'sdt' || c.localName === 'sdtContent') visit(c);
      // w:del (gelöschter Text) wird nicht übernommen
    }
  };
  visit(p);
  let inner = innerParts.join('');
  if (listPrefix) inner = listPrefix + inner;
  if (!inner) inner = '<br>';
  const styles: string[] = [];
  if (jc) styles.push(`text-align:${jc}`);
  if (indLeft) styles.push(`margin-left:${Math.round((indLeft / 1440) * 96)}px`);
  return { tag: headingLevel ? `h${headingLevel}` : 'p', inner, style: styles.join(';'), list: listInfo };
}

function isPageBreakParagraph(p: Element): boolean {
  const runs = childrenByName(p, 'r');
  if (runs.length !== 1) return false;
  const kids = Array.from(runs[0].children).filter((c) => c.localName !== 'rPr');
  return kids.length === 1 && kids[0].localName === 'br' && wAttr(kids[0], 'type') === 'page';
}

function parseTable(
  tbl: Element,
  media: Map<string, string>,
  rels: Record<string, string>,
  files: Record<string, Uint8Array>,
  numbering: Map<number, Map<number, ListFormat>> = new Map(),
): string {
  const rows = childrenByName(tbl, 'tr');
  let html = '<table class="nero-table"><tbody>';
  for (const tr of rows) {
    html += '<tr>';
    for (const tc of childrenByName(tr, 'tc')) {
      const cellParas = childrenByName(tc, 'p')
        .map((p) => parseParagraph(p, media, rels, files, numbering))
        .map((x) => x.inner)
        .join('<br>');
      html += `<td>${cellParas || '<br>'}</td>`;
    }
    html += '</tr>';
  }
  html += '</tbody></table><p><br></p>';
  return html;
}

export function importDocx(data: Uint8Array): DocumentContent {
  let files: Record<string, Uint8Array>;
  try {
    if (!data || data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b) {
      throw new Error('ZIP-Signatur fehlt');
    }
    files = unzipSync(data);
  } catch (e) {
    throw new Error(`Keine gültige DOCX-Datei: ${(e as Error).message}`);
  }
  const docFile = files['word/document.xml'];
  if (!docFile) throw new Error('Keine gültige DOCX-Datei: word/document.xml fehlt.');
  let xml: string;
  try {
    xml = strFromU8(docFile);
  } catch {
    throw new Error('DOCX-Datei ist beschädigt (word/document.xml nicht lesbar).');
  }
  const xmlDoc = new DOMParser().parseFromString(xml, 'application/xml');
  const parseError = xmlDoc.getElementsByTagName('parsererror')[0];
  if (parseError) throw new Error('DOCX-Datei ist beschädigt (XML-Fehler in word/document.xml).');
  const body = Array.from(xmlDoc.getElementsByTagName('*')).find((e) => e.localName === 'body');
  if (!body) throw new Error('DOCX-Datei enthält keinen Dokumentinhalt.');

  const rels = parseRels(files['word/_rels/document.xml.rels'] ? strFromU8(files['word/_rels/document.xml.rels']) : undefined);
  const numbering = parseNumbering(files['word/numbering.xml'] ? strFromU8(files['word/numbering.xml']) : undefined);
  const media = new Map<string, string>();
  const blocks: string[] = [];
  const listItems: { level: number; tag: 'ul' | 'ol'; inner: string }[] = [];

  // Verschachtelte Listen aus den Ebenen der Word-Nummerierung (w:ilvl) aufbauen.
  const flushList = () => {
    if (!listItems.length) return;
    const out: string[] = [];
    const stack: { tag: 'ul' | 'ol' }[] = [];
    for (const item of listItems) {
      const level = Math.min(item.level, stack.length);
      while (stack.length > level + 1) {
        const top = stack.pop()!;
        out.push(`</li></${top.tag}>`);
      }
      if (stack.length === level + 1 && stack[stack.length - 1].tag !== item.tag) {
        const top = stack.pop()!;
        out.push(`</li></${top.tag}>`);
      }
      if (stack.length === level) {
        stack.push({ tag: item.tag });
        out.push(`<${item.tag}><li>${item.inner}`);
      } else {
        out.push(`</li><li>${item.inner}`);
      }
    }
    while (stack.length) {
      const top = stack.pop()!;
      out.push(`</li></${top.tag}>`);
    }
    blocks.push(out.join(''));
    listItems.length = 0;
  };

  for (const child of Array.from(body.children)) {
    if (child.localName === 'p') {
      if (isPageBreakParagraph(child)) {
        flushList();
        blocks.push('<div class="nero-page-break" contenteditable="false"></div>');
        continue;
      }
      const { tag, inner, style, list } = parseParagraph(child, media, rels, files, numbering);
      // Listen: echte Word-Nummerierung (w:numPr inkl. Ebene) oder Aufzählungszeichen am Anfang
      const bulletText = /^•\s/.test(inner);
      if (tag === 'p' && (list || bulletText)) {
        const listTagName: 'ul' | 'ol' = list?.ordered ? 'ol' : 'ul';
        const itemText = listTagName === 'ul' && bulletText ? inner.replace(/^•\s/, '') : inner;
        listItems.push({ level: list?.level ?? 0, tag: listTagName, inner: itemText });
        continue;
      }
      flushList();
      const styleAttr = style ? ` style="${style}"` : '';
      if (tag === 'p') blocks.push(`<p${styleAttr}>${inner}</p>`);
      else blocks.push(`<${tag}${styleAttr}>${inner}</${tag}>`);
    } else if (child.localName === 'tbl') {
      flushList();
      blocks.push(parseTable(child, media, rels, files, numbering));
    } else if (child.localName === 'sdt') {
      const content = childByName(child, 'sdtContent');
      if (content) {
        for (const p of childrenByName(content, 'p')) {
          const { tag, inner, style } = parseParagraph(p, media, rels, files, numbering);
          flushList();
          const styleAttr = style ? ` style="${style}"` : '';
          blocks.push(`<${tag}${styleAttr}>${inner}</${tag}>`);
        }
      }
    }
  }
  flushList();

  // Fußnoten aus word/footnotes.xml übernehmen
  const footnotes: Footnote[] = [];
  const fnXml = files['word/footnotes.xml'] ? strFromU8(files['word/footnotes.xml']) : '';
  if (fnXml) {
    try {
      const fnDoc = new DOMParser().parseFromString(fnXml, 'application/xml');
      for (const fn of Array.from(fnDoc.getElementsByTagName('*')).filter((e) => e.localName === 'footnote')) {
        const fid = wAttr(fn, 'id');
        if (!fid || fid === '-1' || fid === '0') continue;
        const text = Array.from(fn.getElementsByTagName('*'))
          .filter((e) => e.localName === 't')
          .map((e) => e.textContent || '')
          .join('')
          .trim();
        if (text) footnotes.push({ id: `fn-docx-${fid}`, kind: 'foot', text });
      }
    } catch {
      /* Fußnoten sind optional */
    }
  }

  return normalizeDocument({
    title: 'Importiertes Dokument',
    html: blocks.join('') || '<p><br></p>',
    page: defaultPageLayout(),
    header: '',
    footer: '',
    showPageNumbers: false,
    comments: [],
    footnotes,
  });
}

export { W_NS, REL_NS };
