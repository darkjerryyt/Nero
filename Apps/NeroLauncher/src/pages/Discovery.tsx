import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  FolderOpen,
  HardDrive,
  Info,
  Package,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatBytes, formatDate, host } from '@nero/platform';
import { APP_BY_ID } from '../apps';
import type { LauncherCtx } from '../ctx';
import * as api from '../launcher-api';
import type { DiscoveryApp, DiscoveryStatus } from '../launcher-api';
import { AppGlyph, EmptyState, PageHead, SectionHead, shortVersion } from '../ui/Brand';

const PHASE_LABEL: Record<string, string> = {
  idle: 'Bereit',
  start: 'Scan wird vorbereitet',
  registry: 'Windows-Installationsinformationen prüfen',
  known: 'Bekannte Installationsordner prüfen',
  shortcuts: 'Desktop- und Startmenü-Verknüpfungen prüfen',
  folders: 'Zusätzliche Ordner durchsuchen',
  drives: 'Laufwerke durchsuchen',
  packages: 'Installationspakete suchen',
  metadata: 'Programm-Metadaten bestätigen',
  projects: 'Projekte und Konfiguration zählen',
  summary: 'Ergebnis zusammenstellen',
  done: 'Abgeschlossen',
  cancelled: 'Abgebrochen',
  error: 'Fehler',
};

function glyphFor(appId: string) {
  if (appId === 'nerolauncher') return { iconKey: 'launcher' as const, accent: '#00FF00' };
  const def = APP_BY_ID[appId];
  return def ? { iconKey: def.iconKey, accent: def.accent } : { iconKey: 'launcher' as const, accent: '#8ba295' };
}

export default function DiscoveryPage({ ctx }: { ctx: LauncherCtx }) {
  const [status, setStatus] = useState<DiscoveryStatus | null>(null);
  const [extended, setExtended] = useState(!!ctx.config?.scanExtended);
  const [includeExternal, setIncludeExternal] = useState(false);
  const [starting, setStarting] = useState(false);
  const [registering, setRegistering] = useState<string | null>(null);
  const [chosenPath, setChosenPath] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const wasRunning = useRef(false);
  const statusRef = useRef<DiscoveryStatus | null>(null);
  statusRef.current = status;

  const loadStatus = useCallback(async () => {
    if (!host.isDesktop) return;
    try {
      const s = await api.loadDiscoveryStatus();
      setStatus(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (ctx.config) setExtended((prev) => prev || !!ctx.config?.scanExtended);
  }, [ctx.config?.scanExtended]);

  useEffect(() => {
    if (!status?.running) return;
    const timer = setInterval(async () => {
      try {
        const s = await api.loadDiscoveryStatus();
        setStatus(s);
      } catch {
        /* nächster Versuch */
      }
    }, 400);
    return () => clearInterval(timer);
  }, [status?.running]);

  useEffect(() => {
    const running = !!status?.running;
    if (wasRunning.current && !running) {
      const res = status?.result;
      if (status?.error) ctx.toast(`Scan fehlgeschlagen: ${status.error}`, 'err');
      else if (res) {
        ctx.toast(
          res.cancelled
            ? 'Scan abgebrochen.'
            : `Scan abgeschlossen: ${res.summary.foundApps} Programm(e) gefunden, ${res.summary.projects} Projekt(e), ${res.summary.packages} Paket(e).`,
          res.cancelled ? 'warn' : 'ok',
        );
        void ctx.refresh();
      }
      wasRunning.current = false;
    }
    if (running) wasRunning.current = true;
  }, [status, ctx]);

  async function startScan() {
    setError(null);
    setStarting(true);
    try {
      if (ctx.config?.scanExtended !== extended) await ctx.persistConfig({ scanExtended: extended });
      const res = await api.startDiscovery({ extended, includeExternal: extended && includeExternal });
      if (!res.ok) {
        setError(res.error || 'Scan konnte nicht gestartet werden.');
        return;
      }
      await loadStatus();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStarting(false);
    }
  }

  async function cancelScan() {
    await api.cancelDiscovery();
    await loadStatus();
  }

  async function addFolder() {
    const res = await api.pickDiscoveryFolder();
    if (res.cancelled) return;
    if (res.ok && res.folders) {
      await ctx.persistConfig({ discoveryFolders: res.folders });
      ctx.toast(`Ordner hinzugefügt: ${res.path}`);
      await loadStatus();
    } else if (res.error) {
      ctx.toast(res.error, 'err');
    }
  }

  async function removeFolder(folder: string) {
    const res = await api.removeDiscoveryFolder(folder);
    if (res.ok && res.folders) {
      await ctx.persistConfig({ discoveryFolders: res.folders });
      await loadStatus();
    } else if (res.error) {
      ctx.toast(res.error, 'err');
    }
  }

  async function register(app: DiscoveryApp) {
    const exePath = chosenPath[app.appId] || app.exePath || undefined;
    setRegistering(app.appId);
    const res = await api.registerDiscovery(app.appId, exePath);
    setRegistering(null);
    if (res.ok) {
      ctx.toast(res.message || `${app.name} wurde in den Launcher aufgenommen.`);
      await ctx.refresh();
    } else {
      ctx.toast(res.error || 'Übernahme fehlgeschlagen.', 'err');
    }
  }

  const result = status?.result || null;
  const folders = ctx.config?.discoveryFolders || status?.folders || [];
  const running = !!status?.running;

  const launcherTakenPaths = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const a of ctx.apps) {
      const paths: string[] = [];
      if (a.exePath) paths.push(a.exePath.toLowerCase());
      if (a.installerPath) paths.push(a.installerPath.toLowerCase());
      map[a.id] = paths;
    }
    return map;
  }, [ctx.apps]);

  return (
    <div className="page discovery-page">
      <PageHead
        kicker="NERO PC DISCOVERY"
        title="PC-Erkennung"
        description="Findet vorhandene Nero-Programme, Projekte, Konfigurationen und Installationspakete auf diesem Computer – damit bei einer Neuinstallation nichts verloren geht und nichts doppelt installiert werden muss."
        actions={
          host.isDesktop ? (
            running ? (
              <button type="button" className="n-btn danger" onClick={() => void cancelScan()}>
                <Square size={14} /> Scan abbrechen
              </button>
            ) : (
              <button type="button" className="n-btn primary" disabled={starting} onClick={() => void startScan()}>
                {starting ? <RefreshCw size={15} className="n-spin" /> : <Play size={15} />} Scan starten
              </button>
            )
          ) : undefined
        }
      />

      {!host.isDesktop && (
        <EmptyState icon={<Info size={22} />}>
          Die PC-Erkennung durchsucht lokale Windows-Installationen und ist deshalb nur in der Windows-Version des Launchers
          verfügbar. Auf Android erkennt der Launcher installierte Nero-Apps direkt.
        </EmptyState>
      )}

      {host.isDesktop && (
        <>
          <div className="discovery-top">
            <section className="n-panel discovery-options">
              <SectionHead icon={<FileSearch size={16} />} title="Scan-Umfang" />
              <label className="check-row">
                <input type="checkbox" checked={extended} disabled={running} onChange={(e) => setExtended(e.target.checked)} />
                <span>
                  <strong>Erweiterter Laufwerksscan</strong>
                  <span className="n-small n-muted">
                    Durchsucht das Systemlaufwerk (und optional weitere lokale Laufwerke) nach Nero-Ordnern und -Paketen. Kann
                    je nach Größe einige Zeit dauern. Systemordner, Temp, Caches und versteckte Ordner werden übersprungen.
                  </span>
                </span>
              </label>
              {extended && (
                <label className="check-row sub-check">
                  <input
                    type="checkbox"
                    checked={includeExternal}
                    disabled={running}
                    onChange={(e) => setIncludeExternal(e.target.checked)}
                  />
                  <span>
                    <strong>Weitere lokale Laufwerke einbeziehen</strong>
                    <span className="n-small n-muted">Nur fest verbaute Laufwerke – keine Netzlaufwerke.</span>
                  </span>
                </label>
              )}
              <div className="discovery-folders">
                <div className="row-between">
                  <div>
                    <strong>Zusätzliche Ordner</strong>
                    <div className="n-small n-muted">
                      Eigene Installationsordner, externe Datenträger oder ein ausdrücklich gewählter Netzwerkordner.
                    </div>
                  </div>
                  <button type="button" className="n-btn sm" disabled={running} onClick={() => void addFolder()}>
                    <FolderOpen size={14} /> Ordner hinzufügen
                  </button>
                </div>
                {folders.length === 0 ? (
                  <div className="n-small n-muted">Keine zusätzlichen Ordner festgelegt.</div>
                ) : (
                  <ul className="folder-list">
                    {folders.map((f) => (
                      <li key={f}>
                        <span className="n-mono n-small">{f}</span>
                        <button
                          type="button"
                          className="n-btn icon ghost sm"
                          title="Ordner entfernen"
                          disabled={running}
                          onClick={() => void removeFolder(f)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className="n-panel discovery-safety">
              <SectionHead icon={<ShieldCheck size={16} />} title="Sicherheitsregeln" />
              <ul className="safety-list">
                <li>Es wird nichts gelöscht, verschoben oder überschrieben.</li>
                <li>Erkannte Programme werden nur vorgeschlagen und erst nach deiner Bestätigung eingebunden.</li>
                <li>Keine EXE wird ausgeführt; nur Namen, Größen und Windows-Metadaten werden gelesen.</li>
                <li>Dokumenteninhalte werden nicht gelesen – nur Dateiendungen gezählt.</li>
                <li>Fremde Anwendungen werden nicht als Nero-Programme eingestuft.</li>
                <li>Netzlaufwerke nur, wenn du sie ausdrücklich als Ordner hinzufügst.</li>
              </ul>
            </section>
          </div>

          {(running || status?.phase === 'error') && (
            <section className="n-panel discovery-progress">
              <div className="progress-head">
                <div>
                  <div className="kicker">{status?.phase === 'error' ? 'Scan fehlgeschlagen' : 'Scan läuft'}</div>
                  <h3>{PHASE_LABEL[status?.phase || 'start'] || status?.phase}</h3>
                </div>
                <div className="progress-percent">{status?.percent ?? 0}%</div>
              </div>
              <div className="progress-bar">
                <span style={{ width: `${Math.max(2, status?.percent ?? 0)}%` }} />
              </div>
              <div className="progress-meta">
                <span className="n-mono n-small current-path" title={status?.currentPath}>
                  {status?.currentPath || '…'}
                </span>
                <span className="n-small n-muted">
                  {status?.scannedDirs ?? 0} Ordner · {status?.scannedFiles ?? 0} Dateien geprüft
                </span>
              </div>
              {status?.error && <div className="n-badge err">{status.error}</div>}
            </section>
          )}

          {error && (
            <div className="n-panel inline-error">
              <AlertTriangle size={15} /> {error}
            </div>
          )}

          {!running && !result && (
            <EmptyState icon={<HardDrive size={24} />}>
              Noch kein Scan in dieser Sitzung. Starte die PC-Erkennung, um vorhandene Nero-Installationen, Projekte und Pakete zu
              finden. Der Schnellscan prüft Registry, bekannte Installationsordner, Verknüpfungen und den Release-Ordner.
            </EmptyState>
          )}

          {!running && result && (
            <>
              {result.cancelled && (
                <div className="n-panel inline-warn">
                  <AlertTriangle size={15} /> Der Scan wurde vorzeitig abgebrochen. Das Ergebnis ist möglicherweise unvollständig.
                </div>
              )}

              <section>
                <SectionHead
                  icon={<CheckCircle2 size={16} />}
                  title="Zusammenfassung"
                  aside={
                    <span className="n-small n-muted">
                      {formatDate(result.finishedAt)} · {(result.durationMs / 1000).toFixed(1)} s · {result.scanned.dirs} Ordner ·{' '}
                      {result.scanned.files} Dateien
                    </span>
                  }
                />
                <div className="stat-row summary-row">
                  <div className="stat-card stat-big">
                    <div className="stat-value">{result.summary.foundApps}</div>
                    <div className="stat-label">Gefundene Programme</div>
                  </div>
                  <div className="stat-card stat-big">
                    <div className="stat-value">{result.summary.installedApps}</div>
                    <div className="stat-label">Bestätigte Programmdateien</div>
                  </div>
                  <div className="stat-card stat-big">
                    <div className="stat-value">{result.summary.projects}</div>
                    <div className="stat-label">Projekte im Nero-Ordner</div>
                  </div>
                  <div className="stat-card stat-big">
                    <div className="stat-value">{result.summary.packages}</div>
                    <div className="stat-label">Installationspakete</div>
                  </div>
                  <div className="stat-card stat-big">
                    <div className={`stat-value ${result.summary.duplicates ? 'warn-text' : ''}`}>{result.summary.duplicates}</div>
                    <div className="stat-label">Doppelte Installationen</div>
                  </div>
                  <div className="stat-card stat-big">
                    <div className={`stat-value ${result.summary.damaged ? 'warn-text' : ''}`}>{result.summary.damaged}</div>
                    <div className="stat-label">Unvollständige Komponenten</div>
                  </div>
                </div>
              </section>

              <section>
                <SectionHead icon={<FileSearch size={16} />} title={`Gefundene Programme (${result.summary.foundApps})`} />
                <div className="discovery-apps">
                  {result.apps.map((app) => {
                    const current = ctx.apps.find((a) => a.id === app.appId);
                    const integrated = !!(current && current.installed && current.runnable);
                    const glyph = glyphFor(app.appId);
                    const paths = app.exePaths.length ? app.exePaths : [];
                    const selected = chosenPath[app.appId] || paths[0] || '';
                    if (!app.found) {
                      return (
                        <div key={app.appId} className="n-panel discovery-app not-found">
                          <AppGlyph app={glyph} size={20} tile={40} />
                          <div className="discovery-app-main">
                            <strong>{app.name}</strong>
                            <span className="n-small n-muted">Nicht gefunden – keine bestätigten Nero-Installationen oder Pakete.</span>
                          </div>
                          <span className="n-badge">Nicht gefunden</span>
                        </div>
                      );
                    }
                    return (
                      <article key={app.appId} className={`n-panel discovery-app ${app.damaged ? 'damaged' : ''}`}>
                        <div className="discovery-app-head">
                          <AppGlyph app={glyph} size={22} tile={46} />
                          <div className="discovery-app-main">
                            <div className="discovery-app-title">
                              <strong>{app.name}</strong>
                              {app.version && <span className="n-badge">Version {shortVersion(app.version)}</span>}
                              {app.versions.length > 1 && (
                                <span className="n-badge">Weitere: {app.versions.slice(1).map(shortVersion).join(', ')}</span>
                              )}
                              {app.installed ? (
                                <span className="n-badge ok">
                                  <CheckCircle2 size={11} /> Bestätigt
                                </span>
                              ) : (
                                <span className="n-badge">Nur Paket/Registry</span>
                              )}
                              {app.duplicates.length > 1 && (
                                <span className="n-badge warn">
                                  <AlertTriangle size={11} /> Mehrfachinstallation ({app.duplicates.length})
                                </span>
                              )}
                              {app.damaged && (
                                <span className="n-badge err">
                                  <XCircle size={11} /> Unvollständig
                                </span>
                              )}
                              {integrated && <span className="n-badge ok">Bereits im Launcher</span>}
                            </div>
                            <div className="discovery-sources">
                              {app.sources.map((s) => (
                                <span key={s} className="source-chip">
                                  {s}
                                </span>
                              ))}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="n-btn primary sm"
                            disabled={integrated || registering === app.appId || !paths.length || app.appId === 'nerolauncher'}
                            onClick={() => void register(app)}
                            title={
                              app.appId === 'nerolauncher'
                                ? 'Nero Launcher ist bereits aktiv.'
                                : integrated
                                  ? 'Bereits in den Launcher eingebunden.'
                                  : !paths.length
                                    ? 'Keine bestätigte Programmdatei zum Einbinden.'
                                    : 'Programmpfad in den Launcher übernehmen (ändert keine Dateien).'
                            }
                          >
                            {registering === app.appId ? <RefreshCw size={14} className="n-spin" /> : <CheckCircle2 size={14} />}
                            {integrated ? 'Eingebunden' : 'In Launcher übernehmen'}
                          </button>
                        </div>
                        {app.meta && (
                          <div className="n-small n-muted discovery-meta">
                            Metadaten: {app.meta.productName || '–'}
                            {app.meta.companyName ? ` · ${app.meta.companyName}` : ''}
                            {app.meta.productVersion ? ` · v${app.meta.productVersion}` : ''}
                          </div>
                        )}
                        {paths.length > 0 && (
                          <div className="discovery-paths">
                            {paths.map((p) => (
                              <label key={p} className={`path-option ${selected === p ? 'selected' : ''}`}>
                                <input
                                  type="radio"
                                  name={`path-${app.appId}`}
                                  checked={selected === p}
                                  onChange={() => setChosenPath((prev) => ({ ...prev, [app.appId]: p }))}
                                />
                                <span className="n-mono n-small">{p}</span>
                                <button
                                  type="button"
                                  className="n-btn icon ghost sm"
                                  title="Im Ordner zeigen"
                                  onClick={() => ctx.revealPath(p)}
                                >
                                  <FolderOpen size={13} />
                                </button>
                              </label>
                            ))}
                          </div>
                        )}
                        {app.registry.length > 0 && (
                          <div className="n-small n-muted">
                            Registry: {app.registry.map((r) => `${r.displayName}${r.version ? ` (${r.version})` : ''}`).join(' · ')}
                          </div>
                        )}
                        {app.shortcuts.length > 0 && (
                          <div className="n-small n-muted">Verknüpfungen: {app.shortcuts.map((s) => s.shortcut.split(/[\\/]/).pop()).join(', ')}</div>
                        )}
                        {app.packages.length > 0 && (
                          <div className="n-small n-muted">
                            Pakete: {app.packages.map((p) => `${p.file} (${p.version || '?'})`).join(' · ')}
                          </div>
                        )}
                        {app.missing.map((m, i) => (
                          <div key={i} className="n-small warn-text">
                            <AlertTriangle size={12} /> {m.reason}: <span className="n-mono">{m.path}</span>
                          </div>
                        ))}
                        {app.notes.map((n, i) => (
                          <div key={i} className="n-small n-muted">
                            Hinweis: {n}
                          </div>
                        ))}
                      </article>
                    );
                  })}
                </div>
              </section>

              <div className="discovery-columns">
                <section className="n-panel discovery-card">
                  <SectionHead icon={<HardDrive size={16} />} title="Projekte, Konfiguration & Backups" />
                  <div className="detail-facts">
                    <div>
                      <span className="meta-label">Projektordner</span>
                      <span className="n-mono n-small">{result.projects.root}</span>
                    </div>
                    <div>
                      <span className="meta-label">Projekte gesamt</span>
                      <span>
                        {result.projects.count} · {formatBytes(result.projects.totalSize)}
                      </span>
                    </div>
                    <div>
                      <span className="meta-label">Konfiguration</span>
                      <span className="n-small">
                        {result.config.exists
                          ? `${result.config.kvFiles} KV-Einträge${result.config.hasPlatform ? ' · Profil' : ''}${result.config.hasLauncher ? ' · Launcher' : ''}${result.config.hasExtras ? ' · Spiele/Programme' : ''}`
                          : 'Nicht vorhanden'}
                      </span>
                    </div>
                    <div>
                      <span className="meta-label">Backups</span>
                      <span className="n-small">
                        {result.backups.count} Archiv(e) · {formatBytes(result.backups.totalSize)}
                        {result.backups.latest ? ` · zuletzt ${formatDate(result.backups.latest.updatedAt)}` : ''}
                      </span>
                    </div>
                  </div>
                  {Object.keys(result.projects.byApp).length > 0 && (
                    <div className="project-breakdown">
                      {Object.entries(result.projects.byApp).map(([appId, info]) => {
                        const def = APP_BY_ID[appId];
                        return (
                          <div key={appId} className="breakdown-row">
                            {def ? <AppGlyph app={def} size={15} tile={30} /> : <FileSearch size={15} />}
                            <span>{def ? def.name : appId}</span>
                            <span className="n-grow" />
                            <span className="n-small n-muted">
                              {info.count} Datei(en) · {formatBytes(info.size)} · zuletzt {formatDate(info.lastModified)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="n-panel discovery-card">
                  <SectionHead icon={<Package size={16} />} title={`Installationspakete (${result.packages.length})`} />
                  {result.packages.length === 0 ? (
                    <div className="n-small n-muted">Keine Installationspakete in den durchsuchten Ordnern gefunden.</div>
                  ) : (
                    <div className="package-list">
                      {result.packages.map((p) => (
                        <div key={p.path} className="package-row">
                          <div className="package-info">
                            <strong className="n-small">{p.file}</strong>
                            <span className="n-small n-muted">
                              {APP_BY_ID[p.appId]?.name || p.appId} · Version {shortVersion(p.version) || 'unbekannt'} ·{' '}
                              {formatBytes(p.size)} · {p.source}
                            </span>
                            <span className="n-mono n-small n-muted package-path">{p.path}</span>
                          </div>
                          <button type="button" className="n-btn icon ghost sm" title="Im Ordner zeigen" onClick={() => ctx.revealPath(p.path)}>
                            <FolderOpen size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {(result.unconfirmed.length > 0 || result.unknown.length > 0) && (
                <section className="n-panel discovery-card">
                  <SectionHead icon={<AlertTriangle size={16} />} title="Nicht zugeordnete Funde" />
                  <div className="n-small n-muted" style={{ marginBottom: 8 }}>
                    Diese Dateien wurden <strong>nicht</strong> als Nero-Programme eingestuft, weil die Windows-Metadaten nicht
                    passen (z. B. fremde Anwendung mit ähnlichem Namen). Sie werden nicht eingebunden.
                  </div>
                  {result.unconfirmed.map((u) => (
                    <div key={u.path} className="unconfirmed-row">
                      <span className="n-badge warn">Nicht bestätigt</span>
                      <span className="n-mono n-small">{u.path}</span>
                      <span className="n-small n-muted">
                        {u.reason} – Dateiname deutet auf {u.hint} hin.
                      </span>
                    </div>
                  ))}
                  {result.unknown.map((u, i) => (
                    <div key={`${u.name}-${i}`} className="unconfirmed-row">
                      <span className="n-badge">Unbekannt</span>
                      <span className="n-mono n-small">{u.path || u.name}</span>
                      <span className="n-small n-muted">{u.detail}</span>
                    </div>
                  ))}
                </section>
              )}

              <div className="n-small n-muted discovery-foot">
                Gescannte Laufwerke: {result.scanned.roots.length ? result.scanned.roots.join(', ') : 'nur bekannte Orte und Zusatzordner'} ·
                Erkennung über Registry, Installationsordner, Verknüpfungen, Release-Pakete und Windows-Versionsinformationen.
                Letzter Lauf: {formatDate(result.finishedAt)}.
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
