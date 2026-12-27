import { allPages, createPage, makeChecklistBlock, makeTableBlock, makeTextBlock } from './notebook';
import { htmlToText } from './search';
import type { ChecklistItem, Notebook, Page } from './types';

/* ------------------------------------------------------------------ */
/* Markdown-Export und -Import                                         */
/* ------------------------------------------------------------------ */

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** Wandelt einfaches HTML aus Textblöcken in Markdown um. */
export function htmlToMarkdown(html: string): string {
  let out = html || '';
  out = out.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lvl: string, inner: string) => `\n${'#'.repeat(Number(lvl))} ${inlineToMd(inner)}\n`);
  out = out.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => `- ${inlineToMd(inner)}\n`);
  out = out.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t: string, inner: string) => `**${inlineToMd(inner)}**`);
  out = out.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t: string, inner: string) => `*${inlineToMd(inner)}*`);
  out = out.replace(/<u[^>]*>([\s\S]*?)<\/u>/gi, (_m, inner: string) => `_${inlineToMd(inner)}_`);
  out = out.replace(/<br\s*\/?>/gi, '\n');
  out = out.replace(/<\/(p|div|blockquote)>/gi, '\n');
  out = out.replace(/<[^>]+>/g, '');
  out = decodeEntities(out);
  out = out.replace(/\n{3,}/g, '\n\n');
  return out.trim();
}

function inlineToMd(html: string): string {
  return decodeEntities(
    (html || '')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t: string, inner: string) => `**${inner.replace(/<[^>]+>/g, '')}**`)
      .replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t: string, inner: string) => `*${inner.replace(/<[^>]+>/g, '')}*`)
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeMdCell(text: string): string {
  return (text || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

/** Exportiert eine Seite als Markdown. */
export function pageToMarkdown(page: Page): string {
  const parts: string[] = [`# ${page.title}`];
  if (page.tags.length) parts.push(page.tags.map((t) => `#${t}`).join(' '));
  parts.push('');
  const blocks = page.blocks.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  for (const block of blocks) {
    switch (block.type) {
      case 'text': {
        const md = htmlToMarkdown(block.html);
        if (md) parts.push(md, '');
        break;
      }
      case 'checklist': {
        if (block.title) parts.push(`**${block.title}**`, '');
        for (const it of block.items) {
          if (!it.text.trim()) continue;
          const meta: string[] = [];
          if (it.priority && it.priority !== 'medium') meta.push(it.priority === 'high' ? '!hoch' : '!niedrig');
          if (it.dueAt) meta.push(`fällig ${new Date(it.dueAt).toLocaleDateString('de-DE')}`);
          parts.push(`- [${it.done ? 'x' : ' '}] ${it.text}${meta.length ? ` (${meta.join(', ')})` : ''}`);
        }
        parts.push('');
        break;
      }
      case 'table': {
        const rows = block.rows.filter((r) => r.some((c) => c.trim()));
        if (!rows.length) break;
        const width = Math.max(...rows.map((r) => r.length));
        const norm = (r: string[]) => Array.from({ length: width }, (_, i) => escapeMdCell(r[i] ?? ''));
        parts.push(`| ${norm(rows[0]).join(' | ')} |`);
        parts.push(`| ${Array.from({ length: width }, () => '---').join(' | ')} |`);
        for (const row of rows.slice(1)) parts.push(`| ${norm(row).join(' | ')} |`);
        parts.push('');
        break;
      }
      case 'image':
        parts.push(`![${block.alt ?? 'Bild'}]`, '');
        break;
      case 'attachment':
        parts.push(`📎 ${block.name}`, '');
        break;
      case 'link':
        parts.push(block.url ? `[${block.label}](${block.url})` : `→ ${block.label}`, '');
        break;
    }
  }
  return parts.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function notebookToMarkdown(notebook: Notebook): string {
  const head = `# ${notebook.title}\n`;
  const pages = allPages(notebook).map(({ section, page }) => `<!-- Abschnitt: ${section.name} -->\n${pageToMarkdown(page)}`);
  return [head, ...pages].join('\n---\n\n').trim() + '\n';
}

/* ------------------------------------------------------------------ */
/* Import: Markdown → Seite                                            */
/* ------------------------------------------------------------------ */

interface ParsedLine {
  kind: 'heading' | 'check' | 'bullet' | 'table' | 'paragraph' | 'blank';
  level?: number;
  checked?: boolean;
  text: string;
  cells?: string[];
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.replace(/\\\|/g, '|').trim());
}

function parseMarkdownLines(md: string): ParsedLine[] {
  const out: ParsedLine[] = [];
  for (const raw of (md || '').replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      out.push({ kind: 'blank', text: '' });
      continue;
    }
    if (/^---+$/.test(trimmed)) continue;
    const check = /^[-*]\s+\[([ xX])\]\s*(.*)$/.exec(trimmed);
    if (check) {
      out.push({ kind: 'check', checked: check[1].toLowerCase() === 'x', text: check[2] });
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (heading) {
      out.push({ kind: 'heading', level: heading[1].length, text: heading[2] });
      continue;
    }
    if (/^\|.*\|$/.test(trimmed)) {
      const cells = splitTableRow(trimmed);
      if (cells.every((c) => /^:?-{3,}:?$/.test(c))) continue; // Trennzeile
      out.push({ kind: 'table', text: '', cells });
      continue;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      out.push({ kind: 'bullet', text: trimmed.replace(/^[-*]\s+/, '') });
      continue;
    }
    out.push({ kind: 'paragraph', text: trimmed });
  }
  return out;
}

function mdInlineToHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

/** Erzeugt eine Seite aus Markdown (Überschriften, Listen, Checklisten, Tabellen, Absätze). */
export function markdownToPage(markdown: string, title?: string): Page {
  const lines = parseMarkdownLines(markdown);
  const page = createPage(title || 'Import', 'blank');
  let y = 32;
  let i = 0;
  let firstHeading: string | null = null;

  const pushBlock = (block: { w?: number; h: number } & Parameters<typeof page.blocks.push>[0]) => {
    const h = (block as { h: number }).h;
    page.blocks.push(block);
    y += h + 12;
  };

  while (i < lines.length) {
    const line = lines[i];
    if (line.kind === 'blank') {
      i++;
      continue;
    }
    if (line.kind === 'heading') {
      if (!firstHeading) firstHeading = line.text;
      const level = Math.min(3, Math.max(1, line.level ?? 1));
      const html = `<h${level}>${mdInlineToHtml(line.text)}</h${level}>`;
      const h = level === 1 ? 52 : level === 2 ? 44 : 36;
      pushBlock(makeTextBlock(40, y, html, 740, h));
      i++;
      continue;
    }
    if (line.kind === 'check') {
      const items: ChecklistItem[] = [];
      while (i < lines.length && lines[i].kind === 'check') {
        const l = lines[i];
        items.push({ id: `item-${i}`, text: l.text, done: !!l.checked });
        i++;
      }
      const block = makeChecklistBlock(40, y, '', items.map((it) => it.text), 740, Math.max(80, 44 + items.length * 28));
      block.items = items;
      pushBlock(block);
      continue;
    }
    if (line.kind === 'bullet' || line.kind === 'paragraph') {
      const isList = line.kind === 'bullet';
      const htmlParts: string[] = [];
      const texts: string[] = [];
      while (i < lines.length && lines[i].kind === line.kind) {
        texts.push(mdInlineToHtml(lines[i].text));
        i++;
      }
      if (isList) htmlParts.push(`<ul>${texts.map((t) => `<li>${t}</li>`).join('')}</ul>`);
      else texts.forEach((t) => htmlParts.push(`<p>${t}</p>`));
      const chars = htmlToText(htmlParts.join('')).length;
      pushBlock(makeTextBlock(40, y, htmlParts.join(''), 740, Math.max(44, Math.ceil(chars / 82) * 24 + 24)));
      continue;
    }
    if (line.kind === 'table') {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].kind === 'table') {
        rows.push(lines[i].cells ?? []);
        i++;
      }
      const width = Math.max(1, ...rows.map((r) => r.length));
      const grid = rows.map((r) => Array.from({ length: width }, (_, c) => r[c] ?? ''));
      const block = makeTableBlock(40, y, grid.length, width, grid[0] ?? [], 740, Math.max(80, grid.length * 30 + 8));
      block.rows = grid;
      pushBlock(block);
      continue;
    }
    i++;
  }

  // Erste H1 als Seitentitel nutzen, wenn kein Titel vorgegeben wurde.
  if (!title && firstHeading) page.title = firstHeading;
  if (!page.blocks.length) page.blocks.push(makeTextBlock(40, 40, `<p>${mdInlineToHtml(markdown.trim())}</p>`, 740, 160));
  return page;
}
