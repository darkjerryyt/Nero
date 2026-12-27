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
  /** Benutzerdefiniertes Formatmuster, z. B. `#.##0,00 "€"`, `0.0%` oder `TT.MM.JJJJ`. */
  customNumFmt?: string;
  wrap?: boolean;
  /** Zellschutz: false = Zelle bleibt bei geschütztem Blatt bearbeitbar. Standard: geschützt. */
  locked?: boolean;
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

export interface SheetSparkline {
  id: string;
  /** Zielzelle, in der die Sparkline gezeichnet wird (z. B. D2). */
  cell: string;
  /** Quellbereich der Werte (z. B. B2:C2). */
  range: string;
  kind: 'line' | 'bar';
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
  /** Fixierte Zeilen am oberen Rand (Anzahl). */
  freezeRows?: number;
  /** Fixierte Spalten am linken Rand (Anzahl). */
  freezeCols?: number;
  /** Blattschutz aktiv: gesperrte Zellen können nicht geändert werden. */
  protected?: boolean;
  /** Farbe des Blattregisters (z. B. #00FF00) – dient auch zur Gruppenmarkierung. */
  tabColor?: string;
  /** Optionale Blattgruppe (freier Name, z. B. „Planung“). */
  group?: string;
  sparklines?: SheetSparkline[];
}

export interface NamedRange {
  id: string;
  name: string;
  /** Zell- oder Bereichsbezug, z. B. `A1:A10` oder `Blatt2!B2:B20`. */
  ref: string;
  note?: string;
}

export interface Scenario {
  id: string;
  name: string;
  note?: string;
  /** Eingabezellen mit Werten (Eingaben wie in der Zelle, z. B. "42" oder "Text"). */
  cells: { ref: string; value: string }[];
  createdAt: number;
}

export interface Workbook {
  title: string;
  activeSheet: number;
  sheets: SheetData[];
  /** Benannte Bereiche/Zellen (Namensmanager). */
  names?: NamedRange[];
  /** Gespeicherte Szenarien (Szenariomanager). */
  scenarios?: Scenario[];
}

export interface Selection {
  anchor: { col: number; row: number };
  focus: { col: number; row: number };
}
