import type { ExtraItem, ScanApp } from './launcher-api';

/** Zustand des Scan-Dialogs in „Spiele & Programme“. */
export interface ScanExtrasState {
  status: 'scanning' | 'done' | 'error';
  apps: ScanApp[];
  durationMs: number;
  errors: string[];
  error: string | null;
  selected: Record<string, boolean>;
  query: string;
  busy: boolean;
}

/** Schlüssel für einen Starteintrag: EXE-Pfad + Argumente, Groß-/Kleinschreibung egal. */
export function scanKey(a: { target: string; args?: string }): string {
  return `${a.target.replace(/\u0000/g, '').replace(/\//g, '\\').replace(/\\{2,}/g, '\\').trim().toLowerCase()}|${String(a.args || '').replace(/\u0000/g, '').trim().toLowerCase()}`;
}

/** Schlüssel der Einträge, die schon in „Spiele & Programme“ stehen. */
export function knownKeys(extras: ExtraItem[]): Set<string> {
  return new Set(extras.map((x) => scanKey({ target: x.path, args: x.args })));
}

/** Vorauswahl: alle Funde, die noch nicht in der Liste stehen. */
export function preselect(apps: ScanApp[], known: Set<string>): Record<string, boolean> {
  const selected: Record<string, boolean> = {};
  for (const a of apps) {
    const key = scanKey(a);
    if (!a.already && !known.has(key)) selected[key] = true;
  }
  return selected;
}

/** Sichtbare Funde für die aktuelle Filtereingabe (Name, Pfad, Quelle, Ordner, Hersteller). */
export function filterScanApps(apps: ScanApp[], query: string): ScanApp[] {
  const q = query.trim().toLowerCase();
  if (!q) return apps;
  const words = q.split(/\s+/);
  return apps.filter((a) => {
    const hay = `${a.name} ${a.target} ${a.source} ${a.folder || ''} ${a.publisher || ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
