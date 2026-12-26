import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  FilePlus2,
  Plus,
  Tag,
  Trash2,
} from 'lucide-react';
import { formatDate, host } from '@nero/platform';
import { useAssetVersion } from '../hooks';
import { allPages, findPage, pageStats } from '../model/notebook';
import { currentPage, exportAttachmentBlock, useApp } from '../model/store';
import type { AttachmentBlock, BackgroundType, Block, LinkBlock, Page } from '../model/types';
import { PAGE_H, PAGE_W } from '../model/types';
import BlockView from './BlockView';
import { useDialogs } from './Dialogs';
import DrawingCanvas from './DrawingCanvas';

const BACKGROUND_OPTIONS: { id: BackgroundType; label: string }[] = [
  { id: 'blank', label: 'Leer' },
  { id: 'lined', label: 'Liniert' },
  { id: 'grid', label: 'Kariert' },
  { id: 'dots', label: 'Punktraster' },
];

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
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth - 28;
      setScale(Math.max(0.3, Math.min(1, w / PAGE_W)));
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

  const notebook = state.notebooks.find((n) => n.id === state.activeNotebookId) ?? null;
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

  const loc = findPage(state.notebooks, page.id);
  const stats = pageStats(page);
  const store = useApp.getState();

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

  const exportAttachment = (block: AttachmentBlock) => {
    void exportAttachmentBlock(block.assetId, block.name, block.mime);
  };

  const confirmDeletePage = async () => {
    const ok = await dialogs.askConfirm({
      title: 'Seite löschen',
      message: `Soll die Seite „${page.title}“ wirklich gelöscht werden?`,
      okLabel: 'Löschen',
      danger: true,
    });
    if (ok) {
      useApp.getState().deletePage(page.id);
      useApp.getState().toast('Seite gelöscht', 'info');
    }
  };

  const drawMode = state.tool !== 'select';
  const drawHint =
    state.tool === 'pen' ? 'Stift' : state.tool === 'highlighter' ? 'Textmarker' : 'Radierer';

  return (
    <div className="nn-pagearea">
      <div className="nn-pagebar">
        <PageTitleInput pageId={page.id} title={page.title} />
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
          <button type="button" className="n-btn icon sm danger" title="Seite löschen" onClick={() => void confirmDeletePage()}>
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
            <DrawingCanvas
              strokes={page.strokes}
              tool={state.tool}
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
                />
              ))}
            </div>

            {drawMode && <div className="nn-draw-hint">{drawHint} aktiv – „Auswahl“ oben links beendet den Zeichenmodus</div>}
          </div>
        </div>
      </div>

      <div className="nn-statusbar">
        <span>
          {loc ? `${loc.notebook.title} › ${loc.section.name}` : 'Notizbuch'}
        </span>
        <span>
          {stats.blocks} Blöcke · {stats.strokes} Striche · {stats.words} Wörter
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
    </div>
  );
}
