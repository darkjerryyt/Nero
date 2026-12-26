import React from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  BringToFront,
  ChevronDown,
  ChevronUp,
  Copy,
  SendToBack,
  Trash2,
  X,
} from 'lucide-react';
import type { ChartSpec } from '@nero/platform';
import {
  ANIMATIONS,
  clamp,
  LAYOUTS,
  SHAPES,
  THEMES,
  TRANSITIONS,
  clone,
  type ZOrderDirection,
} from '../model';
import type {
  AnimationSpec,
  ChartElement,
  ImageElement,
  LayoutId,
  Presentation,
  ShapeElement,
  Slide,
  SlideElement,
  SlideTheme,
  TableElement,
  TextElement,
  TransitionSpec,
} from '../types';

const FONT_OPTIONS = ['Segoe UI', 'Arial', 'Georgia', 'Verdana', 'Tahoma', 'Times New Roman', 'Courier New', 'Trebuchet MS'];

function normalizeHex(color: string | undefined, fallback = '#ffffff'): string {
  if (!color) return fallback;
  const c = color.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  if (/^#[0-9a-f]{3}$/.test(c)) {
    return (
      '#' +
      c
        .slice(1)
        .split('')
        .map((x) => x + x)
        .join('')
    );
  }
  return fallback;
}

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}) {
  return (
    <label className="prop-field">
      <span>{label}</span>
      <span className="prop-num-wrap">
        <input
          className="n-input prop-num"
          type="number"
          value={Number.isFinite(value) ? Math.round(value * 100) / 100 : 0}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n)) onChange(clamp(n, min ?? -1e6, max ?? 1e6));
          }}
        />
        {unit && <em>{unit}</em>}
      </span>
    </label>
  );
}

export interface PropertiesPanelProps {
  open?: boolean;
  presentation: Presentation;
  slide: Slide;
  slideIndex: number;
  selected: SlideElement | null;
  onUpdateElement: (id: string, patch: Partial<SlideElement> | Record<string, unknown>, coalesceKey?: string) => void;
  onUpdateSlide: (patch: Partial<Slide>) => void;
  onUpdateTheme: (patch: Partial<SlideTheme>, coalesceKey?: string) => void;
  onApplyTemplateTheme: (name: string) => void;
  onSetLayout: (layout: LayoutId) => void;
  onZOrder: (dir: ZOrderDirection) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onEditChart: () => void;
  onClose?: () => void;
}

export function PropertiesPanel({
  open = true,
  presentation,
  slide,
  slideIndex,
  selected,
  onUpdateElement,
  onUpdateSlide,
  onUpdateTheme,
  onApplyTemplateTheme,
  onSetLayout,
  onZOrder,
  onDuplicate,
  onDelete,
  onEditChart,
  onClose,
}: PropertiesPanelProps) {
  const theme = presentation.theme;

  const patch = (p: Record<string, unknown>, key?: string) => {
    if (selected) onUpdateElement(selected.id, p, key);
  };

  return (
    <aside className={`props-panel${open ? ' open' : ''}`}>
      <div className="n-sidebar-head">
        <span>Eigenschaften</span>
        {onClose && (
          <button className="n-btn icon sm ghost" onClick={onClose} title="Panel schließen">
            <X size={14} />
          </button>
        )}
      </div>
      <div className="props-body">
        {selected && (
          <section className="prop-section">
            <div className="prop-section-title">
              <span>
                {selected.kind === 'text'
                  ? 'Text'
                  : selected.kind === 'shape'
                    ? 'Form'
                    : selected.kind === 'image'
                      ? 'Bild'
                      : selected.kind === 'chart'
                        ? 'Diagramm'
                        : 'Tabelle'}
              </span>
            </div>

            {/* Position und Größe */}
            <div className="prop-grid2">
              <NumberField label="X" value={selected.x} onChange={(v) => patch({ x: v }, `pos-${selected.id}-x`)} />
              <NumberField label="Y" value={selected.y} onChange={(v) => patch({ y: v }, `pos-${selected.id}-y`)} />
              <NumberField label="Breite" value={selected.w} min={8} onChange={(v) => patch({ w: v }, `pos-${selected.id}-w`)} />
              <NumberField label="Höhe" value={selected.h} min={8} onChange={(v) => patch({ h: v }, `pos-${selected.id}-h`)} />
              <NumberField
                label="Drehung"
                value={selected.rotation ?? 0}
                min={-360}
                max={360}
                unit="°"
                onChange={(v) => patch({ rotation: v }, `pos-${selected.id}-rot`)}
              />
              <NumberField
                label="Deckkraft"
                value={Math.round((selected.opacity ?? 1) * 100)}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => patch({ opacity: clamp(v / 100, 0, 1) }, `pos-${selected.id}-op`)}
              />
            </div>

            {/* Text */}
            {selected.kind === 'text' && (
              <TextProps el={selected} theme={theme} patch={patch} />
            )}

            {/* Form */}
            {selected.kind === 'shape' && <ShapeProps el={selected} patch={patch} />}

            {/* Bild */}
            {selected.kind === 'image' && <ImageProps el={selected} patch={patch} />}

            {/* Diagramm */}
            {selected.kind === 'chart' && (
              <div className="n-col">
                <div className="n-field">
                  <label>Diagrammtyp</label>
                  <select
                    className="n-select"
                    value={selected.spec.type}
                    onChange={(e) =>
                      patch(
                        { spec: { ...selected.spec, type: e.target.value as ChartSpec['type'] } },
                        `chart-type-${selected.id}`,
                      )
                    }
                  >
                    <option value="bar">Balkendiagramm</option>
                    <option value="line">Liniendiagramm</option>
                    <option value="pie">Kreisdiagramm</option>
                  </select>
                </div>
                <button className="n-btn" onClick={onEditChart}>
                  Daten bearbeiten…
                </button>
                <span className="n-small n-muted">
                  {selected.spec.series.length} Reihe(n), {selected.spec.labels.length} Kategorien
                </span>
              </div>
            )}

            {/* Tabelle */}
            {selected.kind === 'table' && <TableProps el={selected} patch={patch} />}

            {/* Animation */}
            <div className="n-divider" />
            <div className="prop-section-title">Animation</div>
            <AnimationProps el={selected} patch={patch} />

            <div className="n-divider" />
            <div className="prop-actions">
              <button className="n-btn sm" onClick={onDuplicate} title="Duplizieren (Strg+D)">
                <Copy size={14} /> Duplizieren
              </button>
              <button className="n-btn sm" onClick={() => onZOrder('front')} title="Ganz nach vorne">
                <BringToFront size={14} />
              </button>
              <button className="n-btn sm" onClick={() => onZOrder('forward')} title="Eine Ebene nach vorne">
                <ChevronUp size={14} />
              </button>
              <button className="n-btn sm" onClick={() => onZOrder('backward')} title="Eine Ebene nach hinten">
                <ChevronDown size={14} />
              </button>
              <button className="n-btn sm" onClick={() => onZOrder('back')} title="Ganz nach hinten">
                <SendToBack size={14} />
              </button>
              <button className="n-btn sm danger" onClick={onDelete} title="Löschen (Entf)">
                <Trash2 size={14} /> Löschen
              </button>
            </div>
          </section>
        )}

        {/* Folie */}
        <section className="prop-section">
          <div className="prop-section-title">Folie {slideIndex + 1}</div>
          <div className="n-field">
            <label htmlFor="prop-layout">Layout</label>
            <select
              id="prop-layout"
              className="n-select"
              value={slide.layout}
              onChange={(e) => onSetLayout(e.target.value as LayoutId)}
            >
              {LAYOUTS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          <div className="prop-row">
            <span className="n-small n-muted">Hintergrund</span>
            <div className="n-row">
              <input
                type="color"
                className="color-input"
                value={normalizeHex(slide.background || theme.bg, '#07100b')}
                onChange={(e) => onUpdateSlide({ background: e.target.value })}
                aria-label="Folienhintergrund"
              />
              <button
                className="n-btn sm ghost"
                disabled={!slide.background}
                onClick={() => onUpdateSlide({ background: undefined })}
              >
                Design
              </button>
            </div>
          </div>
          <div className="n-field">
            <label htmlFor="prop-transition">Übergang</label>
            <select
              id="prop-transition"
              className="n-select"
              value={slide.transition.type}
              onChange={(e) =>
                onUpdateSlide({
                  transition: { ...slide.transition, type: e.target.value as TransitionSpec['type'] },
                })
              }
            >
              {TRANSITIONS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          {slide.transition.type !== 'none' && (
            <NumberField
              label="Dauer des Übergangs"
              value={slide.transition.durationMs}
              min={100}
              max={5000}
              step={50}
              unit="ms"
              onChange={(v) => onUpdateSlide({ transition: { ...slide.transition, durationMs: v } })}
            />
          )}
          <div className="n-field">
            <label htmlFor="prop-notes">Notizen</label>
            <textarea
              id="prop-notes"
              className="n-textarea"
              rows={3}
              value={slide.notes}
              placeholder="Notizen für Vortragende"
              onChange={(e) => onUpdateSlide({ notes: e.target.value })}
            />
          </div>
        </section>

        {/* Design */}
        <section className="prop-section">
          <div className="prop-section-title">Design der Präsentation</div>
          <div className="n-field">
            <label htmlFor="prop-theme-preset">Vorlage / Palette</label>
            <select
              id="prop-theme-preset"
              className="n-select"
              value={THEMES.some((t) => t.name === theme.name) ? theme.name : ''}
              onChange={(e) => {
                if (e.target.value) onApplyTemplateTheme(e.target.value);
              }}
            >
              {!THEMES.some((t) => t.name === theme.name) && <option value="">Eigenes Design</option>}
              {THEMES.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="prop-color-grid">
            <label className="prop-color">
              <span>Hintergrund</span>
              <input
                type="color"
                className="color-input"
                value={normalizeHex(theme.bg, '#07100b')}
                onChange={(e) => onUpdateTheme({ bg: e.target.value, name: 'Eigenes Design' }, 'theme-bg')}
              />
            </label>
            <label className="prop-color">
              <span>Text</span>
              <input
                type="color"
                className="color-input"
                value={normalizeHex(theme.text, '#eafff2')}
                onChange={(e) => onUpdateTheme({ text: e.target.value, name: 'Eigenes Design' }, 'theme-text')}
              />
            </label>
            <label className="prop-color">
              <span>Akzent</span>
              <input
                type="color"
                className="color-input"
                value={normalizeHex(theme.accent, '#00ff00')}
                onChange={(e) => onUpdateTheme({ accent: e.target.value, name: 'Eigenes Design' }, 'theme-accent')}
              />
            </label>
            <label className="prop-color">
              <span>Flächen</span>
              <input
                type="color"
                className="color-input"
                value={normalizeHex(theme.panel, '#0f1d15')}
                onChange={(e) => onUpdateTheme({ panel: e.target.value, name: 'Eigenes Design' }, 'theme-panel')}
              />
            </label>
            <label className="prop-color">
              <span>Sekundärtext</span>
              <input
                type="color"
                className="color-input"
                value={normalizeHex(theme.muted, '#9fc4ad')}
                onChange={(e) => onUpdateTheme({ muted: e.target.value, name: 'Eigenes Design' }, 'theme-muted')}
              />
            </label>
          </div>
          <div className="n-field">
            <label htmlFor="prop-heading-font">Überschriftenschrift</label>
            <select
              id="prop-heading-font"
              className="n-select"
              value={FONT_OPTIONS.includes(theme.headingFont) ? theme.headingFont : 'Segoe UI'}
              onChange={(e) => onUpdateTheme({ headingFont: e.target.value, name: 'Eigenes Design' })}
            >
              {FONT_OPTIONS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
        </section>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Abschnitt-Komponenten                                               */
/* ------------------------------------------------------------------ */

type PatchFn = (p: Record<string, unknown>, key?: string) => void;

function TextProps({ el, theme, patch }: { el: TextElement; theme: SlideTheme; patch: PatchFn }) {
  const currentFont = (el.fontFamily || theme.bodyFont || 'Segoe UI').split(',')[0].replace(/['"]/g, '').trim();
  const fonts = FONT_OPTIONS.includes(currentFont) ? FONT_OPTIONS : [currentFont, ...FONT_OPTIONS];
  return (
    <div className="n-col">
      <div className="n-field">
        <label htmlFor="prop-text">Text</label>
        <textarea
          id="prop-text"
          className="n-textarea"
          rows={3}
          value={el.text}
          onChange={(e) => patch({ text: e.target.value }, `text-${el.id}`)}
        />
      </div>
      <div className="prop-grid2">
        <NumberField
          label="Schriftgröße"
          value={el.fontSize}
          min={6}
          max={400}
          unit="px"
          onChange={(v) => patch({ fontSize: v }, `fontsize-${el.id}`)}
        />
        <label className="prop-field">
          <span>Schriftart</span>
          <select
            className="n-select"
            value={currentFont}
            onChange={(e) => patch({ fontFamily: e.target.value }, `font-${el.id}`)}
          >
            {fonts.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="prop-row">
        <span className="n-small n-muted">Stil</span>
        <div className="n-row">
          <button
            className={`n-btn sm${el.bold ? ' active' : ''}`}
            style={{ fontWeight: 800, width: 34 }}
            onClick={() => patch({ bold: !el.bold }, `bold-${el.id}`)}
            title="Fett"
          >
            F
          </button>
          <button
            className={`n-btn sm${el.italic ? ' active' : ''}`}
            style={{ fontStyle: 'italic', width: 34 }}
            onClick={() => patch({ italic: !el.italic }, `italic-${el.id}`)}
            title="Kursiv"
          >
            K
          </button>
          <button
            className={`n-btn sm${el.underline ? ' active' : ''}`}
            style={{ textDecoration: 'underline', width: 34 }}
            onClick={() => patch({ underline: !el.underline }, `underline-${el.id}`)}
            title="Unterstrichen"
          >
            U
          </button>
          <input
            type="color"
            className="color-input"
            value={normalizeHex(el.color, '#ffffff')}
            onChange={(e) => patch({ color: e.target.value }, `color-${el.id}`)}
            aria-label="Textfarbe"
            title="Textfarbe"
          />
        </div>
      </div>
      <div className="prop-row">
        <span className="n-small n-muted">Ausrichtung</span>
        <div className="n-row">
          {(['left', 'center', 'right'] as const).map((a) => {
            const Icon = a === 'left' ? AlignLeft : a === 'center' ? AlignCenter : AlignRight;
            return (
              <button
                key={a}
                className={`n-btn icon sm${el.align === a ? ' active' : ''}`}
                onClick={() => patch({ align: a }, `align-${el.id}`)}
                title={a === 'left' ? 'Linksbündig' : a === 'center' ? 'Zentriert' : 'Rechtsbündig'}
              >
                <Icon size={14} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="prop-row">
        <span className="n-small n-muted">Vertikal</span>
        <div className="n-row">
          {(['top', 'middle', 'bottom'] as const).map((v) => (
            <button
              key={v}
              className={`n-btn sm${el.valign === v ? ' active' : ''}`}
              onClick={() => patch({ valign: v }, `valign-${el.id}`)}
              title={v === 'top' ? 'Oben' : v === 'middle' ? 'Mittig' : 'Unten'}
            >
              {v === 'top' ? 'Oben' : v === 'middle' ? 'Mitte' : 'Unten'}
            </button>
          ))}
        </div>
      </div>
      <label className="prop-check">
        <input
          type="checkbox"
          checked={el.bullets}
          onChange={(e) => patch({ bullets: e.target.checked }, `bullets-${el.id}`)}
        />
        <span>Aufzählung (jede Zeile mit Punkt)</span>
      </label>
    </div>
  );
}

function ColorOrNone({
  label,
  value,
  onChange,
  allowNone,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  allowNone?: boolean;
}) {
  const isNone = !value || value === 'transparent';
  return (
    <div className="prop-row">
      <span className="n-small n-muted" style={{ minWidth: 74 }}>
        {label}
      </span>
      <div className="n-row">
        <input
          type="color"
          className="color-input"
          disabled={isNone}
          value={normalizeHex(value, '#00ff00')}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
        />
        {allowNone && (
          <label className="prop-check" style={{ margin: 0 }}>
            <input type="checkbox" checked={isNone} onChange={(e) => onChange(e.target.checked ? 'transparent' : '#00ff00')} />
            <span className="n-small">Keine</span>
          </label>
        )}
      </div>
    </div>
  );
}

function ShapeProps({ el, patch }: { el: ShapeElement; patch: PatchFn }) {
  return (
    <div className="n-col">
      <div className="n-field">
        <label htmlFor="prop-shape">Form</label>
        <select
          id="prop-shape"
          className="n-select"
          value={el.shape}
          onChange={(e) => patch({ shape: e.target.value }, `shape-${el.id}`)}
        >
          {SHAPES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      <ColorOrNone
        label="Füllung"
        value={el.fill}
        allowNone
        onChange={(v) => patch({ fill: v }, `fill-${el.id}`)}
      />
      <ColorOrNone
        label={el.shape === 'line' || el.shape === 'arrow' ? 'Linienfarbe' : 'Kontur'}
        value={el.shape === 'line' || el.shape === 'arrow' ? el.stroke : el.stroke}
        allowNone={el.shape !== 'line'}
        onChange={(v) => patch({ stroke: v }, `stroke-${el.id}`)}
      />
      <NumberField
        label="Linienstärke"
        value={el.strokeWidth}
        min={0}
        max={80}
        unit="px"
        onChange={(v) => patch({ strokeWidth: v }, `strokew-${el.id}`)}
      />
    </div>
  );
}

function ImageProps({ el, patch }: { el: ImageElement; patch: PatchFn }) {
  return (
    <div className="n-col">
      <div className="n-field">
        <label htmlFor="prop-img-fit">Anpassung</label>
        <select
          id="prop-img-fit"
          className="n-select"
          value={el.fit}
          onChange={(e) => patch({ fit: e.target.value as ImageElement['fit'] }, `fit-${el.id}`)}
        >
          <option value="contain">Einpassen (ganzes Bild)</option>
          <option value="cover">Ausfüllen (zuschneiden)</option>
        </select>
      </div>
      <span className="n-small n-muted">Bilddatei: {el.assetId}</span>
    </div>
  );
}

function TableProps({ el, patch }: { el: TableElement; patch: PatchFn }) {
  const cols = el.rows[0]?.length ?? 0;
  const setRows = (rows: string[][], key?: string) => patch({ rows }, key);

  const updateCell = (r: number, c: number, value: string) => {
    const rows = el.rows.map((row, ri) => (ri === r ? row.map((cell, ci) => (ci === c ? value : cell)) : row));
    setRows(rows, `cell-${el.id}-${r}-${c}`);
  };

  return (
    <div className="n-col">
      <div className="n-row">
        <button
          className="n-btn sm"
          onClick={() => setRows([...el.rows, Array.from({ length: cols || 1 }, () => '')])}
          title="Zeile hinzufügen"
        >
          + Zeile
        </button>
        <button
          className="n-btn sm"
          disabled={el.rows.length <= 1}
          onClick={() => setRows(el.rows.slice(0, -1))}
          title="Letzte Zeile entfernen"
        >
          − Zeile
        </button>
        <button
          className="n-btn sm"
          onClick={() => setRows(el.rows.map((row) => [...row, '']))}
          title="Spalte hinzufügen"
        >
          + Spalte
        </button>
        <button
          className="n-btn sm"
          disabled={cols <= 1}
          onClick={() => setRows(el.rows.map((row) => row.slice(0, -1)))}
          title="Letzte Spalte entfernen"
        >
          − Spalte
        </button>
      </div>
      <div className="table-cell-editor" style={{ gridTemplateColumns: `repeat(${Math.max(1, cols)}, minmax(52px, 1fr))` }}>
        {el.rows.map((row, r) =>
          row.map((cell, c) => (
            <input
              key={`${r}-${c}`}
              className="n-input table-cell-input"
              value={cell}
              aria-label={`Zelle ${r + 1}, ${c + 1}`}
              onChange={(e) => updateCell(r, c, e.target.value)}
            />
          )),
        )}
      </div>
      <NumberField
        label="Schriftgröße"
        value={el.fontSize}
        min={8}
        max={72}
        unit="px"
        onChange={(v) => patch({ fontSize: v }, `tblfont-${el.id}`)}
      />
      <label className="prop-check">
        <input
          type="checkbox"
          checked={el.headerRow}
          onChange={(e) => patch({ headerRow: e.target.checked }, `tblheader-${el.id}`)}
        />
        <span>Erste Zeile als Kopfzeile</span>
      </label>
      <ColorOrNone label="Textfarbe" value={el.color} onChange={(v) => patch({ color: v }, `tblcolor-${el.id}`)} />
      <ColorOrNone label="Rahmen" value={el.borderColor} onChange={(v) => patch({ borderColor: v }, `tblborder-${el.id}`)} />
      <ColorOrNone label="Kopfzeile" value={el.headerBg} onChange={(v) => patch({ headerBg: v }, `tblheadbg-${el.id}`)} />
    </div>
  );
}

function AnimationProps({ el, patch }: { el: SlideElement; patch: PatchFn }) {
  const anim: AnimationSpec = el.animation || { type: 'none' };
  const update = (p: Partial<AnimationSpec>, key?: string) => patch({ animation: { ...anim, ...p } }, key);
  return (
    <div className="n-col">
      <div className="n-field">
        <label htmlFor="prop-anim">Animation</label>
        <select
          id="prop-anim"
          className="n-select"
          value={anim.type}
          onChange={(e) => {
            const type = e.target.value as AnimationSpec['type'];
            update({ type, direction: type === 'fly' ? anim.direction || 'left' : undefined }, `anim-${el.id}`);
          }}
        >
          {ANIMATIONS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </div>
      {anim.type === 'fly' && (
        <div className="n-field">
          <label htmlFor="prop-anim-dir">Richtung</label>
          <select
            id="prop-anim-dir"
            className="n-select"
            value={anim.direction || 'left'}
            onChange={(e) => update({ direction: e.target.value as AnimationSpec['direction'] }, `animdir-${el.id}`)}
          >
            <option value="left">Von links</option>
            <option value="right">Von rechts</option>
            <option value="top">Von oben</option>
            <option value="bottom">Von unten</option>
          </select>
        </div>
      )}
      {anim.type !== 'none' && (
        <div className="prop-grid2">
          <NumberField
            label="Dauer"
            value={anim.durationMs ?? 500}
            min={50}
            max={10000}
            step={50}
            unit="ms"
            onChange={(v) => update({ durationMs: v }, `animdur-${el.id}`)}
          />
          <NumberField
            label="Verzögerung"
            value={anim.delayMs ?? 0}
            min={0}
            max={10000}
            step={50}
            unit="ms"
            onChange={(v) => update({ delayMs: v }, `animdelay-${el.id}`)}
          />
        </div>
      )}
    </div>
  );
}

export { clone };
