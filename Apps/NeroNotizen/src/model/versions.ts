import { uid } from '@nero/platform';
import type { Page, PageVersion } from './types';

/* ------------------------------------------------------------------ */
/* Seiten-Versionsverlauf (lokal, begrenzt)                            */
/* ------------------------------------------------------------------ */

export const MAX_PAGE_VERSIONS = 10;

/** Erstellt einen unveränderlichen Schnappschuss des aktuellen Seiteninhalts. */
export function snapshotPage(page: Page, label?: string, now = Date.now()): PageVersion {
  const clone = JSON.parse(JSON.stringify({ blocks: page.blocks, strokes: page.strokes })) as Pick<Page, 'blocks' | 'strokes'>;
  return {
    id: uid('ver'),
    savedAt: now,
    label: label?.trim() || undefined,
    title: page.title,
    background: page.background,
    blocks: clone.blocks,
    strokes: clone.strokes,
  };
}

/** Legt einen Schnappschuss vorne in den Verlauf der Seite (maximal MAX_PAGE_VERSIONS). */
export function pushPageVersion(page: Page, label?: string, max = MAX_PAGE_VERSIONS, now = Date.now()): PageVersion {
  const snap = snapshotPage(page, label, now);
  page.versions = [snap, ...(page.versions ?? [])].slice(0, Math.max(1, max));
  return snap;
}

/** Wendet einen Verlaufseintrag auf die Seite an; der Verlauf selbst bleibt erhalten. */
export function applyPageVersion(page: Page, versionId: string, now = Date.now()): Page | null {
  const version = (page.versions ?? []).find((v) => v.id === versionId);
  if (!version) return null;
  const clone = JSON.parse(JSON.stringify({ blocks: version.blocks, strokes: version.strokes })) as Pick<Page, 'blocks' | 'strokes'>;
  const updated: Page = {
    ...page,
    title: version.title,
    background: version.background,
    blocks: clone.blocks,
    strokes: clone.strokes,
    updatedAt: now,
  };
  return updated;
}

export function deletePageVersion(page: Page, versionId: string): boolean {
  const before = page.versions ?? [];
  const after = before.filter((v) => v.id !== versionId);
  page.versions = after;
  return after.length !== before.length;
}

export function normalizePageVersion(raw: any): PageVersion | null {
  if (!raw || typeof raw !== 'object') return null;
  const blocks = Array.isArray(raw.blocks) ? (raw.blocks as PageVersion['blocks']) : [];
  const strokes = Array.isArray(raw.strokes) ? (raw.strokes as PageVersion['strokes']) : [];
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : uid('ver'),
    savedAt: typeof raw.savedAt === 'number' && Number.isFinite(raw.savedAt) ? raw.savedAt : Date.now(),
    label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim().slice(0, 80) : undefined,
    title: typeof raw.title === 'string' ? raw.title : 'Seite',
    background: raw.background === 'lined' || raw.background === 'grid' || raw.background === 'dots' ? raw.background : 'blank',
    blocks: JSON.parse(JSON.stringify(blocks)),
    strokes: JSON.parse(JSON.stringify(strokes)),
  };
}
