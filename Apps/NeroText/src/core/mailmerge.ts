import { escapeHtml } from '@nero/platform';

/* ================================================================== */
/* Serienbrief: Empfängerlisten, Platzhalter, Zusammenführen           */
/* ================================================================== */

export type MergeRecipient = Record<string, string>;

/** Zerlegt eine CSV-Zeile mit Unterstützung für Anführungszeichen. */
export function parseCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quote = false;
      } else cur += ch;
    } else if (ch === '"') {
      quote = true;
    } else if (ch === delimiter) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

export function detectCsvDelimiter(text: string): string {
  const firstLine = String(text || '').split(/\r?\n/).find((l) => l.trim()) || '';
  const candidates = [';', '\t', ','];
  let best = ';';
  let bestCount = -1;
  for (const c of candidates) {
    // Trennzeichen außerhalb von Anführungszeichen zählen
    let count = 0;
    let quote = false;
    for (const ch of firstLine) {
      if (ch === '"') quote = !quote;
      else if (!quote && ch === c) count++;
    }
    if (count > bestCount) {
      bestCount = count;
      best = c;
    }
  }
  return best;
}

/**
 * Liest Empfänger aus CSV-Text (Kopfzeile = Feldnamen) oder JSON (Array von Objekten).
 * Akzeptiert Semikolon, Komma und Tabulator als Trennzeichen.
 */
export function parseRecipients(input: string, format: 'auto' | 'csv' | 'json' = 'auto'): MergeRecipient[] {
  const text = String(input || '').trim();
  if (!text) throw new Error('Die Empfängerliste ist leer.');
  const isJson = format === 'json' || (format === 'auto' && /^[\[{]/.test(text));
  if (isJson) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('Die JSON-Empfängerliste ist ungültig.');
    }
    const list = Array.isArray(parsed) ? parsed : Array.isArray((parsed as { recipients?: unknown }).recipients) ? (parsed as { recipients: unknown[] }).recipients : null;
    if (!list) throw new Error('Die JSON-Datei muss ein Array von Empfängern enthalten.');
    return list
      .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
      .map((r) => {
        const out: MergeRecipient = {};
        for (const [k, v] of Object.entries(r)) {
          if (k.trim()) out[k.trim()] = v == null ? '' : String(v);
        }
        return out;
      });
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) throw new Error('Die CSV-Liste braucht eine Kopfzeile und mindestens einen Empfänger.');
  const delimiter = detectCsvDelimiter(text);
  const headers = parseCsvLine(lines[0], delimiter);
  if (!headers.length || headers.every((h) => !h)) throw new Error('Die Kopfzeile der CSV-Liste ist leer.');
  return lines.slice(1).map((line) => {
    const cols = parseCsvLine(line, delimiter);
    const recipient: MergeRecipient = {};
    headers.forEach((h, i) => {
      if (h) recipient[h] = cols[i] ?? '';
    });
    return recipient;
  });
}

const FIELD_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** Findet alle Platzhalterfelder im Dokument (in Reihenfolge des Auftretens, ohne Duplikate). */
export function extractMergeFields(html: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const text = String(html || '');
  // Platzhalter in Tags (Attribute) ignorieren
  const parts = text.split(/(<[^>]+>)/g);
  for (const part of parts) {
    if (part.startsWith('<')) continue;
    FIELD_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = FIELD_RE.exec(part))) {
      const field = m[1].trim();
      if (field && !seen.has(field)) {
        seen.add(field);
        out.push(field);
      }
    }
  }
  return out;
}

function findField(recipient: MergeRecipient, name: string): string {
  if (Object.prototype.hasOwnProperty.call(recipient, name)) return recipient[name] ?? '';
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(recipient)) {
    if (k.toLowerCase() === lower) return v ?? '';
  }
  return '';
}

/** Ersetzt alle Platzhalter in Textabschnitten (nicht in HTML-Tags) durch Empfängerdaten. */
export function applyMergeFields(html: string, recipient: MergeRecipient): string {
  const text = String(html || '');
  const parts = text.split(/(<[^>]+>)/g);
  return parts
    .map((part) => {
      if (part.startsWith('<')) return part;
      return part.replace(FIELD_RE, (full, rawName: string) => {
        const value = findField(recipient, rawName.trim());
        if (value === '') return '';
        const multiline = value.replace(/\r?\n/g, '<br>');
        return escapeHtml(multiline).replace(/&lt;br&gt;/g, '<br>');
      });
    })
    .join('');
}

/** Personalisiert das Dokument für alle Empfänger und trennt die Briefe durch Seitenumbrüche. */
export function mergeAllDocument(html: string, recipients: MergeRecipient[]): string {
  const sep = '<div class="nero-page-break" contenteditable="false"></div><p><br></p>';
  return recipients.map((r) => applyMergeFields(html, r)).join(sep) || '<p><br></p>';
}

/** Kurze Vorschau: erste Zeile eines Empfängers (Name, Firma, E-Mail …). */
export function recipientLabel(recipient: MergeRecipient): string {
  const keys = ['Name', 'name', 'Vorname', 'Firma', 'E-Mail', 'Email'];
  const parts: string[] = [];
  for (const k of keys) {
    const v = findField(recipient, k);
    if (v && !parts.includes(v)) parts.push(v);
    if (parts.length >= 2) break;
  }
  if (parts.length) return parts.join(' · ');
  const first = Object.entries(recipient).slice(0, 2).map(([, v]) => v).filter(Boolean);
  return first.join(' · ') || 'Empfänger';
}

export const MERGE_HELP_TEXT = 'Platzhalter im Dokument: {{Feldname}}. CSV: erste Zeile = Spaltennamen (Name;Firma;Ort). JSON: [{"Name":"…","Firma":"…"}].';
