import { useEffect, useState } from 'react';
import { FilePlus2, FolderOpen, Palette, PanelLeft, Save, Settings, X } from 'lucide-react';
import { AppearanceDialog, host } from '@nero/platform';
import { DialogProvider, PendingUnlockDialog, SettingsDialog, TemplatePickerDialog, useDialogs } from './components/Dialogs';
import PageView from './components/PageView';
import Sidebar from './components/Sidebar';
import Toolbar from './components/Toolbar';
import { currentNotebook, useApp } from './model/store';
import { dueReminders, formatDueLabel } from './model/tasks';

function AppInner() {
  const state = useApp();
  const dialogs = useDialogs();
  const notebook = currentNotebook(state);
  const [sidebarOpen, setSidebarOpen] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth > 820));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);

  useEffect(() => {
    void useApp.getState().init();
  }, []);

  // Erinnerungen für Aufgaben prüfen (lokal, ohne Server) und einmalig melden.
  useEffect(() => {
    if (!state.ready) return;
    const tick = () => {
      const s = useApp.getState();
      const due = dueReminders(s.notebooks, Date.now());
      for (const d of due) {
        const dueText = d.item.dueAt ? ` · fällig ${formatDueLabel(d.item.dueAt)}` : '';
        s.toast(`Erinnerung: ${d.item.text} (${d.pageTitle})`, 'warn');
        host.notify('NeroNotizen – Erinnerung', `${d.item.text} · ${d.pageTitle}${dueText}`);
        s.markReminderNotified(d.notebookId, d.pageId, d.blockId, d.item.id);
      }
    };
    tick();
    const timer = setInterval(tick, 20000);
    return () => clearInterval(timer);
  }, [state.ready]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      const s = useApp.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 's') {
        e.preventDefault();
        void s.saveNotebookAs();
        return;
      }
      if (isEditable) return;
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        s.redo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && s.selectedBlockId && s.activePageId) {
        e.preventDefault();
        s.removeBlock(s.activePageId, s.selectedBlockId);
        return;
      }
      if (e.key === 'Escape') {
        s.setTool('select');
        s.selectBlock(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!state.ready) {
    return (
      <div className="n-app nn-loading">
        <div className="n-logo nn-loading-logo">N</div>
        <div className="nn-loading-title">NeroNotizen</div>
        <div className="n-small n-muted">Notizbücher werden geladen…</div>
      </div>
    );
  }

  const newNotebook = async () => {
    const name = await dialogs.askText({
      title: 'Neues Notizbuch',
      label: 'Name des Notizbuchs',
      initial: 'Neues Notizbuch',
      okLabel: 'Anlegen',
    });
    if (name && name.trim()) {
      useApp.getState().newNotebook(name);
      useApp.getState().toast('Notizbuch angelegt', 'ok');
    }
  };

  const openNotebook = async () => {
    await useApp.getState().openNotebookFile();
  };

  const saveNotebook = async () => {
    await useApp.getState().saveNotebookAs();
  };

  return (
    <div className="n-app nn-app">
      <header className="n-titlebar nn-titlebar">
        <button
          type="button"
          className={`n-btn icon ghost sm${sidebarOpen ? ' active' : ''}`}
          title="Seitenleiste ein-/ausblenden"
          aria-label="Seitenleiste ein-/ausblenden"
          onClick={() => setSidebarOpen((v) => !v)}
        >
          <PanelLeft size={17} />
        </button>
        <div className="n-brand">
          <span className="n-logo">N</span>
          <span>NeroNotizen</span>
        </div>
        <div className="n-doc-title">{notebook?.title ?? 'Notizbuch'}</div>
        <div className="n-titlebar-right">
          <button type="button" className="n-btn sm" title="Neues Notizbuch" onClick={() => void newNotebook()}>
            <FilePlus2 size={15} /> <span className="nn-btn-label">Neu</span>
          </button>
          <button type="button" className="n-btn sm" title="Notizbuchdatei öffnen (.neronotizen)" onClick={() => void openNotebook()}>
            <FolderOpen size={15} /> <span className="nn-btn-label">Öffnen</span>
          </button>
          <button
            type="button"
            className="n-btn sm primary"
            title="Notizbuch als Datei speichern (Strg+S)"
            disabled={state.saving}
            onClick={() => void saveNotebook()}
          >
            <Save size={15} /> <span className="nn-btn-label">Speichern</span>
          </button>
          <button
            type="button"
            className="n-btn icon sm"
            title="Design & Hintergrund"
            aria-label="Design & Hintergrund"
            onClick={() => setAppearanceOpen(true)}
          >
            <Palette size={16} />
          </button>
          <button
            type="button"
            className="n-btn icon sm"
            title="Einstellungen"
            aria-label="Einstellungen"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={16} />
          </button>
        </div>
      </header>

      <div className="n-main nn-main">
        {sidebarOpen && <Sidebar onClose={() => setSidebarOpen(false)} />}
        <div className="nn-workspace">
          <Toolbar />
          <PageView onOpenTemplates={() => setTemplateOpen(true)} />
        </div>
      </div>

      <div className="n-toasts">
        {state.toasts.map((t) => (
          <div key={t.id} className={`n-toast ${t.kind === 'err' ? 'err' : t.kind === 'warn' ? 'warn' : ''}`}>
            <div className="nn-toast-row">
              <span>{t.text}</span>
              <button
                type="button"
                className="nn-toast-close"
                aria-label="Schließen"
                onClick={() => useApp.getState().dismissToast(t.id)}
              >
                <X size={13} />
              </button>
            </div>
          </div>
        ))}
      </div>

      <AppearanceDialog open={appearanceOpen} onClose={() => setAppearanceOpen(false)} lang="de" />
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {templateOpen && <TemplatePickerDialog mode="new" onClose={() => setTemplateOpen(false)} />}
      <PendingUnlockDialog />
    </div>
  );
}

export default function App() {
  return (
    <DialogProvider>
      <AppInner />
    </DialogProvider>
  );
}
