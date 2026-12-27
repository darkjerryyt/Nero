import { useMemo, useState } from 'react';
import {
  Archive,
  BookOpen,
  Check,
  Copy,
  CornerDownRight,
  FilePlus2,
  FolderPlus,
  Link2,
  ListChecks,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Search,
  Star,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { formatDate } from '@nero/platform';
import { findBacklinks, findRelatedPages, outgoingLinks, resolveWikiTitle, type WikiLink } from '../model/links';
import { allPages, findPage, findSection, liveNotebooks, orderedPages, orderedSections } from '../model/notebook';
import { notebookTags, pageMatchesTag, searchNotebooks, type SearchHit } from '../model/search';
import { currentNotebook, currentPage, isNotebookLocked, useApp } from '../model/store';
import {
  PRIORITY_LABELS,
  collectTasks,
  filterTasks,
  formatDueLabel,
  isOverdue,
  priorityOf,
  sortTasks,
  taskCounts,
  type TaskDueFilter,
  type TaskEntry,
  type TaskStatusFilter,
} from '../model/tasks';
import type { Page, TaskPriority } from '../model/types';
import { NotebookLockDialog, TemplatePickerDialog, TrashDialog, useDialogs } from './Dialogs';

type SidebarTab = 'pages' | 'search' | 'tasks' | 'links';

const FIELD_LABELS: Record<SearchHit['field'], string> = {
  title: 'Titel',
  text: 'Text',
  checklist: 'Checkliste',
  table: 'Tabelle',
  tag: 'Tag',
  attachment: 'Anhang',
};

function TaskRow({ task, onOpen }: { task: TaskEntry; onOpen: () => void }) {
  const overdue = isOverdue(task.item);
  const prio = priorityOf(task.item);
  return (
    <div className={`nn-task-row${task.item.done ? ' done' : ''}${overdue ? ' overdue' : ''}`}>
      <input
        type="checkbox"
        checked={task.item.done}
        title={task.item.done ? 'Als offen markieren' : 'Als erledigt markieren'}
        aria-label={task.item.done ? 'Als offen markieren' : 'Als erledigt markieren'}
        onChange={(e) =>
          useApp
            .getState()
            .updateChecklistItem(task.pageId, task.blockId, task.item.id, { done: e.target.checked }, { history: true })
        }
      />
      <div className="nn-task-main">
        <button type="button" className="nn-task-text" onClick={onOpen} title="Zur Seite springen">
          {task.item.text}
        </button>
        <div className="nn-task-meta">
          <span className={`nn-prio-dot prio-${prio}`} title={`Priorität: ${PRIORITY_LABELS[prio]}`} />
          <span className="nn-ellipsis">
            {task.pageTitle}
            {task.blockTitle ? ` · ${task.blockTitle}` : ''}
          </span>
          {task.item.dueAt != null && (
            <span className={`nn-due-badge${overdue ? ' overdue' : ''}`} title="Fälligkeit">
              {formatDueLabel(task.item.dueAt)}
            </span>
          )}
          {task.item.reminderAt != null && (
            <span className="nn-due-badge reminder" title="Erinnerung aktiv">
              ⏰
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Sidebar({ onClose }: { onClose?: () => void }) {
  const state = useApp();
  const notebook = currentNotebook(state);
  const page = currentPage(state);
  const dialogs = useDialogs();
  const [tab, setTab] = useState<SidebarTab>('pages');
  const [query, setQuery] = useState('');
  const [templateDialog, setTemplateDialog] = useState<{
    mode: 'new' | 'apply';
    sectionId?: string | null;
    parentPageId?: string | null;
  } | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [lockDialog, setLockDialog] = useState<{ notebookId: string; mode: 'set' | 'unlock' | 'remove' } | null>(null);
  const [taskStatus, setTaskStatus] = useState<TaskStatusFilter>('open');
  const [taskDue, setTaskDue] = useState<TaskDueFilter>('all');
  const [taskPriority, setTaskPriority] = useState<TaskPriority | 'all'>('all');
  const [taskQuery, setTaskQuery] = useState('');

  const sections = notebook ? orderedSections(notebook.sections) : [];
  const tags = notebook ? notebookTags(notebook) : [];
  const hits = useMemo(() => searchNotebooks(state.notebooks, query), [state.notebooks, query]);
  const liveNbs = liveNotebooks(state.notebooks);
  const favoriteNotebook = !!notebook?.favorite;
  const lockedNow = isNotebookLocked(state, notebook);

  const counts = useMemo(() => taskCounts(state.notebooks), [state.notebooks]);
  const tasks = useMemo(() => {
    const all = collectTasks(state.notebooks);
    return sortTasks(
      filterTasks(all, { status: taskStatus, due: taskDue, priority: taskPriority, query: taskQuery }),
    );
  }, [state.notebooks, taskStatus, taskDue, taskPriority, taskQuery]);

  const quickAccess = useMemo(() => {
    const entries: { notebookId: string; sectionId: string; page: Page }[] = [];
    for (const nb of liveNbs) {
      for (const { section, page: p } of allPages(nb)) entries.push({ notebookId: nb.id, sectionId: section.id, page: p });
    }
    const favorites = entries.filter((e) => e.page.favorite).sort((a, b) => b.page.updatedAt - a.page.updatedAt);
    const recent = entries
      .filter((e) => !e.page.favorite)
      .sort((a, b) => b.page.updatedAt - a.page.updatedAt)
      .slice(0, 4);
    return { favorites: favorites.slice(0, 6), recent };
  }, [liveNbs]);

  const linksInfo = useMemo(() => {
    if (!page) return { outgoing: [], backlinks: [], related: [] };
    return {
      outgoing: outgoingLinks(page, state.notebooks, state.activeNotebookId),
      backlinks: findBacklinks(state.notebooks, { id: page.id, title: page.title }),
      related: findRelatedPages(state.notebooks, page, 6),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.id, page?.title, page?.tags, page?.blocks, state.notebooks, state.activeNotebookId]);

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
      message: `Soll der Abschnitt „${name}“ mit allen Unterabschnitten und Seiten wirklich gelöscht werden? (Seiten im Papierkorb bleiben erhalten.)`,
      okLabel: 'Löschen',
      danger: true,
    });
    if (ok) {
      useApp.getState().deleteSection(sectionId);
      useApp.getState().toast('Abschnitt gelöscht', 'info');
    }
  };

  const promptRenamePage = async (target: Page) => {
    const name = await dialogs.askText({ title: 'Seite umbenennen', label: 'Seitentitel', initial: target.title });
    if (name && name.trim()) useApp.getState().renamePage(target.id, name);
  };

  const confirmDeletePage = async (target: Page) => {
    const ok = await dialogs.askConfirm({
      title: 'Seite in den Papierkorb',
      message: `Soll die Seite „${target.title}“ in den Papierkorb verschoben werden? Du kannst sie dort wiederherstellen.`,
      okLabel: 'In Papierkorb',
      danger: true,
    });
    if (ok) {
      useApp.getState().deletePage(target.id);
      useApp.getState().toast('Seite in den Papierkorb verschoben', 'info');
    }
  };

  const duplicatePage = (target: Page) => {
    const store = useApp.getState();
    store.selectPage(target.id);
    store.duplicateCurrentPage();
    store.toast('Seite dupliziert', 'ok');
  };

  const switchNotebook = (id: string) => {
    if (id === state.activeNotebookId) return;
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
    if (liveNbs.length <= 1) {
      useApp.getState().toast('Mindestens ein Notizbuch muss bestehen bleiben.', 'warn');
      return;
    }
    const ok = await dialogs.askConfirm({
      title: 'Notizbuch in den Papierkorb',
      message: `Soll das Notizbuch „${notebook.title}“ in den Papierkorb verschoben werden? Du kannst es dort wiederherstellen.`,
      okLabel: 'In Papierkorb',
      danger: true,
    });
    if (ok) {
      useApp.getState().deleteNotebook(notebook.id);
      useApp.getState().toast('Notizbuch in den Papierkorb verschoben', 'info');
    }
  };

  const onLockClick = () => {
    if (!notebook) return;
    if (!notebook.lock) {
      setLockDialog({ notebookId: notebook.id, mode: 'set' });
      return;
    }
    if (state.sessionUnlocked.includes(notebook.id)) {
      useApp.getState().lockSession(notebook.id);
    } else {
      const first = notebook.sections.flatMap((s) => s.pages)[0];
      if (first) useApp.getState().selectPage(first.id);
      useApp.getState().toast('Das Notizbuch ist gesperrt. Gib das Passwort auf der Seite ein.', 'warn');
    }
  };

  const openHit = (hit: SearchHit) => {
    const store = useApp.getState();
    if (store.tagFilter) store.setTagFilter(null);
    store.selectPage(hit.pageId);
  };

  const openTask = (t: TaskEntry) => {
    const store = useApp.getState();
    if (store.tagFilter) store.setTagFilter(null);
    store.selectPage(t.pageId);
  };

  const openPageById = (pageId: string) => {
    const store = useApp.getState();
    if (store.tagFilter) store.setTagFilter(null);
    store.selectPage(pageId);
  };

  const openWiki = (title: string) => {
    const store = useApp.getState();
    const target = resolveWikiTitle(store.notebooks, title, store.activeNotebookId);
    if (target) {
      if (store.tagFilter) store.setTagFilter(null);
      store.selectPage(target.page.id);
    } else {
      store.toast(`Keine Seite mit dem Titel „${title}“ gefunden.`, 'warn');
    }
  };

  const openWikiLink = (link: WikiLink) => openWiki(link.title);

  const renderPageRow = (target: Page, depth: number, sectionId: string) => {
    const active = target.id === state.activePageId;
    return (
      <div
        key={target.id}
        className={`nn-page-row${active ? ' active' : ''}${target.favorite ? ' fav' : ''}`}
        style={{ paddingLeft: 12 + depth * 14 }}
      >
        <button type="button" className="nn-page-open" onClick={() => state.selectPage(target.id)} title={target.title}>
          <span className="nn-page-title nn-ellipsis">
            {depth > 0 && <span className="nn-sub-mark">↳ </span>}
            {target.favorite && <Star size={11} className="nn-fav-mark" fill="currentColor" />}
            {target.title}
          </span>
          <span className="nn-page-meta">
            {formatDate(target.updatedAt)}
            {target.tags.length > 0 && <span className="nn-page-tags">{target.tags.map((t) => `#${t}`).join(' ')}</span>}
          </span>
        </button>
        <div className="nn-row-actions">
          <button
            type="button"
            className={`nn-icon-btn${target.favorite ? ' fav-active' : ''}`}
            title={target.favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
            onClick={() => state.toggleFavoritePage(target.id)}
          >
            <Star size={12} fill={target.favorite ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            className="nn-icon-btn"
            title="Unterseite anlegen"
            onClick={() => setTemplateDialog({ mode: 'new', sectionId, parentPageId: target.id })}
          >
            <CornerDownRight size={12} />
          </button>
          <button type="button" className="nn-icon-btn" title="Seite umbenennen" onClick={() => void promptRenamePage(target)}>
            <Pencil size={12} />
          </button>
          <button type="button" className="nn-icon-btn" title="Seite duplizieren" onClick={() => duplicatePage(target)}>
            <Copy size={12} />
          </button>
          <button
            type="button"
            className="nn-icon-btn danger"
            title="In den Papierkorb"
            onClick={() => void confirmDeletePage(target)}
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>
    );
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
            {liveNbs.map((nb) => (
              <option key={nb.id} value={nb.id}>
                {nb.favorite ? '★ ' : ''}
                {nb.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={`n-btn icon sm${favoriteNotebook ? ' fav-active' : ''}`}
            title={favoriteNotebook ? 'Notizbuch aus Favoriten entfernen' : 'Notizbuch zu Favoriten hinzufügen'}
            onClick={() => notebook && state.toggleFavoriteNotebook(notebook.id)}
          >
            <Star size={14} fill={favoriteNotebook ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            className="n-btn icon sm"
            title={
              !notebook?.lock
                ? 'Notizbuch mit Passwort sperren'
                : lockedNow
                  ? 'Gesperrt – Passwort auf der Seite eingeben'
                  : 'Notizbuch für diese Sitzung sperren'
            }
            onClick={onLockClick}
          >
            {notebook?.lock && !lockedNow ? <LockOpen size={14} /> : <Lock size={14} />}
          </button>
        </div>
        <div className="nn-nb-row nn-nb-row2">
          <button type="button" className="n-btn sm" title="Neues Notizbuch" onClick={() => void promptNewNotebook()}>
            <Plus size={14} /> Neu
          </button>
          <button type="button" className="n-btn ghost sm" title="Notizbuch umbenennen" onClick={() => void promptRenameNotebook()}>
            <Pencil size={14} /> Umbenennen
          </button>
          <button type="button" className="n-btn ghost sm" title="Papierkorb öffnen" onClick={() => setTrashOpen(true)}>
            <Archive size={14} /> Papierkorb{notebook?.trash?.length ? ` (${notebook.trash.length})` : ''}
          </button>
          <span className="n-grow" />
          <button
            type="button"
            className="n-btn ghost icon sm danger"
            title="Notizbuch in den Papierkorb"
            disabled={liveNbs.length <= 1}
            onClick={() => void confirmDeleteNotebook()}
          >
            <Trash2 size={14} />
          </button>
        </div>
        <div className="n-tabs nn-side-tabs">
          <button type="button" className={`n-tab${tab === 'pages' ? ' active' : ''}`} onClick={() => setTab('pages')} title="Seiten">
            <StickyNote size={13} /> Seiten
          </button>
          <button type="button" className={`n-tab${tab === 'search' ? ' active' : ''}`} onClick={() => setTab('search')} title="Suche">
            <Search size={13} /> Suche
          </button>
          <button
            type="button"
            className={`n-tab${tab === 'tasks' ? ' active' : ''}`}
            onClick={() => setTab('tasks')}
            title="Aufgabenübersicht"
          >
            <ListChecks size={13} /> Aufgaben{counts.open > 0 ? ` (${counts.open})` : ''}
          </button>
          <button type="button" className={`n-tab${tab === 'links' ? ' active' : ''}`} onClick={() => setTab('links')} title="Links & Backlinks">
            <Link2 size={13} /> Links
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

          {(quickAccess.favorites.length > 0 || quickAccess.recent.length > 0) && !state.tagFilter && (
            <div className="nn-quick">
              {quickAccess.favorites.length > 0 && (
                <div className="nn-quick-group">
                  <div className="nn-quick-title">
                    <Star size={11} /> Schnellzugriff
                  </div>
                  <div className="nn-quick-chips">
                    {quickAccess.favorites.map((e) => (
                      <button
                        key={e.page.id}
                        type="button"
                        className="nn-quick-chip"
                        title={`${e.page.title} öffnen`}
                        onClick={() => state.selectPage(e.page.id)}
                      >
                        {e.page.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {quickAccess.recent.length > 0 && (
                <div className="nn-quick-group">
                  <div className="nn-quick-title">Zuletzt bearbeitet</div>
                  <div className="nn-quick-chips">
                    {quickAccess.recent.map((e) => (
                      <button
                        key={e.page.id}
                        type="button"
                        className="nn-quick-chip subtle"
                        title={`${e.page.title} öffnen`}
                        onClick={() => state.selectPage(e.page.id)}
                      >
                        {e.page.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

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
              const tree = orderedPages(section);
              const visible = state.tagFilter
                ? tree.filter(({ page: p }) => pageMatchesTag(p, state.tagFilter!))
                : tree;
              if (state.tagFilter && visible.length === 0) return null;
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
                    {visible.length === 0 && <div className="nn-pages-empty">Noch keine Seiten in diesem Abschnitt.</div>}
                    {visible.map(({ page: p, depth: pd }) =>
                      state.tagFilter ? (
                        <div key={p.id}>{renderPageRow(p, 0, section.id)}</div>
                      ) : (
                        <div key={p.id}>{renderPageRow(p, pd, section.id)}</div>
                      ),
                    )}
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

      {tab === 'tasks' && (
        <div className="nn-sidebar-body">
          <div className="nn-task-summary">
            <button
              type="button"
              className={`nn-task-stat${taskStatus === 'open' ? ' active' : ''}`}
              onClick={() => setTaskStatus('open')}
            >
              <strong>{counts.open}</strong>
              <span>Offen</span>
            </button>
            <button
              type="button"
              className={`nn-task-stat overdue${taskDue === 'overdue' ? ' active' : ''}`}
              onClick={() => {
                setTaskStatus('open');
                setTaskDue(taskDue === 'overdue' ? 'all' : 'overdue');
              }}
            >
              <strong>{counts.overdue}</strong>
              <span>Überfällig</span>
            </button>
            <button
              type="button"
              className={`nn-task-stat${taskDue === 'today' ? ' active' : ''}`}
              onClick={() => {
                setTaskStatus('open');
                setTaskDue(taskDue === 'today' ? 'all' : 'today');
              }}
            >
              <strong>{counts.today}</strong>
              <span>Heute</span>
            </button>
          </div>
          <div className="nn-task-filters">
            <div className="nn-search-box">
              <Search size={14} className="n-muted" />
              <input
                className="nn-search-input"
                value={taskQuery}
                placeholder="Aufgaben filtern…"
                onChange={(e) => setTaskQuery(e.target.value)}
              />
            </div>
            <div className="nn-task-filter-row">
              <select
                className="n-select nn-mini-select"
                title="Status"
                value={taskStatus}
                onChange={(e) => setTaskStatus(e.target.value as TaskStatusFilter)}
              >
                <option value="open">Offen</option>
                <option value="done">Erledigt</option>
                <option value="all">Alle</option>
              </select>
              <select
                className="n-select nn-mini-select"
                title="Fälligkeit"
                value={taskDue}
                onChange={(e) => setTaskDue(e.target.value as TaskDueFilter)}
              >
                <option value="all">Alle Fälligkeiten</option>
                <option value="overdue">Überfällig</option>
                <option value="today">Heute</option>
                <option value="week">Nächste 7 Tage</option>
                <option value="none">Ohne Datum</option>
              </select>
              <select
                className="n-select nn-mini-select"
                title="Priorität"
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as TaskPriority | 'all')}
              >
                <option value="all">Alle Prioritäten</option>
                <option value="high">Hoch</option>
                <option value="medium">Mittel</option>
                <option value="low">Niedrig</option>
              </select>
            </div>
          </div>
          {tasks.length === 0 ? (
            <div className="n-empty n-small nn-search-hint">
              <div className="n-empty-icon">
                <ListChecks size={22} />
              </div>
              <div>
                {counts.open + counts.done === 0
                  ? 'Noch keine Aufgaben. Füge eine Checkliste auf einer Seite ein und schreibe Aufgaben hinein.'
                  : 'Keine Aufgaben für diesen Filter.'}
              </div>
            </div>
          ) : (
            <div className="nn-task-list">
              {tasks.map((t) => (
                <TaskRow key={`${t.pageId}:${t.blockId}:${t.item.id}`} task={t} onOpen={() => openTask(t)} />
              ))}
            </div>
          )}
          <div className="n-small n-muted">
            Aufgaben aus Checklisten aller Notizbücher. Fällige Erinnerungen werden angezeigt, solange NeroNotizen geöffnet ist.
          </div>
        </div>
      )}

      {tab === 'links' && (
        <div className="nn-sidebar-body">
          {!page ? (
            <div className="n-empty n-small">Wähle eine Seite, um Links und Backlinks zu sehen.</div>
          ) : (
            <>
              <div className="nn-links-section">
                <div className="nn-links-title">
                  <Link2 size={13} /> Ausgehende Links <span className="n-muted">({linksInfo.outgoing.length})</span>
                </div>
                {linksInfo.outgoing.length === 0 ? (
                  <div className="n-small n-muted">
                    Schreibe <span className="n-mono">[[Seitentitel]]</span> in einen Textblock, um eine andere Seite zu
                    verlinken.
                  </div>
                ) : (
                  linksInfo.outgoing.map(({ link, target }) => (
                    <button
                      key={link.title.toLowerCase()}
                      type="button"
                      className={`nn-link-item${target ? '' : ' unresolved'}`}
                      onClick={() => openWikiLink(link)}
                      title={target ? `Öffnen: ${target.page.title}` : `Keine Seite „${link.title}“ gefunden`}
                    >
                      <span className="nn-ellipsis">{link.label}</span>
                      <span className="nn-link-state">{target ? (target.notebook.id === state.activeNotebookId ? target.section.name : target.notebook.title) : 'fehlt'}</span>
                    </button>
                  ))
                )}
              </div>

              <div className="nn-links-section">
                <div className="nn-links-title">
                  <CornerDownRight size={13} /> Backlinks – was verweist hierher?{' '}
                  <span className="n-muted">({linksInfo.backlinks.length})</span>
                </div>
                {linksInfo.backlinks.length === 0 ? (
                  <div className="n-small n-muted">Noch keine Seite verlinkt auf „{page.title}“.</div>
                ) : (
                  linksInfo.backlinks.map((b) => (
                    <button key={b.page.id} type="button" className="nn-link-item" onClick={() => openPageById(b.page.id)}>
                      <span className="nn-ellipsis">{b.page.title}</span>
                      <span className="nn-link-state">{b.section.name}</span>
                    </button>
                  ))
                )}
              </div>

              <div className="nn-links-section">
                <div className="nn-links-title">
                  <BookOpen size={13} /> Verwandte Notizen <span className="n-muted">({linksInfo.related.length})</span>
                </div>
                {linksInfo.related.length === 0 ? (
                  <div className="n-small n-muted">
                    Keine verwandten Seiten. Gleiche Tags oder Begriffe in anderen Seiten erzeugen Vorschläge.
                  </div>
                ) : (
                  linksInfo.related.map((r) => (
                    <button key={r.page.id} type="button" className="nn-link-item related" onClick={() => state.selectPage(r.page.id)}>
                      <span className="nn-ellipsis">{r.page.title}</span>
                      <span className="nn-related-reason nn-ellipsis">{r.reasons.join(' · ')}</span>
                    </button>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      )}

      {templateDialog && (
        <TemplatePickerDialog
          mode={templateDialog.mode}
          sectionId={templateDialog.sectionId}
          parentPageId={templateDialog.parentPageId ?? null}
          onClose={() => setTemplateDialog(null)}
        />
      )}
      {trashOpen && <TrashDialog onClose={() => setTrashOpen(false)} />}
      {lockDialog && (
        <NotebookLockDialog notebookId={lockDialog.notebookId} mode={lockDialog.mode} onClose={() => setLockDialog(null)} />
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
