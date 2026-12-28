import {
  Archive,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Download,
  FolderKanban,
  Gamepad2,
  HardDrive,
  History,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Zap,
} from 'lucide-react';
import { formatBytes, formatDate, host } from '@nero/platform';
import type { LauncherCtx } from '../ctx';
import type { AppStatus } from '../launcher-api';
import { GAMING_IDS } from '../apps';
import {
  AppGlyph,
  EmptyState,
  NEWS,
  RecentRow,
  SectionHead,
  greetingFor,
  shortVersion,
  statusLabel,
  versionsDiffer,
} from '../ui/Brand';

function QuickAction({
  icon,
  label,
  hint,
  onClick,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  hint: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" className="quick-action" onClick={onClick} disabled={disabled}>
      <span className="quick-icon">{icon}</span>
      <span className="quick-text">
        <strong>{label}</strong>
        <span>{hint}</span>
      </span>
      <ArrowRight size={15} className="quick-arrow" />
    </button>
  );
}

export default function Dashboard({ ctx }: { ctx: LauncherCtx }) {
  const { apps, recents, extras, settings, device, updates, config } = ctx;
  const installed = apps.filter((a) => a.installed || a.runnable);
  const installedCount = installed.length;
  const gamingCount = installed.filter((a) => GAMING_IDS.includes(a.id)).length;
  const favIds = settings.favorites as string[];
  const favoriteApps = apps.filter((a) => favIds.includes(a.id));
  const pendingUpdates = updates?.pendingUpdates ?? 0;
  const installable = updates?.installableCount ?? 0;
  const running = apps.filter((a) => a.running).length;
  const disk = device?.disk || null;
  const diskUsed = disk ? disk.total - disk.free : 0;
  const diskPct = disk && disk.total > 0 ? Math.round((diskUsed / disk.total) * 100) : 0;
  const backups = ctx.status?.backups || [];
  const backupSize = backups.reduce((sum, b) => sum + b.size, 0);
  const greeting = greetingFor();
  const today = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="page dashboard-page">
      {/* Hero */}
      <section className="hero-dash">
        <div className="hero-glow" aria-hidden="true" />
        <div className="hero-main">
          <div className="hero-kicker">
            <Sparkles size={14} /> NERO ECOSYSTEM 2.0
          </div>
          <h1>
            {greeting}
            {settings.userName ? `, ${settings.userName}` : ''}.
          </h1>
          <p className="hero-lead">
            Deine Suite für Dokumente, Tabellen, Notizen, Präsentationen, Bildbearbeitung, Videoschnitt, 3D-Druck und Gaming –
            lokal, offline und miteinander verbunden.
          </p>
          <div className="hero-date">{today}</div>
          <div className="hero-chips">
            <span className="n-badge ok">
              <span className="status-dot ok" /> {installedCount} von {apps.length} Programmen verfügbar
            </span>
            {running > 0 && <span className="n-badge ok">{running} läuft</span>}
            {pendingUpdates > 0 && <span className="n-badge warn">{pendingUpdates} Update(s) verfügbar</span>}
            <span className="n-badge">Offline · lokal</span>
          </div>
        </div>
        <div className="hero-orbit" aria-hidden="true">
          <div className="orbit-ring ring-1" />
          <div className="orbit-ring ring-2" />
          <div className="orbit-core">
            <span className="orbit-n">N</span>
          </div>
          <span className="orbit-dot dot-1" />
          <span className="orbit-dot dot-2" />
          <span className="orbit-dot dot-3" />
        </div>
      </section>

      {/* Schnellaktionen */}
      <section className="quick-grid" aria-label="Schnellaktionen">
        <QuickAction
          icon={<Archive size={19} />}
          label="Backup erstellen"
          hint={`${backups.length} Sicherung(en) · ${formatBytes(backupSize)}`}
          onClick={ctx.createBackup}
          disabled={!ctx.status || ctx.busyKey === 'backup' || !host.isDesktop}
        />
        <QuickAction
          icon={<Search size={19} />}
          label="PC nach Nero-Programmen scannen"
          hint="Registry, Ordner, Projekte, Pakete"
          onClick={() => ctx.navigate('discovery')}
        />
        <QuickAction
          icon={<Download size={19} />}
          label="Updates prüfen"
          hint={
            pendingUpdates > 0
              ? `${pendingUpdates} Update(s) verfügbar`
              : installable > 0
                ? `${installable} Programm(e) installierbar`
                : 'Alles aktuell oder noch nicht geprüft'
          }
          onClick={() => ctx.navigate('updates')}
        />
        <QuickAction
          icon={<Plus size={19} />}
          label="Spiel oder Programm hinzufügen"
          hint={`${extras.length} eigene Starts verwaltet`}
          onClick={ctx.openAddExtra}
          disabled={!ctx.status || !host.isDesktop}
        />
        <QuickAction
          icon={<Gamepad2 size={19} />}
          label="Gaming Suite"
          hint={`${gamingCount} von 7 Gaming-Programmen verfügbar`}
          onClick={() => ctx.navigate('gaming')}
        />
      </section>

      {/* Statistiken */}
      <section className="stat-row" aria-label="Übersicht">
        <div className="stat-card stat-big">
          <div className="stat-icon">
            <Boxes size={17} />
          </div>
          <div className="stat-value">
            {installedCount}
            <span className="stat-total">/{apps.length}</span>
          </div>
          <div className="stat-label">Programme verfügbar</div>
        </div>
        <div className="stat-card stat-big">
          <div className="stat-icon">
            <FolderKanban size={17} />
          </div>
          <div className="stat-value">{recents.length}</div>
          <div className="stat-label">Projekte im Verlauf</div>
        </div>
        <div className="stat-card stat-big">
          <div className="stat-icon">
            <Star size={17} />
          </div>
          <div className="stat-value">{favoriteApps.length}</div>
          <div className="stat-label">Favorisierte Programme</div>
        </div>
        <div className="stat-card stat-big">
          <div className="stat-icon">
            <Zap size={17} />
          </div>
          <div className="stat-value">{extras.length}</div>
          <div className="stat-label">Spiele & Programme</div>
        </div>
      </section>

      {/* Favoriten */}
      {favoriteApps.length > 0 && (
        <section>
          <SectionHead icon={<Star size={17} />} title="Favoriten" />
          <div className="fav-strip">
            {favoriteApps.map((a) => {
              const st = statusLabel(a);
              return (
                <article key={a.id} className={`fav-card ${a.running ? 'running' : ''}`}>
                  <div className="fav-card-top">
                    <AppGlyph app={a} size={26} tile={50} />
                    <div className="fav-card-title">
                      <button type="button" className="linklike" onClick={() => ctx.navigate('app', a.id)}>
                        {a.name}
                      </button>
                      <span className="n-small n-muted">v{shortVersion(a.version)} · {st.text}</span>
                    </div>
                    {a.running && <span className="n-badge ok">Läuft</span>}
                  </div>
                  <p className="fav-card-desc">{a.description}</p>
                  <div className="fav-card-foot">
                    <button
                      type="button"
                      className="n-btn primary sm"
                      disabled={!a.runnable || ctx.busyKey === `launch:${a.id}`}
                      onClick={() => ctx.launchApp(a)}
                    >
                      {ctx.busyKey === `launch:${a.id}` ? <RefreshCw size={14} className="n-spin" /> : <Play size={14} />}
                      Starten
                    </button>
                    <button type="button" className="n-btn ghost sm" onClick={() => ctx.navigate('app', a.id)}>
                      Details <ArrowRight size={13} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <div className="dash-columns">
        <div className="dash-col-main">
          {/* Programmstatus */}
          <section>
            <SectionHead
              icon={<Boxes size={17} />}
              title="Programmstatus"
              aside={
                <button type="button" className="n-btn ghost sm" onClick={() => ctx.navigate('apps')}>
                  Alle verwalten <ArrowRight size={14} />
                </button>
              }
            />
            <div className="status-list n-panel">
              {apps.map((a) => {
                const st = statusLabel(a);
                const targetVersion = a.cloudOffer && versionsDiffer(a.cloudOffer.version, a.version) ? a.cloudOffer.version : a.version;
                const canUpdate = a.installed && versionsDiffer(a.installedVersion, targetVersion) && (a.installerAvailable || a.portableAvailable || !!a.cloudOffer);
                return (
                  <div key={a.id} className={`status-row ${a.running ? 'running' : ''}`}>
                    <AppGlyph app={a} size={18} tile={36} />
                    <button type="button" className="status-info linklike" onClick={() => ctx.navigate('app', a.id)}>
                      <span className="status-name">
                        {a.name}
                        <span className="n-badge">v{shortVersion(a.version)}</span>
                        {a.running && <span className="n-badge ok">Läuft</span>}
                        {canUpdate && <span className="n-badge warn">Update</span>}
                      </span>
                      <span className="n-small n-muted">
                        {a.installed
                          ? `Installiert als v${shortVersion(a.installedVersion) || a.version} · ${formatBytes(a.sizeBytes)}`
                          : a.runnable
                            ? 'Portable Release-Datei – startbereit'
                            : 'Nicht installiert'}
                      </span>
                    </button>
                    <div className="status-actions">
                      <button
                        type="button"
                        className="n-btn primary sm"
                        disabled={!a.runnable || ctx.busyKey === `launch:${a.id}`}
                        onClick={() => ctx.launchApp(a)}
                        title={a.runnable ? `${a.name} starten` : 'Bitte zuerst installieren'}
                      >
                        {ctx.busyKey === `launch:${a.id}` ? <RefreshCw size={13} className="n-spin" /> : <Play size={13} />}
                        {a.running ? 'Öffnen' : 'Starten'}
                      </button>
                      <button type="button" className="n-btn ghost sm icon" title="Details" onClick={() => ctx.navigate('app', a.id)}>
                        <ArrowRight size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Zuletzt verwendete Projekte */}
          <section>
            <SectionHead
              icon={<History size={17} />}
              title="Zuletzt verwendete Projekte"
              aside={
                recents.length > 0 ? (
                  <button type="button" className="n-btn ghost sm" onClick={() => ctx.navigate('projects')}>
                    Alle anzeigen <ArrowRight size={14} />
                  </button>
                ) : null
              }
            />
            {recents.length === 0 ? (
              <EmptyState icon={<FolderKanban size={22} />}>
                Noch keine Projekte. Starte eine Anwendung und speichere dein erstes Dokument.
              </EmptyState>
            ) : (
              <div className="recent-list n-panel">
                {recents.slice(0, 6).map((r) => (
                  <RecentRow
                    key={r.id}
                    entry={r}
                    busy={ctx.busyKey === `recent:${r.id}`}
                    onOpen={() => ctx.openRecent(r)}
                    onFavorite={() => ctx.toggleRecentFavorite(r)}
                    onRemove={() => ctx.removeRecent(r)}
                  />
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="dash-col-side">
          {/* Updates */}
          <section>
            <SectionHead
              icon={<Download size={17} />}
              title="Updates"
              aside={
                <button type="button" className="n-btn ghost sm" onClick={() => ctx.navigate('updates')}>
                  Öffnen
                </button>
              }
            />
            <div className="n-panel side-card">
              {updates ? (
                <>
                  <div className="update-summary">
                    <div className={`update-orb ${pendingUpdates > 0 ? 'warn' : 'ok'}`}>
                      {pendingUpdates > 0 ? <Download size={20} /> : <CheckCircle2 size={20} />}
                    </div>
                    <div>
                      <div className="update-summary-title">
                        {pendingUpdates > 0 ? `${pendingUpdates} Update(s) verfügbar` : 'Alles aktuell'}
                      </div>
                      <div className="n-small n-muted">
                        {updates.checksumsAvailable ? 'Prüfsummen verfügbar' : 'Keine SHA256SUMS.txt gefunden'}
                        {updates.schedule.lastCheckedAt ? ` · geprüft ${formatDate(updates.schedule.lastCheckedAt)}` : ' · noch nicht geprüft'}
                      </div>
                    </div>
                  </div>
                  {pendingUpdates > 0 && (
                    <button type="button" className="n-btn primary sm" onClick={() => ctx.navigate('updates')}>
                      <Download size={14} /> Updates ansehen
                    </button>
                  )}
                </>
              ) : (
                <div className="n-small n-muted">
                  {host.isDesktop ? 'Update-Status wird geladen …' : 'Update-Center ist in der Windows-Version verfügbar.'}
                </div>
              )}
            </div>
          </section>

          {/* Speicherübersicht */}
          <section>
            <SectionHead icon={<HardDrive size={17} />} title="Speicherübersicht" />
            <div className="n-panel side-card storage-card">
              {device?.disk ? (
                <>
                  <div className="storage-line">
                    <span>Laufwerk {device.systemDrive}</span>
                    <span className="n-mono">
                      {formatBytes(device.disk.free)} frei von {formatBytes(device.disk.total)}
                    </span>
                  </div>
                  <div className="meter">
                    <span style={{ width: `${diskPct}%` }} />
                  </div>
                  <div className="n-small n-muted">{diskPct}% belegt</div>
                </>
              ) : (
                <div className="n-small n-muted">Laufwerksdaten sind auf diesem Gerät nicht verfügbar.</div>
              )}
              <div className="storage-paths">
                <div>
                  <span className="meta-label">Backups</span>
                  <span className="n-small">
                    {backups.length} Archiv(e) · {formatBytes(backupSize)}
                  </span>
                </div>
                <div>
                  <span className="meta-label">Dokumente</span>
                  <span className="n-mono n-small storage-path" title={ctx.status?.docsDir}>
                    {ctx.status?.docsDir || 'Dokumente/NeroEcosystem'}
                  </span>
                </div>
                <div>
                  <span className="meta-label">Konfiguration</span>
                  <span className="n-mono n-small storage-path" title={ctx.status?.dataDir}>
                    {ctx.status?.dataDir || '–'}
                  </span>
                </div>
              </div>
              {config && !config.autoBackup && (
                <div className="n-small n-muted">Tipp: Automatische Backups lassen sich in den Einstellungen aktivieren.</div>
              )}
              {config?.autoBackup && <span className="n-badge ok">Automatisches Backup aktiv (alle {config.backupDays} Tage)</span>}
            </div>
          </section>

          {/* Neuigkeiten */}
          <section>
            <SectionHead icon={<Sparkles size={17} />} title="Neuigkeiten" />
            <div className="news-list">
              {NEWS.map((n) => (
                <article key={n.title} className="news-item n-panel">
                  <div className="news-meta">
                    <span className="n-badge">{n.tag}</span>
                    <span className="n-small n-muted">{n.date}</span>
                  </div>
                  <h3>{n.title}</h3>
                  <p className="n-muted n-small">{n.text}</p>
                </article>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
