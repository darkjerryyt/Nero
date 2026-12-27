import type { ExtraItem } from './launcher-api';

/** Sortierung der Liste „Spiele & Programme“. */
export type ExtraSort = 'name-asc' | 'name-desc' | 'favorite' | 'kind' | 'recent' | 'added';

export const EXTRA_SORT_OPTIONS: { value: ExtraSort; label: string }[] = [
  { value: 'name-asc', label: 'Name (A–Z)' },
  { value: 'name-desc', label: 'Name (Z–A)' },
  { value: 'favorite', label: 'Favoriten zuerst' },
  { value: 'kind', label: 'Spiele zuerst' },
  { value: 'recent', label: 'Zuletzt gestartet' },
  { value: 'added', label: 'Zuletzt hinzugefügt' },
];

const collator = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
const byName = (a: ExtraItem, b: ExtraItem) => collator.compare(a.name, b.name);

/** Filtert nach Suchwörtern (Name, Art, Pfad, Argumente, Steam-App-ID) und sortiert die Treffer. */
export function filterAndSortExtras(extras: ExtraItem[], query: string, sort: ExtraSort): ExtraItem[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered =
    terms.length === 0
      ? extras
      : extras.filter((ex) => {
          const text = [ex.name, ex.kind === 'game' ? 'spiel' : 'programm', ex.steamAppId ? `steam ${ex.steamAppId}` : '', ex.path, ex.installDir || '', ex.args]
            .join(' ')
            .toLowerCase();
          return terms.every((t) => text.includes(t));
        });
  return [...filtered].sort((a, b) => {
    switch (sort) {
      case 'name-desc':
        return byName(b, a);
      case 'favorite':
        return Number(b.favorite) - Number(a.favorite) || byName(a, b);
      case 'kind':
        return (a.kind === b.kind ? 0 : a.kind === 'game' ? -1 : 1) || byName(a, b);
      case 'recent':
        return (b.lastLaunchedAt ?? 0) - (a.lastLaunchedAt ?? 0) || byName(a, b);
      case 'added':
        return b.addedAt - a.addedAt || byName(a, b);
      default:
        return byName(a, b);
    }
  });
}
