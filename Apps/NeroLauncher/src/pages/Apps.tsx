import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  FolderOpen,
  HardDrive,
  History,
  Info,
  Play,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Star,
  Trash2,
  Wrench,
} from 'lucide-react';
import { formatBytes, formatDate } from '@nero/platform';
import type { LauncherCtx } from '../ctx';
import { APP_SORT_OPTIONS, filterAndSortApps, type AppSort } from '../apps-filter';
import type { AppStatus } from '../launcher-api';
import {
  AppGlyph,
  EmptyState,
  PageHead,
  RecentRow,
  SectionHead,
  shortVersion,
  statusLabel,
  versionsDiffer,
} from '../ui/Brand';

export function AppsPage({ ctx }: { ctx: LauncherCtx }) {
  const { apps, status, settings, busyKey } = ctx;
  const favIds = settings.favorites as string[];
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<AppSort>('name-asc');
  const visible = useMemo(() => filterAndSortApps(apps, query, sort, favIds), [apps, query, sort, favIds]);

  return (
    <div className="page">
      <PageHead
        kicker="Programmverwaltung"
        title="Programme"
        description="Programme starten, schließen, installieren, aktualisieren, reparieren und deinstallieren. Pfade, Versionen und Speicherplatz werden live von diesem Computer gelesen."
      />

      {ctx.status && window.neroDesktop && (
        <div className="release-banner n-panel">
          <div className="release-info">
            <div className="release-title">
              <FolderOpen size={16} /> Release-Ordner (Windows-Installer)
              <span className={`n-badge ${status?.releaseDirExists ? 'ok' : 'warn'}`}>
                {status?.releaseDirExists ? 'Gefunden' : 'Nicht gefunden'}
              </span>
              {status?.checksumsAvailable && (
                <span className="n-badge ok">
                  <ShieldCheck size={11} /> Prüfsummen
                </span>
              )}
            </div>
            <div className="n-mono n-small n-muted release-path">{status?.releaseDir || '–'}</div>
            {!status?.releaseDirExists && (
              <div className="n-small n-muted">
                Kein lokaler Release-Ordner gefunden. Fehlende Programme werden über die Cloud-Update-Quelle heruntergeladen und
                SHA-256-geprüft installiert. Für Reparaturen offline kann optional der Ordner
                <span className="n-mono"> NeroEcosystem/Releases/Windows</span> gewählt werden.
              </div>
            )}
          </div>
          <div className="release-actions">
            <button type="button" className="n-btn" onClick={ctx.selectReleaseDir}>
              Ordner wählen
            </button>
          </div>
        </div>
      )}

      {!window.neroDesktop && (
        <div className="release-banner n-panel">
          <div className="release-info">
            <div className="release-title">
              <Info size={16} /> {ctx.settings ? 'Android-Verwaltung' : 'Verwaltung'}
            </div>
            <div className="n-small n-muted">
              Installierte Nero-Apps werden hier erkannt und können direkt geöffnet werden. Zum Installieren oder Aktualisieren öffne
              die APK-Dateien aus <span className="n-mono">Releases/Android</span> auf deinem Gerät.
            </div>
          </div>
        </div>
      )}

      {apps.length > 0 && (
        <div className="extras-toolbar n-panel">
          <div className="search-field extras-search">
            <Search size={15} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Programme suchen (Name, Beschreibung, Status) …"
              aria-label="Programme durchsuchen"
            />
            {query && (
              <button type="button" className="n-btn ghost sm" onClick={() => setQuery('')} aria-label="Suche leeren">
                Leeren
              </button>
            )}
          </div>
          <label className="extras-sort">
            <span className="n-small n-muted">Sortieren</span>
            <select className="n-input" value={sort} onChange={(e) => setSort(e.target.value as AppSort)} aria-label="Sortierung">
              {APP_SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <span className="n-small n-muted extras-count">
            {visible.length} von {apps.length}
          </span>
        </div>
      )}

      {apps.length > 0 && visible.length === 0 && (
        <EmptyState icon={<Search size={22} />}>
          Keine Programme für „{query.trim()}“ gefunden.
        </EmptyState>
      )}

      <div className="manage-list">
        {visible.map((a) => {
          const st = statusLabel(a);
          const isBusy = (k: string) => busyKey === `${k}:${a.id}`;
          const anyBusy = busyKey !== null && busyKey.endsWith(`:${a.id}`);
          const targetVersion = a.cloudOffer && versionsDiffer(a.cloudOffer.version, a.version) ? a.cloudOffer.version : a.version;
          const updateAvailable = a.installed && versionsDiffer(a.installedVersion, targetVersion);
          const canInstall = a.installerAvailable || a.portableAvailable || !!a.cloudOffer;
          return (
            <article key={a.id} className={`manage-card n-panel ${a.running ? 'running' : ''}`}>
              <div className="manage-head">
                <AppGlyph app={a} size={26} tile={50} />
                <div className="manage-title">
                  <div className="manage-name">
                    <button type="button" className="linklike strong" onClick={() => ctx.navigate('app', a.id)}>
                      {a.name}
                    </button>
                    <span className="n-badge">Ziel v{shortVersion(targetVersion)}</span>
                    <span className={`n-badge ${st.cls}`}>
                      <span className="status-dot" /> {st.text}
                    </span>
                    {a.running && <span className="n-badge ok">Läuft</span>}
                    {updateAvailable && <span className="n-badge warn">Update verfügbar: v{shortVersion(a.installedVersion)}</span>}
                    {a.cloudOffer && <span className="n-badge warn">Cloud-Paket v{shortVersion(a.cloudOffer.version)}</span>}
                  </div>
                  <div className="n-small n-muted">{a.description}</div>
                </div>
                <button
                  type="button"
                  className={`n-btn icon ghost ${favIds.includes(a.id) ? 'fav' : ''}`}
                  title="Favorit"
                  onClick={() => ctx.toggleFavorite(a.id)}
                >
                  <Star size={16} fill={favIds.includes(a.id) ? 'currentColor' : 'none'} />
                </button>
              </div>

              <div className="manage-meta">
                <div>
                  <span className="meta-label">Programmdatei</span>
                  <span className="n-mono n-small">{a.exePath || '–'}</span>
                </div>
                <div>
                  <span className="meta-label">Installiert</span>
                  <span className="n-small">
                    {a.installed
                      ? `Version ${shortVersion(a.installedVersion) || a.version} (${a.source})`
                      : a.runnable
                        ? 'Portable Release-Datei (nicht installiert)'
                        : 'Nein'}
                  </span>
                </div>
                <div>
                  <span className="meta-label">Speicherplatz</span>
                  <span className="n-small">{a.sizeBytes > 0 ? formatBytes(a.sizeBytes) : '–'}</span>
                </div>
                <div>
                  <span className="meta-label">Android-APK</span>
                  <span className="n-small">
                    {a.apk}
                    {a.androidVersion ? ` · v${a.androidVersion}` : ''}
                    {status?.releaseDirExists ? (a.apkPath ? ' · vorhanden' : ' · fehlt im Release-Ordner') : ''}
                  </span>
                </div>
              </div>

              <div className="manage-actions">
                <button type="button" className="n-btn primary" disabled={!a.runnable || anyBusy} onClick={() => ctx.launchApp(a)}>
                  {isBusy('launch') ? <RefreshCw size={15} className="n-spin" /> : <Play size={15} />} Starten
                </button>
                {window.neroDesktop && (
                  <>
                    <button type="button" className="n-btn" disabled={!a.running || anyBusy} onClick={() => ctx.closeApp(a)}>
                      {isBusy('close') ? <RefreshCw size={15} className="n-spin" /> : <Power size={15} />} Schließen
                    </button>
                    {ctx.forceCloseId === a.id && a.running && (
                      <button type="button" className="n-btn danger" disabled={anyBusy} onClick={() => ctx.closeApp(a, true)}>
                        Beenden erzwingen
                      </button>
                    )}
                    {!a.installed && canInstall && (
                      <button
                        type="button"
                        className="n-btn primary"
                        disabled={anyBusy}
                        title={a.cloudOffer && !a.installerAvailable && !a.portableAvailable ? 'Wird aus der Cloud-Update-Quelle heruntergeladen und per SHA-256 geprüft.' : ''}
                        onClick={() => void ctx.operateApp(a, 'install')}
                      >
                        {isBusy('install') ? <RefreshCw size={15} className="n-spin" /> : <Download size={15} />}{' '}
                        {a.cloudOffer && !a.installerAvailable && !a.portableAvailable ? 'Herunterladen & installieren' : 'Installieren'}
                      </button>
                    )}
                    {a.installed && updateAvailable && canInstall && (
                      <button
                        type="button"
                        className="n-btn"
                        disabled={anyBusy || a.running}
                        title={a.running ? 'Bitte zuerst schließen' : ''}
                        onClick={() => void ctx.operateApp(a, 'update')}
                      >
                        {isBusy('update') ? <RefreshCw size={15} className="n-spin" /> : <Download size={15} />} Aktualisieren
                      </button>
                    )}
                    {a.installed && canInstall && (
                      <button
                        type="button"
                        className="n-btn"
                        disabled={anyBusy || a.running}
                        title={a.running ? 'Bitte zuerst schließen' : ''}
                        onClick={() => void ctx.operateApp(a, 'repair')}
                      >
                        {isBusy('repair') ? <RefreshCw size={15} className="n-spin" /> : <Wrench size={15} />} Reparieren
                      </button>
                    )}
                    {a.installed && (
                      <button
                        type="button"
                        className="n-btn danger"
                        disabled={anyBusy || a.running}
                        title={a.running ? 'Bitte zuerst schließen' : ''}
                        onClick={() => ctx.askUninstall(a)}
                      >
                        <Trash2 size={15} /> Deinstallieren
                      </button>
                    )}
                    <button type="button" className="n-btn ghost" onClick={() => ctx.selectExe(a)}>
                      Pfad wählen
                    </button>
                    {a.exePath && (
                      <button type="button" className="n-btn ghost" onClick={() => ctx.revealApp(a)}>
                        Im Ordner zeigen
                      </button>
                    )}
                  </>
                )}
                <span className="n-grow" />
                <button type="button" className="n-btn ghost" onClick={() => ctx.navigate('app', a.id)}>
                  Details <ArrowRight size={14} />
                </button>
              </div>
              {window.neroDesktop && !canInstall && !a.installed && (
                <div className="n-small n-muted manage-hint">
                  {a.installer
                    ? `Installer ${a.installer} wurde im Release-Ordner nicht gefunden.`
                    : 'Kein Installer im Release-Ordner gefunden.'}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function AppDetailPage({ ctx }: { ctx: LauncherCtx }) {
  const app = ctx.apps.find((a) => a.id === ctx.selectedAppId) || null;
  if (!app) {
    return (
      <div className="page">
        <PageHead
          title="Programm nicht gefunden"
          back={
            <button type="button" className="n-btn ghost sm" onClick={() => ctx.navigate('apps')}>
              <ArrowLeft size={14} /> Alle Programme
            </button>
          }
        />
        <EmptyState>Das gewählte Programm ist nicht im Launcher-Manifest enthalten.</EmptyState>
      </div>
    );
  }
  const st = statusLabel(app);
  const favIds = ctx.settings.favorites as string[];
  const favorite = favIds.includes(app.id);
  const targetVersion = app.cloudOffer && versionsDiffer(app.cloudOffer.version, app.version) ? app.cloudOffer.version : app.version;
  const updateAvailable = app.installed && versionsDiffer(app.installedVersion, targetVersion);
  const canInstall = app.installerAvailable || app.portableAvailable || !!app.cloudOffer;
  const anyBusy = ctx.busyKey !== null && ctx.busyKey.endsWith(`:${app.id}`);
  const isBusy = (k: string) => ctx.busyKey === `${k}:${app.id}`;
  const appRecents = ctx.recents.filter((r) => r.app === app.id).slice(0, 6);
  const notes = ctx.updates?.apps.find((u) => u.appId === app.id)?.history || [];
  const initials = ctx.settings.userName.trim().charAt(0).toUpperCase();

  return (
    <div className="page detail-page">
      <div className="detail-topbar">
        <button type="button" className="n-btn ghost sm" onClick={() => ctx.navigate('apps')}>
          <ArrowLeft size={15} /> Alle Programme
        </button>
        <span className="n-small n-muted">
          {ctx.selectedAppId ? `Programmseite · ${app.name}` : ''}
        </span>
      </div>

      <section className={`detail-hero n-panel ${app.running ? 'running' : ''}`} style={{ ['--app-accent' as string]: app.accent }}>
        <div className="detail-hero-glow" aria-hidden="true" />
        <div className="detail-hero-main">
          <AppGlyph app={app} size={40} tile={82} />
          <div className="detail-hero-text">
            <div className="kicker">Nero {app.name.replace(/^Nero/, '') || app.name}</div>
            <h1>{app.name}</h1>
            <p>{app.description}</p>
            <div className="detail-badges">
              <span className="n-badge">Version {shortVersion(targetVersion)}</span>
              {app.androidVersion && (
                <span className="n-badge">
                  <Smartphone size={11} /> Android {shortVersion(app.androidVersion)}
                </span>
              )}
              <span className={`n-badge ${st.cls}`}>
                <span className="status-dot" /> {st.text}
              </span>
              {app.running && <span className="n-badge ok">Läuft</span>}
              {updateAvailable && <span className="n-badge warn">Update auf v{shortVersion(targetVersion)} verfügbar</span>}
              {app.cloudOffer && <span className="n-badge warn">Cloud-Paket v{shortVersion(app.cloudOffer.version)}</span>}
              {app.installed && app.installedVersion && (
                <span className="n-badge">Installiert: v{shortVersion(app.installedVersion)}</span>
              )}
            </div>
          </div>
          <div className="detail-hero-actions">
            <button
              type="button"
              className="n-btn primary lg"
              disabled={!app.runnable || anyBusy}
              onClick={() => ctx.launchApp(app)}
              title={app.runnable ? `${app.name} starten` : 'Bitte zuerst installieren'}
            >
              {isBusy('launch') ? <RefreshCw size={17} className="n-spin" /> : <Play size={17} />} Öffnen
            </button>
            <button
              type="button"
              className={`n-btn lg ${favorite ? 'fav' : ''}`}
              onClick={() => ctx.toggleFavorite(app.id)}
              title={favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
            >
              <Star size={16} fill={favorite ? 'currentColor' : 'none'} /> {favorite ? 'Favorit' : 'Merken'}
            </button>
            {window.neroDesktop && !app.installed && canInstall && (
              <button
                type="button"
                className="n-btn primary lg"
                disabled={anyBusy}
                title={app.cloudOffer && !app.installerAvailable && !app.portableAvailable ? 'Wird aus der Cloud-Update-Quelle heruntergeladen und per SHA-256 geprüft.' : ''}
                onClick={() => void ctx.operateApp(app, 'install')}
              >
                {isBusy('install') ? <RefreshCw size={16} className="n-spin" /> : <Download size={16} />}{' '}
                {app.cloudOffer && !app.installerAvailable && !app.portableAvailable ? 'Herunterladen & installieren' : 'Installieren'}
              </button>
            )}
            {window.neroDesktop && app.installed && updateAvailable && canInstall && (
              <button
                type="button"
                className="n-btn lg"
                disabled={anyBusy || app.running}
                title={app.running ? 'Bitte zuerst schließen' : ''}
                onClick={() => void ctx.operateApp(app, 'update')}
              >
                {isBusy('update') ? <RefreshCw size={16} className="n-spin" /> : <Download size={16} />} Aktualisieren
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="detail-grid">
        <div className="detail-col-main">
          <section className="n-panel detail-card">
            <SectionHead icon={<Info size={16} />} title="Installationsstatus" />
            <div className="detail-facts">
              <div>
                <span className="meta-label">Status</span>
                <span>{app.installed ? 'Installiert' : app.runnable ? 'Startbereit (portabel)' : 'Nicht installiert'}</span>
              </div>
              <div>
                <span className="meta-label">Version (Ziel)</span>
                <span>{shortVersion(app.version)}</span>
              </div>
              <div>
                <span className="meta-label">Installierte Version</span>
                <span>{app.installedVersion ? shortVersion(app.installedVersion) : '–'}</span>
              </div>
              <div>
                <span className="meta-label">Quelle</span>
                <span>{app.source === 'none' ? '–' : app.source}</span>
              </div>
              <div className="wide">
                <span className="meta-label">Programmdatei</span>
                <span className="n-mono n-small">{app.exePath || '–'}</span>
              </div>
              <div className="wide">
                <span className="meta-label">Installationsordner</span>
                <span className="n-mono n-small">{app.installDir || '–'}</span>
              </div>
              <div>
                <span className="meta-label">Speicherplatz</span>
                <span>{app.sizeBytes > 0 ? formatBytes(app.sizeBytes) : '–'}</span>
              </div>
              <div>
                <span className="meta-label">Dateizuordnungen</span>
                <span className="n-mono n-small">{app.extensions.length ? app.extensions.map((e) => `.${e}`).join(' ') : '–'}</span>
              </div>
              <div className="wide">
                <span className="meta-label">Installationspaket</span>
                <span className="n-mono n-small">
                  {app.cloudOffer && !app.installerAvailable && !app.portableAvailable
                    ? `${app.cloudOffer.file} · wird aus der Cloud-Update-Quelle geladen (SHA-256-geprüft)`
                    : `${app.portable ? app.portableExe : app.installer}${app.installerAvailable || app.portableAvailable ? ' · verfügbar' : ' · nicht im Release-Ordner'}`}
                </span>
              </div>
              <div className="wide">
                <span className="meta-label">Android-Paket</span>
                <span className="n-mono n-small">
                  {app.apk}
                  {app.apkPath ? ' · vorhanden' : window.neroDesktop ? ' · nicht im Release-Ordner' : ''}
                </span>
              </div>
            </div>
            {window.neroDesktop && (
              <div className="detail-actions-row">
                {app.running && (
                  <>
                    <button type="button" className="n-btn" disabled={anyBusy} onClick={() => ctx.closeApp(app)}>
                      {isBusy('close') ? <RefreshCw size={14} className="n-spin" /> : <Power size={14} />} Schließen
                    </button>
                    {ctx.forceCloseId === app.id && (
                      <button type="button" className="n-btn danger" disabled={anyBusy} onClick={() => ctx.closeApp(app, true)}>
                        Beenden erzwingen
                      </button>
                    )}
                  </>
                )}
                {app.installed && canInstall && (
                  <button
                    type="button"
                    className="n-btn"
                    disabled={anyBusy || app.running}
                    title={app.running ? 'Bitte zuerst schließen' : ''}
                    onClick={() => void ctx.operateApp(app, 'repair')}
                  >
                    {isBusy('repair') ? <RefreshCw size={14} className="n-spin" /> : <Wrench size={14} />} Reparieren
                  </button>
                )}
                <button type="button" className="n-btn ghost" onClick={() => ctx.selectExe(app)}>
                  Eigenen Pfad wählen
                </button>
                {app.exePath && (
                  <button type="button" className="n-btn ghost" onClick={() => ctx.revealApp(app)}>
                    <FolderOpen size={14} /> Im Ordner zeigen
                  </button>
                )}
                <span className="n-grow" />
                {app.installed && (
                  <button
                    type="button"
                    className="n-btn danger ghost"
                    disabled={anyBusy || app.running}
                    onClick={() => ctx.askUninstall(app)}
                  >
                    <Trash2 size={14} /> Deinstallieren
                  </button>
                )}
              </div>
            )}
            {app.installed && (
              <div className="n-small n-muted detail-note">
                <ShieldCheck size={13} /> Bei Update, Reparatur und Deinstallation bleiben Dokumente, Einstellungen und Verlauf erhalten.
              </div>
            )}
          </section>

          <section>
            <SectionHead
              icon={<History size={16} />}
              title={`Letzte Projekte mit ${app.name}`}
              aside={
                appRecents.length > 0 ? (
                  <button type="button" className="n-btn ghost sm" onClick={() => ctx.navigate('projects')}>
                    Alle Projekte <ArrowRight size={14} />
                  </button>
                ) : null
              }
            />
            {appRecents.length === 0 ? (
              <EmptyState>Noch keine zuletzt verwendeten Projekte für {app.name}.</EmptyState>
            ) : (
              <div className="recent-list n-panel">
                {appRecents.map((r) => (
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

          {notes.length > 0 && (
            <section className="n-panel detail-card">
              <SectionHead icon={<Info size={16} />} title="Versionshistorie & Änderungsprotokoll" />
              <div className="timeline">
                {notes.map((n) => (
                  <div key={n.version} className="timeline-item">
                    <div className="timeline-dot" />
                    <div className="timeline-content">
                      <div className="timeline-head">
                        <strong>Version {n.version}</strong>
                        <span className="n-small n-muted">{n.date}</span>
                      </div>
                      <div className="n-small timeline-title">{n.title}</div>
                      <ul className="timeline-notes">
                        {n.notes.map((note, i) => (
                          <li key={i}>{note}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside className="detail-col-side">
          <section className="n-panel detail-card profile-mini">
            <div className="profile-avatar">{initials || 'N'}</div>
            <div>
              <strong>{ctx.settings.userName || 'Lokales Profil'}</strong>
              <div className="n-small n-muted">Alle Einstellungen gelten für die gesamte Suite.</div>
            </div>
          </section>
          <section className="n-panel detail-card">
            <SectionHead icon={<HardDrive size={16} />} title="Programmoptionen" />
            <div className="option-list">
              <button type="button" className="option-row" onClick={() => ctx.toggleFavorite(app.id)}>
                <span>
                  <strong>Favorit</strong>
                  <span className="n-small n-muted">Erscheint auf der Übersicht und in der Schnellauswahl.</span>
                </span>
                <Star size={16} fill={favorite ? 'currentColor' : 'none'} />
              </button>
              {window.neroDesktop && (
                <>
                  <button type="button" className="option-row" onClick={ctx.selectReleaseDir}>
                    <span>
                      <strong>Release-Ordner</strong>
                      <span className="n-small n-muted">Quelle für Installer und Updates.</span>
                    </span>
                    <ArrowRight size={15} />
                  </button>
                  <button type="button" className="option-row" onClick={() => ctx.navigate('updates')}>
                    <span>
                      <strong>Update-Center</strong>
                      <span className="n-small n-muted">Versionen, Prüfsummen und Rollback.</span>
                    </span>
                    <ArrowRight size={15} />
                  </button>
                </>
              )}
              <button type="button" className="option-row" onClick={() => ctx.navigate('projects')}>
                <span>
                  <strong>Projekte</strong>
                  <span className="n-small n-muted">Gespeicherte Dateien im Nero-Ordner finden.</span>
                </span>
                <ArrowRight size={15} />
              </button>
            </div>
          </section>
          {ctx.recents.length > 0 && (
            <section className="n-panel detail-card">
              <SectionHead icon={<History size={16} />} title="Zuletzt geöffnet" />
              <div className="n-small n-muted">
                Letzte Aktivität: {formatDate(ctx.recents[0].updatedAt)} · {ctx.recents.length} Projekt(e) im Verlauf.
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
