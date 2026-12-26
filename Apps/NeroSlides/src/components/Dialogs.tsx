import React, { useMemo, useState } from 'react';
import { BarChart3, Check, FileText, FolderOpen, Plus, Trash2, X } from 'lucide-react';
import {
  chartToSvg,
  formatDate,
  formatBytes,
  type AutosaveInfo,
  type ChartSpec,
  type NeroSettings,
  type NeroTheme,
} from '@nero/platform';
import { TEMPLATES } from '../model';
import { SlideView } from './SlideView';

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className="n-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`n-dialog${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="n-dialog-head">
          <span>{title}</span>
          <button className="n-btn icon ghost sm" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>
        <div className="n-dialog-body">{children}</div>
        {footer && <div className="n-dialog-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Neue Präsentation                                                   */
/* ------------------------------------------------------------------ */

export function NewPresentationDialog({
  onCancel,
  onCreate,
}: {
  onCancel: () => void;
  onCreate: (templateId: string, title: string) => void;
}) {
  const [templateId, setTemplateId] = useState('neon');
  const [title, setTitle] = useState('');
  const previews = useMemo(
    () =>
      TEMPLATES.map((tpl) => {
        try {
          return { tpl, slide: tpl.make()[0] };
        } catch {
          return { tpl, slide: null };
        }
      }),
    [],
  );

  return (
    <Modal
      title="Neue Präsentation"
      onClose={onCancel}
      wide
      footer={
        <>
          <button className="n-btn" onClick={onCancel}>
            Abbrechen
          </button>
          <button
            className="n-btn primary"
            onClick={() => onCreate(templateId, title)}
            data-testid="create-presentation"
          >
            <Check size={15} /> Erstellen
          </button>
        </>
      }
    >
      <div className="n-field">
        <label htmlFor="new-pres-title">Titel</label>
        <input
          id="new-pres-title"
          className="n-input"
          value={title}
          placeholder="Präsentation"
          autoFocus
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onCreate(templateId, title);
          }}
        />
      </div>
      <div className="n-label">Vorlage wählen</div>
      <div className="template-grid">
        {previews.map(({ tpl, slide }) => (
          <button
            key={tpl.id}
            className={`template-card${templateId === tpl.id ? ' active' : ''}`}
            onClick={() => setTemplateId(tpl.id)}
            title={tpl.description}
          >
            <div className="template-preview">
              {slide ? <SlideView slide={slide} theme={tpl.theme} assets={{}} width={236} height={132} /> : null}
            </div>
            <div className="template-name">
              <span>{tpl.name}</span>
              {templateId === tpl.id && <Check size={14} className="n-accent" />}
            </div>
            <div className="template-desc">{tpl.description}</div>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Diagramm-Dialog                                                     */
/* ------------------------------------------------------------------ */

function parseLabels(text: string): string[] {
  return text
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseValues(text: string): number[] {
  return text
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const n = Number(s.replace(',', '.'));
      return Number.isFinite(n) ? n : 0;
    });
}

export function ChartDialog({
  initial,
  onCancel,
  onSave,
}: {
  initial?: ChartSpec;
  onCancel: () => void;
  onSave: (spec: ChartSpec) => void;
}) {
  const start = initial ?? {
    neroChart: 1 as const,
    title: 'Diagramm',
    type: 'bar' as ChartSpec['type'],
    labels: ['Kategorie 1', 'Kategorie 2', 'Kategorie 3'],
    series: [{ name: 'Reihe 1', values: [12, 18, 9] }],
  };
  const [title, setTitle] = useState(start.title || '');
  const [type, setType] = useState<ChartSpec['type']>(start.type);
  const [labelsText, setLabelsText] = useState((start.labels || []).join(', '));
  const [series, setSeries] = useState<{ name: string; values: string }[]>(
    (start.series || []).length
      ? start.series.map((s) => ({ name: s.name || '', values: (s.values || []).join(', ') }))
      : [{ name: 'Reihe 1', values: '12, 18, 9' }],
  );
  const [error, setError] = useState('');

  const labels = parseLabels(labelsText);
  const builtSeries = series.map((s, i) => ({
    name: s.name.trim() || `Reihe ${i + 1}`,
    values: parseValues(s.values),
  }));
  const previewSpec: ChartSpec = {
    neroChart: 1,
    title: title.trim(),
    type,
    labels: labels.length ? labels : ['Kategorie 1'],
    series: builtSeries.length ? builtSeries : [{ name: 'Reihe 1', values: [] }],
  };
  const previewSvg = chartToSvg(previewSpec, {
    width: 560,
    height: 250,
    textColor: '#dbe9e0',
    background: '#0a1410',
  });

  const save = () => {
    if (!labels.length) {
      setError('Bitte mindestens eine Kategorie angeben.');
      return;
    }
    if (!builtSeries.length || builtSeries.every((s) => s.values.length === 0)) {
      setError('Bitte mindestens eine Reihe mit Werten angeben.');
      return;
    }
    // Reihen auf gleiche Länge bringen wie die Kategorien
    const normalized: ChartSpec = {
      neroChart: 1,
      title: title.trim(),
      type,
      labels,
      series: builtSeries.map((s) => ({
        name: s.name,
        values: labels.map((_, i) => s.values[i] ?? 0),
      })),
    };
    onSave(normalized);
  };

  return (
    <Modal
      title={initial ? 'Diagramm bearbeiten' : 'Diagramm einfügen'}
      onClose={onCancel}
      wide
      footer={
        <>
          <button className="n-btn" onClick={onCancel}>
            Abbrechen
          </button>
          <button className="n-btn primary" onClick={save}>
            <Check size={15} /> Übernehmen
          </button>
        </>
      }
    >
      <div className="chart-dialog-grid">
        <div className="n-col">
          <div className="n-field">
            <label htmlFor="chart-title">Titel</label>
            <input
              id="chart-title"
              className="n-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Diagrammtitel"
            />
          </div>
          <div className="n-field">
            <label htmlFor="chart-type">Diagrammtyp</label>
            <select
              id="chart-type"
              className="n-select"
              value={type}
              onChange={(e) => setType(e.target.value as ChartSpec['type'])}
            >
              <option value="bar">Balkendiagramm</option>
              <option value="line">Liniendiagramm</option>
              <option value="pie">Kreisdiagramm</option>
            </select>
          </div>
          <div className="n-field">
            <label htmlFor="chart-labels">Kategorien (durch Komma trennen)</label>
            <input
              id="chart-labels"
              className="n-input"
              value={labelsText}
              onChange={(e) => setLabelsText(e.target.value)}
              placeholder="Jan, Feb, Mär"
            />
          </div>
          <div className="n-label">Reihen</div>
          <div className="n-col chart-series-list">
            {series.map((s, i) => (
              <div key={i} className="chart-series-row">
                <input
                  className="n-input"
                  style={{ width: 120 }}
                  value={s.name}
                  placeholder="Name"
                  aria-label={`Name Reihe ${i + 1}`}
                  onChange={(e) => setSeries(series.map((x, xi) => (xi === i ? { ...x, name: e.target.value } : x)))}
                />
                <input
                  className="n-input n-grow"
                  value={s.values}
                  placeholder="12, 18, 9"
                  aria-label={`Werte Reihe ${i + 1}`}
                  onChange={(e) => setSeries(series.map((x, xi) => (xi === i ? { ...x, values: e.target.value } : x)))}
                />
                <button
                  className="n-btn icon sm ghost danger"
                  title="Reihe entfernen"
                  disabled={series.length <= 1}
                  onClick={() => setSeries(series.filter((_, xi) => xi !== i))}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            <button
              className="n-btn sm"
              onClick={() => setSeries([...series, { name: `Reihe ${series.length + 1}`, values: labels.map(() => '0').join(', ') }])}
            >
              <Plus size={14} /> Reihe hinzufügen
            </button>
          </div>
          {error && <div className="n-badge err">{error}</div>}
        </div>
        <div className="n-col">
          <div className="n-label">Vorschau</div>
          <div className="chart-preview" dangerouslySetInnerHTML={{ __html: previewSvg }} />
          <p className="n-small n-muted">
            Tipp: Werte mit Komma oder Leerzeichen trennen. Die Vorschau nutzt das dunkle Design; im Folien-Export wird die
            Textfarbe des Designs verwendet.
          </p>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Einstellungen                                                       */
/* ------------------------------------------------------------------ */

export function SettingsDialog({
  initial,
  onCancel,
  onSave,
}: {
  initial: NeroSettings;
  onCancel: () => void;
  onSave: (patch: Partial<NeroSettings>) => void;
}) {
  const [theme, setTheme] = useState<NeroTheme>(initial.theme);
  const [accent, setAccent] = useState(initial.accent || '#00FF00');
  const [autosave, setAutosave] = useState(initial.autosaveSeconds || 20);
  const [userName, setUserName] = useState(initial.userName || '');

  return (
    <Modal
      title="Einstellungen"
      onClose={onCancel}
      footer={
        <>
          <button className="n-btn" onClick={onCancel}>
            Abbrechen
          </button>
          <button
            className="n-btn primary"
            onClick={() =>
              onSave({
                theme,
                accent: /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : '#00FF00',
                autosaveSeconds: Math.min(600, Math.max(5, Math.round(autosave) || 20)),
                userName: userName.trim(),
              })
            }
          >
            <Check size={15} /> Speichern
          </button>
        </>
      }
    >
      <div className="settings-grid">
        <div className="n-field">
          <label htmlFor="set-theme">Design der Oberfläche</label>
          <select id="set-theme" className="n-select" value={theme} onChange={(e) => setTheme(e.target.value as NeroTheme)}>
            <option value="dark">Dunkel (Standard)</option>
            <option value="light">Hell</option>
            <option value="system">System</option>
          </select>
        </div>
        <div className="n-field">
          <label htmlFor="set-accent">Akzentfarbe</label>
          <div className="n-row">
            <input
              id="set-accent"
              type="color"
              className="color-input"
              value={/^#[0-9a-fA-F]{6}$/.test(accent) ? accent : '#00ff00'}
              onChange={(e) => setAccent(e.target.value.toUpperCase())}
            />
            <input
              className="n-input n-mono"
              style={{ width: 110 }}
              value={accent}
              onChange={(e) => setAccent(e.target.value)}
            />
          </div>
        </div>
        <div className="n-field">
          <label htmlFor="set-autosave">Automatisches Speichern (Sekunden)</label>
          <input
            id="set-autosave"
            className="n-input"
            type="number"
            min={5}
            max={600}
            value={autosave}
            onChange={(e) => setAutosave(Number(e.target.value))}
          />
        </div>
        <div className="n-field">
          <label htmlFor="set-user">Name (Benutzerprofil)</label>
          <input
            id="set-user"
            className="n-input"
            value={userName}
            placeholder="Dein Name"
            onChange={(e) => setUserName(e.target.value)}
          />
        </div>
      </div>
      <div className="n-divider" />
      <div className="n-label">Tastenkürzel</div>
      <ul className="shortcut-list n-small n-muted">
        <li><kbd>Strg</kbd>+<kbd>S</kbd> Speichern · <kbd>Strg</kbd>+<kbd>O</kbd> Öffnen · <kbd>Strg</kbd>+<kbd>N</kbd> Neu</li>
        <li><kbd>Strg</kbd>+<kbd>Z</kbd> Rückgängig · <kbd>Strg</kbd>+<kbd>Y</kbd> Wiederholen · <kbd>Strg</kbd>+<kbd>D</kbd> Duplizieren</li>
        <li><kbd>Entf</kbd> Element löschen · Pfeiltasten verschieben (mit <kbd>Umschalt</kbd> 10 px)</li>
        <li><kbd>F5</kbd> Präsentation von Anfang · <kbd>Umschalt</kbd>+<kbd>F5</kbd> ab aktueller Folie</li>
      </ul>
      <p className="n-small n-faint">
        Alle Einstellungen werden lokal gespeichert und gelten gemeinsam für alle Nero-Anwendungen.
      </p>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Wiederherstellung nach Absturz                                      */
/* ------------------------------------------------------------------ */

export function RestoreDialog({
  autosaves,
  onRestore,
  onDiscardAll,
  onClose,
}: {
  autosaves: AutosaveInfo[];
  onRestore: (docId: string) => void;
  onDiscardAll: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      title="Automatisch gespeicherte Präsentation gefunden"
      onClose={onClose}
      footer={
        <>
          <button className="n-btn danger" onClick={onDiscardAll}>
            <Trash2 size={14} /> Alle verwerfen
          </button>
          <button className="n-btn" onClick={onClose}>
            Später
          </button>
        </>
      }
    >
      <p className="n-muted">
        NeroSlides hat ungespeicherte Arbeit gefunden. Wähle eine Sicherung, um sie wiederherzustellen.
      </p>
      <div className="restore-list">
        {autosaves.map((a) => (
          <button key={a.docId} className="n-list-item restore-item" onClick={() => onRestore(a.docId)}>
            <img src="" alt="" style={{ display: 'none' }} />
            <FolderOpen size={18} className="n-accent" />
            <span className="n-grow">
              <strong>{a.name}</strong>
              <span className="n-block n-small n-muted">
                {formatDate(a.updatedAt)} · {formatBytes(a.size)}
              </span>
            </span>
            <span className="n-badge ok">Wiederherstellen</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

export function ImportDialog({
  onImportPptx,
  onImportNeroText,
  onInsertChart,
  onClose,
}: {
  onImportPptx: () => void;
  onImportNeroText: () => void;
  onInsertChart: () => void;
  onClose: () => void;
}) {
  return (
    <Modal title="Importieren" onClose={onClose} footer={<button className="n-btn" onClick={onClose}>Schließen</button>}>
      <button className="import-option" onClick={onImportPptx}>
        <span className="import-icon"><FileText size={20} /></span>
        <span>
          <strong>PowerPoint-Datei (.pptx) öffnen</strong>
          <span className="n-block n-small n-muted">Texte, Formen, Tabellen, Bilder und Diagramme als neue Präsentation übernehmen.</span>
        </span>
      </button>
      <button className="import-option" onClick={onImportNeroText}>
        <span className="import-icon"><FileText size={20} /></span>
        <span>
          <strong>NeroText-Dokument in Folien umwandeln</strong>
          <span className="n-block n-small n-muted">Überschriften und Stichpunkte aus einer .nerotext-Datei werden zu Folien.</span>
        </span>
      </button>
      <button className="import-option" onClick={onInsertChart}>
        <span className="import-icon"><BarChart3 size={20} /></span>
        <span>
          <strong>Diagramm aus NeroTabelle einfügen</strong>
          <span className="n-block n-small n-muted">Eine .nerochart.json-Datei (oder ein Diagramm-JSON) wird als Diagramm auf der aktuellen Folie eingefügt.</span>
        </span>
      </button>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Bestätigung                                                         */
/* ------------------------------------------------------------------ */

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button className="n-btn" onClick={onCancel}>
            Abbrechen
          </button>
          <button className={`n-btn ${danger ? 'danger' : 'primary'}`} onClick={onConfirm} autoFocus>
            {confirmLabel || 'Bestätigen'}
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }}>{message}</p>
    </Modal>
  );
}
