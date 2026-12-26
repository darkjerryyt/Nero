import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Clock, RotateCcw, Trash2, X } from 'lucide-react';
import { formatDate, type AutosaveInfo, type NeroSettings } from '@nero/platform';
import type { DocumentContent, PageFormat, PageLayout } from '../core/model';

export function Modal(props: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') props.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props]);
  return (
    <div className="n-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={`n-dialog${props.wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={props.title}>
        <div className="n-dialog-head">
          <span>{props.title}</span>
          <button type="button" className="n-btn ghost icon sm" onClick={props.onClose} aria-label="Schließen">
            <X size={15} />
          </button>
        </div>
        <div className="n-dialog-body">{props.children}</div>
        {props.footer && <div className="n-dialog-foot">{props.footer}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Einstellungen + Seiteneinrichtung                                   */
/* ------------------------------------------------------------------ */

export interface SettingsDialogProps {
  settings: NeroSettings;
  doc: Pick<DocumentContent, 'title' | 'page' | 'header' | 'footer' | 'showPageNumbers'>;
  onSave: (
    globalPatch: Pick<NeroSettings, 'userName' | 'theme' | 'accent' | 'autosaveSeconds'>,
    docPatch: Pick<DocumentContent, 'title' | 'page' | 'header' | 'footer' | 'showPageNumbers'>,
  ) => void;
  onClose: () => void;
}

export function SettingsDialog(props: SettingsDialogProps) {
  const [tab, setTab] = useState<'design' | 'page'>('design');
  const [userName, setUserName] = useState(props.settings.userName);
  const [theme, setTheme] = useState(props.settings.theme);
  const [accent, setAccent] = useState(props.settings.accent);
  const [autosave, setAutosave] = useState(props.settings.autosaveSeconds);

  const [title, setTitle] = useState(props.doc.title);
  const [format, setFormat] = useState<PageFormat>(props.doc.page.format);
  const [orientation, setOrientation] = useState(props.doc.page.orientation);
  const [margins, setMargins] = useState({ ...props.doc.page.marginMm });
  const [header, setHeader] = useState(props.doc.header);
  const [footer, setFooter] = useState(props.doc.footer);
  const [showPageNumbers, setShowPageNumbers] = useState(props.doc.showPageNumbers);

  const save = () => {
    const page: PageLayout = {
      format,
      orientation,
      marginMm: {
        top: clamp(margins.top),
        right: clamp(margins.right),
        bottom: clamp(margins.bottom),
        left: clamp(margins.left),
      },
    };
    props.onSave(
      {
        userName: userName.trim(),
        theme,
        accent: /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : '#00FF00',
        autosaveSeconds: Math.min(600, Math.max(5, Number(autosave) || 20)),
      },
      { title: title.trim() || 'Unbenannt', page, header, footer, showPageNumbers },
    );
  };

  return (
    <Modal
      title="Einstellungen"
      onClose={props.onClose}
      wide
      footer={
        <>
          <button type="button" className="n-btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button type="button" className="n-btn primary" onClick={save}>
            Übernehmen
          </button>
        </>
      }
    >
      <div className="n-tabs" style={{ margin: '-16px -18px 0', borderRadius: 0 }}>
        <button type="button" className={`n-tab${tab === 'design' ? ' active' : ''}`} onClick={() => setTab('design')}>
          Design &amp; Verhalten
        </button>
        <button type="button" className={`n-tab${tab === 'page' ? ' active' : ''}`} onClick={() => setTab('page')}>
          Seite, Kopf- und Fußzeile
        </button>
      </div>

      {tab === 'design' ? (
        <div className="n-col" style={{ gap: 14 }}>
          <div className="nero-grid-2">
            <div className="n-field">
              <label htmlFor="nt-user">Ihr Name (für Kommentare)</label>
              <input id="nt-user" className="n-input" value={userName} onChange={(e) => setUserName(e.target.value)} placeholder="z. B. Alex" />
            </div>
            <div className="n-field">
              <label htmlFor="nt-theme">Design</label>
              <select id="nt-theme" className="n-select" value={theme} onChange={(e) => setTheme(e.target.value as NeroSettings['theme'])}>
                <option value="dark">Dunkel (Standard)</option>
                <option value="light">Hell</option>
                <option value="system">Wie Windows</option>
              </select>
            </div>
            <div className="n-field">
              <label htmlFor="nt-accent">Akzentfarbe</label>
              <div className="n-row">
                <input id="nt-accent" type="color" value={accent} onChange={(e) => setAccent(e.target.value)} style={{ width: 46, height: 34, padding: 2, background: 'transparent', border: '1px solid var(--line2)', borderRadius: 8 }} />
                <span className="n-mono n-small">{accent.toUpperCase()}</span>
                <button type="button" className="n-btn sm" onClick={() => setAccent('#00FF00')}>
                  Standard #00FF00
                </button>
              </div>
            </div>
            <div className="n-field">
              <label htmlFor="nt-autosave">Automatisches Speichern (Sekunden)</label>
              <input id="nt-autosave" className="n-input" type="number" min={5} max={600} value={autosave} onChange={(e) => setAutosave(Number(e.target.value))} />
            </div>
          </div>
          <p className="n-muted n-small" style={{ margin: 0 }}>
            Alle Einstellungen gelten für das gesamte Nero-Ökosystem. Dokumente, Autosaves und Einstellungen bleiben lokal auf diesem Gerät.
          </p>
        </div>
      ) : (
        <div className="n-col" style={{ gap: 14 }}>
          <div className="nero-grid-2">
            <div className="n-field">
              <label htmlFor="nt-title">Dokumenttitel</label>
              <input id="nt-title" className="n-input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="n-field">
              <label htmlFor="nt-showpages">Seitenzahlen</label>
              <label className="n-row n-small" style={{ height: 32 }}>
                <input id="nt-showpages" type="checkbox" checked={showPageNumbers} onChange={(e) => setShowPageNumbers(e.target.checked)} />
                Seitenzahlen in der Fußzeile anzeigen („Seite X von Y“)
              </label>
            </div>
            <div className="n-field">
              <label htmlFor="nt-format">Seitenformat</label>
              <select id="nt-format" className="n-select" value={format} onChange={(e) => setFormat(e.target.value as PageFormat)}>
                <option value="A4">A4 (210 × 297 mm)</option>
                <option value="Letter">Letter (215,9 × 279,4 mm)</option>
              </select>
            </div>
            <div className="n-field">
              <label htmlFor="nt-orient">Ausrichtung</label>
              <select id="nt-orient" className="n-select" value={orientation} onChange={(e) => setOrientation(e.target.value as PageLayout['orientation'])}>
                <option value="portrait">Hochformat</option>
                <option value="landscape">Querformat</option>
              </select>
            </div>
          </div>
          <div>
            <div className="n-label" style={{ marginBottom: 6 }}>
              Seitenränder (mm)
            </div>
            <div className="nero-grid-4">
              {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
                <div className="n-field" key={side}>
                  <label htmlFor={`nt-m-${side}`}>{({ top: 'Oben', right: 'Rechts', bottom: 'Unten', left: 'Links' } as const)[side]}</label>
                  <input
                    id={`nt-m-${side}`}
                    className="n-input"
                    type="number"
                    min={0}
                    max={80}
                    step={1}
                    value={margins[side]}
                    onChange={(e) => setMargins({ ...margins, [side]: Number(e.target.value) })}
                  />
                </div>
              ))}
            </div>
          </div>
          <div className="nero-grid-2">
            <div className="n-field">
              <label htmlFor="nt-header">Kopfzeile</label>
              <textarea id="nt-header" className="n-textarea" rows={2} value={header} onChange={(e) => setHeader(e.target.value)} placeholder="z. B. Projektbericht 2026" />
            </div>
            <div className="n-field">
              <label htmlFor="nt-footer">Fußzeile</label>
              <textarea id="nt-footer" className="n-textarea" rows={2} value={footer} onChange={(e) => setFooter(e.target.value)} placeholder="z. B. Vertraulich" />
            </div>
          </div>
          <p className="n-muted n-small" style={{ margin: 0 }}>
            Kopf- und Fußzeile sowie Seitenzahlen erscheinen in der Vorschau, im PDF-Export und im DOCX-Export.
          </p>
        </div>
      )}
    </Modal>
  );
}

function clamp(v: number): number {
  return Math.min(80, Math.max(0, Number.isFinite(v) ? v : 20));
}

/* ------------------------------------------------------------------ */
/* Suchen und Ersetzen                                                 */
/* ------------------------------------------------------------------ */

export function FindDialog(props: {
  status: string;
  onFind: (query: string) => void;
  onReplace: (query: string, replacement: string) => void;
  onReplaceAll: (query: string, replacement: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  const disabled = !query.trim();
  return (
    <Modal
      title="Suchen und Ersetzen"
      onClose={props.onClose}
      footer={
        <button type="button" className="n-btn" onClick={props.onClose}>
          Schließen
        </button>
      }
    >
      <div className="n-field">
        <label htmlFor="nt-find">Suchen nach</label>
        <input
          id="nt-find"
          ref={inputRef}
          className="n-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (!disabled) props.onFind(query);
            }
          }}
          placeholder="Suchtext"
        />
      </div>
      <div className="n-field">
        <label htmlFor="nt-repl">Ersetzen durch</label>
        <input id="nt-repl" className="n-input" value={replacement} onChange={(e) => setReplacement(e.target.value)} placeholder="Neuer Text" />
      </div>
      <div className="n-row">
        <button type="button" className="n-btn primary" disabled={disabled} onClick={() => props.onFind(query)}>
          Weitersuchen
        </button>
        <button type="button" className="n-btn" disabled={disabled} onClick={() => props.onReplace(query, replacement)}>
          Ersetzen
        </button>
        <button type="button" className="n-btn" disabled={disabled} onClick={() => props.onReplaceAll(query, replacement)}>
          Alle ersetzen
        </button>
      </div>
      <div className="n-muted n-small" aria-live="polite">
        {props.status || 'Die Suche startet ab der aktuellen Schreibmarke und läuft am Dokumentende weiter.'}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Tabelle einfügen                                                    */
/* ------------------------------------------------------------------ */

export function TableDialog(props: { onInsert: (rows: number, cols: number) => void; onClose: () => void }) {
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(3);
  return (
    <Modal
      title="Tabelle einfügen"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="n-btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button
            type="button"
            className="n-btn primary"
            onClick={() => props.onInsert(Math.min(200, Math.max(1, rows)), Math.min(30, Math.max(1, cols)))}
          >
            Einfügen
          </button>
        </>
      }
    >
      <div className="nero-grid-2">
        <div className="n-field">
          <label htmlFor="nt-rows">Zeilen</label>
          <input id="nt-rows" className="n-input" type="number" min={1} max={200} value={rows} onChange={(e) => setRows(Number(e.target.value))} />
        </div>
        <div className="n-field">
          <label htmlFor="nt-cols">Spalten</label>
          <input id="nt-cols" className="n-input" type="number" min={1} max={30} value={cols} onChange={(e) => setCols(Number(e.target.value))} />
        </div>
      </div>
      <p className="n-muted n-small" style={{ margin: 0 }}>
        Nach dem Einfügen können Sie Zeilen und Spalten über die Tabellenwerkzeuge in der Statusleiste bearbeiten.
      </p>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Kommentar                                                           */
/* ------------------------------------------------------------------ */

export function CommentDialog(props: {
  quote: string;
  defaultAuthor: string;
  onSave: (author: string, text: string) => void;
  onClose: () => void;
}) {
  const [author, setAuthor] = useState(props.defaultAuthor || '');
  const [text, setText] = useState('');
  const areaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    areaRef.current?.focus();
  }, []);
  return (
    <Modal
      title="Kommentar hinzufügen"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="n-btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button type="button" className="n-btn primary" disabled={!text.trim()} onClick={() => props.onSave(author, text)}>
            Kommentar speichern
          </button>
        </>
      }
    >
      {props.quote && (
        <div className="nero-quote-box">
          <span className="n-small n-muted">Markierter Text:</span>
          <div>„{props.quote.length > 240 ? props.quote.slice(0, 240) + '…' : props.quote}“</div>
        </div>
      )}
      <div className="n-field">
        <label htmlFor="nt-c-author">Name</label>
        <input id="nt-c-author" className="n-input" value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Ihr Name" />
      </div>
      <div className="n-field">
        <label htmlFor="nt-c-text">Kommentar</label>
        <textarea id="nt-c-text" ref={areaRef} className="n-textarea" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ihr Kommentar zum markierten Text" />
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Autosave wiederherstellen                                           */
/* ------------------------------------------------------------------ */

export function RestoreDialog(props: {
  items: AutosaveInfo[];
  onRestore: (docId: string) => void;
  onDelete: (docId: string) => void;
  onClose: () => void;
}) {
  return (
    <Modal
      title="Automatisch gespeicherte Dokumente"
      onClose={props.onClose}
      footer={
        <button type="button" className="n-btn" onClick={props.onClose}>
          Neu beginnen
        </button>
      }
    >
      {props.items.length === 0 ? (
        <div className="n-empty">
          <Clock size={28} />
          <div>Keine automatisch gespeicherten Dokumente vorhanden.</div>
        </div>
      ) : (
        <div className="n-col">
          {props.items.map((item) => (
            <div key={item.docId} className="nero-autosave-row n-card">
              <div className="n-grow">
                <div style={{ fontWeight: 600 }}>{item.name}</div>
                <div className="n-small n-muted">
                  {formatDate(item.updatedAt)} · {Math.max(1, Math.round(item.size / 1024))} KB
                </div>
              </div>
              <button type="button" className="n-btn sm primary" onClick={() => props.onRestore(item.docId)}>
                <RotateCcw size={13} /> Wiederherstellen
              </button>
              <button type="button" className="n-btn sm danger icon" title="Autosave löschen" onClick={() => props.onDelete(item.docId)}>
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
