import React, { useMemo, useState } from 'react';
import { BarChart3, Check, FileText, FolderOpen, Plus, Trash2, Wand2, X } from 'lucide-react';
import {
  CHART_TYPES,
  chartToSvg,
  formatDate,
  formatBytes,
  uid,
  type AutosaveInfo,
  type ChartSpec,
  type NeroSettings,
  type NeroTheme,
} from '@nero/platform';
import {
  SMARTART_KINDS,
  TEMPLATES,
  TEMPLATE_CATEGORIES,
  THEMES,
  createSmartArtElements,
  defaultMaster,
  effectiveSlideBackground,
  masterElementsForSlide,
  type SmartArtKind,
} from '../model';
import type { Presentation, Slide, SlideElement, SlideMaster, TemplateCategory } from '../types';
import type { CoachFix, PresentationAnalysis } from '../coach';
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
  const [category, setCategory] = useState<TemplateCategory | 'alle'>('alle');
  const previews = useMemo(
    () =>
      TEMPLATES.filter((tpl) => category === 'alle' || tpl.category === category).map((tpl) => {
        try {
          return { tpl, slide: tpl.make()[0] };
        } catch {
          return { tpl, slide: null };
        }
      }),
    [category],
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
      <div className="filter-row template-categories">
        <button type="button" className={`filter-chip${category === 'alle' ? ' active' : ''}`} onClick={() => setCategory('alle')}>
          Alle <span>{TEMPLATES.length}</span>
        </button>
        {TEMPLATE_CATEGORIES.filter((c) => TEMPLATES.some((t) => t.category === c.id)).map((c) => (
          <button
            key={c.id}
            type="button"
            className={`filter-chip${category === c.id ? ' active' : ''}`}
            onClick={() => setCategory(c.id)}
          >
            {c.name} <span>{TEMPLATES.filter((t) => t.category === c.id).length}</span>
          </button>
        ))}
      </div>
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
              <span className="n-badge">{TEMPLATE_CATEGORIES.find((c) => c.id === tpl.category)?.name || tpl.category}</span>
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
  const [dataLabels, setDataLabels] = useState(!!start.dataLabels);
  const [trendline, setTrendline] = useState(!!start.trendline);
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
    x: start.series[i]?.x,
  }));
  const previewSpec: ChartSpec = {
    neroChart: 1,
    title: title.trim(),
    type,
    labels: labels.length ? labels : ['Kategorie 1'],
    series: builtSeries.length ? builtSeries : [{ name: 'Reihe 1', values: [] }],
    dataLabels,
    trendline,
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
      dataLabels,
      trendline,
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
              {CHART_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="n-row" style={{ gap: 14, flexWrap: 'wrap' }}>
            <label className="prop-check">
              <input type="checkbox" checked={dataLabels} onChange={(e) => setDataLabels(e.target.checked)} />
              <span>Datenbeschriftungen</span>
            </label>
            <label className="prop-check">
              <input type="checkbox" checked={trendline} onChange={(e) => setTrendline(e.target.checked)} />
              <span>Trendlinie</span>
            </label>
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
  onInsertSlides,
  onMergeSlides,
  onClose,
}: {
  onImportPptx: () => void;
  onImportNeroText: () => void;
  onInsertChart: () => void;
  onInsertSlides?: () => void;
  onMergeSlides?: () => void;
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
      {onInsertSlides && (
        <button className="import-option" onClick={onInsertSlides}>
          <span className="import-icon"><FileText size={20} /></span>
          <span>
            <strong>Folien aus anderer Präsentation einfügen</strong>
            <span className="n-block n-small n-muted">Die Folien einer .neroslides-Datei werden nach der aktuellen Folie eingefügt (Design und Master bleiben erhalten).</span>
          </span>
        </button>
      )}
      {onMergeSlides && (
        <button className="import-option" onClick={onMergeSlides}>
          <span className="import-icon"><FileText size={20} /></span>
          <span>
            <strong>Präsentation zusammenführen</strong>
            <span className="n-block n-small n-muted">Alle Folien einer .neroslides-Datei werden an das Ende dieser Präsentation angehängt.</span>
          </span>
        </button>
      )}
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

/* ------------------------------------------------------------------ */
/* Präsentationscoach                                                  */
/* ------------------------------------------------------------------ */

export function CoachDialog({
  analysis,
  summary,
  onClose,
  onGotoSlide,
  onFix,
  onGenerateNotes,
  onSummarySlide,
  onCopySummary,
}: {
  analysis: PresentationAnalysis;
  summary: string;
  onClose: () => void;
  onGotoSlide: (index: number) => void;
  onFix: (fix: CoachFix, slideIndex: number) => void;
  onGenerateNotes: (overwrite: boolean) => void;
  onSummarySlide: () => void;
  onCopySummary: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const sevClass = (s: 'info' | 'warn' | 'error') => (s === 'error' ? 'err' : s === 'warn' ? 'warn' : '');
  const sevLabel = (s: 'info' | 'warn' | 'error') => (s === 'error' ? 'Kritisch' : s === 'warn' ? 'Hinweis' : 'Tipp');
  const fixLabel: Record<CoachFix, string> = { split: 'Text aufteilen', fonts: 'Schrift vergrößern', title: 'Titel ergänzen' };
  const { stats } = analysis;
  return (
    <Modal
      title="Präsentationscoach"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="n-btn" onClick={onClose}>
            Schließen
          </button>
          <button className="n-btn primary" onClick={onSummarySlide}>
            Zusammenfassung als Folie
          </button>
        </>
      }
    >
      <div className="coach-top">
        <div className="coach-score" title="Bewertung aus Textmenge, Schriftgrößen, Kontrast und Konsistenz">
          <div className={`coach-score-value${analysis.score >= 80 ? ' good' : analysis.score >= 55 ? ' mid' : ' bad'}`}>
            {analysis.score}
          </div>
          <div className="n-small n-muted">Design-Score (0–100)</div>
        </div>
        <div className="coach-stats">
          <span className="n-badge">{stats.slideCount} Folien</span>
          <span className="n-badge">{stats.wordCount} Wörter</span>
          <span className="n-badge">ca. {stats.estimatedMinutes} min Vortrag</span>
          <span className="n-badge">max. {stats.maxWordsOnSlide} Wörter/Folie</span>
          {stats.minFontSize != null && <span className="n-badge">kleinste Schrift {Math.round(stats.minFontSize)} px</span>}
          <span className="n-badge">{stats.animations} Animation(en)</span>
          {stats.slidesWithoutNotes > 0 && <span className="n-badge warn">{stats.slidesWithoutNotes}× ohne Notizen</span>}
        </div>
      </div>

      <div className="n-row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <button className="n-btn sm" onClick={() => onGenerateNotes(false)} title="Nur fehlende Notizen ergänzen">
          <Wand2 size={14} /> Sprechernotizen ergänzen
        </button>
        <button className="n-btn sm" onClick={() => onGenerateNotes(true)} title="Alle Notizen neu generieren">
          Alle Notizen neu generieren
        </button>
        <button
          className="n-btn sm"
          onClick={() => {
            onCopySummary();
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? <Check size={14} /> : null} Zusammenfassung kopieren
        </button>
      </div>

      <div className="coach-findings">
        {analysis.findings.length === 0 ? (
          <div className="n-empty">
            <Check size={24} /> Keine Auffälligkeiten – die Präsentation ist gut strukturiert.
          </div>
        ) : (
          analysis.findings.map((f) => (
            <div key={f.id} className={`coach-finding ${f.severity}`}>
              <div className="coach-finding-head">
                <span className={`n-badge ${sevClass(f.severity)}`}>{sevLabel(f.severity)}</span>
                <span className="n-small n-muted">
                  {f.slideIndex >= 0 ? `Folie ${f.slideIndex + 1}` : 'Gesamte Präsentation'}
                </span>
              </div>
              <div className="coach-finding-text">{f.message}</div>
              {f.hint && <div className="n-small n-muted">{f.hint}</div>}
              <div className="n-row" style={{ gap: 6 }}>
                {f.slideIndex >= 0 && (
                  <button className="n-btn sm" onClick={() => onGotoSlide(f.slideIndex)}>
                    Folie öffnen
                  </button>
                )}
                {f.fix && f.slideIndex >= 0 && (
                  <button className="n-btn sm primary" onClick={() => onFix(f.fix as CoachFix, f.slideIndex)}>
                    {fixLabel[f.fix]}
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="n-divider" />
      <div className="n-label">Zusammenfassung</div>
      <textarea className="n-textarea n-mono" readOnly rows={6} value={summary} aria-label="Zusammenfassung der Präsentation" />
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* SmartArt-ähnliche Grafik                                             */
/* ------------------------------------------------------------------ */

export function SmartArtDialog({
  onInsert,
  onClose,
}: {
  onInsert: (kind: SmartArtKind, items: string[]) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<SmartArtKind>('process');
  const [text, setText] = useState('Idee\nPlanung\nUmsetzung\nKontrolle');
  const items = text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const previewElements = useMemo(() => createSmartArtElements(kind, items, THEMES[0]), [kind, text]);
  const previewSlide: Slide = useMemo(
    () => ({ id: 'preview', layout: 'blank', elements: previewElements, notes: '', transition: { type: 'none', durationMs: 0 } }),
    [previewElements],
  );
  return (
    <Modal
      title="SmartArt-ähnliche Grafik"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="n-btn" onClick={onClose}>
            Abbrechen
          </button>
          <button
            className="n-btn primary"
            disabled={!items.length}
            onClick={() => onInsert(kind, items)}
          >
            <Check size={15} /> Auf Folie einfügen
          </button>
        </>
      }
    >
      <div className="chart-dialog-grid">
        <div className="n-col">
          <div className="n-field">
            <label htmlFor="smartart-kind">Diagrammtyp</label>
            <select id="smartart-kind" className="n-select" value={kind} onChange={(e) => setKind(e.target.value as SmartArtKind)}>
              {SMARTART_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </select>
          </div>
          <div className="n-field">
            <label htmlFor="smartart-items">Einträge (eine Zeile pro Punkt, max. 8)</label>
            <textarea
              id="smartart-items"
              className="n-textarea"
              rows={7}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          <span className="n-small n-muted">
            Die Grafik besteht aus echten Formen und Textfeldern – jedes Element bleibt einzeln bearbeitbar.
          </span>
        </div>
        <div className="n-col">
          <div className="n-label">Vorschau</div>
          <div className="chart-preview smartart-preview">
            <SlideView slide={previewSlide} theme={THEMES[0]} assets={{}} width={560} height={315} />
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Folienmaster                                                        */
/* ------------------------------------------------------------------ */

export function MasterDialog({
  presentation,
  slide,
  slideIndex,
  selected,
  onSave,
  onClose,
}: {
  presentation: Presentation;
  slide: Slide;
  slideIndex: number;
  selected?: SlideElement | null;
  onSave: (master: SlideMaster) => void;
  onClose: () => void;
}) {
  const initial = presentation.master ?? defaultMaster();
  const [useCustomBg, setUseCustomBg] = useState(!!initial.background);
  const [background, setBackground] = useState(initial.background || presentation.theme.bg);
  const [brandText, setBrandText] = useState(initial.brandText || '');
  const [showSlideNumber, setShowSlideNumber] = useState(initial.showSlideNumber);
  const [showFooter, setShowFooter] = useState(initial.showFooter);
  const [showDate, setShowDate] = useState(initial.showDate);
  const [footerText, setFooterText] = useState(initial.footerText || '');
  const [dateFormat, setDateFormat] = useState<'short' | 'long'>(initial.dateFormat || 'short');
  const [elements, setElements] = useState<SlideElement[]>(initial.elements || []);

  const draft: SlideMaster = {
    background: useCustomBg ? background : undefined,
    elements,
    brandText: brandText.trim() || undefined,
    showSlideNumber,
    showFooter,
    showDate,
    footerText: footerText.trim() || undefined,
    dateFormat,
  };
  const tempPres: Presentation = { ...presentation, master: draft };
  const masterEls = masterElementsForSlide(tempPres, slideIndex);
  const bg = effectiveSlideBackground(tempPres, slide);

  return (
    <Modal
      title="Folienmaster bearbeiten"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="n-btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="n-btn primary" onClick={() => onSave(draft)}>
            <Check size={15} /> Master übernehmen
          </button>
        </>
      }
    >
      <div className="chart-dialog-grid">
        <div className="n-col">
          <div className="prop-row">
            <span className="n-small n-muted">Hintergrund</span>
            <div className="n-row">
              <label className="prop-check" style={{ margin: 0 }}>
                <input type="checkbox" checked={useCustomBg} onChange={(e) => setUseCustomBg(e.target.checked)} />
                <span className="n-small">Eigener Master-Hintergrund</span>
              </label>
              <input
                type="color"
                className="color-input"
                disabled={!useCustomBg}
                value={/^#[0-9a-fA-F]{6}$/.test(background) ? background : presentation.theme.bg}
                onChange={(e) => setBackground(e.target.value)}
                aria-label="Master-Hintergrundfarbe"
              />
            </div>
          </div>
          <div className="n-field">
            <label htmlFor="master-brand">Markentext oben links (Platzhalter möglich)</label>
            <input
              id="master-brand"
              className="n-input"
              value={brandText}
              placeholder="z. B. NERO · {{titel}}"
              onChange={(e) => setBrandText(e.target.value)}
            />
          </div>
          <div className="n-field">
            <label htmlFor="master-footer">Fußzeilentext</label>
            <input
              id="master-footer"
              className="n-input"
              value={footerText}
              placeholder="z. B. Vertraulich · {{datum}}"
              onChange={(e) => setFooterText(e.target.value)}
            />
          </div>
          <div className="n-row" style={{ flexWrap: 'wrap', gap: 12 }}>
            <label className="prop-check">
              <input type="checkbox" checked={showSlideNumber} onChange={(e) => setShowSlideNumber(e.target.checked)} />
              <span className="n-small">Foliennummer</span>
            </label>
            <label className="prop-check">
              <input type="checkbox" checked={showFooter} onChange={(e) => setShowFooter(e.target.checked)} />
              <span className="n-small">Fußzeile</span>
            </label>
            <label className="prop-check">
              <input type="checkbox" checked={showDate} onChange={(e) => setShowDate(e.target.checked)} />
              <span className="n-small">Datum</span>
            </label>
          </div>
          <div className="n-field">
            <label htmlFor="master-date-format">Datumsformat</label>
            <select
              id="master-date-format"
              className="n-select"
              value={dateFormat}
              onChange={(e) => setDateFormat(e.target.value === 'long' ? 'long' : 'short')}
            >
              <option value="short">Kurz (27.12.2026)</option>
              <option value="long">Lang (27. Dezember 2026)</option>
            </select>
          </div>
          <div className="n-divider" />
          <div className="n-label">Master-Elemente ({elements.length})</div>
          {selected && (
            <button
              className="n-btn sm"
              onClick={() =>
                setElements([
                  ...elements,
                  { ...(JSON.parse(JSON.stringify(selected)) as SlideElement), id: `m-${uid('el')}`, x: 56, y: 56 },
                ])
              }
              title="Kopie des ausgewählten Elements (z. B. Logo) auf allen Folien anzeigen"
            >
              <Plus size={14} /> Ausgewähltes Element zum Master hinzufügen
            </button>
          )}
          {elements.length > 0 && (
            <div className="master-elements-list">
              {elements.map((el) => (
                <div key={el.id} className="master-element-row">
                  <span className="n-small">
                    {el.kind === 'text' ? `Text: ${el.text.slice(0, 40)}` : el.kind === 'shape' ? `Form: ${el.shape}` : el.kind === 'image' ? 'Bild' : el.kind === 'chart' ? 'Diagramm' : el.kind === 'table' ? 'Tabelle' : el.kind}
                  </span>
                  <button
                    className="n-btn icon sm ghost danger"
                    title="Master-Element entfernen"
                    onClick={() => setElements(elements.filter((x) => x.id !== el.id))}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <p className="n-small n-muted">
            Platzhalter in Texten: <span className="n-mono">{'{{nr}}'}</span>, <span className="n-mono">{'{{datum}}'}</span>,{' '}
            <span className="n-mono">{'{{fuss}}'}</span>, <span className="n-mono">{'{{titel}}'}</span>. Einzelne Folien können Felder im
            Eigenschaften-Panel überschreiben.
          </p>
        </div>
        <div className="n-col">
          <div className="n-label">Vorschau (Folie {slideIndex + 1})</div>
          <div className="chart-preview master-preview">
            <SlideView slide={slide} theme={presentation.theme} assets={{}} width={560} height={315} masterElements={masterEls} background={bg} />
          </div>
        </div>
      </div>
    </Modal>
  );
}
