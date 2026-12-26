import type { ChartSpec } from '@nero/platform';

export type NumFmt = 'general' | 'number' | 'thousands' | 'currency' | 'percent' | 'date';

export interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  bg?: string;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  border?: 'none' | 'all' | 'outer' | 'bottom' | 'top' | 'left' | 'right';
  numFmt?: NumFmt;
  wrap?: boolean;
}

export interface Cell {
  /** Literaler Eingabewert (bei Formelzellen optional der letzte zwischengespeicherte Wert). */
  v?: string;
  /** Formeltext ohne führendes "=". */
  f?: string;
  style?: CellStyle;
}

export interface MergeRange {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export interface ValidationRule {
  id: string;
  range: string;
  kind: 'list' | 'whole' | 'decimal' | 'textLength';
  /** Liste: kommagetrennte Werte. */
  options?: string;
  min?: number;
  max?: number;
  allowBlank?: boolean;
  message?: string;
}

export interface ConditionalRule {
  id: string;
  range: string;
  kind: 'gt' | 'lt' | 'eq' | 'between' | 'contains' | 'duplicate';
  value?: string;
  value2?: string;
  bg?: string;
  color?: string;
}

export interface FilterState {
  /** Bereich inkl. Kopfzeile, z. B. A1:D20. */
  range: string;
  headerRow: boolean;
  column: number;
  op: 'eq' | 'neq' | 'contains' | 'gt' | 'lt' | 'gte' | 'lte' | 'empty' | 'notEmpty';
  value: string;
}

export interface SheetChart {
  id: string;
  spec: ChartSpec;
  /** Quellbereich (z. B. A1:C6), damit das Diagramm bearbeitet werden kann. */
  range?: string;
  options?: { firstRowHeader: boolean; firstColLabels: boolean };
  /** Position/Größe in Pixeln relativ zum Blattinhalt. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SheetData {
  id: string;
  name: string;
  cells: Record<string, Cell>;
  colWidths: Record<string, number>;
  rowHeights: Record<string, number>;
  merges: MergeRange[];
  validations: ValidationRule[];
  conditionals: ConditionalRule[];
  hiddenRows: number[];
  charts: SheetChart[];
  filter?: FilterState | null;
}

export interface Workbook {
  title: string;
  activeSheet: number;
  sheets: SheetData[];
}

export interface Selection {
  anchor: { col: number; row: number };
  focus: { col: number; row: number };
}
