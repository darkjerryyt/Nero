import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerDownRight,
  FilePlus2,
  History,
  LayoutGrid,
  Lock,
  Plus,
  Star,
  Tag,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatDate, host } from '@nero/platform';
import { useAssetVersion } from '../hooks';
import { resolveWikiTitle } from '../model/links';
import { allPages, findPage, pageStats } from '../model/notebook';
import { currentNotebook, currentPage, exportAttachmentBlock, isNotebookLocked, useApp } from '../model/store';
import type { AttachmentBlock, BackgroundType, Block, LinkBlock, Page, ShapeKind } from '../model/types';
import { PAGE_H, PAGE_W } from '../model/types';
import BlockView from './BlockView';
import { NotebookLockDialog, VersionHistoryDialog, useDialogs } from './Dialogs';
import DrawingCanvas from './DrawingCanvas';

const BACKGROUND_OPTIONS: { id: BackgroundType; label: string }[] = [
  { id: 'blank', label: 'Leer' },
  { id: 'lined', label: 'Liniert' },
  { id: 'grid', label: 'Kariert' },
  { id: 'dots', label: 'Punktraster' },
];

const SHAPE_LABELS: Record<ShapeKind, string> = {
  line: 'Linie',
  arrow: 'Pfeil',
  rect: 'Rechteck',
  ellipse: 'Ellipse',
};

function PageTitleInput({ pageId, title }: { pageId: string; title: string }) {
  const [draft, setDraft] = useState(title);
  useEffect(() => {
    setDraft(title);
  }, [title, pageId]);
  const commit = () => {
    const t = draft.trim();
    if (!t) {
      setDraft(title);
      return;
    }
    if (t !== title) useApp.getState().renamePage(pageId, t);
  };
  return (
    <input
      className="nn-page-title-input"
      value={draft}
      aria-label="Seitentitel"
      placeholder="Seitentitel"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

function TagsEditor({ page }: { page: Page }) {
  const [input, setInput] = useState('');
  const add = () => {
    const parts = input
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const p of parts) useApp.getState().addTag(page.id, p);
    setInput('');
  };
  return (
    <div className="nn-tags-editor">
      <Tag size={13} className="n-muted" />
      {page.tags.map((tag) => (
        <span key={tag} className="nn-tag-chip removable">
          #{tag}
          <button
            type="button"
            title={`Tag „${tag}“ entfernen`}
            onClick={() => useApp.getState().removeTag(page.id, tag)}
          >
            ×
          </button>
        </span>
      ))}
      <input
        className="nn-tag-input"
        value={input}
        placeholder="Tag hinzufügen…"
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add();
          }
        }}
        onBlur={() => {
          if (input.trim()) add();
        }}
      />
      {input.trim() && (
        <button type="button" className="nn-icon-btn" title="Tag hinzufügen" onMouseDown={(e) => e.preventDefault()} onClick={add}>
          <Plus size={13} />
        </button>
      )}
    </div>
  );
}

export default function PageView({ onOpenTemplates }: { onOpenTemplates: () => void }) {
  const state = useApp();
  const page = currentPage(state);
  const dialogs = useDialogs();
  useAssetVersion();

  const viewportRef = useRef<HTMLDivElement>(null);
  const [fitScale, setFitScale] = useState(1);
  const [zoomMode, setZoomMode] = useState<number | 'fit'>('fit');
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [lockRemoveOpen, setLockRemoveOpen] = useState(false);
  const [unlockPw, setUnlockPw] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth - 28;
      setFitScale(Math.max(0.3, Math.min(1, w / PAGE_W)));
    };
    update();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(update);
      ro.observe(el);
    }
    window.addEventListener('resize', update);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [page?.id]);

  const notebook = currentNotebook(state);
  const pageLinks = notebook
    ? allPages(notebook)
        .filter((p) => p.page.id !== page?.id)
        .map((p) => ({ id: p.page.id, label: `${p.section.name} › ${p.page.title}` }))
    : [];

  if (!page) {
    return (
      <div className="nn-pagearea">
        <div className="nn-viewport nn-empty-wrap">
          <div className="n-empty">
            <div className="n-empty-icon">
              <FilePlus2 size={24} />
            </div>
            <div>
              <strong>Keine Seite ausgewählt</strong>
              <div className="n-small n-muted">Lege eine neue Seite an oder wähle eine Seite in der Seitenleiste.</div>
            </div>
            <button type="button" className="n-btn primary" onClick={onOpenTemplates}>
              <FilePlus2 size={15} /> Neue Seite
            </button>
          </div>
        </div>
      </div>
    );
  }

  const locked = isNotebookLocked(state, notebook);

  if (locked && notebook) {
    const submitUnlock = async () => {
      setUnlockError('');
      if (!unlockPw) {
        setUnlockError('Bitte das Passwort eingeben.');
        return;
      }
      setUnlockBusy(true);
      const ok = await useApp.getState().unlockNotebook(notebook.id, unlockPw);
      setUnlockBusy(false);
      if (ok) {
        setUnlockPw('');
        setUnlockError('');
      } else {
        setUnlockError('Falsches Passwort.');
      }
    };
    return (
      <div className="nn-pagearea">
        <div className="nn-pagebar">
          <Lock size={15} className="n-accent" />
          <strong>{notebook.title}</strong>
          <span className="n-badge warn">Gesperrt</span>
          <div className="nn-pagebar-actions">
            <button type="button" className="n-btn sm ghost" onClick={() => setLockRemoveOpen(true)}>
              Sperre entfernen
            </button>
          </div>
        </div>
        <div className="nn-viewport nn-locked-wrap">
          <form
            className="nn-locked-box n-panel"
            onSubmit={(e) => {
              e.preventDefault();
              void submitUnlock();
            }}
          >
            <div className="nn-locked-icon">
              <Lock size={26} />
            </div>
            <h2>Notizbuch gesperrt</h2>
            <p className="n-small n-muted">
              „{notebook.title}“ ist mit einem Passwort geschützt. Der Inhalt bleibt verdeckt, bis du das Passwort
              eingibst. Die Sperre gilt für diese Sitzung.
            </p>
            <div className="n-field">
              <label htmlFor="nn-page-unlock">Passwort</label>
              <input
                id="nn-page-unlock"
                className="n-input"
                type="password"
                autoFocus
                value={unlockPw}
                autoComplete="current-password"
                onChange={(e) => setUnlockPw(e.target.value)}
              />
            </div>
            {unlockError && <div className="nn-form-error">{unlockError}</div>}
            <div className="n-row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="n-btn ghost sm"
                onClick={() => useApp.getState().lockSession(notebook.id)}
              >
                Gesperrt lassen
              </button>
              <button type="submit" className="n-btn primary" disabled={unlockBusy}>
                Entsperren
              </button>
            </div>
          </form>
        </div>
        {lockRemoveOpen && (
          <NotebookLockDialog notebookId={notebook.id} mode="remove" onClose={() => setLockRemoveOpen(false)} />
        )}
      </div>
    );
  }

  const loc = findPage(state.notebooks, page.id);
  const stats = pageStats(page);
  const store = useApp.getState();
  const parentLoc = page.parentId ? findPage(state.notebooks, page.parentId) : null;
  const parentPage = parentLoc && !parentLoc.page.deletedAt && !parentLoc.notebook.deletedAt ? parentLoc.page : null;
  // Mögliche übergeordnete Seiten (ohne sich selbst und eigene Unterseiten, um Kreise zu vermeiden).
  const sectionPages = loc?.section.pages ?? [];
  const forbiddenParents = new Set<string>([page.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of sectionPages) {
      if (p.parentId && forbiddenParents.has(p.parentId) && !forbiddenParents.has(p.id)) {
        forbiddenParents.add(p.id);
        grew = true;
      }
    }
  }
  const parentOptions = sectionPages.filter((p) => !forbiddenParents.has(p.id) && !p.deletedAt);

  const scale = zoomMode === 'fit' ? fitScale : Math.min(2, Math.max(0.5, zoomMode / 100));
  const stepZoom = (dir: -1 | 1) => {
    const current = Math.round(scale * 100);
    const next = Math.max(50, Math.min(200, current + dir * 10));
    setZoomMode(next);
  };

  const updateBlock = (blockId: string, patch: Partial<Block>, opts?: { history?: boolean }) => {
    useApp.getState().updateBlock(page.id, blockId, patch, opts);
  };

  const openLink = (block: LinkBlock) => {
    const s = useApp.getState();
    if (block.targetPageId) {
      if (findPage(s.notebooks, block.targetPageId)) s.selectPage(block.targetPageId);
      else s.toast('Die verlinkte Seite existiert nicht mehr.', 'warn');
      return;
    }
    if (block.url) {
      if (/^(https?:|mailto:)/i.test(block.url)) host.openExternal(block.url);
      else s.toast('Bitte eine gültige Adresse angeben (z. B. https://…).', 'warn');
    }
  };

  const openWikiPage = (title: string) => {
    const s = useApp.getState();
    const target = resolveWikiTitle(s.notebooks, title, s.activeNotebookId);
    if (target) {
      if (s.tagFilter) s.setTagFilter(null);
      s.selectPage(target.page.id);
    } else {
      s.toast(`Keine Seite mit dem Titel „${title}“ gefunden. Lege die Seite an oder korrigiere den Link.`, 'warn');
    }
  };

  const exportAttachment = (block: AttachmentBlock) => {
    void exportAttachmentBlock(block.assetId, block.name, block.mime);
  };

  const confirmDeletePage = async () => {
    const ok = await dialogs.askConfirm({
      title: 'Seite in den Papierkorb',
      message: `Soll die Seite „${page.title}“ in den Papierkorb verschoben werden? Du kannst sie dort wiederherstellen.`,
      okLabel: 'In Papierkorb',
      danger: true,
    });
    if (ok) {
      useApp.getState().deletePage(page.id);
      useApp.getState().toast('Seite in den Papierkorb verschoben', 'info');
    }
  };

  const drawMode = state.tool !== 'select';
  const drawHint =
    state.tool === 'pen'
      ? 'Stift'
      : state.tool === 'highlighter'
        ? 'Textmarker'
        : state.tool === 'shape'
          ? `Form: ${SHAPE_LABELS[state.shapeKind]} (ziehen zum Zeichnen)`
          : 'Radierer';

  return (
    <div className="nn-pagearea">
      <div className="nn-pagebar">
        {parentPage && (
          <button
            type="button"
            className="nn-parent-link"
            title={`Zur übergeordneten Seite: ${parentPage.title}`}
            onClick={() => useApp.getState().selectPage(parentPage.id)}
          >
            <CornerDownRight size={13} /> {parentPage.title}
          </button>
        )}
        <PageTitleInput pageId={page.id} title={page.title} />
        <select
          className="n-select nn-bg-select nn-parent-select"
          title="Übergeordnete Seite (Seite als Unterseite verschieben)"
          aria-label="Übergeordnete Seite"
          value={parentPage ? parentPage.id : ''}
          onChange={(e) => {
            const value = e.target.value || null;
            useApp.getState().setPageParent(page.id, value);
            useApp.getState().toast(value ? 'Seite als Unterseite verschoben.' : 'Seite auf die oberste Ebene verschoben.', 'ok');
          }}
        >
          <option value="">Ebene: oben</option>
          {parentOptions.map((p) => (
            <option key={p.id} value={p.id}>
              ↳ {p.title}
            </option>
          ))}
        </select>
        <select
          className="n-select nn-bg-select"
          title="Seitenhintergrund"
          value={page.background}
          onChange={(e) => useApp.getState().setPageBackground(page.id, e.target.value as BackgroundType)}
        >
          {BACKGROUND_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        <TagsEditor page={page} />
        <div className="nn-pagebar-actions">
          <button
            type="button"
            className={`n-btn icon sm${page.favorite ? ' fav-active' : ''}`}
            title={page.favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
            onClick={() => useApp.getState().toggleFavoritePage(page.id)}
          >
            <Star size={15} fill={page.favorite ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            className="n-btn icon sm"
            title="Unterseite anlegen"
            onClick={() => {
              const id = useApp.getState().createSubpage(page.id, 'blank', 'Neue Unterseite');
              if (id) useApp.getState().toast('Unterseite angelegt', 'ok');
            }}
          >
            <CornerDownRight size={15} />
          </button>
          <button
            type="button"
            className={`n-btn icon sm${state.showGridOverlay ? ' active' : ''}`}
            title="Raster ein-/ausblenden"
            onClick={() => useApp.getState().toggleGridOverlay()}
          >
            <LayoutGrid size={15} />
          </button>
          <button type="button" className="n-btn icon sm" title="Verkleinern" onClick={() => stepZoom(-1)}>
            <ZoomOut size={15} />
          </button>
          <button
            type="button"
            className="n-btn sm nn-zoom-btn"
            title="Zoom zurücksetzen (an Seitenbreite anpassen)"
            onClick={() => setZoomMode('fit')}
          >
            {zoomMode === 'fit' ? 'Anpassen' : `${Math.round(scale * 100)}%`}
          </button>
          <button type="button" className="n-btn icon sm" title="Vergrößern" onClick={() => stepZoom(1)}>
            <ZoomIn size={15} />
          </button>
          <button
            type="button"
            className="n-btn icon sm"
            title="Versionsverlauf der Seite"
            onClick={() => setVersionsOpen(true)}
          >
            <History size={15} />
          </button>
          {notebook?.lock && (
            <button
              type="button"
              className="n-btn icon sm"
              title="Sperre verwalten oder entfernen"
              onClick={() => {
                if (notebook.lock) setLockRemoveOpen(true);
              }}
            >
              <Lock size={15} />
            </button>
          )}
          <button
            type="button"
            className="n-btn icon sm"
            title="Seite nach oben verschieben"
            onClick={() => useApp.getState().movePage(page.id, -1)}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            type="button"
            className="n-btn icon sm"
            title="Seite nach unten verschieben"
            onClick={() => useApp.getState().movePage(page.id, 1)}
          >
            <ChevronRight size={15} />
          </button>
          <button
            type="button"
            className="n-btn icon sm"
            title="Seite duplizieren"
            onClick={() => useApp.getState().duplicateCurrentPage()}
          >
            <Copy size={15} />
          </button>
          <button type="button" className="n-btn icon sm danger" title="Seite in den Papierkorb" onClick={() => void confirmDeletePage()}>
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      <div
        className={`nn-viewport tool-${state.tool}`}
        ref={viewportRef}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget && state.selectedBlockId) useApp.getState().selectBlock(null);
        }}
      >
        <div className="nn-sheet-wrap" style={{ width: PAGE_W * scale, height: PAGE_H * scale }}>
          <div
            className={`nn-sheet bg-${page.background}`}
            style={
              {
                width: PAGE_W,
                height: PAGE_H,
                transform: `scale(${scale})`,
                '--nn-scale': scale,
              } as CSSProperties
            }
            onPointerDown={(e) => {
              if (e.target === e.currentTarget && state.selectedBlockId) useApp.getState().selectBlock(null);
            }}
          >
            {state.showGridOverlay && <div className="nn-grid-overlay" aria-hidden="true" />}
            <DrawingCanvas
              strokes={page.strokes}
              tool={state.tool}
              shapeKind={state.shapeKind}
              color={state.penColor}
              width={state.penWidth}
              onAddStroke={(stroke) => store.addStroke(page.id, stroke)}
              onEraseStart={() => useApp.getState().beginAction()}
              onEraseMove={(strokes) => useApp.getState().setStrokes(page.id, strokes)}
            />

            <div className={`nn-blocks${drawMode ? ' draw-mode' : ''}`}>
              {page.blocks.map((block) => (
                <BlockView
                  key={block.id}
                  block={block}
                  scale={scale}
                  selected={state.selectedBlockId === block.id}
                  selectable={!drawMode}
                  allPages={pageLinks}
                  onSelect={() => useApp.getState().selectBlock(block.id)}
                  onUpdate={(patch, opts) => updateBlock(block.id, patch, opts)}
                  onBeginAction={() => useApp.getState().beginAction()}
                  onRemove={() => useApp.getState().removeBlock(page.id, block.id)}
                  onDuplicate={() => useApp.getState().duplicateBlock(page.id, block.id)}
                  onOpenLink={openLink}
                  onExportAttachment={exportAttachment}
                  onOpenWikiPage={openWikiPage}
                />
              ))}
            </div>

            {drawMode && <div className="nn-draw-hint">{drawHint} aktiv – „Auswahl“ oben links beendet den Zeichenmodus</div>}
          </div>
        </div>
      </div>

      <div className="nn-statusbar">
        <span>{loc ? `${loc.notebook.title} › ${loc.section.name}` : 'Notizbuch'}</span>
        <span>
          {stats.blocks} Blöcke · {stats.strokes} Zeichnungen · {stats.words} Wörter
        </span>
        <span className="grow" />
        {state.dirty ? (
          <span className="n-badge warn">Nicht als Datei gespeichert</span>
        ) : state.lastSavedAt ? (
          <span className="n-badge ok">Datei gespeichert {formatDate(state.lastSavedAt)}</span>
        ) : null}
        <span className="n-badge">
          {state.lastAutosaveAt ? `Autosave ${new Date(state.lastAutosaveAt).toLocaleTimeString('de-DE')}` : 'Autosave aktiv'}
        </span>
      </div>

      {versionsOpen && <VersionHistoryDialog pageId={page.id} onClose={() => setVersionsOpen(false)} />}
      {lockRemoveOpen && notebook && (
        <NotebookLockDialog notebookId={notebook.id} mode="remove" onClose={() => setLockRemoveOpen(false)} />
      )}
    </div>
  );
}
