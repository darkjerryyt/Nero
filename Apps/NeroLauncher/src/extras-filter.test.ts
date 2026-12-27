import { describe, expect, it } from 'vitest';
import type { ExtraItem } from './launcher-api';
import { EXTRA_SORT_OPTIONS, filterAndSortExtras } from './extras-filter';

const extra = (over: Partial<ExtraItem> & { name: string }): ExtraItem => ({
  id: over.name,
  path: `C:\\Games\\${over.name}\\app.exe`,
  args: '',
  kind: 'game',
  favorite: false,
  addedAt: 0,
  lastLaunchedAt: null,
  launchCount: 0,
  icon: null,
  exists: true,
  runnable: true,
  running: false,
  ...over,
});

describe('Suche und Sortierung in „Spiele & Programme“', () => {
  const list = [
    extra({ name: 'Zelda', kind: 'game', addedAt: 10, lastLaunchedAt: 300 }),
    extra({ name: '7-Zip', kind: 'program', favorite: true, addedAt: 30 }),
    extra({ name: 'Portal 2', kind: 'game', favorite: true, addedAt: 20, lastLaunchedAt: 500 }),
    extra({ name: 'Steam', kind: 'game', steamAppId: '753', installDir: 'C:\\Steam', addedAt: 5, lastLaunchedAt: 100 }),
  ];
  const names = (query: string, sort: Parameters<typeof filterAndSortExtras>[2]) => filterAndSortExtras(list, query, sort).map((e) => e.name);

  it('sortiert nach Name, Favoriten, Art, letztem Start und Hinzufügen', () => {
    expect(names('', 'name-asc')).toEqual(['7-Zip', 'Portal 2', 'Steam', 'Zelda']);
    expect(names('', 'name-desc')).toEqual(['Zelda', 'Steam', 'Portal 2', '7-Zip']);
    expect(names('', 'favorite')).toEqual(['7-Zip', 'Portal 2', 'Steam', 'Zelda']);
    expect(names('', 'kind')).toEqual(['Portal 2', 'Steam', 'Zelda', '7-Zip']);
    expect(names('', 'recent')).toEqual(['Portal 2', 'Zelda', 'Steam', '7-Zip']);
    expect(names('', 'added')).toEqual(['7-Zip', 'Portal 2', 'Zelda', 'Steam']);
  });

  it('bietet alle Sortieroptionen an', () => {
    expect(EXTRA_SORT_OPTIONS.map((o) => o.value)).toEqual(['name-asc', 'name-desc', 'favorite', 'kind', 'recent', 'added']);
  });

  it('durchsucht Name, Art, Pfad, Argumente und Steam-App-ID mit mehreren Wörtern', () => {
    expect(names('steam', 'name-asc')).toEqual(['Steam']);
    expect(names('spiel portal', 'name-asc')).toEqual(['Portal 2']);
    expect(names('programm', 'name-asc')).toEqual(['7-Zip']);
    expect(names('753', 'name-asc')).toEqual(['Steam']);
    expect(names('7-zip\\app.exe', 'name-asc')).toEqual(['7-Zip']);

    const withArgs = [extra({ name: 'Tool', kind: 'program', args: '--portable' })];
    expect(filterAndSortExtras(withArgs, '  --PORTABLE ', 'name-asc').map((e) => e.name)).toEqual(['Tool']);
  });

  it('liefert bei keinem Treffer eine leere Liste und ändert die Eingabe nicht', () => {
    const before = list.map((e) => e.name);
    expect(names('gibtsnicht', 'name-asc')).toEqual([]);
    expect(list.map((e) => e.name)).toEqual(before);
  });
});
