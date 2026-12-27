import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  Check,
  FileText,
  KeyRound,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import { passwordStrength } from '@nero/platform';
import { Modal } from './Dialogs';
import type { CitationStyle, CustomStyle, DocProtection, SourceType, StorySource, StyleProps } from '../core/model';
import { BUILT_IN_STYLES, STYLE_PRESET_COLORS } from '../core/styles';
import { DOCUMENT_TEMPLATES } from '../core/templates';
import type { AccessibilityIssue, ReadabilityStats } from '../core/analysis';
import { MERGE_HELP_TEXT, applyMergeFields, extractMergeFields, mergeAllDocument, parseRecipients, recipientLabel, type MergeRecipient } from '../core/mailmerge';
import { localId, plainTextFromHtml } from '../core/model';

/* ------------------------------------------------------------------ */
/* Passwort-Dialoge                                                    */
/* ------------------------------------------------------------------ */

export function UnlockDialog(props: {
  title: string;
  hint: string;
  error?: string;
  busy?: boolean;
  onUnlock: (password: string) => void;
  onCancel: () => void;
}) {
  const [password, setPassword] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  return (
    <Modal
      title={props.title}
      onClose={props.onCancel}
      footer={
        <>
          <button type="button" className="n-btn" onClick={props.onCancel}>
            Abbrechen
          </button>
          <button
            type="button"
            className="n-btn primary"
            disabled={!password || props.busy}
            onClick={() => props.onUnlock(password)}
          >
            <Unlock size={14} /> {props.busy ? 'Entsperren …' : 'Entsperren'}
          </button>
        </>
      }
    >
      <form
        className="n-col"
        style={{ gap: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (password && !props.busy) props.onUnlock(password);
        }}
      >
        <p className="n-muted n-small" style={{ margin: 0 }}>
          {props.hint}
        </p>
        <div className="n-field">
          <label htmlFor="nt-unlock-pw">Passwort</label>
          <input
            id="nt-unlock-pw"
            ref={inputRef}
            type="password"
            className="n-input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="off"
          />
        </div>
        {props.error && (
          <div className="n-badge err" role="alert" style={{ whiteSpace: 'normal', padding: '6px 10px' }}>
            {props.error}
          </div>
        )}
        <button type="submit" style={{ display: 'none' }} aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

export interface ProtectOptions {
  readOnly: boolean;
  /** Neues Passwort zum Verschlüsseln beim Speichern; leer = bestehendes beibehalten bzw. keine Verschlüsselung. */
  password: string;
  encrypt: boolean;
  removeEncryption: boolean;
  /** Neues Entsperr-Passwort für den Schreibschutz; leer = unverändert. */
  unlockPassword: string;
  removeUnlock: boolean;
}

export function ProtectDialog(props: {
  protection: DocProtection;
  encrypted: boolean;
  onApply: (opts: ProtectOptions) => void;
  onClose: () => void;
}) {
  const [readOnly, setReadOnly] = useState(props.protection.readOnly);
  const [encrypt, setEncrypt] = useState(props.encrypted);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [removeUnlock, setRemoveUnlock] = useState(false);
  const [error, setError] = useState('');
  const strength = useMemo(() => passwordStrength(password), [password]);

  const apply = () => {
    if (encrypt) {
      if (password && password !== repeat) {
        setError('Die Passwörter stimmen nicht überein.');
        return;
      }
      if (!password && !props.encrypted) {
        setError('Bitte ein Passwort für die Verschlüsselung eingeben.');
        return;
      }
    }
    if (!readOnly && !props.protection.readOnly && !encrypt && !props.encrypted) {
      setError('Es ist keine Schutzfunktion ausgewählt.');
      return;
    }
    setError('');
    props.onApply({
      readOnly,
      password,
      encrypt,
      removeEncryption: !encrypt && props.encrypted,
      unlockPassword,
      removeUnlock,
    });
  };

  return (
    <Modal
      title="Dokumentenschutz"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="n-btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button type="button" className="n-btn primary" onClick={apply}>
            <ShieldCheck size={14} /> Schutz übernehmen
          </button>
        </>
      }
    >
      <div className="n-col" style={{ gap: 14 }}>
        <div className="nero-protect-info n-card">
          <Lock size={16} />
          <div className="n-small">
            {props.encrypted
              ? 'Das Dokument ist aktuell mit einem Passwort verschlüsselt (AES-256-GCM). Der Inhalt ist nur mit dem Passwort lesbar.'
              : 'Verschlüsseln Sie das Dokument beim Speichern mit einem Passwort oder sperren Sie die Bearbeitung (Schreibschutz).'}
          </div>
        </div>

        <div className="n-field">
          <label className="n-row n-small" style={{ gap: 8 }}>
            <input type="checkbox" checked={encrypt} onChange={(e) => setEncrypt(e.target.checked)} />
            Beim Speichern mit Passwort verschlüsseln (starker Schutz)
          </label>
        </div>
        {encrypt && (
          <div className="nero-grid-2">
            <div className="n-field">
              <label htmlFor="nt-prot-pw">
                {props.encrypted ? 'Neues Passwort (leer = bisheriges behalten)' : 'Passwort'}
              </label>
              <input
                id="nt-prot-pw"
                type="password"
                className="n-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
              />
            </div>
            <div className="n-field">
              <label htmlFor="nt-prot-pw2">Passwort wiederholen</label>
              <input
                id="nt-prot-pw2"
                type="password"
                className="n-input"
                value={repeat}
                onChange={(e) => setRepeat(e.target.value)}
                autoComplete="new-password"
              />
            </div>
            {password && (
              <div className="n-small n-muted" style={{ gridColumn: '1 / -1' }}>
                Passwortstärke: <strong>{strength.label}</strong>
                {strength.issues.length > 0 && <> · {strength.issues[0]}</>}
                <div className="nero-strength-bar" aria-hidden="true">
                  <span style={{ width: `${(strength.score + 1) * 20}%` }} />
                </div>
              </div>
            )}
          </div>
        )}
        {props.encrypted && encrypt && (
          <p className="n-small n-muted" style={{ margin: 0 }}>
            Hinweis: Verschlüsselte Dokumente werden nicht automatisch gespeichert, damit kein ungeschützter Zwischenstand entsteht.
          </p>
        )}

        <div className="n-field">
          <label className="n-row n-small" style={{ gap: 8 }}>
            <input type="checkbox" checked={readOnly} onChange={(e) => setReadOnly(e.target.checked)} />
            Schreibschutz aktivieren (Dokument nur lesen, bis entsperrt)
          </label>
        </div>
        {readOnly && (
          <div className="n-field">
            <label htmlFor="nt-prot-unlock">Optionales Entsperr-Passwort für den Schreibschutz (leer = ohne Passwort entsperrbar)</label>
            <input
              id="nt-prot-unlock"
              type="password"
              className="n-input"
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
              autoComplete="new-password"
              disabled={removeUnlock}
            />
            {props.protection.unlockHash && (
              <label className="n-row n-small" style={{ gap: 8, marginTop: 6 }}>
                <input type="checkbox" checked={removeUnlock} onChange={(e) => setRemoveUnlock(e.target.checked)} />
                Bestehendes Entsperr-Passwort entfernen
              </label>
            )}
          </div>
        )}

        {error && (
          <div className="n-badge err" role="alert" style={{ whiteSpace: 'normal', padding: '6px 10px' }}>
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Einfügen: Fußnote, Beschriftung, Hyperlink                         */
/* ------------------------------------------------------------------ */

export function FootnoteDialog(props: {
  onInsert: (kind: 'foot' | 'end', text: string) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<'foot' | 'end'>('foot');
  const [text, setText] = useState('');
  return (
    <Modal
      title="Fuß- oder Endnote einfügen"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="n-btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button type="button" className="n-btn primary" disabled={!text.trim()} onClick={() => props.onInsert(kind, text)}>
            Einfügen
          </button>
        </>
      }
    >
      <div className="n-col" style={{ gap: 12 }}>
        <div className="n-field">
          <label htmlFor="nt-fn-kind">Art der Note</label>
          <select id="nt-fn-kind" className="n-select" value={kind} onChange={(e) => setKind(e.target.value as 'foot' | 'end')}>
            <option value="foot">Fußnote (am Ende der Seite)</option>
            <option value="end">Endnote (am Ende des Dokuments)</option>
          </select>
        </div>
        <div className="n-field">
          <label htmlFor="nt-fn-text">Notentext</label>
          <textarea
            id="nt-fn-text"
            className="n-textarea"
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Erläuterung, Quellenangabe oder Anmerkung"
            autoFocus
          />
        </div>
        <p className="n-small n-muted" style={{ margin: 0 }}>
          Die Nummerierung erfolgt automatisch in der Reihenfolge der Noten im Dokument. Fußnoten erscheinen in Vorschau und PDF am
          unteren Seitenrand, Endnoten am Dokumentende. In DOCX werden Fußnoten als echte Word-Fußnoten exportiert.
        </p>
      </div>
    </Modal>
  );
}

export function CaptionDialog(props: {
  onInsert: (kind: 'figure' | 'table', text: string) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<'figure' | 'table'>('figure');
  const [text, setText] = useState('');
  return (
    <Modal
      title="Beschriftung einfügen"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="n-btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button type="button" className="n-btn primary" disabled={!text.trim()} onClick={() => props.onInsert(kind, text)}>
            Beschriftung einfügen
          </button>
        </>
      }
    >
      <div className="n-col" style={{ gap: 12 }}>
        <div className="n-field">
          <label htmlFor="nt-cap-kind">Beschriftung für</label>
          <select id="nt-cap-kind" className="n-select" value={kind} onChange={(e) => setKind(e.target.value as 'figure' | 'table')}>
            <option value="figure">Abbildung</option>
            <option value="table">Tabelle</option>
          </select>
        </div>
        <div className="n-field">
          <label htmlFor="nt-cap-text">Beschriftungstext</label>
          <input
            id="nt-cap-text"
            className="n-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="z. B. Umsatzentwicklung 2024"
            autoFocus
          />
        </div>
        <p className="n-small n-muted" style={{ margin: 0 }}>
          Die Beschriftung wird automatisch nummeriert („Abbildung 1: …“, „Tabelle 1: …“). Verzeichnisse unter „Extras → Verzeichnisse“
          aktualisieren sich beim Öffnen der Vorschau bzw. beim Export.
        </p>
      </div>
    </Modal>
  );
}

export function LinkDialog(props: {
  selectedText: string;
  onInsert: (text: string, url: string) => string | null;
  onClose: () => void;
}) {
  const [text, setText] = useState(props.selectedText);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  return (
    <Modal
      title="Hyperlink einfügen"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="n-btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button
            type="button"
            className="n-btn primary"
            disabled={!url.trim()}
            onClick={() => {
              const err = props.onInsert(text, url);
              if (err) setError(err);
            }}
          >
            Einfügen
          </button>
        </>
      }
    >
      <div className="n-col" style={{ gap: 12 }}>
        <div className="n-field">
          <label htmlFor="nt-link-text">Anzeigetext</label>
          <input id="nt-link-text" className="n-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="z. B. Nero-Website" />
        </div>
        <div className="n-field">
          <label htmlFor="nt-link-url">Ziel-Adresse</label>
          <input
            id="nt-link-url"
            className="n-input"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://…, mailto:… oder #"
            autoFocus
          />
        </div>
        {error && (
          <div className="n-badge err" role="alert" style={{ whiteSpace: 'normal', padding: '6px 10px' }}>
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Formatvorlagen                                                      */
/* ------------------------------------------------------------------ */

export function StylesDialog(props: {
  customStyles: CustomStyle[];
  onApplyStyle: (id: string) => void;
  onCreateStyle: (name: string, baseId: string, props: StyleProps) => void;
  onDeleteStyle: (id: string) => void;
  getCurrentProps: () => StyleProps;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [baseId, setBaseId] = useState('normal');
  const [styleProps, setStyleProps] = useState<StyleProps>({});
  const update = (patch: Partial<StyleProps>) => setStyleProps((p) => ({ ...p, ...patch }));
  const [msg, setMsg] = useState('');

  const create = () => {
    if (!name.trim()) {
      setMsg('Bitte einen Namen für die eigene Formatvorlage eingeben.');
      return;
    }
    props.onCreateStyle(name.trim(), baseId, styleProps);
    setName('');
    setMsg('Formatvorlage gespeichert.');
  };

  return (
    <Modal
      title="Formatvorlagen"
      onClose={props.onClose}
      wide
      footer={
        <button type="button" className="n-btn" onClick={props.onClose}>
          Schließen
        </button>
      }
    >
      <div className="n-col" style={{ gap: 14 }}>
        <div>
          <div className="n-label" style={{ marginBottom: 6 }}>
            Eingebaute Vorlagen (auf markierten Absatz anwenden)
          </div>
          <div className="nero-style-grid">
            {BUILT_IN_STYLES.map((s) => (
              <button key={s.id} type="button" className="n-btn nero-style-btn" onClick={() => props.onApplyStyle(s.id)} title={s.description}>
                <span className="nero-style-sample">
                  {s.id === 'title' ? 'Titel' : s.id === 'subtitle' ? 'Untertitel' : s.id === 'heading1' ? 'Überschrift 1' : s.id === 'heading2' ? 'Überschrift 2' : s.id === 'heading3' ? 'Überschrift 3' : s.id === 'quote' ? 'Zitat' : s.id === 'code' ? 'Code' : 'Fließtext'}
                </span>
                <span className="n-small n-muted">{s.name}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="n-label" style={{ marginBottom: 6 }}>
            Eigene Formatvorlagen ({props.customStyles.length})
          </div>
          {props.customStyles.length === 0 ? (
            <div className="n-small n-muted">Noch keine eigenen Formatvorlagen. Legen Sie unten eine an.</div>
          ) : (
            <div className="n-col" style={{ gap: 6 }}>
              {props.customStyles.map((s) => (
                <div key={s.id} className="n-row" style={{ gap: 8 }}>
                  <button type="button" className="n-btn sm" onClick={() => props.onApplyStyle(s.id)}>
                    <Check size={13} /> {s.name} anwenden
                  </button>
                  <span className="n-small n-muted">{Object.entries(s.props).map(([k, v]) => `${k}: ${v}`).join(' · ') || 'keine Eigenschaften'}</span>
                  <span className="n-grow" />
                  <button type="button" className="n-btn sm danger icon" title="Vorlage löschen" onClick={() => props.onDeleteStyle(s.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="n-card n-col" style={{ gap: 10 }}>
          <div className="n-row" style={{ justifyContent: 'space-between' }}>
            <strong>Neue eigene Formatvorlage</strong>
            <button
              type="button"
              className="n-btn sm"
              onClick={() => {
                setStyleProps(props.getCurrentProps());
                setMsg('Eigenschaften des aktuellen Absatzes übernommen.');
              }}
            >
              Aus aktuellem Absatz übernehmen
            </button>
          </div>
          <div className="nero-grid-2">
            <div className="n-field">
              <label htmlFor="nt-st-name">Name</label>
              <input id="nt-st-name" className="n-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Hinweisbox" />
            </div>
            <div className="n-field">
              <label htmlFor="nt-st-base">Basiert auf</label>
              <select id="nt-st-base" className="n-select" value={baseId} onChange={(e) => setBaseId(e.target.value)}>
                <option value="normal">Standard</option>
                {BUILT_IN_STYLES.filter((s) => s.id !== 'normal').map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                {props.customStyles.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="n-field">
              <label htmlFor="nt-st-size">Schriftgröße (px, leer = Standard)</label>
              <input id="nt-st-size" className="n-input" value={styleProps.fontSize ?? ''} onChange={(e) => update({ fontSize: e.target.value })} placeholder="14" />
            </div>
            <div className="n-field">
              <label htmlFor="nt-st-weight">Schriftstil</label>
              <select
                id="nt-st-weight"
                className="n-select"
                value={styleProps.fontWeight === 'bold' ? (styleProps.fontStyle === 'italic' ? 'bold-italic' : 'bold') : styleProps.fontStyle === 'italic' ? 'italic' : 'normal'}
                onChange={(e) => {
                  const v = e.target.value;
                  update({ fontWeight: v === 'bold' || v === 'bold-italic' ? 'bold' : 'normal', fontStyle: v === 'italic' || v === 'bold-italic' ? 'italic' : 'normal' });
                }}
              >
                <option value="normal">Normal</option>
                <option value="bold">Fett</option>
                <option value="italic">Kursiv</option>
                <option value="bold-italic">Fett kursiv</option>
              </select>
            </div>
            <div className="n-field">
              <label htmlFor="nt-st-color">Textfarbe</label>
              <div className="n-row" style={{ gap: 6 }}>
                <input
                  id="nt-st-color"
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(styleProps.color ?? '') ? (styleProps.color as string) : '#11261a'}
                  onChange={(e) => update({ color: e.target.value })}
                  style={{ width: 44, height: 30, padding: 2, background: 'transparent', border: '1px solid var(--line2)', borderRadius: 8 }}
                />
                {STYLE_PRESET_COLORS.slice(0, 5).map((c) => (
                  <button key={c} type="button" className="nero-color-dot" style={{ background: c }} title={c} onClick={() => update({ color: c })} />
                ))}
              </div>
            </div>
            <div className="n-field">
              <label htmlFor="nt-st-align">Ausrichtung</label>
              <select id="nt-st-align" className="n-select" value={styleProps.textAlign ?? ''} onChange={(e) => update({ textAlign: (e.target.value || undefined) as StyleProps['textAlign'] })}>
                <option value="">Standard</option>
                <option value="left">Links</option>
                <option value="center">Zentriert</option>
                <option value="right">Rechts</option>
                <option value="justify">Blocksatz</option>
              </select>
            </div>
            <div className="n-field">
              <label htmlFor="nt-st-mt">Abstand oben (px)</label>
              <input id="nt-st-mt" className="n-input" value={styleProps.marginTop ?? ''} onChange={(e) => update({ marginTop: e.target.value })} placeholder="0" />
            </div>
            <div className="n-field">
              <label htmlFor="nt-st-mb">Abstand unten (px)</label>
              <input id="nt-st-mb" className="n-input" value={styleProps.marginBottom ?? ''} onChange={(e) => update({ marginBottom: e.target.value })} placeholder="8" />
            </div>
            <div className="n-field">
              <label htmlFor="nt-st-lh">Zeilenabstand</label>
              <input id="nt-st-lh" className="n-input" value={styleProps.lineHeight ?? ''} onChange={(e) => update({ lineHeight: e.target.value })} placeholder="1.5" />
            </div>
            <div className="n-field">
              <label htmlFor="nt-st-bg">Hintergrundfarbe</label>
              <div className="n-row" style={{ gap: 6 }}>
                <input
                  id="nt-st-bg"
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(styleProps.backgroundColor ?? '') ? (styleProps.backgroundColor as string) : '#ffffff'}
                  onChange={(e) => update({ backgroundColor: e.target.value })}
                  style={{ width: 44, height: 30, padding: 2, background: 'transparent', border: '1px solid var(--line2)', borderRadius: 8 }}
                />
                <button type="button" className="n-btn sm ghost" onClick={() => update({ backgroundColor: '' })}>
                  Keine
                </button>
              </div>
            </div>
          </div>
          <div className="n-row">
            <button type="button" className="n-btn primary" onClick={create}>
              <Plus size={14} /> Als eigene Vorlage speichern
            </button>
            <span className="n-small n-muted">{msg}</span>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Vorlagen                                                            */
/* ------------------------------------------------------------------ */

export function TemplatesDialog(props: { onPick: (id: string) => void; onClose: () => void }) {
  return (
    <Modal title="Neues Dokument aus Vorlage" onClose={props.onClose} wide footer={<button type="button" className="n-btn" onClick={props.onClose}>Abbrechen</button>}>
      <div className="nero-template-grid">
        {DOCUMENT_TEMPLATES.map((t) => (
          <button key={t.id} type="button" className="nero-template-card n-card" onClick={() => props.onPick(t.id)}>
            <div className="n-row" style={{ justifyContent: 'space-between' }}>
              <strong>{t.name}</strong>
              <span className="n-badge">{t.category}</span>
            </div>
            <p className="n-small n-muted" style={{ margin: 0 }}>{t.description}</p>
            <span className="n-small n-accent">Vorlage verwenden →</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Quellen und Zitate                                                  */
/* ------------------------------------------------------------------ */

const EMPTY_SOURCE_FORM = {
  type: 'book' as SourceType,
  authors: '',
  year: '',
  title: '',
  container: '',
  publisher: '',
  place: '',
  edition: '',
  pages: '',
  url: '',
  accessed: '',
};

export function SourcesDialog(props: {
  sources: StorySource[];
  style: CitationStyle;
  onChange: (sources: StorySource[], style: CitationStyle) => void;
  onInsertCitation: (source: StorySource, locator: string) => void;
  onInsertBibliography: () => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState({ ...EMPTY_SOURCE_FORM });
  const [locator, setLocator] = useState('');
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof EMPTY_SOURCE_FORM>) => setForm((f) => ({ ...f, ...patch }));

  const add = () => {
    if (!form.title.trim()) {
      setError('Bitte mindestens einen Titel angeben.');
      return;
    }
    if (!form.authors.trim() && !form.year.trim()) {
      setError('Bitte Autor oder Jahr angeben.');
      return;
    }
    const source: StorySource = {
      id: localId('quelle'),
      type: form.type,
      authors: form.authors.split(/;|\bund\b/i).map((a) => a.trim()).filter(Boolean),
      year: form.year.trim(),
      title: form.title.trim(),
      container: form.container.trim() || undefined,
      publisher: form.publisher.trim() || undefined,
      place: form.place.trim() || undefined,
      edition: form.edition.trim() || undefined,
      pages: form.pages.trim() || undefined,
      url: form.url.trim() || undefined,
      accessed: form.accessed.trim() || undefined,
    };
    props.onChange([...props.sources, source], props.style);
    setForm({ ...EMPTY_SOURCE_FORM });
    setError('');
  };

  return (
    <Modal
      title="Quellenverwaltung & Zitate"
      onClose={props.onClose}
      wide
      footer={
        <>
          <button type="button" className="n-btn" onClick={props.onClose}>
            Schließen
          </button>
          <button type="button" className="n-btn primary" disabled={props.sources.length === 0} onClick={props.onInsertBibliography}>
            <BookMarked size={14} /> Literaturverzeichnis einfügen
          </button>
        </>
      }
    >
      <div className="n-col" style={{ gap: 14 }}>
        <div className="n-row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <div className="n-field" style={{ minWidth: 220 }}>
            <label htmlFor="nt-cite-style">Zitierstil</label>
            <select id="nt-cite-style" className="n-select" value={props.style} onChange={(e) => props.onChange(props.sources, e.target.value as CitationStyle)}>
              <option value="apa">APA (Autor, Jahr)</option>
              <option value="mla">MLA (Autor Seite)</option>
              <option value="chicago">Chicago (Autor Jahr, Seite)</option>
            </select>
          </div>
          <div className="n-field" style={{ minWidth: 180 }}>
            <label htmlFor="nt-cite-locator">Seitenzahl / Fundstelle (optional)</label>
            <input id="nt-cite-locator" className="n-input" value={locator} onChange={(e) => setLocator(e.target.value)} placeholder="z. B. 45" />
          </div>
        </div>

        <div>
          <div className="n-label" style={{ marginBottom: 6 }}>
            Vorhandene Quellen ({props.sources.length})
          </div>
          {props.sources.length === 0 ? (
            <div className="n-small n-muted">Noch keine Quellen. Fügen Sie unten eine Quelle hinzu.</div>
          ) : (
            <div className="n-col" style={{ gap: 6 }}>
              {props.sources.map((s) => (
                <div key={s.id} className="n-card n-row" style={{ gap: 8, padding: '8px 10px', alignItems: 'center' }}>
                  <div className="n-grow" style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{s.authors.join('; ') || 'Ohne Autor'} ({s.year || 'o. J.'}) · {s.title}</div>
                    <div className="n-small n-muted">{[s.type === 'book' ? 'Buch' : s.type === 'article' ? 'Artikel' : s.type === 'web' ? 'Webseite' : 'Buchkapitel', s.container, s.publisher, s.place].filter(Boolean).join(' · ')}</div>
                  </div>
                  <button type="button" className="n-btn sm primary" onClick={() => props.onInsertCitation(s, locator)}>
                    Zitat einfügen
                  </button>
                  <button
                    type="button"
                    className="n-btn sm danger icon"
                    title="Quelle löschen"
                    onClick={() => props.onChange(props.sources.filter((x) => x.id !== s.id), props.style)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="n-card n-col" style={{ gap: 10 }}>
          <strong>Neue Quelle anlegen</strong>
          <div className="nero-grid-3">
            <div className="n-field">
              <label htmlFor="nt-src-type">Art</label>
              <select id="nt-src-type" className="n-select" value={form.type} onChange={(e) => set({ type: e.target.value as SourceType })}>
                <option value="book">Buch</option>
                <option value="article">Zeitschriftenartikel</option>
                <option value="chapter">Buchkapitel</option>
                <option value="web">Webseite</option>
              </select>
            </div>
            <div className="n-field">
              <label htmlFor="nt-src-authors">Autor(en) – mit ; trennen</label>
              <input id="nt-src-authors" className="n-input" value={form.authors} onChange={(e) => set({ authors: e.target.value })} placeholder="Anna Müller; Ben Schmidt" />
            </div>
            <div className="n-field">
              <label htmlFor="nt-src-year">Jahr</label>
              <input id="nt-src-year" className="n-input" value={form.year} onChange={(e) => set({ year: e.target.value })} placeholder="2024" />
            </div>
            <div className="n-field" style={{ gridColumn: '1 / span 2' }}>
              <label htmlFor="nt-src-title">Titel</label>
              <input id="nt-src-title" className="n-input" value={form.title} onChange={(e) => set({ title: e.target.value })} />
            </div>
            <div className="n-field">
              <label htmlFor="nt-src-container">Sammelwerk / Zeitschrift / Website</label>
              <input id="nt-src-container" className="n-input" value={form.container} onChange={(e) => set({ container: e.target.value })} />
            </div>
            <div className="n-field">
              <label htmlFor="nt-src-publisher">Verlag</label>
              <input id="nt-src-publisher" className="n-input" value={form.publisher} onChange={(e) => set({ publisher: e.target.value })} />
            </div>
            <div className="n-field">
              <label htmlFor="nt-src-place">Ort</label>
              <input id="nt-src-place" className="n-input" value={form.place} onChange={(e) => set({ place: e.target.value })} />
            </div>
            <div className="n-field">
              <label htmlFor="nt-src-edition">Auflage / Band / Heft</label>
              <input id="nt-src-edition" className="n-input" value={form.edition} onChange={(e) => set({ edition: e.target.value })} />
            </div>
            <div className="n-field">
              <label htmlFor="nt-src-pages">Seiten</label>
              <input id="nt-src-pages" className="n-input" value={form.pages} onChange={(e) => set({ pages: e.target.value })} placeholder="45-60" />
            </div>
            <div className="n-field">
              <label htmlFor="nt-src-accessed">Zugriff am</label>
              <input id="nt-src-accessed" className="n-input" value={form.accessed} onChange={(e) => set({ accessed: e.target.value })} placeholder="27.12.2026" />
            </div>
            <div className="n-field" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="nt-src-url">URL (bei Webseiten/Artikeln)</label>
              <input id="nt-src-url" className="n-input" value={form.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://…" />
            </div>
          </div>
          {error && <div className="n-badge err" style={{ whiteSpace: 'normal', padding: '6px 10px' }}>{error}</div>}
          <div className="n-row">
            <button type="button" className="n-btn primary" onClick={add}>
              <Plus size={14} /> Quelle hinzufügen
            </button>
            <span className="n-small n-muted">Zitate werden an der Schreibmarke eingefügt. Das Literaturverzeichnis wird alphabetisch sortiert.</span>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Vergleich / Zusammenführen                                          */
/* ------------------------------------------------------------------ */

export function CompareDialog(props: {
  onCompare: () => Promise<string>;
  onMerge: () => Promise<string>;
  onClose: () => void;
}) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (mode: 'compare' | 'merge') => {
    setBusy(true);
    setStatus(mode === 'compare' ? 'Vergleiche Dokumente …' : 'Führe Dokumente zusammen …');
    try {
      const res = mode === 'compare' ? await props.onCompare() : await props.onMerge();
      setStatus(res);
    } catch (e) {
      setStatus(`Fehler: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Dokumente vergleichen und zusammenführen"
      onClose={props.onClose}
      footer={
        <button type="button" className="n-btn" onClick={props.onClose}>
          Schließen
        </button>
      }
    >
      <div className="n-col" style={{ gap: 12 }}>
        <p className="n-small n-muted" style={{ margin: 0 }}>
          Wählen Sie ein zweites Dokument (.nerotext, .docx, .odt, .rtf, .html, .txt, .md). Beim <strong>Vergleich</strong> wird das
          aktuelle Dokument durch ein Ergebnis mit Änderungsverfolgung ersetzt: Änderungen erscheinen als Einfügung (grün) und Löschung
          (rot) und können im Bereich „Änderungen“ angenommen oder abgelehnt werden. Beim <strong>Zusammenführen</strong> wird das gewählte
          Dokument an das aktuelle angehängt (mit Seitenumbruch).
        </p>
        <div className="n-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="n-btn" disabled={busy} onClick={() => void run('compare')}>
            <FileText size={14} /> Datei wählen &amp; vergleichen
          </button>
          <button type="button" className="n-btn" disabled={busy} onClick={() => void run('merge')}>
            <Plus size={14} /> Datei wählen &amp; zusammenführen
          </button>
        </div>
        {status && <div className="n-card n-small" aria-live="polite">{status}</div>}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Lesbarkeit / Statistik                                              */
/* ------------------------------------------------------------------ */

export function StatsDialog(props: { stats: ReadabilityStats; onRecheck: () => void; onClose: () => void }) {
  const s = props.stats;
  return (
    <Modal
      title="Dokumentstatistik & Lesbarkeit"
      onClose={props.onClose}
      wide
      footer={
        <>
          <button type="button" className="n-btn" onClick={props.onRecheck}>
            Aktualisieren
          </button>
          <button type="button" className="n-btn primary" onClick={props.onClose}>
            Schließen
          </button>
        </>
      }
    >
      <div className="n-col" style={{ gap: 12 }}>
        <div className="nero-stat-grid">
          {[
            ['Wörter', String(s.words)],
            ['Zeichen (mit Leerzeichen)', String(s.chars)],
            ['Zeichen (ohne Leerzeichen)', String(s.charsNoSpaces)],
            ['Sätze', String(s.sentences)],
            ['Absätze', String(s.paragraphs)],
            ['Silben (geschätzt)', String(s.syllables)],
            ['Eindeutige Wörter', String(s.uniqueWords)],
            ['Ø Wörter pro Satz', String(s.avgWordsPerSentence)],
            ['Ø Silben pro Wort', String(s.avgSyllablesPerWord)],
            ['Lesbarkeit (Flesch)', `${s.flesch} · ${s.fleschLabel}`],
            ['Lesezeit (200 W/min)', s.words ? `${s.readingMinutes} Min.` : '–'],
            ['Sprechdauer (130 W/min)', s.words ? `${s.speakingMinutes} Min.` : '–'],
          ].map(([label, value]) => (
            <div key={label} className="n-card nero-stat-card">
              <div className="n-small n-muted">{label}</div>
              <div className="nero-stat-value">{value}</div>
            </div>
          ))}
        </div>
        <p className="n-small n-muted" style={{ margin: 0 }}>
          Der Flesch-Wert (deutsch) bewertet die Verständlichkeit anhand von Satzlänge und Silbenzahl je Wort (0 = sehr schwer,
          100 = sehr leicht). Die Silbenzählung ist eine Näherung für deutsche und englische Texte.
        </p>
      </div>
    </Modal>
  );
}

export function AccessibilityDialog(props: {
  issues: AccessibilityIssue[];
  onRecheck: () => void;
  onClose: () => void;
}) {
  const errors = props.issues.filter((i) => i.severity === 'error').length;
  const warnings = props.issues.filter((i) => i.severity === 'warning').length;
  return (
    <Modal
      title="Barrierefreiheitsprüfung"
      onClose={props.onClose}
      wide
      footer={
        <>
          <button type="button" className="n-btn" onClick={props.onRecheck}>
            Erneut prüfen
          </button>
          <button type="button" className="n-btn primary" onClick={props.onClose}>
            Schließen
          </button>
        </>
      }
    >
      <div className="n-col" style={{ gap: 10 }}>
        <div className="n-row" style={{ gap: 8 }}>
          <span className={`n-badge ${errors ? 'err' : 'ok'}`}>{errors} Fehler</span>
          <span className={`n-badge ${warnings ? 'warn' : 'ok'}`}>{warnings} Warnungen</span>
          <span className="n-badge">{props.issues.length} Hinweise gesamt</span>
        </div>
        {props.issues.length === 0 ? (
          <div className="n-empty">
            <ShieldCheck size={26} />
            <div className="n-small">Keine Probleme gefunden: Bilder haben Alternativtexte, Überschriften sind sauber gegliedert, Tabellen haben Kopfzeilen und Links beschreiben ihr Ziel.</div>
          </div>
        ) : (
          <div className="n-col" style={{ gap: 6 }}>
            {props.issues.map((issue, idx) => (
              <div key={idx} className="n-card n-row" style={{ gap: 10, alignItems: 'flex-start', padding: '8px 10px' }}>
                {issue.severity === 'error' ? <AlertTriangle size={15} color="var(--err)" /> : <AlertTriangle size={15} color="var(--warn)" />}
                <div style={{ minWidth: 0 }}>
                  <div>{issue.message}</div>
                  {issue.detail && <div className="n-small n-muted n-mono" style={{ wordBreak: 'break-all' }}>{issue.detail}</div>}
                  <div className="n-small n-muted">Regel: {issue.rule}</div>
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="n-small n-muted" style={{ margin: 0 }}>
          Prüft das Dokument-HTML auf häufige Barrieren (Bild-Alternativen, Überschriftenhierarchie, Tabellen-Kopfzeilen, Linktexte und sehr
          kleine Schriftgrößen). Eine vollständige Prüfung nach WCAG ist nicht enthalten.
        </p>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Serienbrief                                                         */
/* ------------------------------------------------------------------ */

export function MailMergeDialog(props: {
  currentHtml: string;
  onPickList: () => Promise<{ name: string; data: Uint8Array } | null>;
  onApplyThis: (html: string) => void;
  onApplyAll: (html: string) => void;
  onClose: () => void;
}) {
  const [raw, setRaw] = useState('');
  const [listName, setListName] = useState('');
  const [recipients, setRecipients] = useState<MergeRecipient[]>([]);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const fields = useMemo(() => extractMergeFields(props.currentHtml), [props.currentHtml]);
  const preview = recipients[selected] ? plainTextFromHtml(applyMergeFields(props.currentHtml, recipients[selected])) : '';

  const loadRaw = (text: string, name: string) => {
    try {
      const list = parseRecipients(text);
      if (!list.length) throw new Error('Keine Empfänger gefunden.');
      setRecipients(list);
      setSelected(0);
      setListName(name);
      setError('');
      setMsg(`${list.length} Empfänger geladen.`);
    } catch (e) {
      setRecipients([]);
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const pick = async () => {
    const file = await props.onPickList();
    if (!file) return;
    const text = new TextDecoder().decode(file.data);
    setRaw(text);
    loadRaw(text, file.name);
  };

  return (
    <Modal
      title="Serienbrief"
      onClose={props.onClose}
      wide
      footer={
        <>
          <button type="button" className="n-btn" onClick={props.onClose}>
            Schließen
          </button>
          <button
            type="button"
            className="n-btn"
            disabled={!recipients.length}
            onClick={() => {
              const r = recipients[selected];
              if (!r) return;
              props.onApplyThis(applyMergeFields(props.currentHtml, r));
              props.onClose();
            }}
          >
            Diesen Empfänger ins Dokument übernehmen
          </button>
          <button
            type="button"
            className="n-btn primary"
            disabled={!recipients.length}
            onClick={() => {
              props.onApplyAll(mergeAllDocument(props.currentHtml, recipients));
              props.onClose();
            }}
          >
            Alle Empfänger zusammenführen ({recipients.length})
          </button>
        </>
      }
    >
      <div className="n-col" style={{ gap: 12 }}>
        <p className="n-small n-muted" style={{ margin: 0 }}>{MERGE_HELP_TEXT}</p>
        <div className="n-card n-small">
          Erkannte Platzhalter im Dokument: {fields.length ? fields.map((f) => `{{${f}}}`).join(', ') : 'keine (fügen Sie z. B. {{Name}} in den Text ein)'}
        </div>
        <div className="n-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="n-btn" onClick={() => void pick()}>
            CSV-/JSON-Empfängerliste öffnen
          </button>
          <span className="n-small n-muted">{listName ? `Geladen: ${listName}` : 'Keine Datei geladen'}</span>
        </div>
        <div className="n-field">
          <label htmlFor="nt-mm-raw">Oder Empfängerliste einfügen / bearbeiten (CSV mit ; oder JSON)</label>
          <textarea
            id="nt-mm-raw"
            className="n-textarea n-mono"
            rows={4}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder={'Name;Firma;Ort\nMüller;Nero GmbH;Berlin\nSchmidt;Beispiel AG;Hamburg'}
          />
          <div className="n-row" style={{ marginTop: 6 }}>
            <button type="button" className="n-btn sm" disabled={!raw.trim()} onClick={() => loadRaw(raw, 'Eingabe')}>
              Liste übernehmen
            </button>
            {msg && <span className="n-small n-accent">{msg}</span>}
          </div>
        </div>
        {error && <div className="n-badge err" style={{ whiteSpace: 'normal', padding: '6px 10px' }}>{error}</div>}
        {recipients.length > 0 && (
          <>
            <div className="n-field">
              <label htmlFor="nt-mm-recipient">Empfänger ({recipients.length})</label>
              <select id="nt-mm-recipient" className="n-select" value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
                {recipients.map((r, i) => (
                  <option key={i} value={i}>
                    {i + 1}. {recipientLabel(r)}
                  </option>
                ))}
              </select>
            </div>
            <div className="n-field">
              <label>Vorschau</label>
              <pre className="nero-mm-preview n-mono n-small">{preview.slice(0, 2500) || '(leer)'}</pre>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/* Kleine Wiederverwendung für den Lese-Modus-Hinweis */
export function ReadOnlyBanner(props: { onUnlock: () => void }) {
  return (
    <div className="nero-readonly-banner" role="status">
      <Lock size={14} />
      <span>Schreibschutz aktiv – das Dokument ist nur lesbar.</span>
      <button type="button" className="n-btn sm" onClick={props.onUnlock}>
        <KeyRound size={13} /> Bearbeitung entsperren
      </button>
    </div>
  );
}
