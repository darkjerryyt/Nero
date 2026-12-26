import { beforeEach, describe, expect, it } from 'vitest';
import { findNext, replaceAll, replaceOne } from '../search';

describe('Suchen und Ersetzen', () => {
  let root: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = '<div id="root"><p>Hallo Welt, hallo Welt!</p><p>Welt der Wörter</p></div>';
    root = document.getElementById('root') as HTMLElement;
  });

  it('findet Text unabhängig von Groß-/Kleinschreibung', () => {
    const hit = findNext(root, 'hallo');
    expect(hit).not.toBeNull();
    expect(hit!.index).toBe(0);
    expect(hit!.node.data.toLowerCase().slice(hit!.index, hit!.index + 5)).toBe('hallo');
  });

  it('findet das nächste Vorkommen ab einer Position', () => {
    const first = findNext(root, 'Welt', null, 0);
    expect(first).not.toBeNull();
    const second = findNext(root, 'welt', first!.node, first!.index + 4);
    expect(second).not.toBeNull();
    expect(second!.index).toBe(18);
    // danach im zweiten Absatz
    const third = findNext(root, 'Welt', second!.node, second!.index + 4);
    expect(third).not.toBeNull();
    expect(third!.node.data).toBe('Welt der Wörter');
    expect(third!.index).toBe(0);
  });

  it('läuft mit wrap=true an den Anfang zurück', () => {
    const hit = findNext(root, 'Hallo', null, 0, true);
    expect(hit).not.toBeNull();
    // ab dem letzten Textknoten nichts mehr -> wrap
    const nodes = root.querySelectorAll('p');
    const lastText = nodes[1].firstChild as Text;
    const wrapped = findNext(root, 'Hallo', lastText, lastText.data.length, true);
    expect(wrapped).not.toBeNull();
    expect(wrapped!.node.data.startsWith('Hallo')).toBe(true);
  });

  it('liefert null für nicht gefundene Suchtexte', () => {
    expect(findNext(root, 'gibtesnicht')).toBeNull();
    expect(findNext(root, '')).toBeNull();
  });

  it('ersetzt alle Vorkommen und zählt sie', () => {
    const count = replaceAll(root, 'welt', 'Erde');
    expect(count).toBe(3);
    expect(root.textContent).toContain('Hallo Erde, hallo Erde!');
    expect(root.textContent).toContain('Erde der Wörter');
    expect(root.textContent).not.toMatch(/Welt/i);
  });

  it('ersetzt ein einzelnes Vorkommen', () => {
    const hit = replaceOne(root, 'hallo', 'Hi', null, 0);
    expect(hit).not.toBeNull();
    expect(root.textContent).toContain('Hi Welt, hallo Welt!');
    expect(replaceAll(root, 'nichtvorhanden', 'x')).toBe(0);
  });
});
