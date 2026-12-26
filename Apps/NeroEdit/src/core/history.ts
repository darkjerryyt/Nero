export interface HistoryState<T> {
  undoStack: T[];
  redoStack: T[];
  limit: number;
}

export function createHistory<T>(limit = 30): HistoryState<T> {
  return { undoStack: [], redoStack: [], limit: Math.max(1, limit) };
}

/** Legt einen Zustand auf den Undo-Stapel und leert den Redo-Stapel. */
export function pushHistory<T>(h: HistoryState<T>, snapshot: T): void {
  h.undoStack.push(snapshot);
  if (h.undoStack.length > h.limit) h.undoStack.splice(0, h.undoStack.length - h.limit);
  h.redoStack = [];
}

/** Holt den letzten Undo-Zustand; current wird auf den Redo-Stapel gelegt. */
export function popUndo<T>(h: HistoryState<T>, current: T): T | null {
  const prev = h.undoStack.pop();
  if (prev === undefined) return null;
  h.redoStack.push(current);
  return prev;
}

export function popRedo<T>(h: HistoryState<T>, current: T): T | null {
  const next = h.redoStack.pop();
  if (next === undefined) return null;
  h.undoStack.push(current);
  return next;
}

export function canUndo<T>(h: HistoryState<T>): boolean {
  return h.undoStack.length > 0;
}

export function canRedo<T>(h: HistoryState<T>): boolean {
  return h.redoStack.length > 0;
}
