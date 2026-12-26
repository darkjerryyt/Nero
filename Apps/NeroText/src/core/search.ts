/**
 * Suchen und Ersetzen direkt im DOM (Textknoten-basiert).
 * Funktioniert in Chromium/Electron/WebView und in jsdom-Tests.
 */

export function collectTextNodes(root: Node): Text[] {
  const out: Text[] = [];
  const walker = (root.ownerDocument ?? document).createTreeWalker(root, 4 /* SHOW_TEXT */);
  let n = walker.nextNode();
  while (n) {
    out.push(n as Text);
    n = walker.nextNode();
  }
  return out;
}

function indexOfCaseInsensitive(haystack: string, needle: string, from: number): number {
  if (!needle) return -1;
  return haystack.toLowerCase().indexOf(needle.toLowerCase(), from);
}

export interface FindResult {
  node: Text;
  index: number;
  length: number;
}

/** Findet das nächste Vorkommen ab (fromNode, fromOffset) ohne Übertrag an den Anfang. */
export function findNext(
  root: Node,
  query: string,
  fromNode?: Node | null,
  fromOffset = 0,
  wrap = false,
): FindResult | null {
  if (!query) return null;
  const nodes = collectTextNodes(root);
  if (!nodes.length) return null;
  let startIndex = 0;
  let startOffset = 0;
  if (fromNode && fromOffset >= 0) {
    // Startposition bestimmen: liegt fromNode in root?
    let found = false;
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i] === fromNode) {
        startIndex = i;
        startOffset = fromOffset;
        found = true;
        break;
      }
    }
    if (!found) {
      // fromNode kann ein Element sein (z. B. Editor-Wurzel)
      startIndex = 0;
      startOffset = 0;
    }
  }
  const scan = (beginIndex: number, beginOffset: number): FindResult | null => {
    for (let i = beginIndex; i < nodes.length; i++) {
      const text = nodes[i].data;
      const offset = i === beginIndex ? beginOffset : 0;
      if (offset > text.length) continue;
      const idx = indexOfCaseInsensitive(text, query, offset);
      if (idx >= 0) return { node: nodes[i], index: idx, length: query.length };
    }
    return null;
  };
  const forward = scan(startIndex, startOffset);
  if (forward) return forward;
  if (wrap) return scan(0, 0);
  return null;
}

/** Ersetzt alle Vorkommen und liefert die Anzahl der Ersetzungen. */
export function replaceAll(root: Node, query: string, replacement: string): number {
  if (!query) return 0;
  const nodes = collectTextNodes(root);
  let count = 0;
  const needle = query.toLowerCase();
  for (const node of nodes) {
    let text = node.data;
    let lower = text.toLowerCase();
    let idx = lower.indexOf(needle);
    if (idx < 0) continue;
    let result = '';
    let last = 0;
    while (idx >= 0) {
      result += text.slice(last, idx) + replacement;
      last = idx + query.length;
      count++;
      idx = lower.indexOf(needle, last);
    }
    result += text.slice(last);
    node.data = result;
  }
  return count;
}

/** Ersetzt ein einzelnes Vorkommen (für „Ersetzen“). */
export function replaceOne(root: Node, query: string, replacement: string, fromNode?: Node | null, fromOffset = 0): FindResult | null {
  const hit = findNext(root, query, fromNode, fromOffset, true);
  if (!hit) return null;
  const text = hit.node.data;
  hit.node.data = text.slice(0, hit.index) + replacement + text.slice(hit.index + hit.length);
  return hit;
}
