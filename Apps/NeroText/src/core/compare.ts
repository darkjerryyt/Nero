import { escapeHtml } from '@nero/platform';

/* ================================================================== */
/* Dokumentenvergleich und -zusammenführung                            */
/* ================================================================== */

export type DiffOp = 'equal' | 'insert' | 'delete';

export interface DiffPart {
  op: DiffOp;
  text: string;
}

/** Wandelt HTML in Absätze aus Klartext um (für Vergleich und Zusammenführung). */
export function htmlToParagraphs(html: string): string[] {
  if (typeof DOMParser === 'undefined') {
    return String(html || '')
      .split(/<\/(?:p|div|h[1-6]|li|tr)>/i)
      .map((s) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim())
      .filter(Boolean);
  }
  const doc = new DOMParser().parseFromString(`<div id="cmp-root">${html || ''}</div>`, 'text/html');
  const root = doc.getElementById('cmp-root');
  if (!root) return [];
  const out: string[] = [];
  const blocks = root.querySelectorAll('p,div,h1,h2,h3,h4,h5,h6,li,blockquote,pre,tr');
  const topBlocks = Array.from(blocks).filter((el) => !el.closest('.nero-toc,.nero-bibliography') && !el.querySelector('p,div,h1,h2,h3,h4,h5,h6,li,blockquote,pre,tr'));
  for (const el of topBlocks.length ? topBlocks : Array.from(root.children)) {
    const text = (el.textContent || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    if (text) out.push(text);
  }
  return out;
}

/** Wortweiser Diff (LCS) zweier Texte. */
export function diffWords(a: string, b: string): DiffPart[] {
  const wordsA = a ? a.split(/(\s+)/).filter((w) => w !== '') : [];
  const wordsB = b ? b.split(/(\s+)/).filter((w) => w !== '') : [];
  // Schutz vor quadratischem Speicherbedarf bei riesigen Texten
  if (wordsA.length * wordsB.length > 4_000_000) {
    if (a === b) return [{ op: 'equal', text: a }];
    return [
      ...(a ? [{ op: 'delete' as DiffOp, text: a }] : []),
      ...(b ? [{ op: 'insert' as DiffOp, text: b }] : []),
    ];
  }
  const n = wordsA.length;
  const m = wordsB.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = wordsA[i].toLowerCase() === wordsB[j].toLowerCase() ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const parts: DiffPart[] = [];
  const push = (op: DiffOp, text: string) => {
    if (!text) return;
    const last = parts[parts.length - 1];
    if (last && last.op === op) last.text += text;
    else parts.push({ op, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (wordsA[i].toLowerCase() === wordsB[j].toLowerCase()) {
      push('equal', wordsA[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push('delete', wordsA[i]);
      i++;
    } else {
      push('insert', wordsB[j]);
      j++;
    }
  }
  while (i < n) push('delete', wordsA[i++]);
  while (j < m) push('insert', wordsB[j++]);
  return parts;
}

function partsToHtml(parts: DiffPart[]): string {
  return parts
    .map((p) => {
      if (p.op === 'insert') return `<ins class="nero-ins">${escapeHtml(p.text)}</ins>`;
      if (p.op === 'delete') return `<del class="nero-del">${escapeHtml(p.text)}</del>`;
      return escapeHtml(p.text);
    })
    .join('');
}

export interface DocumentComparison {
  html: string;
  inserted: number;
  deleted: number;
  changedParagraphs: number;
}

/**
 * Vergleicht zwei Dokumente absatz- und wortweise und erzeugt HTML mit
 * Änderungsverfolgungs-Markierungen (<ins>/<del>). Unveränderte Absätze bleiben normal.
 */
export function compareHtml(baseHtml: string, revisedHtml: string): DocumentComparison {
  const base = htmlToParagraphs(baseHtml);
  const revised = htmlToParagraphs(revisedHtml);
  const n = base.length;
  const m = revised.length;
  // Absatz-LCS: gleiche Absätze bleiben unverändert, geänderte Absätze werden wortweise verglichen.
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = base[i] === revised[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const htmlParts: string[] = [];
  let inserted = 0;
  let deleted = 0;
  let changedParagraphs = 0;
  const emitChange = (oldText: string, newText: string) => {
    changedParagraphs += 1;
    const parts = diffWords(oldText, newText);
    for (const p of parts) {
      if (p.op === 'insert') inserted += p.text.split(/\s+/).filter(Boolean).length;
      if (p.op === 'delete') deleted += p.text.split(/\s+/).filter(Boolean).length;
    }
    htmlParts.push(`<p>${partsToHtml(parts)}</p>`);
  };
  const emitDelete = (text: string) => {
    htmlParts.push(`<p><del class="nero-del">${escapeHtml(text)}</del></p>`);
    deleted += text.split(/\s+/).filter(Boolean).length;
  };
  const emitInsert = (text: string) => {
    htmlParts.push(`<p><ins class="nero-ins">${escapeHtml(text)}</ins></p>`);
    inserted += text.split(/\s+/).filter(Boolean).length;
  };
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && base[i] === revised[j]) {
      htmlParts.push(`<p>${escapeHtml(base[i])}</p>`);
      i++;
      j++;
    } else {
      // Nächsten gemeinsamen Absatz suchen, um geänderte Absätze paarweise zu vergleichen.
      let ni = i;
      let nj = j;
      let found = false;
      const maxAhead = 6;
      for (let da = 0; da <= maxAhead && !found; da++) {
        for (let db = 0; db <= maxAhead && !found; db++) {
          if (i + da < n && j + db < m && base[i + da] === revised[j + db] && (da > 0 || db > 0)) {
            ni = i + da;
            nj = j + db;
            found = true;
          }
        }
      }
      if (!found) {
        ni = n;
        nj = m;
      }
      const oldChunk = base.slice(i, ni);
      const newChunk = revised.slice(j, nj);
      const pairs = Math.min(oldChunk.length, newChunk.length);
      for (let k = 0; k < pairs; k++) emitChange(oldChunk[k], newChunk[k]);
      for (let k = pairs; k < oldChunk.length; k++) emitDelete(oldChunk[k]);
      for (let k = pairs; k < newChunk.length; k++) emitInsert(newChunk[k]);
      i = ni;
      j = nj;
    }
  }
  return { html: htmlParts.join('') || '<p><br></p>', inserted, deleted, changedParagraphs };
}

/** Führt zwei Dokumente zusammen: Anhang B beginnt auf einer neuen Seite. */
export function mergeDocuments(baseHtml: string, otherHtml: string): string {
  const a = (baseHtml || '').trim();
  const b = (otherHtml || '').trim();
  if (!b) return a || '<p><br></p>';
  if (!a) return b;
  return `${a}<div class="nero-page-break" contenteditable="false"></div><p><br></p>${b}`;
}

export interface CompareSummary {
  inserted: number;
  deleted: number;
  changedParagraphs: number;
}
