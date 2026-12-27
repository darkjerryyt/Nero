import { useMemo, useState } from 'react';
import { ArrowRight, FolderOpen, Gamepad2, Pencil, Play, Plus, Power, RefreshCw, Search, Star, Trash2 } from 'lucide-react';
import { host } from '@nero/platform';
import type { LauncherCtx } from '../ctx';
import { EXTRA_SORT_OPTIONS, filterAndSortExtras, type ExtraSort } from '../extras-filter';
import { EmptyState, ExtraIcon, PageHead } from '../ui/Brand';

export default function ExtrasPage({ ctx }: { ctx: LauncherCtx }) {
  const { extras } = ctx;
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<ExtraSort>('name-asc');
  const visible = useMemo(() => filterAndSortExtras(extras, query, sort), [extras, query, sort]);

  return (
    <div className="page extras-page">
      <PageHead
        kicker="EIGENE STARTS"
        title="Spiele & Programme"
        description="Eigene Spiele, Werkzeuge und portable Programme an einem Ort starten – mit Startparametern, Favoriten und Schnellzugriff."
        actions={
          host.isDesktop ? (
            <>
              <button type="button" className="n-btn" onClick={ctx.openScanExtras}>
                <RefreshCw size={15} /> PC scannen
              </button>
              <button type="button" className="n-btn primary" onClick={ctx.openAddExtra}>
                <Plus size={15} /> Spiel oder Programm hinzufügen
              </button>
            </>
          ) : undefined
        }
      />

      {!host.isDesktop && (
        <EmptyState icon={<Gamepad2 size={22} />}>
          Eigene Starts werden in der Windows-Version des Launchers unter <span className="n-mono">%APPDATA%/NeroEcosystem</span>{' '}
          gespeichert und sind hier nicht verfügbar.
        </EmptyState>
      )}

      {host.isDesktop && extras.length === 0 && (
        <EmptyState icon={<Gamepad2 size={22} />}>
          Noch keine eigenen Spiele oder Programme. Klicke auf „PC scannen“, um installierte Spiele und Programme zu finden, oder füge
          eine EXE oder Verknüpfung hinzu – der Launcher merkt sich Pfad, Argumente und Favorit.
        </EmptyState>
      )}

      {host.isDesktop && extras.length > 0 && (
        <div className="extras-toolbar n-panel">
          <div className="search-field extras-search">
            <Search size={15} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Spiele & Programme suchen (Name, Pfad, Steam-App-ID) …"
              aria-label="Spiele und Programme durchsuchen"
            />
            {query && (
              <button type="button" className="n-btn ghost sm" onClick={() => setQuery('')} aria-label="Suche leeren">
                Leeren
              </button>
            )}
          </div>
          <label className="extras-sort">
            <span className="n-small n-muted">Sortieren</span>
            <select className="n-input" value={sort} onChange={(e) => setSort(e.target.value as ExtraSort)} aria-label="Sortierung">
              {EXTRA_SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <span className="n-small n-muted extras-count">
            {visible.length} von {extras.length}
          </span>
        </div>
      )}

      {host.isDesktop && extras.length > 0 && visible.length === 0 && (
        <EmptyState icon={<Search size={22} />}>
          Keine Spiele oder Programme für „{query.trim()}“ gefunden.
        </EmptyState>
      )}

      {host.isDesktop && visible.length > 0 && (
        <div className="extra-grid">
          {visible.map((ex) => (
            <article key={ex.id} className={`n-panel extra-card ${ex.running ? 'running' : ''}`}>
              <div className="extra-head">
                <span className="extra-icon">
                  <ExtraIcon ex={ex} />
                </span>
                <div className="extra-title">
                  <strong>{ex.name}</strong>
                  <span className="n-small n-muted">
                    {ex.kind === 'game' ? 'Spiel' : 'Programm'}
                    {ex.favorite ? ' · Favorit' : ''}
                  </span>
                </div>
                <button
                  type="button"
                  className={`n-btn icon ghost sm ${ex.favorite ? 'fav' : ''}`}
                  title={ex.favorite ? 'Favorit entfernen' : 'Als Favorit markieren'}
                  onClick={() => ctx.updateExtraItem(ex.id, { favorite: !ex.favorite })}
                >
                  <Star size={14} fill={ex.favorite ? 'currentColor' : 'none'} />
                </button>
              </div>
              <div className="extra-path n-mono n-small" title={ex.installDir || ex.path}>
                {ex.steamAppId ? `Steam-Spiel · App ${ex.steamAppId}${ex.installDir ? ` · ${ex.installDir}` : ''}` : ex.path}
              </div>
              {ex.args && !ex.steamAppId && <div className="n-small n-muted extra-args">Argumente: {ex.args}</div>}
              {ex.running && <span className="n-badge ok">Läuft</span>}
              <div className="extra-actions">
                <button type="button" className="n-btn primary sm" disabled={!!ex.running} onClick={() => ctx.launchExtra(ex)}>
                  <Play size={13} /> Starten
                </button>
                {ex.running && (
                  <button type="button" className="n-btn sm" onClick={() => ctx.closeExtra(ex)}>
                    <Power size={13} /> Schließen
                  </button>
                )}
                <span className="n-grow" />
                <button type="button" className="n-btn icon ghost sm" title="Im Ordner zeigen" onClick={() => ctx.revealExtra(ex)}>
                  <FolderOpen size={14} />
                </button>
                <button type="button" className="n-btn icon ghost sm" title="Bearbeiten" onClick={() => ctx.openEditExtra(ex)}>
                  <Pencil size={14} />
                </button>
                <button type="button" className="n-btn icon ghost sm danger-icon" title="Entfernen" onClick={() => ctx.askRemoveExtra(ex)}>
                  <Trash2 size={14} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {host.isDesktop && extras.length > 0 && (
        <div className="n-panel tip-panel">
          <ArrowRight size={15} />
          <span className="n-small n-muted">
            Tipp: Favorisierte Spiele und Programme erscheinen auf der Übersicht unter „Schnellzugriff“. Mit „PC scannen“ findet der
            Launcher installierte Programme und Spiele über Startmenü, Desktop-Verknüpfungen und die Windows-Registry; übernommen
            wird nur, was du im Scan-Dialog auswählst. Gestartet werden nur die von dir hinterlegten Programme.
          </span>
        </div>
      )}
    </div>
  );
}
