import { useMemo, useState } from 'react';
import { FileSearch, FolderKanban, History, Search, Trash2 } from 'lucide-react';
import { host } from '@nero/platform';
import type { LauncherCtx } from '../ctx';
import { EmptyState, FileResults, PageHead, RecentRow, SectionHead } from '../ui/Brand';

export default function ProjectsPage({ ctx }: { ctx: LauncherCtx }) {
  const [filter, setFilter] = useState<string>('all');
  const appIdsInRecents = useMemo(() => {
    const ids: string[] = [];
    for (const r of ctx.recents) if (!ids.includes(r.app)) ids.push(r.app);
    return ids;
  }, [ctx.recents]);
  const filtered = filter === 'all' ? ctx.recents : ctx.recents.filter((r) => r.app === filter);
  const appName = (id: string) => ctx.apps.find((a) => a.id === id)?.name || id;

  return (
    <div className="page projects-page">
      <PageHead
        kicker="DATEIEN & PROJEKTE"
        title="Projekte"
        description="Zuletzt verwendete Projekte aller Nero-Programme und die gemeinsame Suche im Nero-Dokumentordner."
        actions={
          ctx.recents.length > 0 ? (
            <button type="button" className="n-btn danger ghost" onClick={ctx.askClearRecents}>
              <Trash2 size={14} /> Verlauf leeren
            </button>
          ) : undefined
        }
      />

      <section className="n-panel search-panel">
        <SectionHead icon={<Search size={16} />} title="Dateisuche im Nero-Ordner" />
        <div className="search-field">
          <Search size={15} />
          <input
            type="search"
            value={ctx.query}
            onChange={(e) => ctx.setQuery(e.target.value)}
            placeholder={host.isDesktop ? 'Dateiname suchen, z. B. Bericht, Angebot, .docx …' : 'Dateisuche ist in der Windows-Version verfügbar'}
            disabled={!host.isDesktop}
            aria-label="Dateien im Nero-Ordner durchsuchen"
          />
          {ctx.query && (
            <button type="button" className="n-btn ghost sm" onClick={() => ctx.setQuery('')}>
              Leeren
            </button>
          )}
        </div>
        <div className="n-small n-muted search-hint">
          Durchsucht <span className="n-mono">{ctx.status?.docsDir || 'Dokumente/NeroEcosystem'}</span> nach Dateinamen mit
          Nero-Endungen (DOCX, XLSX, PPTX, NERO* u. a.). Es werden keine Dateiinhalte gelesen.
        </div>
        {host.isDesktop && ctx.query.trim().length >= 2 && (
          <div className="search-results">
            <FileResults
              files={ctx.files}
              loading={ctx.filesLoading}
              query={ctx.query.trim()}
              onOpen={ctx.openFile}
              onReveal={(f) => ctx.revealPath(f.path)}
            />
          </div>
        )}
        {host.isDesktop && ctx.query.trim().length === 1 && (
          <div className="n-small n-muted">Bitte mindestens zwei Zeichen eingeben.</div>
        )}
      </section>

      <section>
        <SectionHead
          icon={<History size={16} />}
          title={`Zuletzt verwendete Projekte${ctx.recents.length ? ` (${ctx.recents.length})` : ''}`}
          aside={
            appIdsInRecents.length > 0 ? (
              <div className="chip-row">
                <button type="button" className={`chip ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
                  Alle
                </button>
                {appIdsInRecents.map((id) => (
                  <button key={id} type="button" className={`chip ${filter === id ? 'active' : ''}`} onClick={() => setFilter(id)}>
                    {appName(id)}
                  </button>
                ))}
              </div>
            ) : null
          }
        />
        {filtered.length === 0 ? (
          <EmptyState icon={<FolderKanban size={22} />}>
            {ctx.recents.length === 0
              ? 'Noch keine zuletzt verwendeten Projekte. Sobald du in einer Nero-App speicherst, erscheint das Projekt hier.'
              : 'Keine Projekte für diesen Filter.'}
          </EmptyState>
        ) : (
          <div className="recent-list n-panel">
            {filtered.map((r) => (
              <RecentRow
                key={r.id}
                entry={r}
                busy={ctx.busyKey === `recent:${r.id}`}
                onOpen={() => ctx.openRecent(r)}
                onFavorite={() => ctx.toggleRecentFavorite(r)}
                onRemove={() => ctx.removeRecent(r)}
                showPath
              />
            ))}
          </div>
        )}
      </section>

      <div className="n-panel projects-info">
        <FileSearch size={16} />
        <div className="n-small n-muted">
          Der Verlauf speichert nur Name, Pfad, Größe, App und Zeitpunkt – keine Dokumentinhalte. Favorisierte Projekte bleiben
          oben in der Liste. Dokumente werden im gemeinsamen Ordner{' '}
          <span className="n-mono">{ctx.status?.docsDir || 'Dokumente/NeroEcosystem'}</span> abgelegt.
        </div>
      </div>
    </div>
  );
}
