import { colorDistance } from './color';

/** Merkt sich pro Gerät die zuletzt erfolgreich gesendete Bildschirmfarbe. */
export interface ScreenSyncMemory {
  sent: Record<string, string>;
}

export const SCREEN_SYNC_MIN_DISTANCE = 3;

/**
 * Bestimmt die Ziele, die die aktuelle Farbe noch nicht (bzw. nicht ähnlich genug) erhalten haben.
 * Neue Geräte und Geräte mit fehlgeschlagenem Versand sind automatisch dabei.
 */
export function screenSyncTargets(
  memory: ScreenSyncMemory,
  targetIds: string[],
  hex: string,
  minDistance = SCREEN_SYNC_MIN_DISTANCE,
): string[] {
  const seen = new Set<string>();
  const due: string[] = [];
  for (const id of targetIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const last = memory.sent[id];
    if (!last || colorDistance(hex, last) >= minDistance) due.push(id);
  }
  return due;
}

export function recordScreenSync(memory: ScreenSyncMemory, deviceIds: string[], hex: string): void {
  for (const id of deviceIds) memory.sent[id] = hex;
}

/** Entfernt Geräte aus dem Gedächtnis, die nicht mehr ausgewählt sind (bei erneuter Auswahl wird neu gesendet). */
export function pruneScreenSyncMemory(memory: ScreenSyncMemory, targetIds: string[]): void {
  const keep = new Set(targetIds);
  for (const id of Object.keys(memory.sent)) {
    if (!keep.has(id)) delete memory.sent[id];
  }
}
