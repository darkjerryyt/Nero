import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArchiveRestore,
  CheckCircle2,
  FileText,
  GraduationCap,
  History,
  Lock,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatDate,
  getSettings,
  passwordStrength,
  updateSettings,
  type NeroTheme,
} from '@nero/platform';
import { flashcardStats, sortStudyQueue } from '../model/flashcards';
import { findPage, findSection, orderedSections } from '../model/notebook';
import {
  useApp,
  currentNotebook,
  currentPage,
} from '../model/store';
import {
  CUSTOM_TEMPLATE_PREFIX,
  PAGE_TEMPLATES,
  applyCustomTemplateToPage,
  applyTemplateToPage,
} from '../model/templates';
import type { Flashcard } from '../model/types';
import { snapshotPage } from '../model/versions';

/* ------------------------------------------------------------------ */
/* Dialog-Kontext: Texteingabe und Bestätigung (ohne window.prompt)     */
/* ------------------------------------------------------------------ */

interface TextRequest {
  title: string;
  label?: string;
  initial?: string;
  placeholder?: string;
  okLabel?: string;
  resolve: (value: string | null) => void;
}

interface ConfirmRequest {
  title: string;
  message: string;
  okLabel?: string;
  danger?: boolean;
  resolve: (value: boolean) => void;
}

interface DialogContextValue {
  askText: (opts: Omit<TextRequest, 'resolve'>) => Promise<string | null>;
  askConfirm: (opts: Omit<ConfirmRequest, 'resolve'>) => Promise<boolean>;
}

const DialogContext = createContext<DialogContextValue | null>(null);

export function useDialogs(): DialogContextValue {
  const ctx = useContext(DialogContext);
  if (!ctx) throw new Error('useDialogs muss innerhalb von DialogProvider verwendet werden');
  return ctx;
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [textReq, setTextReq] = useState<TextRequest | null>(null);
  const [textValue, setTextValue] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const askText = useCallback((opts: Omit<TextRequest, 'resolve'>) => {
    return new Promise<string | null>((resolve) => {
      setTextValue(opts.initial ?? '');
      setTextReq({ ...opts, resolve });
    });
  }, []);

  const askConfirm = useCallback((opts: Omit<ConfirmRequest, 'resolve'>) => {
    return new Promise<boolean>((resolve) => {
      setConfirmReq({ ...opts, resolve });
    });
  }, []);

  const closeText = (value: string | null) => {
    const req = textReq;
    setTextReq(null);
    req?.resolve(value);
  };

  const closeConfirm = (value: boolean) => {
    const req = confirmReq;
    setConfirmReq(null);
    req?.resolve(value);
  };

  return (
    <DialogContext.Provider value={{ askText, askConfirm }}>
      {children}

      {textReq && (
        <div className="n-backdrop" onPointerDown={(e) => e.target === e.currentTarget && closeText(null)}>
          <form
            className="n-dialog nn-dialog-sm"
            onSubmit={(e) => {
              e.preventDefault();
              closeText(textValue);
            }}
          >
            <div className="n-dialog-head">
              <span>{textReq.title}</span>
              <button type="button" className="n-btn icon ghost sm" onClick={() => closeText(null)} aria-label="Schließen">
                <X size={16} />
              </button>
            </div>
            <div className="n-dialog-body">
              <div className="n-field">
                <label htmlFor="nn-prompt-input">{textReq.label ?? 'Name'}</label>
                <input
                  id="nn-prompt-input"
                  className="n-input"
                  autoFocus
                  value={textValue}
                  placeholder={textReq.placeholder}
                  onChange={(e) => setTextValue(e.target.value)}
                  onFocus={(e) => e.target.select()}
                />
              </div>
            </div>
            <div className="n-dialog-foot">
              <button type="button" className="n-btn" onClick={() => closeText(null)}>
                Abbrechen
              </button>
              <button type="submit" className="n-btn primary">
                {textReq.okLabel ?? 'Übernehmen'}
              </button>
            </div>
          </form>
        </div>
      )}

      {confirmReq && (
        <div className="n-backdrop" onPointerDown={(e) => e.target === e.currentTarget && closeConfirm(false)}>
          <div className="n-dialog nn-dialog-sm">
            <div className="n-dialog-head">
              <span>{confirmReq.title}</span>
              <button type="button" className="n-btn icon ghost sm" onClick={() => closeConfirm(false)} aria-label="Schließen">
                <X size={16} />
              </button>
            </div>
            <div className="n-dialog-body">
              <p style={{ margin: 0 }}>{confirmReq.message}</p>
            </div>
            <div className="n-dialog-foot">
              <button type="button" className="n-btn" onClick={() => closeConfirm(false)}>
                Abbrechen
              </button>
              <button
                type="button"
                className={`n-btn ${confirmReq.danger ? 'danger' : 'primary'}`}
                autoFocus
                onClick={() => closeConfirm(true)}
              >
                {confirmReq.okLabel ?? 'OK'}
              </button>
            </div>
          </div>
        </div>
      )}
    </DialogContext.Provider>
  );
}

/* ------------------------------------------------------------------ */
/* Vorlagen-Auswahl (integriert + eigene Vorlagen)                     */
/* ------------------------------------------------------------------ */

export function TemplatePickerDialog({
  mode,
  sectionId,
  parentPageId,
  onClose,
}: {
  mode: 'new' | 'apply';
  sectionId?: string | null;
  parentPageId?: string | null;
  onClose: () => void;
}) {
  const state = useApp();
  const notebook = currentNotebook(state);
  const page = currentPage(state);
  const dialogs = useDialogs();
  const sections = notebook ? orderedSections(notebook.sections) : [];
  const [templateId, setTemplateId] = useState('blank');
  const [title, setTitle] = useState('');
  const [targetSectionId, setTargetSectionId] = useState<string>(
    sectionId ?? state.activeSectionId ?? sections[0]?.section.id ?? '',
  );

  const apply = () => {
    const store = useApp.getState();
    if (mode === 'new') {
      const sid = targetSectionId && findSection(store.notebooks, targetSectionId) ? targetSectionId : null;
      store.addPage(sid, templateId, title.trim() || undefined, parentPageId ?? null);
      store.toast('Neue Seite angelegt', 'ok');
      onClose();
      return;
    }
    if (!page) return;
    const custom = templateId.startsWith(CUSTOM_TEMPLATE_PREFIX)
      ? store.customTemplates.find((t) => t.id === templateId.slice(CUSTOM_TEMPLATE_PREFIX.length))
      : null;
    const tplName = custom ? custom.name : (PAGE_TEMPLATES.find((t) => t.id === templateId) ?? PAGE_TEMPLATES[0]).name;
    store.mutate((draft) => {
      const loc = findPage(draft, page.id);
      if (!loc) return;
      // Vorherigen Stand sichern, damit die Vorlage notfalls rückgängig gemacht werden kann.
      loc.page.versions = [snapshotPage(loc.page, 'Vor Vorlagenwechsel'), ...(loc.page.versions ?? [])].slice(0, 10);
      const applied = custom ? applyCustomTemplateToPage(loc.page, custom) : applyTemplateToPage(loc.page, templateId);
      loc.page.blocks = applied.blocks;
      loc.page.strokes = applied.strokes;
      loc.page.background = applied.background;
      loc.page.updatedAt = Date.now();
      loc.notebook.updatedAt = Date.now();
    });
    store.selectBlock(null);
    store.toast(`Vorlage „${tplName}“ angewendet`, 'ok');
    onClose();
  };

  const saveAsTemplate = async () => {
    if (!page) return;
    const name = await dialogs.askText({
      title: 'Aktuelle Seite als Vorlage speichern',
      label: 'Name der Vorlage',
      initial: page.title,
      okLabel: 'Vorlage speichern',
    });
    if (!name || !name.trim()) return;
    const id = useApp.getState().saveCurrentPageAsTemplate(name.trim());
    if (id) setTemplateId(`${CUSTOM_TEMPLATE_PREFIX}${id}`);
  };

  const removeCustom = async (id: string, name: string) => {
    const ok = await dialogs.askConfirm({
      title: 'Eigene Vorlage löschen',
      message: `Soll die eigene Vorlage „${name}“ gelöscht werden? Bestehende Seiten bleiben erhalten.`,
      okLabel: 'Löschen',
      danger: true,
    });
    if (!ok) return;
    useApp.getState().deleteCustomTemplate(id);
    if (templateId === `${CUSTOM_TEMPLATE_PREFIX}${id}`) setTemplateId('blank');
  };

  return (
    <div className="n-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="n-dialog wide">
        <div className="n-dialog-head">
          <span>{mode === 'new' ? (parentPageId ? 'Neue Unterseite' : 'Neue Seite') : 'Seitenvorlage anwenden'}</span>
          <button type="button" className="n-btn icon ghost sm" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>
        <div className="n-dialog-body">
          {mode === 'new' && (
            <div className="nn-form-row">
              <div className="n-field n-grow">
                <label htmlFor="nn-new-title">Seitentitel (optional)</label>
                <input
                  id="nn-new-title"
                  className="n-input"
                  value={title}
                  placeholder="Leer lassen für Vorlagennamen"
                  autoFocus
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div className="n-field">
                <label htmlFor="nn-new-section">Abschnitt</label>
                <select
                  id="nn-new-section"
                  className="n-select"
                  value={targetSectionId}
                  disabled={!!parentPageId}
                  onChange={(e) => setTargetSectionId(e.target.value)}
                >
                  {sections.map(({ section, depth }) => (
                    <option key={section.id} value={section.id}>
                      {'\u00A0'.repeat(depth * 2)}
                      {section.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
          {mode === 'apply' && (
            <div className="nn-warn-box">
              Achtung: Die Vorlage ersetzt alle Blöcke und Zeichnungen der aktuellen Seite. Der bisherige Stand wird
              vorher im Versionsverlauf der Seite gesichert.
            </div>
          )}
          <div className="nn-template-grid">
            {PAGE_TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`nn-template-card${templateId === t.id ? ' active' : ''}`}
                onClick={() => setTemplateId(t.id)}
              >
                <div className={`nn-template-preview bg-${t.background}`} />
                <div className="nn-template-name">{t.name}</div>
                <div className="nn-template-desc">{t.description}</div>
              </button>
            ))}
            {state.customTemplates.map((tpl) => {
              const id = `${CUSTOM_TEMPLATE_PREFIX}${tpl.id}`;
              return (
                <div
                  key={tpl.id}
                  role="button"
                  tabIndex={0}
                  className={`nn-template-card nn-template-custom${templateId === id ? ' active' : ''}`}
                  onClick={() => setTemplateId(id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setTemplateId(id);
                  }}
                >
                  <div className={`nn-template-preview bg-${tpl.background}`} />
                  <div className="nn-template-name">
                    {tpl.name}
                    <button
                      type="button"
                      className="nn-icon-btn danger nn-template-del"
                      title="Eigene Vorlage löschen"
                      onClick={(e) => {
                        e.stopPropagation();
                        void removeCustom(tpl.id, tpl.name);
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <div className="nn-template-desc">Eigene Vorlage · {tpl.blocks.length} Blöcke</div>
                </div>
              );
            })}
          </div>
          {page && (
            <div className="nn-row" style={{ marginTop: 10 }}>
              <button type="button" className="n-btn sm" onClick={() => void saveAsTemplate()}>
                <FileText size={13} /> Aktuelle Seite als Vorlage speichern
              </button>
              <span className="n-small n-muted">Eigene Vorlagen werden lokal gespeichert und im Notizbuch-Export mitgeführt.</span>
            </div>
          )}
        </div>
        <div className="n-dialog-foot">
          <button type="button" className="n-btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" className="n-btn primary" onClick={apply}>
            {mode === 'new' ? (parentPageId ? 'Unterseite anlegen' : 'Seite anlegen') : 'Vorlage anwenden'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Export / Dateien (inkl. Markdown und verschlüsseltem Speichern)     */
/* ------------------------------------------------------------------ */

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const [showProtected, setShowProtected] = useState(false);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = (fn: () => void) => {
    onClose();
    setTimeout(fn, 60);
  };
  const store = () => useApp.getState();
  const strength = passwordStrength(password);

  const saveProtected = async () => {
    if (password.length < 4) {
      setError('Bitte ein Passwort mit mindestens 4 Zeichen eingeben.');
      return;
    }
    if (password !== repeat) {
      setError('Die Passwörter stimmen nicht überein.');
      return;
    }
    setError('');
    setBusy(true);
    const pw = password;
    onClose();
    await store().saveNotebookAs(pw);
  };

  return (
    <div className="n-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="n-dialog">
        <div className="n-dialog-head">
          <span>Exportieren &amp; Dateien</span>
          <button type="button" className="n-btn icon ghost sm" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>
        <div className="n-dialog-body">
          <div className="nn-export-grid">
            <button type="button" className="n-btn lg" onClick={() => run(() => void store().exportPdfNotebook())}>
              PDF – gesamtes Notizbuch
            </button>
            <button type="button" className="n-btn lg" onClick={() => run(() => void store().exportPdfPage())}>
              PDF – aktuelle Seite
            </button>
            <button type="button" className="n-btn lg" onClick={() => run(() => void store().exportPageHtml())}>
              HTML – aktuelle Seite
            </button>
            <button type="button" className="n-btn lg" onClick={() => run(() => void store().exportPageMarkdown())}>
              Markdown – aktuelle Seite (.md)
            </button>
            <button type="button" className="n-btn lg" onClick={() => run(() => void store().exportNotebookMarkdown())}>
              Markdown – gesamtes Notizbuch (.md)
            </button>
            <button type="button" className="n-btn lg primary" onClick={() => run(() => void store().saveNotebookAs())}>
              Notizbuchdatei speichern (.neronotizen)
            </button>
            <button type="button" className="n-btn lg" onClick={() => setShowProtected((v) => !v)}>
              Passwortgeschützt speichern (verschlüsselt) …
            </button>
            {showProtected && (
              <div className="nn-protect-box">
                <div className="n-field">
                  <label htmlFor="nn-export-pw">Passwort</label>
                  <input
                    id="nn-export-pw"
                    className="n-input"
                    type="password"
                    value={password}
                    autoComplete="new-password"
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <div className="n-field">
                  <label htmlFor="nn-export-pw2">Passwort wiederholen</label>
                  <input
                    id="nn-export-pw2"
                    className="n-input"
                    type="password"
                    value={repeat}
                    autoComplete="new-password"
                    onChange={(e) => setRepeat(e.target.value)}
                  />
                </div>
                {password && (
                  <div className="n-small">
                    Stärke: <strong>{strength.label}</strong>
                    {strength.issues.length > 0 && <span className="n-muted"> · {strength.issues[0]}</span>}
                  </div>
                )}
                {error && <div className="nn-form-error">{error}</div>}
                <div className="n-small n-muted">
                  Die Datei wird mit AES-256-GCM verschlüsselt (Schlüssel aus dem Passwort abgeleitet). Ohne Passwort
                  ist sie nicht lesbar; es gibt keine Wiederherstellung.
                </div>
                <button type="button" className="n-btn primary" disabled={busy} onClick={() => void saveProtected()}>
                  <Lock size={14} /> Verschlüsselt speichern
                </button>
              </div>
            )}
            <button type="button" className="n-btn lg" onClick={() => run(() => void store().openNotebookFile())}>
              Notizbuchdatei öffnen / importieren (.neronotizen)
            </button>
            <button type="button" className="n-btn lg" onClick={() => run(() => void store().importMarkdownFile())}>
              Markdown-Datei importieren (.md)
            </button>
          </div>
          <p className="n-small n-muted" style={{ margin: 0 }}>
            Notizbuchdateien sind ZIP-Container (Nero-Format) mit Notizbuchdaten und Anhängen, optional passwortgeschützt
            verschlüsselt. Die lokale automatische Speicherung ist unabhängig davon immer aktiv.
          </p>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Papierkorb                                                          */
/* ------------------------------------------------------------------ */

export function TrashDialog({ onClose }: { onClose: () => void }) {
  const state = useApp();
  const dialogs = useDialogs();
  const notebook = currentNotebook(state);
  const trash = notebook?.trash ?? [];
  const deletedNotebooks = state.notebooks.filter((n) => !!n.deletedAt);

  const confirmPurgePage = async (pageId: string, title: string) => {
    const ok = await dialogs.askConfirm({
      title: 'Seite endgültig löschen',
      message: `Soll die Seite „${title}“ endgültig gelöscht werden? Das kann nicht rückgängig gemacht werden.`,
      okLabel: 'Endgültig löschen',
      danger: true,
    });
    if (ok) useApp.getState().purgePage(pageId);
  };

  const confirmEmpty = async () => {
    if (!notebook) return;
    const ok = await dialogs.askConfirm({
      title: 'Papierkorb leeren',
      message: `Alle ${trash.length} Seiten im Papierkorb von „${notebook.title}“ werden endgültig gelöscht.`,
      okLabel: 'Leeren',
      danger: true,
    });
    if (ok) useApp.getState().emptyTrash(notebook.id);
  };

  const confirmPurgeNotebook = async (id: string, title: string) => {
    const ok = await dialogs.askConfirm({
      title: 'Notizbuch endgültig löschen',
      message: `Soll das Notizbuch „${title}“ mit allen Abschnitten, Seiten und Anhängen endgültig gelöscht werden?`,
      okLabel: 'Endgültig löschen',
      danger: true,
    });
    if (ok) useApp.getState().purgeNotebook(id);
  };

  return (
    <div className="n-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="n-dialog wide">
        <div className="n-dialog-head">
          <span>
            <Trash2 size={15} /> Papierkorb
          </span>
          <button type="button" className="n-btn icon ghost sm" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>
        <div className="n-dialog-body">
          <div className="nn-trash-head">
            <strong>Seiten in „{notebook?.title ?? '–'}“</strong>
            <button type="button" className="n-btn sm danger" disabled={!trash.length} onClick={() => void confirmEmpty()}>
              Papierkorb leeren
            </button>
          </div>
          {trash.length === 0 ? (
            <div className="n-empty n-small">Der Papierkorb dieses Notizbuchs ist leer.</div>
          ) : (
            <div className="nn-trash-list">
              {trash.map((entry) => (
                <div key={entry.page.id} className="nn-trash-row">
                  <div className="nn-trash-info">
                    <div className="nn-trash-title">{entry.page.title}</div>
                    <div className="n-small n-muted">
                      {notebook?.sections.find((s) => s.id === entry.sectionId)?.name ?? 'Abschnitt entfernt'} · gelöscht am{' '}
                      {formatDate(entry.deletedAt)} · {entry.page.blocks.length} Blöcke
                    </div>
                  </div>
                  <button
                    type="button"
                    className="n-btn sm"
                    onClick={() => {
                      useApp.getState().restorePage(entry.page.id);
                    }}
                  >
                    <ArchiveRestore size={13} /> Wiederherstellen
                  </button>
                  <button
                    type="button"
                    className="n-btn sm danger icon"
                    title="Endgültig löschen"
                    onClick={() => void confirmPurgePage(entry.page.id, entry.page.title)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {deletedNotebooks.length > 0 && (
            <>
              <div className="nn-trash-head" style={{ marginTop: 14 }}>
                <strong>Gelöschte Notizbücher</strong>
              </div>
              <div className="nn-trash-list">
                {deletedNotebooks.map((nb) => (
                  <div key={nb.id} className="nn-trash-row">
                    <div className="nn-trash-info">
                      <div className="nn-trash-title">{nb.title}</div>
                      <div className="n-small n-muted">
                        gelöscht am {formatDate(nb.deletedAt ?? 0)} · {nb.sections.length} Abschnitte · {nb.trash?.length ?? 0} Seiten im Papierkorb
                      </div>
                    </div>
                    <button
                      type="button"
                      className="n-btn sm"
                      onClick={() => {
                        useApp.getState().restoreNotebook(nb.id);
                        onClose();
                      }}
                    >
                      <ArchiveRestore size={13} /> Wiederherstellen
                    </button>
                    <button
                      type="button"
                      className="n-btn sm danger icon"
                      title="Endgültig löschen"
                      onClick={() => void confirmPurgeNotebook(nb.id, nb.title)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="n-dialog-foot">
          <button type="button" className="n-btn" onClick={onClose}>
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Notizbuch-Sperre (Sitzungsschutz mit Passwortprüfung)               */
/* ------------------------------------------------------------------ */

export function NotebookLockDialog({
  notebookId,
  mode,
  onClose,
}: {
  notebookId: string;
  mode: 'set' | 'unlock' | 'remove';
  onClose: () => void;
}) {
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const strength = passwordStrength(password);
  const nb = useApp.getState().notebooks.find((n) => n.id === notebookId);

  const submit = async () => {
    setError('');
    if (mode === 'set') {
      if (password.length < 4) {
        setError('Bitte ein Passwort mit mindestens 4 Zeichen eingeben.');
        return;
      }
      if (password !== repeat) {
        setError('Die Passwörter stimmen nicht überein.');
        return;
      }
    }
    if (mode !== 'set' && !password) {
      setError('Bitte das Passwort eingeben.');
      return;
    }
    setBusy(true);
    const store = useApp.getState();
    if (mode === 'set') {
      const err = await store.lockNotebook(notebookId, password);
      setBusy(false);
      if (err) setError(err);
      else onClose();
      return;
    }
    if (mode === 'unlock') {
      const ok = await store.unlockNotebook(notebookId, password);
      setBusy(false);
      if (ok) onClose();
      else setError('Falsches Passwort.');
      return;
    }
    const err = await store.removeNotebookLock(notebookId, password);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  const title = mode === 'set' ? 'Notizbuch sperren' : mode === 'unlock' ? 'Notizbuch entsperren' : 'Sperre entfernen';

  return (
    <div className="n-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="n-dialog nn-dialog-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="n-dialog-head">
          <span>
            <Lock size={14} /> {title}
          </span>
          <button type="button" className="n-btn icon ghost sm" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>
        <div className="n-dialog-body">
          <p className="n-small n-muted" style={{ marginTop: 0 }}>
            {mode === 'set'
              ? `„${nb?.title ?? 'Notizbuch'}“ wird in dieser und jeder neuen Sitzung gesperrt. Der Inhalt ist bis zur Eingabe des Passworts verdeckt. Hinweis: Die Sperre schützt die Anzeige in der App; für verschlüsselte Weitergabe nutze „Passwortgeschützt speichern“.`
              : mode === 'unlock'
                ? 'Gib das Passwort ein, um das Notizbuch für diese Sitzung zu entsperren.'
                : 'Bestätige dein Passwort, um die Sperre dauerhaft zu entfernen.'}
          </p>
          <div className="n-field">
            <label htmlFor="nn-lock-pw">Passwort</label>
            <input
              id="nn-lock-pw"
              className="n-input"
              type="password"
              autoFocus
              value={password}
              autoComplete={mode === 'set' ? 'new-password' : 'current-password'}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {mode === 'set' && (
            <>
              <div className="n-field">
                <label htmlFor="nn-lock-pw2">Passwort wiederholen</label>
                <input
                  id="nn-lock-pw2"
                  className="n-input"
                  type="password"
                  value={repeat}
                  autoComplete="new-password"
                  onChange={(e) => setRepeat(e.target.value)}
                />
              </div>
              {password && (
                <div className="n-small">
                  Stärke: <strong>{strength.label}</strong>
                </div>
              )}
            </>
          )}
          {error && <div className="nn-form-error">{error}</div>}
        </div>
        <div className="n-dialog-foot">
          <button type="button" className="n-btn" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="n-btn primary" disabled={busy}>
            {mode === 'set' ? 'Sperren' : mode === 'unlock' ? 'Entsperren' : 'Sperre entfernen'}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Verschlüsselte Datei: Passwort abfragen                             */
/* ------------------------------------------------------------------ */

export function PendingUnlockDialog() {
  const pending = useApp((s) => s.pendingUnlock);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pending) setPassword('');
  }, [pending]);

  if (!pending) return null;

  const submit = async () => {
    setBusy(true);
    await useApp.getState().unlockPending(password);
    setBusy(false);
  };

  return (
    <div className="n-backdrop">
      <form
        className="n-dialog nn-dialog-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="n-dialog-head">
          <span>
            <Lock size={14} /> Verschlüsseltes Notizbuch
          </span>
          <button type="button" className="n-btn icon ghost sm" onClick={() => useApp.getState().cancelPendingUnlock()} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>
        <div className="n-dialog-body">
          <p className="n-small n-muted" style={{ marginTop: 0 }}>
            „{pending.fileName}“ ist passwortgeschützt. Gib das Passwort ein, um das Notizbuch zu öffnen.
          </p>
          <div className="n-field">
            <label htmlFor="nn-unlock-pw">Passwort</label>
            <input
              id="nn-unlock-pw"
              className="n-input"
              type="password"
              autoFocus
              value={password}
              autoComplete="current-password"
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {pending.error && <div className="nn-form-error">{pending.error}</div>}
        </div>
        <div className="n-dialog-foot">
          <button type="button" className="n-btn" onClick={() => useApp.getState().cancelPendingUnlock()} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="n-btn primary" disabled={busy || !password}>
            Öffnen
          </button>
        </div>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Lernkarten / Lernmodus                                              */
/* ------------------------------------------------------------------ */

export function StudyDialog({ onClose }: { onClose: () => void }) {
  const state = useApp();
  const notebook = currentNotebook(state);
  const cards = notebook?.flashcards ?? [];
  const stats = useMemo(() => flashcardStats(cards), [cards]);
  const [sessionIds, setSessionIds] = useState<string[] | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [roundStats, setRoundStats] = useState({ correct: 0, wrong: 0 });

  const sessionCards = useMemo(() => {
    if (!sessionIds) return [];
    const map = new Map(cards.map((c) => [c.id, c]));
    return sessionIds.map((id) => map.get(id)).filter(Boolean) as Flashcard[];
  }, [cards, sessionIds]);

  const current = sessionIds ? sessionCards[index] ?? null : null;
  const finished = !!sessionIds && index >= sessionCards.length;

  const startRound = () => {
    const queue = sortStudyQueue(useApp.getState().notebooks.find((n) => n.id === state.activeNotebookId)?.flashcards ?? []);
    setSessionIds(queue.map((c) => c.id));
    setIndex(0);
    setRevealed(false);
    setRoundStats({ correct: 0, wrong: 0 });
  };

  const answer = (correct: boolean) => {
    if (!current) return;
    useApp.getState().reviewFlashcard(current.id, correct);
    setRoundStats((r) => ({ correct: r.correct + (correct ? 1 : 0), wrong: r.wrong + (correct ? 0 : 1) }));
    setIndex((i) => i + 1);
    setRevealed(false);
  };

  const generateFromPage = () => {
    const n = useApp.getState().generateFlashcardsFromCurrentPage();
    if (n > 0) startRound();
  };
  const generateFromNotebook = () => {
    const n = useApp.getState().generateFlashcardsFromNotebook();
    if (n > 0) startRound();
  };

  return (
    <div className="n-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="n-dialog wide nn-study-dialog">
        <div className="n-dialog-head">
          <span>
            <GraduationCap size={15} /> Lernkarten – {notebook?.title ?? 'Notizbuch'}
          </span>
          <button type="button" className="n-btn icon ghost sm" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>
        <div className="n-dialog-body">
          {cards.length === 0 && !sessionIds && (
            <>
              <div className="n-empty">
                <GraduationCap size={26} />
                <div className="n-small">
                  Noch keine Lernkarten. Erzeuge Karten aus deinen Notizen. Erkannt werden Zeilen wie
                  <br />
                  <span className="n-mono">Begriff: Definition</span>, <span className="n-mono">Frage? Antwort</span> sowie
                  Überschriften mit folgendem Abschnitt.
                </div>
              </div>
              <div className="nn-study-actions">
                <button type="button" className="n-btn primary" onClick={generateFromPage}>
                  Aus aktueller Seite erzeugen
                </button>
                <button type="button" className="n-btn" onClick={generateFromNotebook}>
                  Aus Notizbuch erzeugen
                </button>
              </div>
            </>
          )}

          {cards.length > 0 && !sessionIds && (
            <>
              <div className="nn-study-stats">
                <div className="nn-study-stat">
                  <strong>{stats.total}</strong>
                  <span>Karten</span>
                </div>
                <div className="nn-study-stat">
                  <strong>{stats.mastered}</strong>
                  <span>gemeistert (Fach 5)</span>
                </div>
                {([1, 2, 3, 4, 5] as const).map((b) => (
                  <div key={b} className="nn-study-box">
                    <span>Fach {b}</span>
                    <strong>{stats.boxes[b]}</strong>
                  </div>
                ))}
              </div>
              <div className="nn-study-actions">
                <button type="button" className="n-btn primary" onClick={startRound}>
                  <GraduationCap size={14} /> Lernrunde starten ({cards.length})
                </button>
                <button type="button" className="n-btn" onClick={generateFromPage}>
                  Aus Seite erzeugen
                </button>
                <button type="button" className="n-btn" onClick={generateFromNotebook}>
                  Aus Notizbuch erzeugen
                </button>
                <button type="button" className="n-btn ghost" onClick={() => useApp.getState().resetFlashcardProgress()}>
                  Fortschritt zurücksetzen
                </button>
              </div>
              <div className="nn-card-list">
                {sortStudyQueue(cards).map((c) => (
                  <div key={c.id} className="nn-card-row">
                    <span className="nn-box-badge">F{c.box}</span>
                    <span className="nn-card-front">{c.front}</span>
                    <button
                      type="button"
                      className="nn-icon-btn danger"
                      title="Karte löschen"
                      onClick={() => useApp.getState().removeFlashcard(c.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          {sessionIds && current && (
            <div className="nn-study-stage">
              <div className="nn-study-progress">
                <span>
                  Karte {Math.min(index + 1, sessionCards.length)} von {sessionCards.length}
                </span>
                <span className="nn-box-badge">Fach {current.box}</span>
                <span className="n-muted n-small">
                  Richtig: {roundStats.correct} · Nochmal: {roundStats.wrong}
                </span>
              </div>
              <div className="nn-study-card">
                <div className="nn-study-label">Frage / Begriff</div>
                <div className="nn-study-front">{current.front}</div>
                {revealed ? (
                  <>
                    <div className="nn-study-label">Antwort</div>
                    <div className="nn-study-back">{current.back}</div>
                  </>
                ) : (
                  <button type="button" className="n-btn primary" onClick={() => setRevealed(true)}>
                    Antwort zeigen
                  </button>
                )}
              </div>
              <div className="nn-study-actions">
                {revealed ? (
                  <>
                    <button type="button" className="n-btn primary" onClick={() => answer(true)}>
                      <CheckCircle2 size={14} /> Gewusst (Fach hoch)
                    </button>
                    <button type="button" className="n-btn" onClick={() => answer(false)}>
                      <RotateCcw size={14} /> Nochmal üben (Fach 1)
                    </button>
                  </>
                ) : (
                  <span className="n-small n-muted">Antwort einblenden, dann ehrlich bewerten. Falsche Karten kommen zurück in Fach 1.</span>
                )}
                <span className="n-grow" />
                <button type="button" className="n-btn ghost sm" onClick={() => setSessionIds(null)}>
                  Runde beenden
                </button>
              </div>
            </div>
          )}

          {sessionIds && finished && (
            <div className="nn-study-stage">
              <div className="n-empty">
                <CheckCircle2 size={28} />
                <strong>Runde abgeschlossen</strong>
                <div className="n-small n-muted">
                  {roundStats.correct} richtig · {roundStats.wrong} nochmal üben
                </div>
              </div>
              <div className="nn-study-actions">
                <button type="button" className="n-btn primary" onClick={startRound}>
                  Neue Runde starten
                </button>
                <button type="button" className="n-btn" onClick={() => setSessionIds(null)}>
                  Zur Übersicht
                </button>
                <button type="button" className="n-btn ghost" onClick={onClose}>
                  Schließen
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="n-dialog-foot">
          <button type="button" className="n-btn" onClick={onClose}>
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Seiten-Versionsverlauf                                              */
/* ------------------------------------------------------------------ */

export function VersionHistoryDialog({ pageId, onClose }: { pageId?: string; onClose: () => void }) {
  const state = useApp();
  const dialogs = useDialogs();
  const id = pageId ?? state.activePageId;
  const loc = findPage(state.notebooks, id);
  const page = loc?.page ?? null;
  const versions = page?.versions ?? [];

  const saveNow = async () => {
    if (!page) return;
    const label = await dialogs.askText({
      title: 'Version sichern',
      label: 'Bezeichnung (optional)',
      initial: '',
      placeholder: 'z. B. vor Umbau',
      okLabel: 'Sichern',
    });
    if (label === null) return;
    useApp.getState().savePageVersion(page.id, label.trim() || undefined);
  };

  const restore = async (versionId: string, savedAt: number) => {
    if (!page) return;
    const ok = await dialogs.askConfirm({
      title: 'Version wiederherstellen',
      message: `Soll die Seite auf den Stand vom ${formatDate(savedAt)} zurückgesetzt werden? Der aktuelle Stand wird vorher als Version gesichert.`,
      okLabel: 'Wiederherstellen',
    });
    if (!ok) return;
    useApp.getState().restorePageVersion(page.id, versionId);
    onClose();
  };

  const remove = async (versionId: string, savedAt: number) => {
    if (!page) return;
    const ok = await dialogs.askConfirm({
      title: 'Version löschen',
      message: `Soll die Version vom ${formatDate(savedAt)} gelöscht werden?`,
      okLabel: 'Löschen',
      danger: true,
    });
    if (ok) useApp.getState().removePageVersion(page.id, versionId);
  };

  return (
    <div className="n-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="n-dialog">
        <div className="n-dialog-head">
          <span>
            <History size={15} /> Versionsverlauf {page ? `– ${page.title}` : ''}
          </span>
          <button type="button" className="n-btn icon ghost sm" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>
        <div className="n-dialog-body">
          {!page ? (
            <div className="n-empty n-small">Keine Seite ausgewählt.</div>
          ) : (
            <>
              <div className="nn-row" style={{ marginBottom: 8 }}>
                <button type="button" className="n-btn sm primary" onClick={() => void saveNow()}>
                  Aktuellen Stand als Version sichern
                </button>
                <span className="n-small n-muted">Bis zu 10 Versionen je Seite, lokal gespeichert.</span>
              </div>
              {versions.length === 0 ? (
                <div className="n-empty n-small">
                  Noch keine Versionen. Beim Anwenden einer Vorlage oder vor dem Wiederherstellen wird automatisch ein Stand
                  gesichert.
                </div>
              ) : (
                <div className="nn-version-list">
                  {versions.map((v) => (
                    <div key={v.id} className="nn-version-row">
                      <div className="nn-trash-info">
                        <div className="nn-trash-title">
                          {formatDate(v.savedAt)} {v.label ? `· ${v.label}` : ''}
                        </div>
                        <div className="n-small n-muted">
                          {v.title} · {v.blocks.length} Blöcke · {v.strokes.length} Zeichnungen
                        </div>
                      </div>
                      <button type="button" className="n-btn sm" onClick={() => void restore(v.id, v.savedAt)}>
                        <ArchiveRestore size={13} /> Wiederherstellen
                      </button>
                      <button
                        type="button"
                        className="n-btn sm danger icon"
                        title="Version löschen"
                        onClick={() => void remove(v.id, v.savedAt)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <div className="n-dialog-foot">
          <button type="button" className="n-btn" onClick={onClose}>
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Einstellungen                                                       */
/* ------------------------------------------------------------------ */

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const initial = getSettings();
  const [theme, setTheme] = useState<NeroTheme>(initial.theme);
  const [accent, setAccent] = useState(initial.accent);
  const [userName, setUserName] = useState(initial.userName);
  const [autosave, setAutosave] = useState(String(initial.autosaveSeconds));
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const seconds = Math.max(5, Math.min(600, Number(autosave) || 20));
      await updateSettings({ theme, accent, userName: userName.trim(), autosaveSeconds: seconds });
      useApp.getState().restartAutosave();
      useApp.getState().toast('Einstellungen gespeichert', 'ok');
      onClose();
    } catch (e) {
      useApp.getState().toast('Einstellungen konnten nicht gespeichert werden: ' + (e instanceof Error ? e.message : String(e)), 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="n-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="n-dialog">
        <div className="n-dialog-head">
          <span>Einstellungen</span>
          <button type="button" className="n-btn icon ghost sm" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>
        <div className="n-dialog-body">
          <div className="n-field">
            <label htmlFor="nn-set-name">Benutzername (Nero-Profil)</label>
            <input
              id="nn-set-name"
              className="n-input"
              value={userName}
              placeholder="Dein Name"
              onChange={(e) => setUserName(e.target.value)}
            />
          </div>
          <div className="nn-form-row">
            <div className="n-field n-grow">
              <label htmlFor="nn-set-theme">Design</label>
              <select
                id="nn-set-theme"
                className="n-select"
                value={theme}
                onChange={(e) => setTheme(e.target.value as NeroTheme)}
              >
                <option value="dark">Dunkel (Standard)</option>
                <option value="light">Hell</option>
                <option value="system">Systemeinstellung</option>
              </select>
            </div>
            <div className="n-field">
              <label htmlFor="nn-set-accent">Akzentfarbe</label>
              <div className="n-row">
                <input
                  id="nn-set-accent"
                  type="color"
                  className="nn-color-input"
                  value={accent}
                  onChange={(e) => setAccent(e.target.value.toUpperCase())}
                />
                <button type="button" className="n-btn sm" onClick={() => setAccent('#00FF00')}>
                  Standard
                </button>
              </div>
            </div>
          </div>
          <div className="n-field">
            <label htmlFor="nn-set-autosave">Automatische Speicherung (Sekunden)</label>
            <input
              id="nn-set-autosave"
              className="n-input"
              type="number"
              min={5}
              max={600}
              value={autosave}
              onChange={(e) => setAutosave(e.target.value)}
            />
            <span className="n-small n-muted">Gilt für alle Nero-Programme (5–600 Sekunden).</span>
          </div>
        </div>
        <div className="n-dialog-foot">
          <button type="button" className="n-btn" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="button" className="n-btn primary" onClick={() => void save()} disabled={busy}>
            Speichern
          </button>
        </div>
      </div>
    </div>
  );
}
