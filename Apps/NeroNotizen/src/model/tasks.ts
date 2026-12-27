import { orderedSections } from './notebook';
import type { ChecklistItem, Notebook, TaskPriority } from './types';

/* ------------------------------------------------------------------ */
/* Aufgabenlogik (Checklisten über alle Notizbücher)                   */
/* ------------------------------------------------------------------ */

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Niedrig',
  medium: 'Mittel',
  high: 'Hoch',
};

export const PRIORITY_ORDER: Record<TaskPriority, number> = { high: 0, medium: 1, low: 2 };

export interface TaskEntry {
  notebookId: string;
  notebookTitle: string;
  sectionId: string;
  sectionName: string;
  pageId: string;
  pageTitle: string;
  blockId: string;
  blockTitle: string;
  item: ChecklistItem;
}

export type TaskStatusFilter = 'open' | 'done' | 'all';
export type TaskDueFilter = 'all' | 'overdue' | 'today' | 'week' | 'none';

export interface TaskFilter {
  status?: TaskStatusFilter;
  priority?: TaskPriority | 'all';
  due?: TaskDueFilter;
  query?: string;
}

export function priorityOf(item: ChecklistItem): TaskPriority {
  return item.priority === 'low' || item.priority === 'high' ? item.priority : 'medium';
}

export function startOfDay(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function endOfDay(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
}

/** Fälligkeit ist überschritten, wenn der Fälligkeitstag vor dem heutigen Tag liegt. */
export function isOverdue(item: ChecklistItem, now = Date.now()): boolean {
  if (item.done || item.dueAt == null || !Number.isFinite(item.dueAt)) return false;
  return item.dueAt < startOfDay(now);
}

export function isDueToday(item: ChecklistItem, now = Date.now()): boolean {
  if (item.done || item.dueAt == null || !Number.isFinite(item.dueAt)) return false;
  const a = startOfDay(item.dueAt);
  const b = startOfDay(now);
  return a === b;
}

export function isDueWithinDays(item: ChecklistItem, days: number, now = Date.now()): boolean {
  if (item.done || item.dueAt == null || !Number.isFinite(item.dueAt)) return false;
  const limit = startOfDay(now) + days * 86_400_000;
  return item.dueAt >= startOfDay(now) && item.dueAt <= endOfDay(limit);
}

/** Sammelt alle Aufgaben (nicht-leere Checklistenpunkte) aus lebenden Notizbüchern. */
export function collectTasks(notebooks: Notebook[]): TaskEntry[] {
  const out: TaskEntry[] = [];
  for (const nb of notebooks) {
    if (nb.deletedAt) continue;
    for (const { section } of orderedSections(nb.sections)) {
      for (const page of section.pages) {
        if (page.deletedAt) continue;
        for (const block of page.blocks) {
          if (block.type !== 'checklist') continue;
          for (const item of block.items) {
            if (!item.text.trim()) continue;
            out.push({
              notebookId: nb.id,
              notebookTitle: nb.title,
              sectionId: section.id,
              sectionName: section.name,
              pageId: page.id,
              pageTitle: page.title,
              blockId: block.id,
              blockTitle: block.title ?? '',
              item,
            });
          }
        }
      }
    }
  }
  return out;
}

export function taskCounts(notebooks: Notebook[], now = Date.now()): { open: number; done: number; overdue: number; today: number } {
  let open = 0;
  let done = 0;
  let overdue = 0;
  let today = 0;
  for (const t of collectTasks(notebooks)) {
    if (t.item.done) {
      done++;
      continue;
    }
    open++;
    if (isOverdue(t.item, now)) overdue++;
    else if (isDueToday(t.item, now)) today++;
  }
  return { open, done, overdue, today };
}

export function filterTasks(entries: TaskEntry[], filter: TaskFilter, now = Date.now()): TaskEntry[] {
  const status = filter.status ?? 'all';
  const priority = filter.priority ?? 'all';
  const due = filter.due ?? 'all';
  const q = (filter.query ?? '').trim().toLowerCase();
  return entries.filter((e) => {
    if (status === 'open' && e.item.done) return false;
    if (status === 'done' && !e.item.done) return false;
    if (priority !== 'all' && priorityOf(e.item) !== priority) return false;
    if (due === 'overdue' && !isOverdue(e.item, now)) return false;
    if (due === 'today' && !isDueToday(e.item, now)) return false;
    if (due === 'week' && !isDueWithinDays(e.item, 7, now)) return false;
    if (due === 'none' && e.item.dueAt != null) return false;
    if (q) {
      const hay = `${e.item.text} ${e.pageTitle} ${e.sectionName} ${e.blockTitle} ${e.notebookTitle}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** Sortiert: offene zuerst, überfällige zuerst, hohe Priorität zuerst, dann Fälligkeit. */
export function sortTasks(entries: TaskEntry[], now = Date.now()): TaskEntry[] {
  return entries.slice().sort((a, b) => {
    const ad = a.item.done ? 1 : 0;
    const bd = b.item.done ? 1 : 0;
    if (ad !== bd) return ad - bd;
    const ao = isOverdue(a.item, now) ? 0 : 1;
    const bo = isOverdue(b.item, now) ? 0 : 1;
    if (ao !== bo) return ao - bo;
    const ap = PRIORITY_ORDER[priorityOf(a.item)];
    const bp = PRIORITY_ORDER[priorityOf(b.item)];
    if (ap !== bp) return ap - bp;
    const adue = a.item.dueAt ?? Number.POSITIVE_INFINITY;
    const bdue = b.item.dueAt ?? Number.POSITIVE_INFINITY;
    if (adue !== bdue) return adue - bdue;
    return a.pageTitle.localeCompare(b.pageTitle, 'de');
  });
}

/** Liefert alle fälligen, noch nicht gemeldeten Erinnerungen. */
export function dueReminders(notebooks: Notebook[], now = Date.now()): TaskEntry[] {
  return collectTasks(notebooks).filter(
    (e) =>
      !e.item.done &&
      e.item.reminderAt != null &&
      Number.isFinite(e.item.reminderAt) &&
      e.item.reminderAt <= now &&
      e.item.reminderNotifiedAt !== e.item.reminderAt,
  );
}

/* ------------------------------------------------------------------ */
/* Datums-Hilfen für Eingabefelder und Anzeige                         */
/* ------------------------------------------------------------------ */

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** `YYYY-MM-DD` aus einem Zeitstempel (lokale Zeit). */
export function toDateInputValue(ts: number | null | undefined): string {
  if (ts == null || !Number.isFinite(ts)) return '';
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** `YYYY-MM-DD` → lokaler Tagesbeginn? Nein: Tagesende, damit „heute fällig“ nicht sofort überfällig ist. */
export function fromDateInputValue(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999);
  const ts = d.getTime();
  return Number.isFinite(ts) ? ts : null;
}

/** `YYYY-MM-DDTHH:MM` (datetime-local) aus einem Zeitstempel. */
export function toDateTimeLocalValue(ts: number | null | undefined): string {
  if (ts == null || !Number.isFinite(ts)) return '';
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromDateTimeLocalValue(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0, 0);
  const ts = d.getTime();
  return Number.isFinite(ts) ? ts : null;
}

export function formatDueLabel(ts: number | null | undefined): string {
  if (ts == null || !Number.isFinite(ts)) return '';
  try {
    return new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return new Date(ts).toISOString().slice(0, 10);
  }
}

export function formatReminderLabel(ts: number | null | undefined): string {
  if (ts == null || !Number.isFinite(ts)) return '';
  try {
    return new Date(ts).toLocaleString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ts).toISOString().slice(0, 16).replace('T', ' ');
  }
}

/* ------------------------------------------------------------------ */
/* Aufgabe in einem Notizbuch-Entwurf aktualisieren                    */
/* ------------------------------------------------------------------ */

export interface TaskRef {
  notebookId: string;
  pageId: string;
  blockId: string;
  itemId: string;
}

export function updateChecklistItemInDraft(draft: Notebook[], ref: TaskRef, patch: Partial<ChecklistItem>): boolean {
  const nb = draft.find((n) => n.id === ref.notebookId);
  if (!nb) return false;
  for (const sec of nb.sections) {
    const page = sec.pages.find((p) => p.id === ref.pageId);
    if (!page) continue;
    const block = page.blocks.find((b) => b.id === ref.blockId);
    if (!block || block.type !== 'checklist') continue;
    const item = block.items.find((it) => it.id === ref.itemId);
    if (!item) continue;
    const reminderChanged = 'reminderAt' in patch && patch.reminderAt !== item.reminderAt;
    Object.assign(item, patch);
    if (reminderChanged) item.reminderNotifiedAt = null;
    if (item.done && 'done' in patch) {
      // Erledigte Aufgaben erinnern nicht mehr.
      item.reminderNotifiedAt = item.reminderAt ?? null;
    }
    page.updatedAt = Date.now();
    nb.updatedAt = Date.now();
    return true;
  }
  return false;
}
