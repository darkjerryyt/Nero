/**
 * Einfache Änderungsverfolgung im contenteditable-Editor.
 * Einfügungen werden als <ins class="nero-ins"> markiert, Löschungen als <del class="nero-del">.
 */

export const INS_SELECTOR = 'ins.nero-ins';
export const DEL_SELECTOR = 'del.nero-del';

export function markInsertedText(root: HTMLElement, text: string): boolean {
  const doc = root.ownerDocument;
  const sel = doc.defaultView?.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return false;
  range.deleteContents();
  const ins = doc.createElement('ins');
  ins.className = 'nero-ins';
  ins.textContent = text;
  range.insertNode(ins);
  const after = doc.createRange();
  after.setStartAfter(ins);
  after.collapse(true);
  sel.removeAllRanges();
  sel.addRange(after);
  return true;
}

/** Löscht die Auswahl (oder ein Zeichen) weich: markiert den Text als <del>. */
export function markDeletedRange(root: HTMLElement, direction: 'selection' | 'backward' | 'forward' = 'selection'): boolean {
  const doc = root.ownerDocument;
  const sel = doc.defaultView?.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return false;

  let target = range.cloneRange();
  if (range.collapsed) {
    const container = range.startContainer;
    const offset = range.startOffset;
    if (container.nodeType !== 3) {
      // In einem Element: benachbarten Textknoten suchen
      const textNode = nearestTextNode(root, direction === 'backward' ? 'backward' : 'forward', container, offset);
      if (!textNode) return false;
      const len = textNode.data.length;
      if (direction === 'backward') target.setStart(textNode, Math.max(0, len - 1));
      else target.setStart(textNode, 0);
      target.setEnd(textNode, direction === 'backward' ? len : Math.min(len, 1));
    } else {
      const text = container as Text;
      if (direction === 'backward') {
        if (offset <= 0) {
          const prev = previousTextNode(root, text);
          if (!prev) return false;
          target.setStart(prev, Math.max(0, prev.data.length - 1));
          target.setEnd(prev, prev.data.length);
        } else {
          target.setStart(text, offset - 1);
          target.setEnd(text, offset);
        }
      } else {
        if (offset >= text.data.length) {
          const next = nextTextNode(root, text);
          if (!next) return false;
          target.setStart(next, 0);
          target.setEnd(next, Math.min(1, next.data.length));
        } else {
          target.setStart(text, offset);
          target.setEnd(text, offset + 1);
        }
      }
    }
  }
  if (target.collapsed) return false;
  // Text innerhalb bereits gelöschter Bereiche nicht erneut markieren
  try {
    const fragment = target.extractContents();
    const wrapper = doc.createElement('del');
    wrapper.className = 'nero-del';
    wrapper.appendChild(fragment);
    // Verschachtelte del entfernen
    wrapper.querySelectorAll('del.nero-del').forEach((d) => unwrapElement(d as HTMLElement));
    target.insertNode(wrapper);
    const after = doc.createRange();
    after.setStartAfter(wrapper);
    after.collapse(true);
    sel.removeAllRanges();
    sel.addRange(after);
    return true;
  } catch {
    return false;
  }
}

function nearestTextNode(root: HTMLElement, direction: 'backward' | 'forward', container: Node, offset: number): Text | null {
  // Kandidaten: Textknoten im Container bzw. benachbarte Geschwister
  const doc = root.ownerDocument;
  if (container.nodeType === 1) {
    const el = container as HTMLElement;
    const child = direction === 'backward' ? el.childNodes[offset - 1] : el.childNodes[offset];
    if (child) {
      const texts = collectTextsIn(root, child);
      if (texts.length) return direction === 'backward' ? texts[texts.length - 1] : texts[0];
    }
    const range = doc.createRange();
    range.setStart(container, offset);
    range.collapse(true);
    // Nächsten/vorherigen Textknoten über TreeWalker bestimmen
    const walker = doc.createTreeWalker(root, 4);
    let last: Text | null = null;
    let n = walker.nextNode() as Text | null;
    while (n) {
      const pos = n.compareDocumentPosition(range.startContainer);
      if (direction === 'forward') {
        if (pos & Node.DOCUMENT_POSITION_PRECEDING || n === range.startContainer) {
          if (n !== range.startContainer || n.length > offset) return n;
          // gleicher Textknoten mit Offset
        }
      }
      last = n;
      n = walker.nextNode() as Text | null;
    }
    return direction === 'backward' ? last : null;
  }
  return null;
}

function collectTextsIn(root: Node, node: Node): Text[] {
  if (node.nodeType === 3 && (node as Text).data.length > 0) return [node as Text];
  const out: Text[] = [];
  const ownerDoc = root.ownerDocument ?? document;
  const walker = ownerDoc.createTreeWalker(node, 4);
  let n = walker.nextNode() as Text | null;
  while (n) {
    if (n.data.length > 0) out.push(n);
    n = walker.nextNode() as Text | null;
  }
  return out;
}

export function previousTextNode(root: Node, node: Node): Text | null {
  const walker = (root.ownerDocument ?? document).createTreeWalker(root, 4);
  let last: Text | null = null;
  let n = walker.nextNode() as Text | null;
  while (n) {
    if (n === node) return last && last.data.length > 0 ? last : null;
    if (n.data.length > 0) last = n;
    n = walker.nextNode() as Text | null;
  }
  return null;
}

export function nextTextNode(root: Node, node: Node): Text | null {
  const walker = (root.ownerDocument ?? document).createTreeWalker(root, 4);
  let n = walker.nextNode() as Text | null;
  while (n) {
    if (n === node) {
      n = walker.nextNode() as Text | null;
      while (n && n.data.length === 0) n = walker.nextNode() as Text | null;
      return n;
    }
    n = walker.nextNode() as Text | null;
  }
  return null;
}

export function unwrapElement(el: Element): void {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
  parent.normalize();
}

export interface TrackedChange {
  element: HTMLElement;
  type: 'insert' | 'delete';
  text: string;
}

export function listTrackedChanges(root: ParentNode): TrackedChange[] {
  const out: TrackedChange[] = [];
  root.querySelectorAll<HTMLElement>(INS_SELECTOR).forEach((el) => {
    out.push({ element: el, type: 'insert', text: el.textContent || '' });
  });
  root.querySelectorAll<HTMLElement>(DEL_SELECTOR).forEach((el) => {
    out.push({ element: el, type: 'delete', text: el.textContent || '' });
  });
  return out;
}

export function acceptChange(el: Element): void {
  if (el.matches(INS_SELECTOR)) unwrapElement(el);
  else if (el.matches(DEL_SELECTOR)) el.remove();
}

export function rejectChange(el: Element): void {
  if (el.matches(INS_SELECTOR)) el.remove();
  else if (el.matches(DEL_SELECTOR)) unwrapElement(el);
}

export function acceptAllChanges(root: ParentNode): number {
  const changes = listTrackedChanges(root);
  for (const c of changes) acceptChange(c.element);
  return changes.length;
}

export function rejectAllChanges(root: ParentNode): number {
  const changes = listTrackedChanges(root);
  for (const c of changes) rejectChange(c.element);
  return changes.length;
}

export function countTrackedChanges(root: ParentNode): { insertions: number; deletions: number } {
  const changes = listTrackedChanges(root);
  return {
    insertions: changes.filter((c) => c.type === 'insert').length,
    deletions: changes.filter((c) => c.type === 'delete').length,
  };
}
