import type { AppStatus } from './launcher-api';

/** Sortierung der Liste „Programme“. */
export type AppSort = 'name-asc' | 'name-desc' | 'favorite' | 'installed';

export const APP_SORT_OPTIONS: { value: AppSort; label: string }[] = [
  { value: 'name-asc', label: 'Name (A–Z)' },
  { value: 'name-desc', label: 'Name (Z–A)' },
  { value: 'favorite', label: 'Favoriten zuerst' },
  { value: 'installed', label: 'Installiert zuerst' },
];

type AppLike = Pick<AppStatus, 'id' | 'name' | 'description' | 'installed' | 'running'>;

const collator = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
const byName = (a: AppLike, b: AppLike) => collator.compare(a.name, b.name);

/** Filtert Programme nach Name und Beschreibung und sortiert die Treffer. */
export function filterAndSortApps<T extends AppLike>(apps: T[], query: string, sort: AppSort, favorites: string[]): T[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered =
    terms.length === 0
      ? apps
      : apps.filter((app) => {
          const text = [app.name, app.description, app.installed ? 'installiert' : '', app.running ? 'läuft' : ''].join(' ').toLowerCase();
          return terms.every((t) => text.includes(t));
        });
  return [...filtered].sort((a, b) => {
    switch (sort) {
      case 'name-desc':
        return byName(b, a);
      case 'favorite':
        return Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)) || byName(a, b);
      case 'installed':
        return Number(b.installed) - Number(a.installed) || byName(a, b);
      default:
        return byName(a, b);
    }
  });
}
