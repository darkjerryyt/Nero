import { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  FilePlus2,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { formatDate } from '@nero/platform';
import { findPage, findSection, orderedSections } from '../model/notebook';
import { notebookTags, pageMatchesTag, searchNotebooks, type SearchHit } from '../model/search';
import { currentNotebook, useApp } from '../model/store';
import type { Page } from '../model/types';
import { TemplatePickerDialog, useDialogs } from './Dialogs';

type SidebarTab = 'pages' | 'search';

const FIELD_LABELS: Record<SearchHit['field'], string> = {
  title: 'Titel',
  text: 'Text',
  checklist: 'Checkliste',
  table: 'Tabelle',
  tag: 'Tag',
  attachment: 'Anhang',
};

export default function Sidebar({ onClose }: { onClose?: () => void }) {
  const state = useApp();
  const notebook = currentNotebook(state);
  const dialogs = useDialogs();
  const [tab, setTab] = useState<SidebarTab>('pages');
  const [query, setQuery] = useState('');
  const [templateDialog, setTemplateDialog] = useState<{ mode: 'new' | 'apply'; sectionId?: string | null } | null>(null);

  const sections = notebook ? orderedSections(notebook.sections) : [];
  const tags = notebook ? notebookTags(notebook) : [];
  const hits = useMemo(() => searchNotebooks(state.notebooks, query), [state.notebooks, query]);

  const promptNewSection = async (parentId: string | null) => {
    const name = await dialogs.askText({
      title: parentId ? 'Neuer Unterabschnitt' : 'Neuer Abschnitt',
      label: 'Name des Abschnitts',
      initial: '',
      placeholder: 'z. B. Projektideen',
      okLabel: 'Anlegen',
    });
    if (name && name.trim()) {
      useApp.getState().addSection(parentId, name);
      useApp.getState().toast('Abschnitt angelegt', 'ok');
    }
  };

  const promptRenameSection = async (sectionId: string, currentName: string) => {
    const name = await dialogs.askText({ title: 'Abschnitt umbenennen', label: 'Name', initial: currentName });
    if (name && name.trim()) useApp.getState().renameSection(sectionId, name);
  };

  const confirmDeleteSection = async (sectionId: string, name: string) => {
    const ok = await dialogs.askConfirm({
      title: 'Abschnitt löschen',
      message: `Soll der Abschnitt „${name}“ mit allen Unterabschnitten und Seiten wirklich gelöscht werden?`,
      okLabel: 'Löschen',
      danger: true,
    });
    if (ok) {
      useApp.getState().deleteSection(sectionId);
      useApp.getState().toast('Abschnitt gelöscht', 'info');
    }
  };

  const promptRenamePage = async (page: Page) => {
    const name = await dialogs.askText({ title: 'Seite umbenennen', label: 'Seitentitel', initial: page.title });
    if (name && name.trim()) useApp.getState().renamePage(page.id, name);
  };

  const confirmDeletePage = async (page: Page) => {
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

  const duplicatePage = (page: Page) => {
    const store = useApp.getState();
    store.selectPage(page.id);
    store.duplicateCurrentPage();
    store.toast('Seite dupliziert', 'ok');
  };

  const switchNotebook = (id: string) => {
    if (id === state.activeNotebookId) return;
    // Ungespeicherte Änderungen vor dem Wechsel lokal sichern.
    void useApp.getState().saveLibrary();
    useApp.getState().switchNotebook(id);
  };

  const promptNewNotebook = async () => {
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

  const promptRenameNotebook = async () => {
    if (!notebook) return;
    const name = await dialogs.askText({ title: 'Notizbuch umbenennen', label: 'Name', initial: notebook.title });
    if (name && name.trim()) useApp.getState().renameNotebook(notebook.id, name);
  };

  const confirmDeleteNotebook = async () => {
    if (!notebook) return;
    const ok = await dialogs.askConfirm({
      title: 'Notizbuch löschen',
      message: `Soll das Notizbuch „${notebook.title}“ mit allen Abschnitten und Seiten wirklich gelöscht werden?`,
      okLabel: 'Löschen',
      danger: true,
    });
    if (ok) {
      useApp.getState().deleteNotebook(notebook.id);
      useApp.getState().toast('Notizbuch gelöscht', 'info');
    }
  };

  const openHit = (hit: SearchHit) => {
    const store = useApp.getState();
    if (store.tagFilter) store.setTagFilter(null);
    store.selectPage(hit.pageId);
  };

  return (
    <aside className="nn-sidebar">
      <div className="nn-sidebar-head">
        <div className="nn-nb-row">
          <BookOpen size={15} className="n-accent" />
          <select
            className="n-select nn-nb-select"
            value={state.activeNotebookId ?? ''}
            onChange={(e) => switchNotebook(e.target.value)}
            title="Notizbuch wählen"
          >
            {state.notebooks.map((nb) => (
              <option key={nb.id} value={nb.id}>
                {nb.title}
              </option>
            ))}
          </select>
          <button type="button" className="n-btn icon sm" title="Neues Notizbuch" onClick={() => void promptNewNotebook()}>
            <Plus size={15} />
          </button>
          <button type="button" className="n-btn icon sm" title="Notizbuch umbenennen" onClick={() => void promptRenameNotebook()}>
            <Pencil size={14} />
          </button>
          <button
            type="button"
            className="n-btn icon sm danger"
            title="Notizbuch löschen"
            disabled={state.notebooks.length <= 1}
            onClick={() => void confirmDeleteNotebook()}
          >
            <Trash2 size={14} />
          </button>
        </div>
        <div className="n-tabs nn-side-tabs">
          <button type="button" className={`n-tab${tab === 'pages' ? ' active' : ''}`} onClick={() => setTab('pages')}>
            <StickyNote size={14} /> Seiten
          </button>
          <button type="button" className={`n-tab${tab === 'search' ? ' active' : ''}`} onClick={() => setTab('search')}>
            <Search size={14} /> Suche
          </button>
          {onClose && (
            <button type="button" className="n-btn icon ghost sm nn-side-close" title="Seitenleiste schließen" onClick={onClose}>
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      {tab === 'pages' && (
        <div className="nn-sidebar-body">
          <div className="nn-side-actions">
            <button
              type="button"
              className="n-btn primary sm n-grow"
              onClick={() => setTemplateDialog({ mode: 'new', sectionId: state.activeSectionId })}
            >
              <FilePlus2 size={14} /> Neue Seite
            </button>
            <button type="button" className="n-btn sm" title="Neuen Abschnitt anlegen" onClick={() => void promptNewSection(null)}>
              <FolderPlus size={14} /> Abschnitt
            </button>
          </div>

          {tags.length > 0 && (
            <div className="nn-tag-filter">
              <button
                type="button"
                className={`nn-tag-chip${state.tagFilter === null ? ' active' : ''}`}
                onClick={() => state.setTagFilter(null)}
              >
                Alle
              </button>
              {tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`nn-tag-chip${state.tagFilter === tag ? ' active' : ''}`}
                  onClick={() => state.setTagFilter(state.tagFilter === tag ? null : tag)}
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}

          <div className="nn-tree">
            {sections.map(({ section, depth }) => {
              const visiblePages = state.tagFilter
                ? section.pages.filter((p) => pageMatchesTag(p, state.tagFilter!))
                : section.pages;
              if (state.tagFilter && visiblePages.length === 0) return null;
              return (
                <div key={section.id} className="nn-section">
                  <div
                    className={`nn-section-row${state.activeSectionId === section.id ? ' active' : ''}`}
                    style={{ paddingLeft: 6 + depth * 14 }}
                  >
                    <button
                      type="button"
                      className="nn-section-name"
                      title={section.name}
                      onClick={() => state.selectSection(section.id)}
                    >
                      {depth > 0 && <span className="nn-sub-mark">↳</span>}
                      <span className="nn-ellipsis">{section.name}</span>
                    </button>
                    <div className="nn-row-actions">
                      <button
                        type="button"
                        className="nn-icon-btn"
                        title="Neue Seite in diesem Abschnitt"
                        onClick={() => setTemplateDialog({ mode: 'new', sectionId: section.id })}
                      >
                        <Plus size={13} />
                      </button>
                      <button
                        type="button"
                        className="nn-icon-btn"
                        title="Unterabschnitt anlegen"
                        onClick={() => void promptNewSection(section.id)}
                      >
                        <FolderPlus size={13} />
                      </button>
                      <button
                        type="button"
                        className="nn-icon-btn"
                        title="Abschnitt umbenennen"
                        onClick={() => void promptRenameSection(section.id, section.name)}
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        type="button"
                        className="nn-icon-btn danger"
                        title="Abschnitt löschen"
                        onClick={() => void confirmDeleteSection(section.id, section.name)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                  <div className="nn-pages">
                    {visiblePages.length === 0 && (
                      <div className="nn-pages-empty">Noch keine Seiten in diesem Abschnitt.</div>
                    )}
                    {visiblePages.map((page) => {
                      const active = page.id === state.activePageId;
                      return (
                        <div
                          key={page.id}
                          className={`nn-page-row${active ? ' active' : ''}`}
                          style={{ paddingLeft: 12 + depth * 14 }}
                        >
                          <button
                            type="button"
                            className="nn-page-open"
                            onClick={() => state.selectPage(page.id)}
                            title={page.title}
                          >
                            <span className="nn-page-title nn-ellipsis">{page.title}</span>
                            <span className="nn-page-meta">
                              {formatDate(page.updatedAt)}
                              {page.tags.length > 0 && (
                                <span className="nn-page-tags">{page.tags.map((t) => `#${t}`).join(' ')}</span>
                              )}
                            </span>
                          </button>
                          <div className="nn-row-actions">
                            <button
                              type="button"
                              className="nn-icon-btn"
                              title="Seite umbenennen"
                              onClick={() => void promptRenamePage(page)}
                            >
                              <Pencil size={12} />
                            </button>
                            <button
                              type="button"
                              className="nn-icon-btn"
                              title="Seite duplizieren"
                              onClick={() => duplicatePage(page)}
                            >
                              <Copy size={12} />
                            </button>
                            <button
                              type="button"
                              className="nn-icon-btn danger"
                              title="Seite löschen"
                              onClick={() => void confirmDeletePage(page)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'search' && (
        <div className="nn-sidebar-body">
          <div className="nn-search-box">
            <Search size={15} className="n-muted" />
            <input
              className="nn-search-input"
              value={query}
              placeholder="Alle Notizbücher durchsuchen…"
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" className="nn-icon-btn" title="Leeren" onClick={() => setQuery('')}>
                <X size={14} />
              </button>
            )}
          </div>
          {!query.trim() && (
            <div className="n-empty nn-search-hint">
              <div className="n-empty-icon">
                <Search size={22} />
              </div>
              <div>
                Volltextsuche über alle Notizbücher: Titel, Texte, Checklisten, Tabellen, Anhänge und Tags.
              </div>
            </div>
          )}
          {query.trim() && hits.length === 0 && (
            <div className="nn-pages-empty" style={{ padding: 16 }}>
              Keine Treffer für „{query}“.
            </div>
          )}
          {hits.length > 0 && (
            <div className="nn-search-results">
              <div className="nn-search-count">
                <Check size={13} /> {hits.length} Treffer
              </div>
              {hits.map((hit, idx) => (
                <button
                  key={`${hit.pageId}-${hit.field}-${idx}`}
                  type="button"
                  className="nn-search-hit"
                  onClick={() => openHit(hit)}
                >
                  <div className="nn-hit-head">
                    <span className="nn-hit-title nn-ellipsis">{hit.pageTitle}</span>
                    <span className="nn-hit-field">{FIELD_LABELS[hit.field]}</span>
                  </div>
                  <div className="nn-hit-path nn-ellipsis">
                    {hit.notebookTitle} › {hit.sectionName}
                  </div>
                  <div className="nn-hit-snippet">{hit.snippet}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {templateDialog && (
        <TemplatePickerDialog
          mode={templateDialog.mode}
          sectionId={templateDialog.sectionId}
          onClose={() => setTemplateDialog(null)}
        />
      )}
    </aside>
  );
}

/** Hilfsfunktion für den Seitenwechsel per Tastatur/Toolbar. */
export function pageExistsInState(pageId: string | null | undefined): boolean {
  return !!findPage(useApp.getState().notebooks, pageId);
}

export function sectionExists(sectionId: string | null | undefined): boolean {
  return !!findSection(useApp.getState().notebooks, sectionId);
}
