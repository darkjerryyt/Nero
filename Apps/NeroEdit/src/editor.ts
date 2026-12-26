import { compositeLayers, getPixel, putPixel } from './core/blend';
import { hexToRgba, rgbaToHex } from './core/color';
import {
  applyCoverage,
  drawEllipseShape,
  drawLineShape,
  drawRectShape,
  floodFill,
  linearGradient,
  stampCoverage,
  strokeLineCoverage,
} from './core/draw';
import { applyFilter, type FilterId, type FilterParams } from './core/filters';
import { canRedo, canUndo, createHistory, popRedo, popUndo, pushHistory, type HistoryState } from './core/history';
import { parseProject, serializeProject } from './core/project';
import {
  invertMask,
  isMaskEmpty,
  makeEllipseMask,
  makeMagicWandMask,
  makePolygonMask,
  makeRectMask,
  maskBounds,
  shiftMask,
} from './core/selection';
import {
  clearMasked,
  cropData,
  extractMasked,
  flipHorizontal,
  flipVertical,
  resizeBilinear,
  rotate180,
  rotate90,
  translateData,
} from './core/transform';
import { MAX_DIMENSION, MAX_PIXELS, type ClipboardData, type Layer, type RGBA } from './core/types';

export type ToolId =
  | 'move'
  | 'marquee'
  | 'ellipse-select'
  | 'lasso'
  | 'wand'
  | 'brush'
  | 'pencil'
  | 'eraser'
  | 'bucket'
  | 'gradient'
  | 'eyedropper'
  | 'text'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'crop'
  | 'hand';

export interface ToolOptions {
  tool: ToolId;
  fg: string;
  bg: string;
  size: number;
  hardness: number;
  opacity: number;
  tolerance: number;
  gradientMode: 'fg-bg' | 'fg-transparent';
  shapeMode: 'fill' | 'outline';
  shapeStroke: number;
  text: string;
  fontSize: number;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
  contiguous: boolean;
}

export interface ShapePreview {
  kind: 'marquee' | 'ellipse-select' | 'crop' | 'lasso' | 'gradient' | 'shape';
  tool?: ToolId;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  points?: Array<[number, number]>;
}

export interface PendingOp {
  tool: ToolId;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  base: Uint8ClampedArray | null;
  /** Deckungspuffer eines Pinselstrichs (0–255 je Pixel); wird einmalig auf die Ebene übertragen. */
  coverage: Uint8Array | null;
  baseSnapshot: Snapshot | null;
  points: Array<[number, number]>;
  moved: boolean;
}

interface Snapshot {
  width: number;
  height: number;
  layers: Layer[];
  activeLayerId: string;
  selection: Uint8Array | null;
}

let idSeq = 0;
function newId(prefix: string): string {
  idSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSeq.toString(36)}`;
}

export const DEFAULT_TOOL_OPTIONS: ToolOptions = {
  tool: 'brush',
  fg: '#00FF00',
  bg: '#FFFFFF',
  size: 24,
  hardness: 0.8,
  opacity: 1,
  tolerance: 32,
  gradientMode: 'fg-bg',
  shapeMode: 'fill',
  shapeStroke: 3,
  text: 'NeroEdit',
  fontSize: 48,
  fontFamily: 'Segoe UI, Arial, sans-serif',
  bold: false,
  italic: false,
  contiguous: true,
};

function fillRect(data: Uint8ClampedArray, color: RGBA): void {
  for (let i = 0; i < data.length; i += 4) {
    data[i] = color[0];
    data[i + 1] = color[1];
    data[i + 2] = color[2];
    data[i + 3] = color[3];
  }
}

function validateSize(w: number, h: number): string | null {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) return 'Ungültige Bildgröße.';
  if (w > MAX_DIMENSION || h > MAX_DIMENSION || w * h > MAX_PIXELS) {
    return `Das Bild ist zu groß (maximal ${MAX_DIMENSION} × ${MAX_DIMENSION} Pixel).`;
  }
  return null;
}

/** Framework-unabhängiger Bildeditor-Zustand (Ebenen, Auswahl, Verlauf, Werkzeuge). */
export class Editor {
  width = 0;
  height = 0;
  layers: Layer[] = [];
  activeLayerId = '';
  selection: Uint8Array | null = null;
  history: HistoryState<Snapshot> = createHistory<Snapshot>(20);
  tool: ToolOptions = { ...DEFAULT_TOOL_OPTIONS };
  docName = 'Unbenannt.neroedit';
  filePath: string | null = null;
  dirty = false;
  clipboard: ClipboardData | null = null;
  preview: ShapePreview | null = null;
  textRasterizer:
    | ((
        text: string,
        opts: { fontSize: number; fontFamily: string; bold: boolean; italic: boolean; color: string },
      ) => { width: number; height: number; data: Uint8ClampedArray } | null)
    | null = null;
  pending: PendingOp | null = null;
  private version = 0;
  private listeners = new Set<() => void>();
  private compositeCache: { version: number; data: Uint8ClampedArray } | null = null;

  constructor(docWidth = 800, docHeight = 600) {
    this.newDocument(docWidth, docHeight, { background: 'white' });
  }

  /* ---------------- Abonnements ---------------- */

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getVersion = (): number => this.version;

  private changed(markDirty = true): void {
    if (markDirty) this.dirty = true;
    this.version += 1;
    this.compositeCache = null;
    for (const l of Array.from(this.listeners)) l();
  }

  /* ---------------- Dokument ---------------- */

  newDocument(
    width: number,
    height: number,
    opts: { background?: 'white' | 'transparent' | 'bg' | 'fg'; name?: string } = {},
  ): string | null {
    const w = Math.round(width);
    const h = Math.round(height);
    const err = validateSize(w, h);
    if (err) return err;
    const data = new Uint8ClampedArray(w * h * 4);
    const mode = opts.background ?? 'white';
    if (mode !== 'transparent') {
      const hex = mode === 'fg' ? this.tool.fg : mode === 'bg' ? this.tool.bg : '#FFFFFF';
      fillRect(data, hexToRgba(hex, 255));
    }
    this.width = w;
    this.height = h;
    this.layers = [
      { id: newId('layer'), name: opts.name || 'Hintergrund', visible: true, opacity: 1, blend: 'normal', data },
    ];
    this.activeLayerId = this.layers[0].id;
    this.selection = null;
    this.preview = null;
    this.pending = null;
    this.history = createHistory<Snapshot>(20);
    this.docName = 'Unbenannt.neroedit';
    this.filePath = null;
    this.dirty = false;
    this.changed(false);
    return null;
  }

  loadProjectBytes(bytes: Uint8Array, name: string, path: string | null = null): string | null {
    try {
      const p = parseProject(bytes);
      this.width = p.width;
      this.height = p.height;
      this.layers = p.layers;
      this.activeLayerId = p.activeLayerId;
      this.selection = null;
      this.preview = null;
      this.pending = null;
      this.history = createHistory<Snapshot>(20);
      this.docName = name || 'Projekt.neroedit';
      this.filePath = path;
      this.dirty = false;
      this.changed(false);
      return null;
    } catch (e) {
      return String((e && (e as Error).message) || e);
    }
  }

  /** Importiert ein bereits dekodiertes Bild (RGBA) als neues Dokument mit einer Hintergrundebene. */
  loadImageAsDocument(
    width: number,
    height: number,
    rgba: Uint8ClampedArray,
    name: string,
    path: string | null = null,
  ): string | null {
    const w = Math.round(width);
    const h = Math.round(height);
    const err = validateSize(w, h);
    if (err) return err;
    if (!rgba || rgba.length !== w * h * 4) return 'Bilddaten sind unvollständig.';
    this.width = w;
    this.height = h;
    this.layers = [
      {
        id: newId('layer'),
        name: 'Hintergrund',
        visible: true,
        opacity: 1,
        blend: 'normal',
        data: new Uint8ClampedArray(rgba),
      },
    ];
    this.activeLayerId = this.layers[0].id;
    this.selection = null;
    this.preview = null;
    this.pending = null;
    this.history = createHistory<Snapshot>(20);
    this.docName = name.replace(/\.[a-z0-9]+$/i, '') + '.neroedit';
    this.filePath = path;
    this.dirty = true;
    this.changed(false);
    return null;
  }

  toProjectBytes(): Uint8Array {
    return serializeProject({
      width: this.width,
      height: this.height,
      activeLayerId: this.activeLayerId,
      layers: this.layers,
    });
  }

  markSaved(name: string, path: string | null): void {
    this.docName = name;
    this.filePath = path;
    this.dirty = false;
    this.changed(false);
  }

  markDirty(): void {
    this.dirty = true;
    this.changed(false);
  }

  /* ---------------- Verlauf ---------------- */

  private snapshot(): Snapshot {
    return {
      width: this.width,
      height: this.height,
      layers: this.layers.map((l) => ({ ...l, data: new Uint8ClampedArray(l.data) })),
      activeLayerId: this.activeLayerId,
      selection: this.selection ? new Uint8Array(this.selection) : null,
    };
  }

  private restore(s: Snapshot): void {
    this.width = s.width;
    this.height = s.height;
    this.layers = s.layers.map((l) => ({ ...l, data: new Uint8ClampedArray(l.data) }));
    this.activeLayerId = s.activeLayerId;
    this.selection = s.selection ? new Uint8Array(s.selection) : null;
  }

  private pushUndo(): void {
    pushHistory(this.history, this.snapshot());
  }

  get canUndo(): boolean {
    return canUndo(this.history);
  }

  get canRedo(): boolean {
    return canRedo(this.history);
  }

  undo(): boolean {
    const prev = popUndo(this.history, this.snapshot());
    if (!prev) return false;
    this.restore(prev);
    this.preview = null;
    this.pending = null;
    this.changed();
    return true;
  }

  redo(): boolean {
    const next = popRedo(this.history, this.snapshot());
    if (!next) return false;
    this.restore(next);
    this.preview = null;
    this.pending = null;
    this.changed();
    return true;
  }

  /* ---------------- Ebenen ---------------- */

  get activeLayer(): Layer {
    return this.layers.find((l) => l.id === this.activeLayerId) || this.layers[this.layers.length - 1];
  }

  layerIndex(id: string): number {
    return this.layers.findIndex((l) => l.id === id);
  }

  setActiveLayer(id: string): void {
    if (!this.layers.some((l) => l.id === id) || this.activeLayerId === id) return;
    this.activeLayerId = id;
    this.changed(false);
  }

  addLayer(name?: string): void {
    this.pushUndo();
    const layer: Layer = {
      id: newId('layer'),
      name: name || `Ebene ${this.layers.length + 1}`,
      visible: true,
      opacity: 1,
      blend: 'normal',
      data: new Uint8ClampedArray(this.width * this.height * 4),
    };
    this.layers.push(layer);
    this.activeLayerId = layer.id;
    this.changed();
  }

  duplicateLayer(id?: string): void {
    const src = id ? this.layers.find((l) => l.id === id) : this.activeLayer;
    if (!src) return;
    this.pushUndo();
    const copy: Layer = {
      ...src,
      id: newId('layer'),
      name: `${src.name} Kopie`.slice(0, 60),
      data: new Uint8ClampedArray(src.data),
    };
    const idx = this.layerIndex(src.id);
    this.layers.splice(idx + 1, 0, copy);
    this.activeLayerId = copy.id;
    this.changed();
  }

  removeLayer(id?: string): string | null {
    const target = id || this.activeLayerId;
    if (this.layers.length <= 1) return 'Die letzte Ebene kann nicht gelöscht werden.';
    const idx = this.layerIndex(target);
    if (idx < 0) return 'Ebene nicht gefunden.';
    this.pushUndo();
    this.layers.splice(idx, 1);
    if (this.activeLayerId === target) {
      this.activeLayerId = this.layers[Math.min(idx, this.layers.length - 1)].id;
    }
    this.changed();
    return null;
  }

  moveLayer(id: string, dir: -1 | 1): void {
    const idx = this.layerIndex(id);
    if (idx < 0) return;
    const target = idx + dir;
    if (target < 0 || target >= this.layers.length) return;
    this.pushUndo();
    const tmp = this.layers[idx];
    this.layers[idx] = this.layers[target];
    this.layers[target] = tmp;
    this.changed();
  }

  updateLayer(
    id: string,
    patch: Partial<Pick<Layer, 'name' | 'visible' | 'opacity' | 'blend'>>,
    record = true,
  ): void {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    if (record) this.pushUndo();
    if (typeof patch.name === 'string' && patch.name.trim()) layer.name = patch.name.trim().slice(0, 60);
    if (typeof patch.visible === 'boolean') layer.visible = patch.visible;
    if (typeof patch.opacity === 'number' && Number.isFinite(patch.opacity)) {
      layer.opacity = Math.max(0, Math.min(1, patch.opacity));
    }
    if (patch.blend) layer.blend = patch.blend;
    this.changed();
  }

  mergeDown(): string | null {
    const idx = this.layerIndex(this.activeLayerId);
    if (idx <= 0) return 'Keine Ebene darunter zum Zusammenführen.';
    const top = this.layers[idx];
    const bottom = this.layers[idx - 1];
    this.pushUndo();
    const merged = compositeLayers(
      [
        { data: bottom.data, visible: true, opacity: bottom.opacity, blend: bottom.blend },
        { data: top.data, visible: true, opacity: top.opacity, blend: top.blend },
      ],
      this.width,
      this.height,
    );
    bottom.data = merged;
    bottom.opacity = 1;
    bottom.blend = 'normal';
    bottom.visible = true;
    this.layers.splice(idx, 1);
    this.activeLayerId = bottom.id;
    this.changed();
    return null;
  }

  flatten(): void {
    this.pushUndo();
    const data = compositeLayers(
      this.layers.map((l) => ({ data: l.data, visible: l.visible, opacity: l.opacity, blend: l.blend })),
      this.width,
      this.height,
    );
    const layer: Layer = {
      id: newId('layer'),
      name: 'Zusammengeführt',
      visible: true,
      opacity: 1,
      blend: 'normal',
      data,
    };
    this.layers = [layer];
    this.activeLayerId = layer.id;
    this.changed();
  }

  /* ---------------- Auswahl ---------------- */

  setSelection(mask: Uint8Array | null): void {
    if (mask && mask.length !== this.width * this.height) return;
    this.selection = mask && !isMaskEmpty(mask) ? mask : null;
    this.changed(false);
  }

  selectAll(): void {
    this.selection = new Uint8Array(this.width * this.height).fill(255);
    this.changed(false);
  }

  deselect(): void {
    this.selection = null;
    this.changed(false);
  }

  invertSelection(): void {
    if (!this.selection) {
      this.selectAll();
      return;
    }
    const inv = invertMask(this.selection);
    // Eine komplett ausgewählte Fläche wird nach dem Umkehren leer → Auswahl aufheben.
    this.selection = isMaskEmpty(inv) ? null : inv;
    this.changed(false);
  }

  deleteSelection(): string | null {
    if (!this.selection) return 'Keine Auswahl vorhanden.';
    this.pushUndo();
    clearMasked(this.activeLayer.data, this.selection);
    this.changed();
    return null;
  }

  copySelection(wholeLayerIfEmpty = true): string | null {
    const layer = this.activeLayer;
    if (!layer) return 'Keine Ebene vorhanden.';
    if (this.selection) {
      const b = maskBounds(this.width, this.height, this.selection);
      if (!b) return 'Die Auswahl ist leer.';
      const part = extractMasked(layer.data, this.width, this.height, this.selection, b);
      this.clipboard = part;
      return null;
    }
    if (!wholeLayerIfEmpty) return 'Keine Auswahl vorhanden.';
    this.clipboard = {
      width: this.width,
      height: this.height,
      data: new Uint8ClampedArray(layer.data),
    };
    return null;
  }

  cutSelection(): string | null {
    if (!this.selection) return 'Keine Auswahl vorhanden.';
    const err = this.copySelection(false);
    if (err) return err;
    this.pushUndo();
    clearMasked(this.activeLayer.data, this.selection);
    this.changed();
    return null;
  }

  pasteClipboard(): string | null {
    if (!this.clipboard) return 'Die Zwischenablage ist leer.';
    const cb = this.clipboard;
    this.pushUndo();
    const data = new Uint8ClampedArray(this.width * this.height * 4);
    const ox = Math.floor((this.width - cb.width) / 2);
    const oy = Math.floor((this.height - cb.height) / 2);
    for (let y = 0; y < cb.height; y++) {
      const dy = oy + y;
      if (dy < 0 || dy >= this.height) continue;
      for (let x = 0; x < cb.width; x++) {
        const dx = ox + x;
        if (dx < 0 || dx >= this.width) continue;
        const s = (y * cb.width + x) * 4;
        const d = (dy * this.width + dx) * 4;
        data[d] = cb.data[s];
        data[d + 1] = cb.data[s + 1];
        data[d + 2] = cb.data[s + 2];
        data[d + 3] = cb.data[s + 3];
      }
    }
    const layer: Layer = { id: newId('layer'), name: 'Eingefügt', visible: true, opacity: 1, blend: 'normal', data };
    this.layers.push(layer);
    this.activeLayerId = layer.id;
    this.changed();
    return null;
  }

  /* ---------------- Bildoperationen ---------------- */

  flipImage(horizontal: boolean): void {
    this.pushUndo();
    for (const l of this.layers) {
      l.data = horizontal ? flipHorizontal(l.data, this.width, this.height) : flipVertical(l.data, this.width, this.height);
    }
    this.selection = null;
    this.changed();
  }

  rotateImage(dir: 'cw' | 'ccw' | '180'): void {
    this.pushUndo();
    if (dir === '180') {
      for (const l of this.layers) l.data = rotate180(l.data, this.width, this.height);
    } else {
      let nw = 0;
      let nh = 0;
      for (const l of this.layers) {
        const r = rotate90(l.data, this.width, this.height, dir);
        l.data = r.data;
        nw = r.width;
        nh = r.height;
      }
      this.width = nw;
      this.height = nh;
    }
    this.selection = null;
    this.changed();
  }

  resizeImage(nw: number, nh: number): string | null {
    const w = Math.round(nw);
    const h = Math.round(nh);
    const err = validateSize(w, h);
    if (err) return err;
    if (w === this.width && h === this.height) return null;
    this.pushUndo();
    for (const l of this.layers) l.data = resizeBilinear(l.data, this.width, this.height, w, h);
    this.width = w;
    this.height = h;
    this.selection = null;
    this.changed();
    return null;
  }

  cropToRect(x0: number, y0: number, x1: number, y1: number): string | null {
    const l = Math.max(0, Math.min(this.width, Math.round(Math.min(x0, x1))));
    const t = Math.max(0, Math.min(this.height, Math.round(Math.min(y0, y1))));
    const r = Math.max(0, Math.min(this.width, Math.round(Math.max(x0, x1))));
    const b = Math.max(0, Math.min(this.height, Math.round(Math.max(y0, y1))));
    const cw = r - l;
    const ch = b - t;
    if (cw < 1 || ch < 1) return 'Der Zuschneidebereich ist zu klein.';
    if (cw === this.width && ch === this.height && l === 0 && t === 0) return null;
    this.pushUndo();
    for (const layer of this.layers) layer.data = cropData(layer.data, this.width, this.height, l, t, cw, ch);
    this.width = cw;
    this.height = ch;
    this.selection = null;
    this.changed();
    return null;
  }

  cropToSelection(): string | null {
    if (!this.selection) return 'Keine Auswahl vorhanden.';
    const b = maskBounds(this.width, this.height, this.selection);
    if (!b) return 'Die Auswahl ist leer.';
    return this.cropToRect(b.x0, b.y0, b.x1, b.y1);
  }

  applyFilterToActive(id: FilterId, params: FilterParams = {}): void {
    this.pushUndo();
    applyFilter(id, this.activeLayer.data, this.width, this.height, params, this.selection);
    this.changed();
  }

  /* ---------------- Werkzeuge & Zeiger ---------------- */

  setTool(patch: Partial<ToolOptions>): void {
    Object.assign(this.tool, patch);
    this.changed(false);
  }

  composite(): Uint8ClampedArray {
    if (this.compositeCache && this.compositeCache.version === this.version) return this.compositeCache.data;
    const data = compositeLayers(
      this.layers.map((l) => ({ data: l.data, visible: l.visible, opacity: l.opacity, blend: l.blend })),
      this.width,
      this.height,
    );
    this.compositeCache = { version: this.version, data };
    return data;
  }

  getCompositePixel(x: number, y: number): RGBA {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return [0, 0, 0, 0];
    return getPixel(this.composite(), this.width, x, y);
  }

  private strokeParams(tool: ToolId): { size: number; hardness: number; opacity: number; color: RGBA; erase: boolean } {
    const t = this.tool;
    const pencil = tool === 'pencil';
    return {
      size: pencil ? Math.max(1, Math.round(t.size / 4)) : t.size,
      hardness: pencil ? 1 : t.hardness,
      opacity: pencil ? 1 : t.opacity,
      color: hexToRgba(t.fg),
      erase: tool === 'eraser',
    };
  }

  /** Überträgt den Deckungspuffer des laufenden Pinselstrichs einmalig (mit fester Deckkraft) auf die Ebene. */
  private applyStroke(): void {
    const p = this.pending;
    if (!p || !p.base || !p.coverage) return;
    const prm = this.strokeParams(p.tool);
    applyCoverage(
      this.activeLayer.data,
      p.base,
      this.width,
      this.height,
      p.coverage,
      prm.color,
      prm.opacity,
      prm.erase,
      this.selection,
    );
  }

  pointerDown(x: number, y: number): void {
    const t = this.tool.tool;
    this.pending = null;
    this.preview = null;
    if (t === 'hand') return;

    if (t === 'eyedropper') {
      const px = Math.floor(x);
      const py = Math.floor(y);
      const c = this.getCompositePixel(px, py);
      if (c[3] > 0) {
        this.tool.fg = rgbaToHex(c);
        this.changed(false);
      }
      return;
    }

    if (t === 'bucket') {
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
      this.pushUndo();
      floodFill(this.activeLayer.data, this.width, this.height, x, y, {
        color: hexToRgba(this.tool.fg),
        tolerance: this.tool.tolerance,
        mask: this.selection,
        contiguous: this.tool.contiguous,
      });
      this.changed();
      return;
    }

    if (t === 'wand') {
      const mask = makeMagicWandMask(
        this.activeLayer.data,
        this.width,
        this.height,
        x,
        y,
        this.tool.tolerance,
        this.tool.contiguous,
      );
      this.selection = isMaskEmpty(mask) ? null : mask;
      this.changed(false);
      return;
    }

    if (t === 'text') {
      this.placeText(x, y);
      return;
    }

    if (t === 'brush' || t === 'pencil' || t === 'eraser') {
      this.pushUndo();
      const prm = this.strokeParams(t);
      const coverage = new Uint8Array(this.width * this.height);
      stampCoverage(coverage, this.width, this.height, x, y, prm.size, prm.hardness);
      this.pending = {
        tool: t,
        startX: x,
        startY: y,
        lastX: x,
        lastY: y,
        base: new Uint8ClampedArray(this.activeLayer.data),
        coverage,
        baseSnapshot: null,
        points: [],
        moved: false,
      };
      this.applyStroke();
      this.changed();
      return;
    }

    if (t === 'move') {
      const layer = this.activeLayer;
      this.pending = {
        tool: t,
        startX: x,
        startY: y,
        lastX: x,
        lastY: y,
        base: new Uint8ClampedArray(layer.data),
        coverage: null,
        baseSnapshot: this.snapshot(),
        points: [],
        moved: false,
      };
      return;
    }

    if (t === 'rect' || t === 'ellipse' || t === 'line' || t === 'gradient') {
      this.pending = { tool: t, startX: x, startY: y, lastX: x, lastY: y, base: null, coverage: null, baseSnapshot: this.snapshot(), points: [], moved: false };
      this.preview = { kind: t === 'gradient' ? 'gradient' : 'shape', tool: t, x0: x, y0: y, x1: x, y1: y };
      this.changed(false);
      return;
    }

    if (t === 'marquee' || t === 'ellipse-select' || t === 'crop') {
      this.pending = { tool: t, startX: x, startY: y, lastX: x, lastY: y, base: null, coverage: null, baseSnapshot: null, points: [], moved: false };
      this.preview = { kind: t === 'crop' ? 'crop' : t === 'ellipse-select' ? 'ellipse-select' : 'marquee', x0: x, y0: y, x1: x, y1: y };
      this.changed(false);
      return;
    }

    if (t === 'lasso') {
      this.pending = { tool: t, startX: x, startY: y, lastX: x, lastY: y, base: null, coverage: null, baseSnapshot: null, points: [[x, y]], moved: false };
      this.preview = { kind: 'lasso', x0: x, y0: y, x1: x, y1: y, points: [[x, y]] };
      this.changed(false);
    }
  }

  pointerMove(x: number, y: number): void {
    const p = this.pending;
    if (!p) return;
    const t = p.tool;

    if (t === 'brush' || t === 'pencil' || t === 'eraser') {
      if (!p.coverage) return;
      const prm = this.strokeParams(t);
      strokeLineCoverage(p.coverage, this.width, this.height, p.lastX, p.lastY, x, y, prm.size, prm.hardness);
      p.lastX = x;
      p.lastY = y;
      p.moved = true;
      this.applyStroke();
      this.changed();
      return;
    }

    if (t === 'move') {
      const dx = Math.round(x - p.startX);
      const dy = Math.round(y - p.startY);
      if (dx === 0 && dy === 0) return;
      if (!p.moved) {
        if (p.baseSnapshot) pushHistory(this.history, p.baseSnapshot);
        p.moved = true;
      }
      if (p.base) {
        const origSel = p.baseSnapshot ? p.baseSnapshot.selection : null;
        this.activeLayer.data = translateData(p.base, this.width, this.height, dx, dy, origSel);
        if (origSel) {
          // Die Auswahl wandert mit dem verschobenen Inhalt mit.
          const shifted = shiftMask(this.width, this.height, origSel, dx, dy);
          this.selection = isMaskEmpty(shifted) ? null : shifted;
        }
      }
      p.lastX = x;
      p.lastY = y;
      this.changed();
      return;
    }

    if (t === 'rect' || t === 'ellipse' || t === 'line' || t === 'gradient') {
      if (this.preview) {
        this.preview = { ...this.preview, x1: x, y1: y };
      }
      p.lastX = x;
      p.lastY = y;
      if (Math.abs(x - p.startX) >= 1 || Math.abs(y - p.startY) >= 1) p.moved = true;
      this.changed(false);
      return;
    }

    if (t === 'marquee' || t === 'ellipse-select' || t === 'crop') {
      if (this.preview) this.preview = { ...this.preview, x1: x, y1: y };
      p.lastX = x;
      p.lastY = y;
      if (Math.abs(x - p.startX) >= 1 || Math.abs(y - p.startY) >= 1) p.moved = true;
      this.changed(false);
      return;
    }

    if (t === 'lasso') {
      const last = p.points[p.points.length - 1];
      if (!last || Math.hypot(x - last[0], y - last[1]) >= 2) {
        p.points.push([x, y]);
        this.preview = { kind: 'lasso', x0: p.startX, y0: p.startY, x1: x, y1: y, points: p.points.map((pt) => [pt[0], pt[1]]) };
        this.changed(false);
      }
      p.lastX = x;
      p.lastY = y;
    }
  }

  pointerUp(x: number, y: number): void {
    const p = this.pending;
    if (!p) return;
    // Letzte Zeigerposition übernehmen (ohne bereits gezeichnete Pinselstriche zu wiederholen)
    if (p.tool !== 'brush' && p.tool !== 'pencil' && p.tool !== 'eraser' && (x !== p.lastX || y !== p.lastY)) {
      this.pointerMove(x, y);
    }
    const t = p.tool;
    this.pending = null;

    if (t === 'move') {
      this.preview = null;
      this.changed(false);
      return;
    }

    if (t === 'rect' || t === 'ellipse' || t === 'line') {
      const w = Math.abs(p.lastX - p.startX);
      const h = Math.abs(p.lastY - p.startY);
      this.preview = null;
      if (w >= 1 || h >= 1) {
        if (p.baseSnapshot) pushHistory(this.history, p.baseSnapshot);
        const layer = this.activeLayer;
        const fg = hexToRgba(this.tool.fg);
        const strokeWidth = Math.max(1, this.tool.shapeStroke);
        if (t === 'line') {
          drawLineShape(layer.data, this.width, this.height, p.startX, p.startY, p.lastX, p.lastY, {
            color: fg,
            width: strokeWidth,
            opacity: this.tool.opacity,
            mask: this.selection,
          });
        } else {
          const opts =
            this.tool.shapeMode === 'outline'
              ? { fill: null, stroke: fg, strokeWidth, opacity: this.tool.opacity, mask: this.selection }
              : { fill: fg, stroke: null, opacity: this.tool.opacity, mask: this.selection };
          if (t === 'rect') {
            drawRectShape(layer.data, this.width, this.height, p.startX, p.startY, p.lastX, p.lastY, opts);
          } else {
            drawEllipseShape(layer.data, this.width, this.height, p.startX, p.startY, p.lastX, p.lastY, opts);
          }
        }
        this.changed();
      } else {
        this.changed(false);
      }
      return;
    }

    if (t === 'gradient') {
      this.preview = null;
      if (p.moved) {
        if (p.baseSnapshot) pushHistory(this.history, p.baseSnapshot);
        const from = hexToRgba(this.tool.fg, 255);
        const to =
          this.tool.gradientMode === 'fg-transparent' ? hexToRgba(this.tool.fg, 0) : hexToRgba(this.tool.bg, 255);
        linearGradient(
          this.activeLayer.data,
          this.width,
          this.height,
          p.startX,
          p.startY,
          p.lastX,
          p.lastY,
          from,
          to,
          this.selection,
        );
      }
      this.changed(p.moved);
      return;
    }

    if (t === 'marquee' || t === 'ellipse-select') {
      this.preview = null;
      if (!p.moved) {
        this.selection = null;
        this.changed(false);
        return;
      }
      const mask =
        t === 'marquee'
          ? makeRectMask(this.width, this.height, p.startX, p.startY, p.lastX, p.lastY)
          : makeEllipseMask(this.width, this.height, p.startX, p.startY, p.lastX, p.lastY);
      this.selection = isMaskEmpty(mask) ? null : mask;
      this.changed(false);
      return;
    }

    if (t === 'crop') {
      this.preview = null;
      if (p.moved) {
        const err = this.cropToRect(p.startX, p.startY, p.lastX, p.lastY);
        if (err) this.changed(false);
      } else {
        this.changed(false);
      }
      return;
    }

    if (t === 'lasso') {
      this.preview = null;
      if (p.points.length >= 3) {
        const mask = makePolygonMask(this.width, this.height, p.points);
        this.selection = isMaskEmpty(mask) ? null : mask;
      } else {
        this.selection = null;
      }
      this.changed(false);
    }
  }

  /** Bricht eine laufende Zeigeroperation ab (z. B. wenn die Maus das Fenster verlässt). */
  cancelPointer(): void {
    if (!this.pending) return;
    this.pending = null;
    this.preview = null;
    this.changed(false);
  }

  private placeText(x: number, y: number): void {
    const text = this.tool.text;
    if (!text.trim() || !this.textRasterizer) return;
    const raster = this.textRasterizer(text, {
      fontSize: this.tool.fontSize,
      fontFamily: this.tool.fontFamily,
      bold: this.tool.bold,
      italic: this.tool.italic,
      color: this.tool.fg,
    });
    if (!raster || raster.width < 1 || raster.height < 1) return;
    this.pushUndo();
    const layer = this.activeLayer;
    const ox = Math.round(x);
    const oy = Math.round(y);
    for (let yy = 0; yy < raster.height; yy++) {
      for (let xx = 0; xx < raster.width; xx++) {
        const s = (yy * raster.width + xx) * 4;
        const a = raster.data[s + 3];
        if (!a) continue;
        const dx = ox + xx;
        const dy = oy + yy;
        putPixel(layer.data, this.width, dx, dy, [raster.data[s], raster.data[s + 1], raster.data[s + 2], a], 'normal', 1, this.selection);
      }
    }
    this.changed();
  }
}

/** Zeichnet Text mit der 2D-Canvas-API in einen RGBA-Puffer (für Desktop, Android und Web). */
export function rasterizeTextWithCanvas(
  text: string,
  opts: { fontSize: number; fontFamily: string; bold: boolean; italic: boolean; color: string },
): { width: number; height: number; data: Uint8ClampedArray } | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const size = Math.max(6, Math.round(opts.fontSize));
    const font = `${opts.italic ? 'italic ' : ''}${opts.bold ? 'bold ' : ''}${size}px ${opts.fontFamily}`;
    ctx.font = font;
    const lines = text.split(/\r?\n/);
    const lineHeight = Math.round(size * 1.25);
    let maxWidth = 1;
    for (const line of lines) maxWidth = Math.max(maxWidth, Math.ceil(ctx.measureText(line || ' ').width));
    const width = Math.max(1, maxWidth + 8);
    const height = Math.max(1, lines.length * lineHeight + 8);
    canvas.width = Math.min(4096, width);
    canvas.height = Math.min(4096, height);
    const c2 = canvas.getContext('2d');
    if (!c2) return null;
    c2.font = font;
    c2.textBaseline = 'top';
    c2.fillStyle = opts.color;
    lines.forEach((line, i) => c2.fillText(line, 4, 4 + i * lineHeight));
    const img = c2.getImageData(0, 0, canvas.width, canvas.height);
    return { width: canvas.width, height: canvas.height, data: new Uint8ClampedArray(img.data) };
  } catch {
    return null;
  }
}

export { putPixel };
