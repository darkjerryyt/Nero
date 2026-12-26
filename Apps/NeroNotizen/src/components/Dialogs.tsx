import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { getSettings, updateSettings, type NeroTheme } from '@nero/platform';
import { findPage, findSection, orderedSections } from '../model/notebook';
import { useApp, currentNotebook, currentPage } from '../model/store';
import { PAGE_TEMPLATES, applyTemplateToPage } from '../model/templates';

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
/* Vorlagen-Auswahl                                                    */
/* ------------------------------------------------------------------ */

export function TemplatePickerDialog({
  mode,
  sectionId,
  onClose,
}: {
  mode: 'new' | 'apply';
  sectionId?: string | null;
  onClose: () => void;
}) {
  const state = useApp();
  const notebook = currentNotebook(state);
  const page = currentPage(state);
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
      store.addPage(sid, templateId, title.trim() || undefined);
      store.toast('Neue Seite angelegt', 'ok');
      onClose();
      return;
    }
    if (!page) return;
    const tpl = PAGE_TEMPLATES.find((t) => t.id === templateId) ?? PAGE_TEMPLATES[0];
    store.mutate((draft) => {
      const loc = findPage(draft, page.id);
      if (!loc) return;
      const applied = applyTemplateToPage(loc.page, templateId);
      loc.page.blocks = applied.blocks;
      loc.page.strokes = applied.strokes;
      loc.page.background = applied.background;
      loc.page.updatedAt = Date.now();
      loc.notebook.updatedAt = Date.now();
    });
    store.selectBlock(null);
    store.toast(`Vorlage „${tpl.name}“ angewendet`, 'ok');
    onClose();
  };

  return (
    <div className="n-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="n-dialog wide">
        <div className="n-dialog-head">
          <span>{mode === 'new' ? 'Neue Seite' : 'Seitenvorlage anwenden'}</span>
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
              Achtung: Die Vorlage ersetzt alle Blöcke und Zeichnungen der aktuellen Seite.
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
          </div>
        </div>
        <div className="n-dialog-foot">
          <button type="button" className="n-btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" className="n-btn primary" onClick={apply}>
            {mode === 'new' ? 'Seite anlegen' : 'Vorlage anwenden'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Export / Dateien                                                    */
/* ------------------------------------------------------------------ */

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const run = (fn: () => void) => {
    onClose();
    setTimeout(fn, 60);
  };
  const store = () => useApp.getState();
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
            <button type="button" className="n-btn lg primary" onClick={() => run(() => void store().saveNotebookAs())}>
              Notizbuchdatei speichern (.neronotizen)
            </button>
            <button type="button" className="n-btn lg" onClick={() => run(() => void store().openNotebookFile())}>
              Notizbuchdatei öffnen / importieren (.neronotizen)
            </button>
          </div>
          <p className="n-small n-muted" style={{ margin: 0 }}>
            Notizbuchdateien sind ZIP-Container (Nero-Format) mit Notizbuchdaten und Anhängen. Die lokale
            automatische Speicherung ist unabhängig davon immer aktiv.
          </p>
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
