import { escapeHtml, strFromU8, strToU8, unzipSync, zipSync } from '@nero/platform';
import {
  createEmptyDocument,
  defaultPageLayout,
  normalizeDocument,
  plainTextFromHtml,
  sanitizeHtml,
  type DocumentContent,
} from './model';

/* ================================================================== */
/* Gemeinsame Hilfen                                                   */
/* ================================================================== */

function escapeXmlText(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlAttr(s: string): string {
  return escapeXmlText(s).replace(/"/g, '&quot;');
}

function parseHtmlRoot(html: string): HTMLElement | null {
  if (typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(`<div id="fmt-root">${html || ''}</div>`, 'text/html');
  return doc.getElementById('fmt-root');
}

/* ================================================================== */
/* ODT (OpenDocument Text)                                             */
/* ================================================================== */

const ODT_MIMETYPE = 'application/vnd.oasis.opendocument.text';
const ODT_NS = {
  office: 'urn:oasis:names:tc:opendocument:xmlns:office:1.0',
  text: 'urn:oasis:names:tc:opendocument:xmlns:text:1.0',
  table: 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
  style: 'urn:oasis:names:tc:opendocument:xmlns:style:1.0',
  fo: 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0',
  xlink: 'http://www.w3.org/1999/xlink',
};

function odtInline(node: Node, flags: { bold?: boolean; italic?: boolean; underline?: boolean; sup?: boolean; sub?: boolean } = {}): string {
  if (node.nodeType === 3) return escapeXmlText((node.textContent || '').replace(/\u00a0/g, ' '));
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === 'br') return '<text:line-break/>';
  if (tag === 'img') {
    const alt = el.getAttribute('alt') || '';
    return alt ? `<text:span text:style-name="T_Italic">[Bild: ${escapeXmlText(alt)}]</text:span>` : '';
  }
  if (tag === 'script' || tag === 'style' || el.classList.contains('nero-comment')) return '';
  let styleName = '';
  if (tag === 'strong' || tag === 'b') styleName = 'T_Bold';
  else if (tag === 'em' || tag === 'i') styleName = 'T_Italic';
  else if (tag === 'u') styleName = 'T_Underline';
  else if (tag === 'sup') styleName = 'T_Super';
  else if (tag === 'sub') styleName = 'T_Sub';
  if (tag === 'a') {
    const href = el.getAttribute('href') || '';
    const inner = Array.from(el.childNodes).map((c) => odtInline(c, flags)).join('');
    if (/^(https?:|mailto:|#)/i.test(href)) {
      return `<text:a xlink:type="simple" xlink:href="${escapeXmlAttr(href)}">${inner || escapeXmlText(href)}</text:a>`;
    }
    return inner;
  }
  const inner = Array.from(el.childNodes).map((c) => odtInline(c, flags)).join('');
  if (!inner) return '';
  if (styleName) return `<text:span text:style-name="${styleName}">${inner}</text:span>`;
  return inner;
}

function odtParagraph(el: Element, styleName?: string): string {
  const inner = Array.from(el.childNodes).map((c) => odtInline(c)).join('');
  const style = styleName ? ` text:style-name="${styleName}"` : '';
  return `<text:p${style}>${inner || '<text:s/>'}</text:p>`;
}

function odtList(el: Element): string {
  const ordered = el.tagName.toLowerCase() === 'ol';
  const style = ordered ? ' text:style-name="L_Number"' : ' text:style-name="L_Bullet"';
  const items: string[] = [];
  for (const li of Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'li')) {
    const nested: Element[] = [];
    const parts: string[] = [];
    let inlineRun = '';
    const flush = () => {
      if (inlineRun) {
        parts.push(`<text:p>${inlineRun}</text:p>`);
        inlineRun = '';
      }
    };
    for (const c of Array.from(li.childNodes)) {
      if (c.nodeType === 1 && /^(UL|OL)$/i.test((c as Element).tagName)) {
        flush();
        nested.push(c as Element);
      } else if (c.nodeType === 1 && ['P', 'DIV'].includes((c as Element).tagName)) {
        flush();
        parts.push(`<text:p>${Array.from(c.childNodes).map((cc) => odtInline(cc)).join('')}</text:p>`);
      } else {
        inlineRun += odtInline(c);
      }
    }
    flush();
    const body = parts.join('') || '<text:p/>';
    items.push(`<text:list-item>${body}${nested.map((n) => odtList(n)).join('')}</text:list-item>`);
  }
  return `<text:list${style}>${items.join('')}</text:list>`;
}

function odtTable(table: Element): string {
  const rows = Array.from(table.querySelectorAll('tr')).filter((tr) => tr.closest('table') === table);
  if (!rows.length) return '';
  const cols = Math.max(1, ...rows.map((r) => Array.from(r.children).filter((c) => /^(TD|TH)$/i.test(c.tagName)).length));
  const rowsXml = rows
    .map((tr) => {
      const cells = Array.from(tr.children).filter((c) => /^(TD|TH)$/i.test(c.tagName));
      const cellsXml = cells
        .map((cell) => {
          const paras: string[] = [];
          let inlineRun = '';
          for (const c of Array.from(cell.childNodes)) {
            if (c.nodeType === 1 && ['P', 'DIV'].includes((c as Element).tagName)) {
              if (inlineRun) {
                paras.push(`<text:p>${inlineRun}</text:p>`);
                inlineRun = '';
              }
              paras.push(`<text:p>${Array.from(c.childNodes).map((cc) => odtInline(cc)).join('')}</text:p>`);
            } else if (c.nodeType === 1 && (c as Element).tagName.toLowerCase() === 'br') {
              inlineRun += '<text:line-break/>';
            } else {
              inlineRun += odtInline(c);
            }
          }
          if (inlineRun || !paras.length) paras.push(`<text:p>${inlineRun || '<text:s/>'}</text:p>`);
          const style = cell.tagName.toLowerCase() === 'th' ? ' table:style-name="HeadingCell"' : '';
          return `<table:table-cell${style} office:value-type="string">${paras.join('')}</table:table-cell>`;
        })
        .join('');
      return `<table:table-row>${cellsXml}</table:table-row>`;
    })
    .join('');
  const colDecl = Array.from({ length: cols }, () => '<table:table-column/>').join('');
  return `<table:table table:name="Tabelle">${colDecl}${rowsXml}</table:table>`;
}

function odtBlocks(root: Element): string {
  const out: string[] = [];
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === 3) {
      const text = (node.textContent || '').trim();
      if (text) out.push(`<text:p>${escapeXmlText(text)}</text:p>`);
      continue;
    }
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    const cls = el.getAttribute('class') || '';
    if (cls.includes('nero-page-break')) continue;
    if (cls.includes('nero-section-break')) continue;
    if (cls.includes('nero-footnote-ref')) continue;
    if (/^h[1-6]$/.test(tag)) {
      const level = Math.min(6, Number(tag[1]));
      const inner = Array.from(el.childNodes).map((c) => odtInline(c)).join('');
      out.push(`<text:h text:outline-level="${level}">${inner || '<text:s/>'}</text:h>`);
    } else if (tag === 'p' || tag === 'blockquote' || tag === 'pre') {
      out.push(odtParagraph(el));
    } else if (tag === 'ul' || tag === 'ol') {
      out.push(odtList(el));
    } else if (tag === 'table') {
      out.push(odtTable(el));
    } else if (tag === 'hr') {
      out.push('<text:p>────────────────</text:p>');
    } else if (tag === 'div' || tag === 'section' || tag === 'article') {
      if (el.querySelector('p,div,h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,pre')) {
        out.push(odtBlocks(el));
      } else {
        out.push(odtParagraph(el));
      }
    } else {
      out.push(`<text:p>${odtInline(el)}</text:p>`);
    }
  }
  return out.join('');
}

/** Exportiert das Dokument als echtes ODT (OpenDocument Text, ODF 1.2 ZIP). */
export function exportOdt(content: DocumentContent): Uint8Array {
  const root = parseHtmlRoot(content.html || '');
  const body = root ? odtBlocks(root) : `<text:p>${escapeXmlText(plainTextFromHtml(content.html || ''))}</text:p>`;
  const automaticStyles = `<office:automatic-styles>
<style:style style:name="T_Bold" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="T_Italic" style:family="text"><style:text-properties fo:font-style="italic"/></style:style>
<style:style style:name="T_Underline" style:family="text"><style:text-properties style:text-underline-style="solid" style:text-underline-width="auto"/></style:style>
<style:style style:name="T_Super" style:family="text"><style:text-properties style:text-position="super 58%"/></style:style>
<style:style style:name="T_Sub" style:family="text"><style:text-properties style:text-position="sub 58%"/></style:style>
<style:style style:name="L_Bullet" style:family="list"><style:list-level-properties text:list-level-style-number="1"/></style:style>
<style:style style:name="L_Number" style:family="list"/>
</office:automatic-styles>`;
  const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="${ODT_NS.office}" xmlns:text="${ODT_NS.text}" xmlns:table="${ODT_NS.table}" xmlns:style="${ODT_NS.style}" xmlns:fo="${ODT_NS.fo}" xmlns:xlink="${ODT_NS.xlink}" office:version="1.2">${automaticStyles}<office:body><office:text>${body || '<text:p/>'}</office:text></office:body></office:document-content>`;
  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
<manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="${ODT_MIMETYPE}"/>
<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;
  return zipSync(
    {
      mimetype: [strToU8(ODT_MIMETYPE), { level: 0 }],
      'content.xml': [strToU8(contentXml), { level: 6 }],
      'META-INF/manifest.xml': [strToU8(manifestXml), { level: 6 }],
    },
    {},
  );
}

function odtInlineFromXml(el: Element): string {
  let html = '';
  const styleName = (el.getAttribute('text:style-name') || el.getAttributeNS(ODT_NS.text, 'style-name') || '').toLowerCase();
  const local = el.localName;
  if (local === 's') {
    const count = Number(el.getAttribute('text:c') || el.getAttributeNS(ODT_NS.text, 'c') || 1);
    return '&nbsp;'.repeat(Math.min(50, Math.max(1, count)));
  }
  if (local === 'tab') return '&emsp;';
  if (local === 'line-break') return '<br>';
  if (local === 'a') {
    const href = el.getAttribute('xlink:href') || el.getAttributeNS(ODT_NS.xlink, 'href') || '';
    const value = (el.textContent || '').trim();
    const inner = Array.from(el.children).map((c) => odtInlineFromXml(c)).join('') || escapeHtml(value || href);
    return /^(https?:|mailto:|#)/i.test(href) ? `<a href="${escapeXmlAttr(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : inner;
  }
  for (const c of Array.from(el.childNodes)) {
    if (c.nodeType === 3) html += escapeHtml(c.textContent || '');
    else if (c.nodeType === 1) html += odtInlineFromXml(c as Element);
  }
  if (local === 'span' || local === 'span' || local === 'text:span') {
    if (styleName.includes('bold') || styleName.includes('strong')) html = `<strong>${html}</strong>`;
    if (styleName.includes('italic') || styleName.includes('emphasis')) html = `<em>${html}</em>`;
    if (styleName.includes('underline')) html = `<u>${html}</u>`;
    if (styleName.includes('super')) html = `<sup>${html}</sup>`;
    if (styleName.includes('sub')) html = `<sub>${html}</sub>`;
  }
  return html;
}

function odtTextOf(el: Element): string {
  let out = '';
  for (const c of Array.from(el.childNodes)) {
    if (c.nodeType === 3) out += escapeHtml(c.textContent || '');
    else if (c.nodeType === 1) out += odtInlineFromXml(c as Element);
  }
  return out;
}

function odtListXml(listEl: Element): string {
  const styleName = listEl.getAttribute('text:style-name') || listEl.getAttributeNS(ODT_NS.text, 'style-name') || '';
  const ordered = /number/i.test(styleName) && !/bullet/i.test(styleName);
  const tag = ordered ? 'ol' : 'ul';
  const items: string[] = [];
  for (const li of Array.from(listEl.children).filter((c) => c.localName === 'list-item')) {
    const paras: string[] = [];
    const nested: string[] = [];
    for (const c of Array.from(li.children)) {
      if (c.localName === 'p' || c.localName === 'h') paras.push(odtTextOf(c));
      else if (c.localName === 'list') nested.push(odtListXml(c));
    }
    items.push(`<li>${paras.join('<br>') || '<br>'}${nested.join('')}</li>`);
  }
  return `<${tag}>${items.join('')}</${tag}>`;
}

function odtXmlToHtml(root: Element): string {
  const out: string[] = [];
  const visit = (el: Element) => {
    for (const child of Array.from(el.children)) {
      const local = child.localName;
      if (local === 'h') {
        const lvl = Number(child.getAttribute('text:outline-level') || child.getAttributeNS(ODT_NS.text, 'outline-level') || 1);
        const level = Math.min(3, Math.max(1, lvl || 1));
        out.push(`<h${level}>${odtTextOf(child) || '<br>'}</h${level}>`);
      } else if (local === 'p') {
        out.push(`<p>${odtTextOf(child) || '<br>'}</p>`);
      } else if (local === 'list') {
        out.push(odtListXml(child));
      } else if (local === 'table') {
        const rows: string[] = [];
        for (const tr of Array.from(child.children).filter((c) => c.localName === 'table-row')) {
          const cells: string[] = [];
          for (const tc of Array.from(tr.children)) {
            if (tc.localName !== 'table-cell' && tc.localName !== 'covered-table-cell') continue;
            const ps = Array.from(tc.children)
              .filter((c) => c.localName === 'p' || c.localName === 'h')
              .map((c) => odtTextOf(c));
            const cellTag = /heading/i.test(tc.getAttribute('table:style-name') || '') ? 'th' : 'td';
            cells.push(`<${cellTag}>${ps.join('<br>') || '<br>'}</${cellTag}>`);
          }
          rows.push(`<tr>${cells.join('')}</tr>`);
        }
        out.push(`<table class="nero-table"><tbody>${rows.join('')}</tbody></table><p><br></p>`);
      } else if (local === 'section' || local === 'index-body') {
        visit(child);
      }
    }
  };
  visit(root);
  return out.join('');
}

/** Liest ein ODT-Dokument (ODF 1.2) und wandelt Überschriften, Absätze, Listen und Tabellen um. */
export function importOdt(data: Uint8Array): DocumentContent {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data);
  } catch {
    throw new Error('Keine gültige ODT-Datei (ZIP-Container nicht lesbar).');
  }
  const mimetype = files['mimetype'] ? strFromU8(files['mimetype']).trim() : '';
  if (!files['content.xml'] || (mimetype && mimetype !== ODT_MIMETYPE)) {
    throw new Error('Keine gültige ODT-Datei (content.xml oder MIME-Typ fehlt).');
  }
  let xml: Document;
  try {
    xml = new DOMParser().parseFromString(strFromU8(files['content.xml']), 'application/xml');
  } catch {
    throw new Error('Die ODT-Datei ist beschädigt (XML nicht lesbar).');
  }
  if (xml.getElementsByTagName('parsererror').length) {
    throw new Error('Die ODT-Datei ist beschädigt (XML-Fehler).');
  }
  const all = Array.from(xml.getElementsByTagName('*'));
  const bodyText = all.find((e) => e.localName === 'text' && e.parentElement?.localName === 'body');
  if (!bodyText) throw new Error('Die ODT-Datei enthält keinen Textinhalt.');
  const html = odtXmlToHtml(bodyText) || '<p><br></p>';
  const doc = createEmptyDocument();
  doc.title = 'Importiertes Dokument';
  doc.html = html;
  return normalizeDocument(doc);
}

/* ================================================================== */
/* RTF                                                                 */
/* ================================================================== */

function rtfEscape(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const code = text.charCodeAt(i);
    if (ch === '\\' || ch === '{' || ch === '}') out += `\\${ch}`;
    else if (ch === '\n') out += '\\line ';
    else if (ch === '\t') out += '\\tab ';
    else if (code > 127) {
      const signed = code > 32767 ? code - 65536 : code;
      out += `\\u${signed}?`;
    } else out += ch;
  }
  return out;
}

function rtfInline(node: Node, flags: { bold?: boolean; italic?: boolean; underline?: boolean; sup?: boolean; sub?: boolean } = {}): string {
  if (node.nodeType === 3) return rtfEscape(node.textContent || '');
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === 'br') return '\\line ';
  if (tag === 'img') return el.getAttribute('alt') ? rtfEscape(`[Bild: ${el.getAttribute('alt')}]`) : '';
  if (tag === 'script' || tag === 'style') return '';
  if (tag === 'del' && el.classList.contains('nero-del')) return '';
  const next = { ...flags };
  if (tag === 'strong' || tag === 'b') next.bold = true;
  if (tag === 'em' || tag === 'i') next.italic = true;
  if (tag === 'u') next.underline = true;
  if (tag === 'sup') next.sup = true;
  if (tag === 'sub') next.sub = true;
  if (tag === 'a') {
    const href = el.getAttribute('href') || '';
    const inner = Array.from(el.childNodes).map((c) => rtfInline(c, next)).join('');
    return inner + (href ? ` (${rtfEscape(href)})` : '');
  }
  const inner = Array.from(el.childNodes).map((c) => rtfInline(c, next)).join('');
  if (!inner) return '';
  let wrapped = inner;
  if (next.sub) wrapped = `{\\sub ${wrapped}}`;
  if (next.sup) wrapped = `{\\super ${wrapped}}`;
  if (next.underline) wrapped = `{\\ul ${wrapped}}`;
  if (next.italic) wrapped = `{\\i ${wrapped}}`;
  if (next.bold) wrapped = `{\\b ${wrapped}}`;
  return wrapped;
}

function rtfBlock(el: Element, out: string[]): void {
  const tag = el.tagName.toLowerCase();
  const cls = el.getAttribute('class') || '';
  if (cls.includes('nero-page-break')) {
    out.push('\\page ');
    return;
  }
  if (cls.includes('nero-section-break') || cls.includes('nero-footnote-ref')) return;
  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    const size = level === 1 ? 40 : level === 2 ? 32 : 28;
    out.push(`\\pard\\sb240\\sa120\\fs${size}\\b ${Array.from(el.childNodes).map((c) => rtfInline(c)).join('')}\\b0\\fs22\\par `);
    return;
  }
  if (tag === 'p' || tag === 'blockquote' || tag === 'pre') {
    const prefix = tag === 'blockquote' ? '\\li720 ' : '';
    out.push(`\\pard${prefix} ${Array.from(el.childNodes).map((c) => rtfInline(c, tag === 'blockquote' ? { italic: true } : {})).join('')}\\par `);
    return;
  }
  if (tag === 'ul' || tag === 'ol') {
    let idx = 0;
    for (const li of Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'li')) {
      idx += 1;
      const prefix = tag === 'ol' ? `${idx}. ` : '\\bullet\\tab ';
      out.push(`\\pard\\li720\\fi-360 ${prefix}${Array.from(li.childNodes).filter((c) => c.nodeType === 3 || !/^(UL|OL)$/i.test((c as Element).tagName)).map((c) => rtfInline(c)).join('')}\\par `);
    }
    return;
  }
  if (tag === 'table') {
    for (const tr of Array.from(el.querySelectorAll('tr')).filter((r) => r.closest('table') === el)) {
      const cells = Array.from(tr.children).filter((c) => /^(TD|TH)$/i.test(c.tagName));
      const line = cells.map((cell) => Array.from(cell.childNodes).map((c) => rtfInline(c)).join('')).join('\\tab ');
      out.push(`\\pard\\intbl ${line}\\par `);
    }
    out.push('\\pard ');
    return;
  }
  if (el.querySelector('p,div,h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,pre')) {
    for (const child of Array.from(el.children)) rtfBlock(child, out);
    return;
  }
  out.push(`\\pard ${Array.from(el.childNodes).map((c) => rtfInline(c)).join('')}\\par `);
}

/** Exportiert das Dokument als RTF (Rich Text Format). */
export function exportRtf(content: DocumentContent): Uint8Array {
  const root = parseHtmlRoot(content.html || '');
  const out: string[] = [];
  if (root) {
    for (const node of Array.from(root.childNodes)) {
      if (node.nodeType === 3) {
        const text = (node.textContent || '').trim();
        if (text) out.push(`\\pard ${rtfEscape(text)}\\par `);
      } else if (node.nodeType === 1) rtfBlock(node as Element, out);
    }
  }
  if (content.header.trim()) out.unshift(`\\pard\\fs18 ${rtfEscape(content.header)}\\par `);
  if (content.footer.trim()) out.push(`\\pard\\fs18 ${rtfEscape(content.footer)}\\par `);
  const rtf = `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fnil\\fcharset0 Segoe UI;}}\\viewkind4\\uc1\\pard\\f0\\fs22 ${out.join('')}}`;
  return strToU8(rtf);
}

/**
 * Einfacher RTF-Import: Absätze, Fett/Kursiv/Unterstrichen, Hoch-/Tiefstellung,
 * Unicode-Escapes, Zeilenumbrüche und Aufzählungen. Tabellen werden als Absätze gelesen.
 */
export function importRtf(data: Uint8Array): DocumentContent {
  let text: string;
  try {
    text = strFromU8(data);
  } catch {
    throw new Error('RTF-Datei konnte nicht gelesen werden.');
  }
  if (!/^\s*{\\rtf/i.test(text)) throw new Error('Keine gültige RTF-Datei (Kopfzeile {\\rtf fehlt).');
  const paragraphs: string[] = [];
  let current = '';
  interface State {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    sup: boolean;
    sub: boolean;
  }
  let state: State = { bold: false, italic: false, underline: false, sup: false, sub: false };
  const stack: State[] = [];
  const skipDest = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'field', 'object', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'xmlnstbl', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'mmathPr', 'fldinst']);
  let skipUntilDepth = -1;
  let depth = 0;
  let ucSkip = 1;
  let pendingSkip = 0;
  const wrap = (s: string, st: State): string => {
    let out = escapeHtml(s);
    if (st.sub) out = `<sub>${out}</sub>`;
    if (st.sup) out = `<sup>${out}</sup>`;
    if (st.underline) out = `<u>${out}</u>`;
    if (st.italic) out = `<em>${out}</em>`;
    if (st.bold) out = `<strong>${out}</strong>`;
    return out;
  };
  const flushParagraph = () => {
    // Absätze mit nur Leerzeichen verwerfen, außer sie enthalten Inhalt
    const htmlPart = current.trim();
    paragraphs.push(`<p>${htmlPart || '<br>'}</p>`);
    current = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') {
      depth += 1;
      stack.push({ ...state });
      if (skipUntilDepth >= 0 && depth > skipUntilDepth) continue;
      continue;
    }
    if (ch === '}') {
      depth -= 1;
      if (skipUntilDepth >= 0 && depth < skipUntilDepth) skipUntilDepth = -1;
      state = stack.pop() ?? { bold: false, italic: false, underline: false, sup: false, sub: false };
      continue;
    }
    if (skipUntilDepth >= 0) continue;
    if (ch === '\\') {
      const next = text[i + 1];
      if (next === undefined) break;
      if (next === '\\' || next === '{' || next === '}') {
        if (pendingSkip > 0) { pendingSkip -= 1; i += 1; continue; }
        current += wrap(next, state);
        i += 1;
        continue;
      }
      if (next === '*') {
        // Zielgruppe überspringen, bis zur schließenden Klammer
        skipUntilDepth = depth;
        i += 1;
        continue;
      }
      if (next === "'") {
        const hex = text.slice(i + 2, i + 4);
        i += 3;
        if (pendingSkip > 0) { pendingSkip -= 1; continue; }
        const code = parseInt(hex, 16);
        if (Number.isFinite(code)) current += wrap(String.fromCharCode(code), state);
        continue;
      }
      if (next === '~') { current += wrap('\u00a0', state); i += 1; continue; }
      // Steuerwort lesen
      let j = i + 1;
      let word = '';
      while (j < text.length && /[a-zA-Z]/.test(text[j])) {
        word += text[j];
        j++;
      }
      let numStr = '';
      if (text[j] === '-' || /\d/.test(text[j])) {
        numStr += text[j];
        j++;
        while (j < text.length && /\d/.test(text[j])) {
          numStr += text[j];
          j++;
        }
      }
      // Optionales Leerzeichen als Begrenzer verbrauchen
      if (text[j] === ' ') j++;
      i = j - 1;
      const num = parseInt(numStr || '0', 10);
      if (skipDest.has(word)) {
        skipUntilDepth = depth;
        // Gruppen wie {\fonttbl ...} enden mit '}' auf gleicher Tiefe
        continue;
      }
      switch (word) {
        case 'par':
        case 'line':
          if (word === 'line') current += wrap('\n', state);
          else flushParagraph();
          break;
        case 'b':
          state.bold = numStr === '' || num !== 0;
          break;
        case 'i':
          state.italic = numStr === '' || num !== 0;
          break;
        case 'ul':
          state.underline = numStr === '' || num !== 0;
          break;
        case 'ulnone':
          state.underline = false;
          break;
        case 'super':
          state.sup = true;
          state.sub = false;
          break;
        case 'sub':
          state.sub = true;
          state.sup = false;
          break;
        case 'nosupersub':
          state.sup = false;
          state.sub = false;
          break;
        case 'plain':
          state = { bold: false, italic: false, underline: false, sup: false, sub: false };
          break;
        case 'uc':
          ucSkip = Math.max(0, num);
          break;
        case 'u': {
          const code = num < 0 ? num + 65536 : num;
          if (code >= 0 && code <= 0xffff) current += wrap(String.fromCharCode(code), state);
          pendingSkip = ucSkip;
          break;
        }
        case 'tab':
          current += ' ';
          break;
        case 'bullet':
          current += '• ';
          break;
        case 'emdash':
          current += '—';
          break;
        case 'endash':
          current += '–';
          break;
        case 'page':
          paragraphs.push('<div class="nero-page-break" contenteditable="false"></div><p><br></p>');
          current = '';
          break;
        case 'pard':
        case 'fs':
        case 'f':
        case 'cf':
        case 'li':
        case 'ri':
        case 'fi':
        case 'sb':
        case 'sa':
        case 'sl':
        case 'ql':
        case 'qc':
        case 'qr':
        case 'qj':
        case 'intbl':
        case 'cell':
        case 'row':
        case 'lang':
        case 'langfe':
        case 'ltrch':
        case 'loch':
        case 'viewkind':
        case 'deff':
        case 'ansi':
        case 'ansicpg':
          if (word === 'cell') current += ' | ';
          break;
        default:
          break;
      }
      continue;
    }
    if (ch === '\r' || ch === '\n') continue;
    if (pendingSkip > 0) {
      pendingSkip -= 1;
      continue;
    }
    current += wrap(ch, state);
  }
  if (current.trim()) flushParagraph();
  else if (paragraphs.length && /<p><br><\/p>$/.test(paragraphs[paragraphs.length - 1])) paragraphs.pop();
  // Benachbarte gleichartige Auszeichnungen zusammenfassen (<strong>a</strong><strong>b</strong> → <strong>ab</strong>)
  const mergeTags = (html: string): string => {
    let prev = '';
    let cur = html;
    let guard = 0;
    while (cur !== prev && guard < 12) {
      prev = cur;
      guard += 1;
      for (const tag of ['strong', 'em', 'u', 'sub', 'sup']) {
        cur = cur.split(`</${tag}><${tag}>`).join('');
      }
    }
    return cur;
  };
  const doc = createEmptyDocument();
  doc.title = 'Importiertes Dokument';
  doc.html = mergeTags(paragraphs.join('')) || '<p><br></p>';
  return normalizeDocument(doc);
}

/* ================================================================== */
/* HTML, TXT, Markdown                                                 */
/* ================================================================== */

/** Exportiert das Dokument als eigenständige HTML-Datei. */
export function exportHtml(content: DocumentContent): Uint8Array {
  const page = content.page ?? defaultPageLayout();
  const html = `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<title>${escapeHtml(content.title || 'NeroText-Dokument')}</title>
<style>
body { font-family: Calibri, 'Segoe UI', Arial, sans-serif; font-size: 14.67px; line-height: 1.55; color: #141a16; max-width: 820px; margin: 32px auto; padding: 0 20px; }
table { border-collapse: collapse; width: 100%; }
td, th { border: 1px solid #9aa5a0; padding: 5px 8px; vertical-align: top; }
th { background: #eef3ef; }
blockquote { border-left: 3px solid #00a000; margin-left: 0; padding-left: 1em; color: #444; font-style: italic; }
img { max-width: 100%; height: auto; }
.nero-caption { font-size: 0.86em; color: #4a5a50; text-align: center; }
.nero-footnote-ref { vertical-align: super; font-size: 0.72em; font-weight: 700; color: #067a06; }
.nero-page-break { border-top: 2px dashed #9fb0a6; margin: 18px 0; height: 0; }
</style>
</head>
<body>
<h1 style="display:none">${escapeHtml(content.title || 'NeroText-Dokument')}</h1>
${content.html || '<p><br></p>'}
</body>
</html>`;
  void page;
  return strToU8(html);
}

/** Importiert eine HTML-Datei (bereinigtes Body-HTML, Titel aus <title>). */
export function importHtml(data: Uint8Array): DocumentContent {
  const raw = strFromU8(data);
  const doc = createEmptyDocument();
  try {
    const parsed = new DOMParser().parseFromString(raw, 'text/html');
    const title = (parsed.querySelector('title')?.textContent || '').trim();
    const bodyHtml = parsed.body ? parsed.body.innerHTML : raw;
    doc.title = title || 'Importiertes Dokument';
    doc.html = sanitizeHtml(bodyHtml) || '<p><br></p>';
  } catch {
    throw new Error('Die HTML-Datei konnte nicht gelesen werden.');
  }
  return normalizeDocument(doc);
}

/** Exportiert den reinen Text (UTF-8). */
export function exportTxt(content: DocumentContent): Uint8Array {
  return strToU8(plainTextFromHtml(content.html || '').replace(/\n{3,}/g, '\n\n').trim() + '\n');
}

/** Importiert eine Textdatei: jede Zeile wird ein Absatz. */
export function importTxt(data: Uint8Array): DocumentContent {
  const text = strFromU8(data).replace(/\r\n?/g, '\n');
  const doc = createEmptyDocument();
  doc.title = 'Importiertes Dokument';
  doc.html = text
    .split(/\n{2,}/)
    .map((para) => `<p>${para.split('\n').map((l) => escapeHtml(l)).join('<br>') || '<br>'}</p>`)
    .join('');
  if (!doc.html) doc.html = '<p><br></p>';
  return normalizeDocument(doc);
}

function mdInline(node: Node): string {
  if (node.nodeType === 3) return (node.textContent || '').replace(/([\\`*_{}[\]()#+!|>~-])/g, '\\$1');
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === 'br') return '  \n';
  if (tag === 'img') return el.getAttribute('alt') ? `![${el.getAttribute('alt')}]` : '';
  if (tag === 'script' || tag === 'style' || el.classList.contains('nero-comment')) return '';
  const inner = Array.from(el.childNodes).map((c) => mdInline(c)).join('');
  if (tag === 'strong' || tag === 'b') return `**${inner}**`;
  if (tag === 'em' || tag === 'i') return `*${inner}*`;
  if (tag === 'u') return inner;
  if (tag === 'sup') return el.classList.contains('nero-footnote-ref') ? `[^${(el.textContent || '').trim() || '?'}]` : `^${inner}^`;
  if (tag === 'sub') return `~${inner}~`;
  if (tag === 'code') return `\`${inner}\``;
  if (tag === 'del') return `~~${inner}~~`;
  if (tag === 'a') {
    const href = el.getAttribute('href') || '';
    return href ? `[${inner || href}](${href})` : inner;
  }
  return inner;
}

function mdBlocks(root: Element, listDepth = 0): string[] {
  const out: string[] = [];
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === 3) {
      const t = (node.textContent || '').trim();
      if (t) out.push(t.replace(/([\\`*_{}[\]()#+!|>~-])/g, '\\$1'));
      continue;
    }
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    const cls = el.getAttribute('class') || '';
    if (cls.includes('nero-page-break')) { out.push('---'); continue; }
    if (cls.includes('nero-section-break') || cls.includes('nero-footnote-ref')) continue;
    const inline = Array.from(el.childNodes).map((c) => mdInline(c)).join('').replace(/\n/g, '\n  ');
    if (/^h[1-6]$/.test(tag)) out.push(`${'#'.repeat(Math.min(6, Number(tag[1])))} ${inline.replace(/^\\#/g, '#')}`);
    else if (tag === 'p') out.push(inline);
    else if (tag === 'blockquote') out.push(inline.split('\n').map((l) => `> ${l}`).join('\n'));
    else if (tag === 'pre') out.push(`\`\`\`\n${el.textContent || ''}\n\`\`\``);
    else if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'li');
      items.forEach((li, idx) => {
        const prefix = tag === 'ol' ? `${idx + 1}.` : '-';
        const textParts: string[] = [];
        const nested: Element[] = [];
        for (const c of Array.from(li.childNodes)) {
          if (c.nodeType === 1 && /^(UL|OL)$/i.test((c as Element).tagName)) nested.push(c as Element);
          else if (c.nodeType === 1 && ['P', 'DIV'].includes((c as Element).tagName)) textParts.push(Array.from(c.childNodes).map((cc) => mdInline(cc)).join(''));
          else textParts.push(mdInline(c));
        }
        out.push(`${'  '.repeat(listDepth)}${prefix} ${textParts.join('').trim()}`);
        for (const n of nested) out.push(...mdBlocks((() => { const d = document.createElement('div'); d.appendChild(n.cloneNode(true)); return d; })(), listDepth + 1));
      });
    } else if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr')).filter((tr) => tr.closest('table') === el);
      const matrix = rows.map((tr) => Array.from(tr.children).filter((c) => /^(TD|TH)$/i.test(c.tagName)).map((cell) => Array.from(cell.childNodes).map((c) => mdInline(c)).join('').replace(/\|/g, '\\|').replace(/\n/g, ' ').trim()));
      if (matrix.length) {
        const width = Math.max(...matrix.map((r) => r.length));
        const pad = (r: string[]) => [...r, ...Array(width - r.length).fill('')];
        out.push(`| ${pad(matrix[0]).join(' | ')} |`);
        out.push(`| ${Array(width).fill('---').join(' | ')} |`);
        for (let i = 1; i < matrix.length; i++) out.push(`| ${pad(matrix[i]).join(' | ')} |`);
      }
    } else if (el.querySelector('p,div,h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,pre')) {
      out.push(...mdBlocks(el, listDepth));
    } else if (inline.trim()) out.push(inline);
  }
  return out;
}

/** Exportiert das Dokument als Markdown. */
export function exportMarkdown(content: DocumentContent): Uint8Array {
  const root = parseHtmlRoot(content.html || '');
  const lines: string[] = [];
  if (content.title && content.title !== 'Unbenannt') lines.push(`# ${content.title}`, '');
  if (root) lines.push(...mdBlocks(root).filter((l) => l !== ''));
  return strToU8(lines.join('\n\n') + '\n');
}

/** Einfacher Markdown-Import (Überschriften, Listen, Zitate, Codeblöcke, Tabellen, Absätze). */
export function importMarkdown(data: Uint8Array): DocumentContent {
  const lines = strFromU8(data).replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let para: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let inCode = false;
  let codeLines: string[] = [];
  let tableRows: string[][] = [];
  const inlineMd = (s: string): string => {
    let esc = escapeHtml(s);
    esc = esc.replace(/`([^`]+)`/g, '<code>$1</code>');
    esc = esc.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    esc = esc.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    esc = esc.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, href: string) =>
      /^(https?:|mailto:|#)/i.test(href) ? `<a href="${escapeXmlAttr(href)}" target="_blank" rel="noopener noreferrer">${label}</a>` : label,
    );
    return esc;
  };
  const flushPara = () => {
    if (para.length) {
      out.push(`<p>${para.map(inlineMd).join('<br>')}</p>`);
      para = [];
    }
  };
  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };
  const flushTable = () => {
    if (!tableRows.length) return;
    const rows = tableRows;
    tableRows = [];
    const body = rows
      .filter((r) => !r.every((c) => /^:?-{3,}:?$/.test(c.trim())))
      .map((r, idx) => `<tr>${r.map((c) => (idx === 0 ? `<th>${inlineMd(c)}</th>` : `<td>${inlineMd(c)}</td>`)).join('')}</tr>`)
      .join('');
    out.push(`<table class="nero-table"><tbody>${body}</tbody></table><p><br></p>`);
  };
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    if (inCode) {
      if (/^```/.test(line)) {
        out.push(`<pre>${escapeHtml(codeLines.join('\n'))}</pre>`);
        codeLines = [];
        inCode = false;
      } else codeLines.push(rawLine);
      continue;
    }
    if (/^```/.test(line)) {
      flushPara(); closeList(); flushTable();
      inCode = true;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flushPara(); closeList();
      tableRows.push(line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
      continue;
    }
    flushTable();
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushPara(); closeList();
      const lvl = Math.min(3, heading[1].length);
      out.push(`<h${lvl}>${inlineMd(heading[2])}</h${lvl}>`);
      continue;
    }
    const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      flushPara();
      const want = ul ? 'ul' : 'ol';
      if (listType && listType !== want) closeList();
      if (!listType) {
        listType = want;
        out.push(`<${want}>`);
      }
      out.push(`<li>${inlineMd((ul || ol)![1])}</li>`);
      continue;
    }
    if (/^>\s?/.test(line)) {
      flushPara(); closeList();
      out.push(`<blockquote>${inlineMd(line.replace(/^>\s?/, ''))}</blockquote>`);
      continue;
    }
    if (/^(---|\*\*\*|___)\s*$/.test(line)) {
      flushPara(); closeList();
      out.push('<hr>');
      continue;
    }
    if (!line.trim()) {
      flushPara(); closeList();
      continue;
    }
    closeList();
    para.push(line);
  }
  if (inCode) out.push(`<pre>${escapeHtml(codeLines.join('\n'))}</pre>`);
  flushPara(); closeList(); flushTable();
  const doc = createEmptyDocument();
  doc.title = 'Importiertes Dokument';
  doc.html = out.join('') || '<p><br></p>';
  return normalizeDocument(doc);
}
