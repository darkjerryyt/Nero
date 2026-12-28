import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Cloud,
  Download,
  FolderOpen,
  FolderUp,
  History,
  Info,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { formatBytes, formatDate, host } from '@nero/platform';
import type { LauncherCtx } from '../ctx';
import * as api from '../launcher-api';
import type { UpdateApp, UpdateCenter, UpdateLogEntry, UpdateProgress, VerifyResult } from '../launcher-api';
import { AppGlyph, EmptyState, Modal, PageHead, SectionHead, shortVersion, versionsDiffer } from '../ui/Brand';

function stateBadge(app: UpdateApp): { label: string; cls: string } {
  switch (app.state) {
    case 'update':
      return { label: 'Update verfügbar', cls: 'warn' };
    case 'current':
      return { label: 'Aktuell', cls: 'ok' };
    case 'install':
      return { label: 'Installierbar', cls: 'ok' };
    case 'portable':
      return { label: 'Portabel – nicht installiert', cls: 'warn' };
    case 'no-package':
      return { label: 'Kein Paket verfügbar', cls: '' };
    default:
      return { label: 'Nicht installiert', cls: '' };
  }
}

const ACTION_LABEL: Record<string, string> = {
  install: 'Installiert',
  update: 'Aktualisiert',
  repair: 'Repariert',
  uninstall: 'Deinstalliert',
  rollback: 'Rollback',
  'update-all': 'Sammelupdate',
  'auto-update': 'Automatisches Update',
  check: 'Prüfung',
  'self-update': 'Launcher-Update',
};

function HistoryTable({ entries }: { entries: UpdateLogEntry[] }) {
  if (!entries.length) {
    return <div className="n-small n-muted">Noch keine Update-Aktionen protokolliert.</div>;
  }
  return (
    <div className="history-list">
      {entries
        .slice(0, 25)
        .map((h, i) => (
          <div key={`${h.ts}-${i}`} className="history-row">
            <span className={`history-dot ${h.ok ? 'ok' : 'err'}`} />
            <div className="history-main">
              <div className="history-title">
                <strong>{h.name}</strong>
                <span className="n-badge">{ACTION_LABEL[h.action] || h.action}</span>
                {h.fromVersion && h.toVersion && h.fromVersion !== h.toVersion && (
                  <span className="n-small n-muted">
                    v{shortVersion(h.fromVersion)} → v{shortVersion(h.toVersion)}
                  </span>
                )}
                {!h.ok && <span className="n-badge err">Fehlgeschlagen</span>}
              </div>
              <div className="n-small n-muted">{h.message}</div>
            </div>
            <span className="n-small n-muted history-time">{formatDate(h.ts)}</span>
          </div>
        ))}
    </div>
  );
}

export default function UpdatesPage({ ctx }: { ctx: LauncherCtx }) {
  const [center, setCenter] = useState<UpdateCenter | null>(ctx.updates);
  const [loading, setLoading] = useState(!ctx.updates);
  const [busy, setBusy] = useState<string | null>(null);
  const [verify, setVerify] = useState<Record<string, VerifyResult>>({});
  const [rollbackTarget, setRollbackTarget] = useState<{ app: UpdateApp; file: string; version: string; source?: 'local' | 'cloud' } | null>(null);
  const [progress, setProgress] = useState<Record<string, UpdateProgress>>({});
  const [openHistory, setOpenHistory] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [sourceInput, setSourceInput] = useState(ctx.config?.updateSource || '');
  const [savingSource, setSavingSource] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setSourceInput(ctx.config?.updateSource || '');
  }, [ctx.config?.updateSource]);

  const load = useCallback(async () => {
    if (!host.isDesktop) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const data = await api.loadUpdateCenter();
    setCenter(data);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return api.onUpdateProgress((p) => {
      setProgress((prev) => ({ ...prev, [p.appId]: p }));
    });
  }, []);

  function clearProgress(appId?: string) {
    setProgress((prev) => (appId ? Object.fromEntries(Object.entries(prev).filter(([key]) => key !== appId)) : {}));
  }

  useEffect(() => {
    if (ctx.updates) setCenter(ctx.updates);
  }, [ctx.updates]);

  async function reloadAll() {
    await load();
    await ctx.refresh();
  }

  async function checkNow() {
    setBusy('check');
    setMessage(null);
    try {
      const res = await api.checkUpdates(true, false);
      if (!res.ok) {
        ctx.toast(res.error || 'Updateprüfung fehlgeschlagen.', 'err');
      } else {
        // Der Launcher zählt nicht zu pendingUpdates (er wird nicht still aktualisiert), daher separat melden.
        const fresh = await api.loadUpdateCenter();
        const selfApp = fresh?.apps.find((a) => a.selfUpdate && a.updateAvailable);
        const parts: string[] = [];
        if (res.pendingUpdates) parts.push(`${res.pendingUpdates} Programm-Update(s) verfügbar.`);
        if (selfApp) parts.push(`Launcher-Update auf ${selfApp.latestVersion} verfügbar (Installer öffnen).`);
        if (res.cloud && res.cloud.ok) parts.push(`Cloud-Quelle: ${res.cloud.apps} Eintrag/Einträge.`);
        if (res.message) parts.unshift(res.message);
        const text = parts.length ? parts.join(' ') : 'Alle Programme und der Launcher sind aktuell.';
        setMessage(text);
        ctx.toast(text, 'ok');
        await reloadAll();
      }
    } catch (e) {
      ctx.toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(null);
    }
  }

  async function saveSource() {
    setSavingSource(true);
    try {
      const ok = await ctx.persistConfig({ updateSource: sourceInput.trim() });
      if (!ok) return;
      await checkNow();
    } finally {
      setSavingSource(false);
    }
  }

  async function prepareCloud() {
    setExporting(true);
    try {
      const res = await api.exportUpdateCloud();
      if (!res.ok) {
        ctx.toast(res.error || 'Export fehlgeschlagen.', 'err');
        return;
      }
      const text = res.message || `Cloud-Ordner vorbereitet: ${res.dir || ''}`;
      setMessage(text);
      ctx.toast(text, 'ok');
    } finally {
      setExporting(false);
    }
  }

  async function updateOne(app: UpdateApp) {
    if (app.selfUpdate) {
      setBusy(`self:${app.appId}`);
      clearProgress(app.appId);
      try {
        const res = await api.runSelfUpdate();
        if (res.ok) {
          ctx.toast(res.upToDate ? 'Der Launcher ist bereits aktuell.' : res.message || 'Launcher-Installer wurde geöffnet.');
        } else {
          ctx.toast(res.error || 'Launcher-Update konnte nicht gestartet werden.', 'err');
        }
      } catch (e) {
        ctx.toast(e instanceof Error ? e.message : String(e), 'err');
      } finally {
        clearProgress(app.appId);
        setBusy(null);
      }
      return;
    }
    const status = ctx.apps.find((a) => a.id === app.appId);
    if (!status) {
      ctx.toast('Programm ist im Launcher-Manifest nicht vorhanden.', 'err');
      return;
    }
    clearProgress(app.appId);
    try {
      await ctx.operateApp(status, app.updateAvailable ? 'update' : 'install');
    } finally {
      clearProgress(app.appId);
      await load();
    }
  }

  async function updateEverything() {
    setBusy('all');
    clearProgress();
    try {
      const res = await api.updateAll();
      if (!res.ok && res.error) {
        ctx.toast(res.error, 'err');
      } else {
        const okCount = res.results.filter((r) => r.ok).length;
        const failed = res.results.filter((r) => !r.ok);
        const text =
          res.results.length === 0
            ? res.message || 'Keine verfügbaren Updates gefunden.'
            : `${okCount} von ${res.results.length} Update(s) installiert.${failed.length ? ' Fehlgeschlagen: ' + failed.map((f) => f.name || f.appId).join(', ') : ''}`;
        setMessage(text);
        ctx.toast(text, failed.length ? 'warn' : 'ok');
      }
      await reloadAll();
    } catch (e) {
      ctx.toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(null);
      clearProgress();
    }
  }

  async function runVerify(app: UpdateApp) {
    setBusy(`verify:${app.appId}`);
    const res = await api.verifyPackage(app.appId, 'installer');
    setVerify((prev) => ({ ...prev, [app.appId]: res }));
    setBusy(null);
    if (res.ok && res.verified) ctx.toast(`Prüfsumme korrekt: ${res.file || app.installerFile}`, 'ok');
    else if (res.ok && res.hasExpected === false) ctx.toast('Keine Prüfsumme in SHA256SUMS.txt hinterlegt.', 'warn');
    else ctx.toast(res.message || res.error || 'Prüfsumme stimmt nicht überein.', 'err');
  }

  async function confirmRollback() {
    if (!rollbackTarget) return;
    const { app, file, version } = rollbackTarget;
    setBusy(`rollback:${app.appId}`);
    setRollbackTarget(null);
    const res = await api.rollbackApp(app.appId, file, version);
    setBusy(null);
    clearProgress(app.appId);
    if (res.ok) {
      ctx.toast(res.message || `Rollback auf Version ${version} gestartet.`);
      await reloadAll();
    } else {
      ctx.toast(res.error || 'Rollback fehlgeschlagen.', 'err');
    }
  }

  if (!host.isDesktop) {
    return (
      <div className="page">
        <PageHead
          kicker="NERO UPDATE CENTER"
          title="Update-Center"
          description="Zentrale Updates, Prüfsummen, Rollback und Versionshistorie für alle Nero-Programme."
        />
        <EmptyState icon={<Info size={22} />}>
          Das Update-Center verwaltet Windows-Installer und ist in der Windows-Version des Launchers verfügbar. Auf Android
          installierst du Aktualisierungen über die APK-Dateien aus <span className="n-mono">Releases/Android</span>.
        </EmptyState>
      </div>
    );
  }

  const apps = center?.apps || [];
  // Sammelupdate betrifft nur echte Programme; der Launcher hat seinen eigenen Installer-Knopf.
  const updateApps = apps.filter((a) => !a.selfUpdate && (a.updateAvailable || a.installAvailable));
  const pending = center?.pendingUpdates ?? 0;
  const selfPending = apps.some((a) => a.selfUpdate && a.updateAvailable);
  const availableTotal = pending + (selfPending ? 1 : 0);

  return (
    <div className="page updates-page">
      <PageHead
        kicker="NERO UPDATE CENTER"
        title="Update-Center"
        description="Updates für alle Nero-Programme, Integritätsprüfung mit SHA-256, Rollback auf frühere Versionen, Updateplanung und Änderungsprotokoll. Persönliche Dateien und Einstellungen bleiben erhalten."
        actions={
          <>
            <button type="button" className="n-btn" disabled={busy !== null} onClick={() => void checkNow()}>
              {busy === 'check' ? <RefreshCw size={15} className="n-spin" /> : <RefreshCw size={15} />} Nach Updates suchen
            </button>
            <button
              type="button"
              className="n-btn primary"
              disabled={busy !== null || updateApps.length === 0}
              onClick={() => void updateEverything()}
              title={
                updateApps.length === 0
                  ? 'Keine Programm-Updates oder Installationen verfügbar – der Launcher wird separat aktualisiert'
                  : 'Alle verfügbaren Programm-Updates installieren (ohne Launcher-Selbstupdate)'
              }
            >
              {busy === 'all' ? <RefreshCw size={15} className="n-spin" /> : <ArrowDownToLine size={15} />} Alle aktualisieren
            </button>
          </>
        }
      />

      {message && (
        <div className="n-panel inline-ok">
          <CheckCircle2 size={15} /> {message}
        </div>
      )}

      <div className="updates-meta n-panel">
        <div className="updates-meta-item">
          <FolderOpen size={15} />
          <div>
            <span className="meta-label">Release-Ordner</span>
            <span className="n-mono n-small">{center?.releaseDir || '–'}</span>
          </div>
          <button type="button" className="n-btn ghost sm" onClick={ctx.selectReleaseDir}>
            Ändern
          </button>
        </div>
        <div className="updates-meta-item">
          <ShieldCheck size={15} />
          <div>
            <span className="meta-label">Integritätsprüfung</span>
            <span className="n-small">
              {center?.checksumsAvailable
                ? 'SHA256SUMS.txt gefunden – Pakete werden vor der Installation geprüft.'
                : 'Keine SHA256SUMS.txt gefunden – Updates sind ohne Prüfsummenprüfung möglich.'}
            </span>
          </div>
        </div>
        <div className="updates-meta-item">
          <Cloud size={15} />
          <div>
            <span className="meta-label">Cloud-Update-Quelle</span>
            <span className="n-small">
              {center?.cloud.configured
                ? center.cloud.error
                  ? `Fehler: ${center.cloud.error}`
                  : center.cloud.fetchedAt
                    ? `${center.cloud.appCount} Eintrag/Einträge · zuletzt ${formatDate(center.cloud.fetchedAt)}`
                    : 'Eingerichtet – noch nicht abgerufen'
                : 'Nicht eingerichtet – nur lokaler Release-Ordner'}
            </span>
          </div>
        </div>
        <div className="updates-meta-item">
          <Clock size={15} />
          <div>
            <span className="meta-label">Letzte Prüfung</span>
            <span className="n-small">
              {center?.schedule.lastCheckedAt ? formatDate(center.schedule.lastCheckedAt) : 'Noch nicht geprüft'}
            </span>
          </div>
        </div>
      </div>

      {loading && !center ? (
        <div className="n-panel loading-line">
          <RefreshCw size={15} className="n-spin" /> Update-Center wird geladen …
        </div>
      ) : !center ? (
        <EmptyState icon={<AlertTriangle size={22} />}>Update-Center konnte nicht geladen werden.</EmptyState>
      ) : (
        <>
          <section>
            <SectionHead
              icon={<Sparkles size={16} />}
              title="Programme & Launcher"
              aside={
                <span className="n-small n-muted">
                  {availableTotal > 0 ? `${availableTotal} Update(s) verfügbar` : 'Keine ausstehenden Updates'} · Stand {formatDate(center.generatedAt)}
                </span>
              }
            />
            <div className="update-cards">
              {apps.map((app) => {
                const badge = stateBadge(app);
                const isSelf = !!app.selfUpdate;
                const targetVersion = app.latestVersion;
                const installedLabel = app.installedVersion ? shortVersion(app.installedVersion) : null;
                const ver = verify[app.appId];
                const hasInstaller = app.installerAvailable;
                const hasPackage = hasInstaller || !!app.packageFromCloud;
                const showUpdateAction = isSelf
                  ? versionsDiffer(app.installedVersion, app.latestVersion) && hasPackage
                  : app.state === 'update' || app.state === 'install' || (app.state === 'portable' && hasPackage);
                const historyOpen = !!openHistory[app.appId];
                return (
                  <article key={app.appId} className={`n-panel update-card ${app.updateAvailable ? 'has-update' : ''}`}>
                    <div className="update-card-head">
                      <AppGlyph app={{ iconKey: app.iconKey, accent: app.accent }} size={24} tile={48} />
                      <div className="update-card-title">
                        <div className="update-card-name">
                          <strong>{app.name}</strong>
                          {isSelf && <span className="n-badge ok">Launcher</span>}
                          <span className={`n-badge ${badge.cls}`}>{badge.label}</span>
                          {app.packageFromCloud && <span className="n-badge warn">Cloud-Paket</span>}
                          {app.running && <span className="n-badge ok">Läuft</span>}
                        </div>
                        <div className="n-small n-muted">{app.description}</div>
                      </div>
                      <div className="version-pair">
                        <div>
                          <span className="meta-label">Installiert</span>
                          <span className="n-mono">{installedLabel ? `v${installedLabel}` : '–'}</span>
                        </div>
                        <span className="version-arrow">→</span>
                        <div>
                          <span className="meta-label">Verfügbar</span>
                          <span className="n-mono accent-text">v{shortVersion(targetVersion)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="update-card-meta">
                      <div>
                        <span className="meta-label">Paket</span>
                        <span className="n-mono n-small">{app.installerFile || (isSelf ? 'NeroLauncher-Setup-*.exe' : '–')}</span>
                      </div>
                      <div>
                        <span className="meta-label">Prüfsumme (SHA-256)</span>
                        <span className="n-small">
                          {app.checksumExpected ? (
                            <span className="n-mono checksum" title={app.checksumExpected}>
                              {app.checksumExpected.slice(0, 16)}…{app.checksumExpected.slice(-8)}
                            </span>
                          ) : (
                            'Keine Prüfsumme hinterlegt'
                          )}
                          {ver && (
                            <span className={`n-badge ${ver.ok && ver.verified ? 'ok' : ver.hasExpected === false ? 'warn' : 'err'}`}>
                              {ver.ok && ver.verified ? 'Geprüft ✓' : ver.hasExpected === false ? 'Keine Prüfsumme' : 'Abweichung'}
                            </span>
                          )}
                        </span>
                      </div>
                      <div>
                        <span className="meta-label">Status</span>
                        <span className="n-small">
                          {app.source === 'none' ? 'Nicht installiert' : `Quelle: ${app.source}`}
                          {app.packageFromCloud ? ' · Paket aus Cloud-Quelle' : ''}
                          {app.rollback.length > 0 ? ` · ${app.rollback.length} Rollback-Version(en)` : ''}
                        </span>
                      </div>
                    </div>

                    {app.packageFromCloud && app.cloud?.notes && (
                      <div className="n-small n-muted">
                        <strong>Notizen:</strong> {app.cloud.notes}
                      </div>
                    )}
                    {progress[app.appId] && (
                      <div className="n-small n-muted update-progress-line">
                        <Download size={12} />{' '}
                        {progress[app.appId].phase === 'install'
                          ? 'Installer wird ausgeführt …'
                          : progress[app.appId].total
                            ? `Wird heruntergeladen … ${Math.min(100, Math.round((progress[app.appId].received / (progress[app.appId].total || 1)) * 100))} % (${formatBytes(progress[app.appId].received)} von ${formatBytes(progress[app.appId].total || 0)})`
                            : `Wird heruntergeladen … ${formatBytes(progress[app.appId].received)}`}
                      </div>
                    )}

                    <div className="update-card-actions">
                      {showUpdateAction && (
                        <button
                          type="button"
                          className={`n-btn ${app.updateAvailable || app.state === 'install' || isSelf ? 'primary' : ''}`}
                          disabled={busy !== null || (!!app.running && !isSelf) || !hasPackage}
                          title={
                            app.running
                              ? 'Bitte zuerst das Programm schließen'
                              : app.packageFromCloud
                                ? 'Paket wird aus der Cloud geladen und mit SHA-256 geprüft'
                                : ''
                          }
                          onClick={() => void updateOne(app)}
                        >
                          {busy === `self:${app.appId}` || ctx.busyKey?.endsWith(`:${app.appId}`) ? (
                            <RefreshCw size={14} className="n-spin" />
                          ) : isSelf ? (
                            <Upload size={14} />
                          ) : (
                            <Download size={14} />
                          )}
                          {isSelf
                            ? 'Launcher-Installer öffnen'
                            : app.state === 'install'
                              ? 'Installieren'
                              : 'Update installieren'}
                        </button>
                      )}
                      {hasInstaller && !app.packageFromCloud && (
                        <button type="button" className="n-btn sm" disabled={busy !== null} onClick={() => void runVerify(app)}>
                          {busy === `verify:${app.appId}` ? <RefreshCw size={13} className="n-spin" /> : <ShieldCheck size={13} />} Prüfsumme prüfen
                        </button>
                      )}
                      {app.rollback.length > 0 && (
                        <div className="rollback-menu">
                          <span className="n-small n-muted">Rollback:</span>
                          {app.rollback.map((r) => (
                            <button
                              key={r.file}
                              type="button"
                              className="n-btn sm ghost"
                              disabled={busy !== null || (!!app.running && !isSelf)}
                              title={`Version ${r.version} installieren (${r.file})`}
                              onClick={() => setRollbackTarget({ app, file: r.file, version: r.version, source: r.source })}
                            >
                              <RotateCcw size={13} /> v{shortVersion(r.version)}
                            </button>
                          ))}
                        </div>
                      )}
                      <span className="n-grow" />
                      {app.history.length > 0 && (
                        <button
                          type="button"
                          className="n-btn ghost sm"
                          onClick={() => setOpenHistory((prev) => ({ ...prev, [app.appId]: !prev[app.appId] }))}
                        >
                          <History size={13} /> Changelog {historyOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                      )}
                    </div>
                    {ver && ver.ok && ver.hasExpected === false && (
                      <div className="n-small n-muted">Für dieses Paket ist keine Prüfsumme in SHA256SUMS.txt hinterlegt.</div>
                    )}
                    {ver && (!ver.ok || (ver.hasExpected !== false && !ver.verified)) && (
                      <div className="n-small err-text">{ver.message || ver.error || 'Die Prüfsumme stimmt nicht mit SHA256SUMS.txt überein.'}</div>
                    )}
                    {historyOpen && (
                      <div className="changelog">
                        {app.history.map((h) => (
                          <div key={h.version} className="changelog-item">
                            <div className="changelog-head">
                              <strong>Version {h.version}</strong>
                              <span className="n-small n-muted">
                                {h.date} · {h.title}
                              </span>
                            </div>
                            <ul>
                              {h.notes.map((n, i) => (
                                <li key={i}>{n}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
            {updateApps.length === 0 && (
              <div className="n-small n-muted updates-clear">
                <CheckCircle2 size={14} /> Keine Programm-Updates oder Neuinstallationen aus dem Release-Ordner verfügbar. Der Launcher
                selbst wird separat über „Launcher-Installer öffnen“ aktualisiert.
              </div>
            )}
          </section>

          <div className="updates-columns">
            <section className="n-panel update-settings-card">
              <SectionHead icon={<Clock size={16} />} title="Updateplanung" />
              <label className="field">
                <span>Automatische Updateprüfung</span>
                <select
                  value={center.schedule.check}
                  onChange={(e) => void ctx.persistConfig({ updateCheck: e.target.value as 'manual' | 'daily' | 'weekly' })}
                >
                  <option value="manual">Nur manuell</option>
                  <option value="daily">Täglich beim Start</option>
                  <option value="weekly">Wöchentlich beim Start</option>
                </select>
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={center.schedule.autoInstall}
                  disabled={center.schedule.check === 'manual'}
                  onChange={(e) => void ctx.persistConfig({ autoInstall: e.target.checked })}
                />
                <span>
                  <strong>Verfügbare Updates automatisch installieren</strong>
                  <span className="n-small n-muted">
                    Nur bei täglicher oder wöchentlicher Prüfung. Läuft eine App, wird sie übersprungen. Der Launcher selbst wird nie
                    automatisch ersetzt. Persönliche Dateien und Einstellungen bleiben erhalten.
                  </span>
                </span>
              </label>
              <div className="field">
                <span>Cloud-Update-Quelle (Adresse der updates.json, HTTPS) – voreingestellt</span>
                <input
                  className="n-input n-mono"
                  placeholder="https://…/updates.json"
                  value={sourceInput}
                  onChange={(e) => setSourceInput(e.target.value)}
                  spellCheck={false}
                />
              </div>
              <div className="row-actions">
                <button type="button" className="n-btn sm" disabled={savingSource || busy !== null} onClick={() => void saveSource()}>
                  {savingSource ? <RefreshCw size={13} className="n-spin" /> : null} Quelle speichern & prüfen
                </button>
                <button type="button" className="n-btn ghost sm" disabled={exporting} onClick={() => void prepareCloud()}>
                  {exporting ? <RefreshCw size={13} className="n-spin" /> : <FolderUp size={13} />} Für Cloud vorbereiten
                </button>
              </div>
              <div className="n-small n-muted">
                Die öffentliche Update-Quelle ist voreingestellt; ein leeres Feld setzt sie auf die Voreinstellung zurück. „Für Cloud
                vorbereiten“ legt unter <span className="n-mono">Dokumente/NeroEcosystem/Cloud-Updates</span> die neuesten Installer,
                die <span className="n-mono">updates.json</span> und die Prüfsummen für eine eigene Cloud ab. Geprüft werden die
                Cloud-Quelle und der lokale Release-Ordner.
              </div>
            </section>

            <section className="n-panel update-history-card">
              <SectionHead
                icon={<History size={16} />}
                title="Update-Verlauf"
                aside={<span className="n-small n-muted">{center.history.length} Eintrag/Einträge (lokal)</span>}
              />
              <HistoryTable entries={center.history} />
              <div className="n-small n-muted history-note">
                Protokoll unter <span className="n-mono">%APPDATA%/NeroEcosystem/update-log.json</span>. Enthält nur Programmnamen,
                Versionen und Ergebnisse – keine Dokumentinhalte.
              </div>
            </section>
          </div>

          <section className="n-panel update-notes-card">
            <SectionHead icon={<Info size={16} />} title="Hinweise zu Updates & Rollback" />
            <ul className="notes-list">
              <li>Vor jeder Installation wird die SHA-256-Prüfsumme gegen <span className="n-mono">SHA256SUMS.txt</span> geprüft, sofern vorhanden. Bei Abweichung wird abgebrochen.</li>
              <li>Updates werden als Windows-Installer im Silent-Modus ausgeführt; vorhandene Projekte, Einstellungen und der Verlauf bleiben erhalten.</li>
              <li>Rollback-Kandidaten sind frühere Installer im Release-Ordner und die Vorgängerversion aus der Cloud-Quelle (eine frühere Version je Programm). Der Launcher selbst nutzt seinen Installer als eigenes Update.</li>
              <li>„Alle aktualisieren“ aktualisiert die Programme, nicht den laufenden Launcher – dafür gibt es den separaten Launcher-Installer.</li>
              <li>Cloud-Pakete werden nur mit passender SHA-256-Prüfsumme aus der updates.json geladen und installiert. Downloads werden nicht fortgesetzt, wenn die Verbindung abbricht.</li>
              <li>Die Installer sind nicht digital signiert. Windows SmartScreen oder Defender kann beim ersten Start warnen – „Weitere Informationen“ → „Trotzdem ausführen“ wählen. Die SHA-256-Prüfsumme wird vor jeder Installation geprüft.</li>
            </ul>
          </section>
        </>
      )}

      {rollbackTarget && (
        <Modal
          title={`Rollback ${rollbackTarget.app.name}`}
          onClose={() => setRollbackTarget(null)}
          foot={
            <>
              <button type="button" className="n-btn" onClick={() => setRollbackTarget(null)}>
                Abbrechen
              </button>
              <button type="button" className="n-btn danger" onClick={() => void confirmRollback()}>
                <RotateCcw size={14} /> Rollback auf v{shortVersion(rollbackTarget.version)}
              </button>
            </>
          }
        >
          <p>
            {rollbackTarget.source === 'cloud' ? (
              <>
                <strong>{rollbackTarget.app.name}</strong> wird auf Version <strong>{shortVersion(rollbackTarget.version)}</strong>{' '}
                zurückgesetzt. Dafür wird der Installer <span className="n-mono">{rollbackTarget.file}</span> aus der Cloud-Quelle
                geladen und mit SHA-256 geprüft.
              </>
            ) : (
              <>
                <strong>{rollbackTarget.app.name}</strong> wird auf Version <strong>{shortVersion(rollbackTarget.version)}</strong>{' '}
                zurückgesetzt. Dafür wird der Installer <span className="n-mono">{rollbackTarget.file}</span> aus dem Release-Ordner
                verwendet.
              </>
            )}
          </p>
          <p className="n-small n-muted">
            Persönliche Dateien, Einstellungen und Verlauf bleiben erhalten. Die Prüfsumme wird vor der Installation geprüft.
            {' '}Falls das Programm läuft, schließe es vorher.
          </p>
        </Modal>
      )}
    </div>
  );
}
