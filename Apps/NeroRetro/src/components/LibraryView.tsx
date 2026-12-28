import { useMemo, useState } from 'react';
import {
  Gamepad2,
  Grid3X3,
  Library,
  Play,
  Search,
  Star,
  Upload,
} from 'lucide-react';
import { EmptyState, PageHead, Pill } from '@nero/gaming';
import {
  allCategories,
  filterGames,
  formatBytes,
  formatDate,
  formatDuration,
  gameInitial,
  gameReadiness,
  PLATFORM_COLORS,
  PLATFORM_LABELS,
  PLATFORMS,
  READINESS_LABELS,
  type LibraryFilter,
} from '../core/format';
import type { RetroGame, RetroLibrary, RetroPlatform } from '../core/types';

export function LibraryView({
  library,
  selectedGameId,
  onSelect,
  onStartGame,
  startingGameId,
  onNavigate,
}: {
  library: RetroLibrary | null;
  selectedGameId: string | null;
  onSelect: (id: string | null) => void;
  onStartGame: (gameId: string, profileId?: string) => Promise<void>;
  startingGameId: string;
  onNavigate: (section: string) => void;
}) {
  const games = library?.games || [];
  const [filter, setFilter] = useState<LibraryFilter>({
    query: '',
    platform: 'all',
    onlyFavorites: false,
    category: '',
    status: 'all',
    sort: 'name',
  });
  const filtered = useMemo(() => filterGames(games, filter), [games, filter]);
  const categories = useMemo(() => allCategories(games), [games]);

  if (selectedGameId) return null; // Detailseite wird von App.tsx gerendert.

  if (games.length === 0) {
    return (
      <div className="retro-page">
        <PageHead
          kicker="Spielebibliothek"
          title="Bibliothek"
          description="Noch keine Spiele importiert. Originaldateien bleiben unverändert; NeroRetro arbeitet mit Kopien im eigenen Datenordner."
          actions={<button type="button" className="retro-btn primary" onClick={() => onNavigate('import')}><Upload size={16} /> Spiele importieren</button>}
        />
        <EmptyState title="Die Bibliothek ist leer" text="Importiere Spiele über Dateien, Ordner, Archive, ISO/IMG-Abbilder, APK-Dateien oder Drag-and-drop." />
      </div>
    );
  }

  return (
    <div className="retro-page">
      <PageHead
        kicker="Spielebibliothek"
        title="Bibliothek"
        description={`${games.length} Spiele · ${games.filter((g) => g.favorite).length} Favoriten · ${games.reduce((a, g) => a + (g.playtimeMs || 0), 0) > 0 ? formatDuration(games.reduce((a, g) => a + (g.playtimeMs || 0), 0)) + ' Spielzeit' : 'noch keine Spielzeit'}`}
        actions={<button type="button" className="retro-btn primary" onClick={() => onNavigate('import')}><Upload size={16} /> Importieren</button>}
      />

      <div className="retro-toolbar retro-library-toolbar">
        <label className="retro-search">
          <Search size={15} />
          <input
            value={filter.query}
            onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
            placeholder="Spiele durchsuchen (Name, Plattform, Kategorie, Hinweis) …"
            aria-label="Spiele durchsuchen"
          />
        </label>
        <label className="retro-field compact">
          <span>Plattform</span>
          <select value={filter.platform} onChange={(e) => setFilter((f) => ({ ...f, platform: e.target.value as RetroPlatform | 'all' }))}>
            <option value="all">Alle Plattformen</option>
            {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABELS[p]}</option>)}
          </select>
        </label>
        <label className="retro-field compact">
          <span>Status</span>
          <select value={filter.status} onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value as LibraryFilter['status'] }))}>
            <option value="all">Alle</option>
            <option value="ready">Startbereit</option>
            <option value="needs-setup">Einrichtung nötig</option>
            <option value="unconfirmed">Bestätigung nötig</option>
          </select>
        </label>
        <label className="retro-field compact">
          <span>Kategorie</span>
          <select value={filter.category} onChange={(e) => setFilter((f) => ({ ...f, category: e.target.value }))}>
            <option value="">Alle Kategorien</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="retro-field compact">
          <span>Sortierung</span>
          <select value={filter.sort} onChange={(e) => setFilter((f) => ({ ...f, sort: e.target.value as LibraryFilter['sort'] }))}>
            <option value="name">Name (A–Z)</option>
            <option value="added">Zuletzt hinzugefügt</option>
            <option value="lastPlayed">Zuletzt gespielt</option>
            <option value="playtime">Meiste Spielzeit</option>
            <option value="year">Erscheinungsjahr</option>
          </select>
        </label>
        <button
          type="button"
          className={`retro-btn sm ${filter.onlyFavorites ? 'active-toggle' : ''}`}
          onClick={() => setFilter((f) => ({ ...f, onlyFavorites: !f.onlyFavorites }))}
          aria-pressed={filter.onlyFavorites}
        >
          <Star size={14} /> Nur Favoriten
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="Keine Spiele für diese Filter" text="Suche oder Filter anpassen." />
      ) : (
        <div className="retro-game-grid">
          {filtered.map((game) => (
            <GameCard
              key={game.id}
              game={game}
              onOpen={() => onSelect(game.id)}
              onStart={() => void onStartGame(game.id)}
              starting={startingGameId === game.id}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function GameCard({ game, onOpen, onStart, starting }: { game: RetroGame; onOpen: () => void; onStart: () => void; starting: boolean }) {
  const readiness = gameReadiness(game);
  const profile = game.profiles.find((p) => p.id === game.activeProfileId) || game.profiles[0];
  const color = PLATFORM_COLORS[game.platform];
  return (
    <article className="retro-game-card" style={{ ['--platform-color' as string]: color }}>
      <button type="button" className="retro-game-cover" onClick={onOpen} aria-label={`${game.name} öffnen`}>
        {game.coverDataUrl ? (
          <img src={game.coverDataUrl} alt={`Cover von ${game.name}`} />
        ) : (
          <span className="retro-cover-fallback">
            <span className="retro-cover-initial">{gameInitial(game.name)}</span>
            <span className="retro-cover-platform">{PLATFORM_LABELS[game.platform]}</span>
          </span>
        )}
        {game.favorite && <span className="retro-cover-fav" title="Favorit"><Star size={13} fill="currentColor" /></span>}
        <span className="retro-cover-play"><Play size={15} fill="currentColor" /> Starten</span>
      </button>
      <div className="retro-game-card-body">
        <button type="button" className="retro-game-name" onClick={onOpen}>{game.name}</button>
        <div className="retro-game-sub">
          {PLATFORM_LABELS[game.platform]}{game.year ? ` · ${game.year}` : ''}{game.originalPlatform ? ` · ${game.originalPlatform}` : ''}
        </div>
        <div className="retro-game-pills">
          <Pill tone={readiness === 'ready' ? 'ok' : readiness === 'needs-setup' ? 'warn' : 'err'}>{READINESS_LABELS[readiness]}</Pill>
          {profile && <Pill>{profile.emulator === 'native' ? 'Host-Kompatibilität' : profile.emulator === 'android-emulator' ? 'Android-Emulator' : profile.emulator}</Pill>}
        </div>
        <div className="retro-game-meta">
          <span>{game.lastPlayedAt ? `Zuletzt: ${formatDate(game.lastPlayedAt, false)}` : 'Noch nicht gespielt'}</span>
          <span>{formatDuration(game.playtimeMs)} · {formatBytes(game.sizeBytes)}</span>
        </div>
        <div className="retro-game-actions">
          <button type="button" className="retro-btn primary sm" onClick={(e) => { e.stopPropagation(); onStart(); }} disabled={starting || readiness === 'unconfirmed'}>
            <Play size={13} /> {starting ? 'Starte …' : 'Starten'}
          </button>
          <button type="button" className="retro-btn sm" onClick={onOpen}>
            <Grid3X3 size={13} /> Details
          </button>
        </div>
      </div>
    </article>
  );
}

export { Library };
