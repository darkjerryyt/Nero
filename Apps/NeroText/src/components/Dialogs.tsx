import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Clock, RotateCcw, Trash2, X } from 'lucide-react';
import { formatDate, type AutosaveInfo } from '@nero/platform';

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
