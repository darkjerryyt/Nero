import { describe, expect, it } from 'vitest';
import { APP_SORT_OPTIONS, filterAndSortApps } from './apps-filter';

const app = (over: { id: string; name: string; description?: string; installed?: boolean; running?: boolean }) => ({
  description: '',
  installed: false,
  running: false,
  ...over,
});

describe('Suche und Sortierung in „Programme“', () => {
  const list = [
    app({ id: 'nerotext', name: 'NeroText', description: 'Textverarbeitung mit Fußnoten', installed: true }),
    app({ id: 'neroedit', name: 'NeroEdit', description: 'Bildbearbeitung mit Ebenen', installed: false, running: false }),
    app({ id: 'nerocut', name: 'NeroCut', description: 'KI-Videoschnitt', installed: true, running: true }),
  ];
  const names = (query: string, sort: Parameters<typeof filterAndSortApps>[2], favorites: string[] = []) =>
    filterAndSortApps(list, query, sort, favorites).map((a) => a.name);

  it('sortiert nach Name, Favoriten und installierten Programmen', () => {
    expect(names('', 'name-asc')).toEqual(['NeroCut', 'NeroEdit', 'NeroText']);
    expect(names('', 'name-desc')).toEqual(['NeroText', 'NeroEdit', 'NeroCut']);
    expect(names('', 'favorite', ['nerotext'])).toEqual(['NeroText', 'NeroCut', 'NeroEdit']);
    expect(names('', 'installed')).toEqual(['NeroCut', 'NeroText', 'NeroEdit']);
  });

  it('bietet alle Sortieroptionen an', () => {
    expect(APP_SORT_OPTIONS.map((o) => o.value)).toEqual(['name-asc', 'name-desc', 'favorite', 'installed']);
  });

  it('durchsucht Name, Beschreibung und Status mit mehreren Wörtern', () => {
    expect(names('bild', 'name-asc')).toEqual(['NeroEdit']);
    expect(names('video schnitt', 'name-asc')).toEqual(['NeroCut']);
    expect(names('läuft', 'name-asc')).toEqual(['NeroCut']);
    expect(names('installiert', 'name-asc')).toEqual(['NeroCut', 'NeroText']);
    expect(names('gibtsnicht', 'name-asc')).toEqual([]);
  });
});
