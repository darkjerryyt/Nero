import { useEffect, useState } from 'react';
import {
  Archive,
  Bell,
  Cpu,
  FolderOpen,
  HardDrive,
  Info,
  Lock,
  Monitor,
  Palette,
  Power,
  RefreshCw,
  Rocket,
  ScanSearch,
  Trash2,
  User,
} from 'lucide-react';
import { formatBytes, formatDate, host } from '@nero/platform';
import type { LauncherCtx } from '../ctx';
import * as api from '../launcher-api';
import type { LauncherConfig } from '../launcher-api';
import { AppGlyph, PageHead, SectionHead, shortVersion } from '../ui/Brand';

const ACCENTS: { value: string; label: string }[] = [
  { value: '#00FF00', label: 'Neon-Grün (Nero)' },
  { value: '#00E5FF', label: 'Cyan' },
  { value: '#7CFC00', label: 'Limette' },
  { value: '#FFB020', label: 'Amber' },
  { value: '#A78BFA', label: 'Violett' },
];

type StartPage = NonNullable<LauncherConfig['startPage']>;

const START_PAGES: { value: StartPage; label: string }[] = [
  { value: 'home', label: 'Übersicht (Dashboard)' },
  { value: 'apps', label: 'Programme' },
  { value: 'updates', label: 'Update-Center' },
  { value: 'discovery', label: 'PC-Erkennung' },
  { value: 'projects', label: 'Projekte' },
  { value: 'extras', label: 'Spiele & Programme' },
  { value: 'gaming', label: 'Gaming Suite' },
  { value: 'backup', label: 'Backup' },
];

export default function SettingsPage({ ctx }: { ctx: LauncherCtx }) {
  const { settings, config, device } = ctx;
  const [name, setName] = useState(settings.userName);
  const [autoStart, setAutoStart] = useState<{ supported: boolean; enabled: boolean } | null>(null);
  const [autoStartBusy, setAutoStartBusy] = useState(false);
  const [backupDays, setBackupDays] = useState(String(config?.backupDays ?? 7));
  const [folderBusy, setFolderBusy] = useState(false);
  const [deviceBusy, setDeviceBusy] = useState(false);

  useEffect(() => setName(settings.userName), [settings.userName]);
  useEffect(() => setBackupDays(String(config?.backupDays ?? 7)), [config?.backupDays]);
  useEffect(() => {
    if (host.isDesktop) void api.getAutostart().then(setAutoStart);
  }, []);

  const initials = (name.trim().charAt(0) || 'N').toUpperCase();
  const folders = config?.discoveryFolders || [];

  async function toggleAutostart(enabled: boolean) {
    setAutoStartBusy(true);
    const res = await api.setAutostart(enabled);
    setAutoStartBusy(false);
    if (res.ok) {
      setAutoStart(await api.getAutostart());
      ctx.toast(res.message || (enabled ? 'Autostart aktiviert.' : 'Autostart deaktiviert.'));
    } else {
      ctx.toast(res.error || 'Autostart konnte nicht geändert werden.', 'err');
    }
  }

  async function addScanFolder() {
    setFolderBusy(true);
    const res = await api.pickDiscoveryFolder();
    setFolderBusy(false);
    if (res.cancelled) return;
    if (res.ok && res.folders) {
      await ctx.persistConfig({ discoveryFolders: res.folders });
      ctx.toast(`Ordner hinzugefügt: ${res.path || ''}`);
    } else if (res.error) ctx.toast(res.error, 'err');
  }

  async function removeScanFolder(folder: string) {
    const res = await api.removeDiscoveryFolder(folder);
    if (res.ok && res.folders) {
      await ctx.persistConfig({ discoveryFolders: res.folders });
    } else if (res.error) ctx.toast(res.error, 'err');
  }

  async function refreshDevice() {
    setDeviceBusy(true);
    const info = await api.loadDeviceInfo();
    setDeviceBusy(false);
    if (info) {
      // App hält die Geräteinfo im Kontext; ein Neuladen der Statusdaten aktualisiert sie ebenfalls.
      await ctx.refresh();
      ctx.toast('Geräteinfo aktualisiert.');
    }
  }

  function commitName() {
    const v = name.trim();
    if (v !== settings.userName) ctx.persistSettings({ userName: v });
  }

  function commitBackupDays() {
    const n = Math.min(90, Math.max(1, Math.round(Number(backupDays) || 7)));
    setBackupDays(String(n));
    if (n !== config?.backupDays) void ctx.persistConfig({ backupDays: n });
  }

  return (
    <div className="page settings-page">
      <PageHead
        kicker="NERO LAUNCHER"
        title="Einstellungen"
        description="Einheitliche Einstellungen für Design, Startverhalten, Updates, Datenschutz, PC-Erkennung, Backups und Gerät."
      />

      <div className="settings-grid">
        {/* Profil & Sprache */}
        <section className="n-panel settings-card">
          <SectionHead icon={<User size={16} />} title="Profil & Sprache" />
          <div className="profile-row">
            <div className="profile-avatar lg">{initials}</div>
            <div className="profile-fields">
              <label className="field">
                <span>Anzeigename (lokal)</span>
                <input
                  className="n-input"
                  type="text"
                  maxLength={60}
                  value={name}
                  placeholder="Dein Name"
                  onChange={(e) => setName(e.target.value)}
                  onBlur={commitName}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                />
              </label>
              <div className="n-small n-muted">
                Das Profil wird nur auf diesem Gerät gespeichert und von allen Nero-Programmen für Begrüßung, Dokumenteigenschaften
                und den Launcher verwendet.
              </div>
            </div>
          </div>
          <label className="field">
            <span>Sprache</span>
            <select className="n-input" value="de" disabled>
              <option value="de">Deutsch</option>
            </select>
          </label>
          <div className="n-small n-muted">
            Der Launcher ist derzeit vollständig auf Deutsch verfügbar. Weitere Sprachen sind geplant und noch nicht umgesetzt.
          </div>
        </section>

        {/* Design */}
        <section className="n-panel settings-card">
          <SectionHead icon={<Palette size={16} />} title="Design & Themes" />
          <div className="theme-cards">
            {(['dark', 'light', 'system'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`theme-card ${settings.theme === t ? 'active' : ''}`}
                onClick={() => ctx.persistSettings({ theme: t })}
              >
                <span className={`theme-preview preview-${t}`}>
                  <span className="pv-side" />
                  <span className="pv-main">
                    <span className="pv-line" />
                    <span className="pv-line short" />
                    <span className="pv-accent" />
                  </span>
                </span>
                <span>{t === 'dark' ? 'Dunkel' : t === 'light' ? 'Hell' : 'System'}</span>
              </button>
            ))}
          </div>
          <div className="field">
            <span>Akzentfarbe</span>
            <div className="accent-row">
              {ACCENTS.map((a) => (
                <button
                  key={a.value}
                  type="button"
                  title={a.label}
                  aria-label={a.label}
                  className={`accent-swatch ${settings.accent.toUpperCase() === a.value.toUpperCase() ? 'active' : ''}`}
                  style={{ background: a.value }}
                  onClick={() => ctx.persistSettings({ accent: a.value })}
                />
              ))}
              <span className="n-small n-muted">{ACCENTS.find((a) => a.value.toUpperCase() === settings.accent.toUpperCase())?.label || 'Eigene Farbe'}</span>
            </div>
          </div>
          <div className="n-small n-muted">
            Standard ist tiefes Graphit mit Neon-Grün #00FF00. Die helle Variante nutzt dieselbe Akzentfarbe auf hellen Flächen.
          </div>
        </section>

        {/* Startverhalten */}
        <section className="n-panel settings-card">
          <SectionHead icon={<Rocket size={16} />} title="Startverhalten" />
          <label className="check-row">
            <input
              type="checkbox"
              checked={config?.splash ?? true}
              disabled={!host.isDesktop}
              onChange={(e) => void ctx.persistConfig({ splash: e.target.checked })}
            />
            <span>
              <strong>Startanimation (Splashscreen) anzeigen</strong>
              <span className="n-small n-muted">Kurze Nero-Animation beim Öffnen des Launchers.</span>
            </span>
          </label>
          <label className="field">
            <span>Startseite</span>
            <select
              className="n-input"
              value={config?.startPage || 'home'}
              disabled={!host.isDesktop}
              onChange={(e) => void ctx.persistConfig({ startPage: e.target.value as StartPage })}
            >
              {START_PAGES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={!!autoStart?.enabled}
              disabled={!host.isDesktop || !autoStart?.supported || autoStartBusy}
              onChange={(e) => void toggleAutostart(e.target.checked)}
            />
            <span>
              <strong>Automatisch mit Windows starten</strong>
              <span className="n-small n-muted">
                {autoStart?.supported
                  ? 'Trägt den Launcher in die Windows-Anmeldung des aktuellen Benutzers ein. Jederzeit hier wieder abschaltbar.'
                  : 'Nur in der installierten Windows-Version verfügbar.'}
              </span>
            </span>
          </label>
        </section>

        {/* Updateverhalten */}
        <section className="n-panel settings-card">
          <SectionHead icon={<RefreshCw size={16} />} title="Updateverhalten" />
          <label className="field">
            <span>Automatische Updateprüfung</span>
            <select
              className="n-input"
              value={config?.updateCheck || 'manual'}
              disabled={!host.isDesktop}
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
              checked={!!config?.autoInstall}
              disabled={!host.isDesktop || (config?.updateCheck || 'manual') === 'manual'}
              onChange={(e) => void ctx.persistConfig({ autoInstall: e.target.checked })}
            />
            <span>
              <strong>Verfügbare Updates automatisch installieren</strong>
              <span className="n-small n-muted">
                Nur bei täglicher oder wöchentlicher Prüfung. Der Launcher selbst wird nie automatisch ersetzt.
              </span>
            </span>
          </label>
          <div className="n-small n-muted">
            Letzte Prüfung: {config?.lastCheckedAt ? formatDate(config.lastCheckedAt) : 'noch nicht'} · Geprüft wird der lokale
            Release-Ordner und – falls eingerichtet – die Cloud-Update-Quelle (im Update-Center einstellbar).
          </div>
          <div className="n-small n-muted">
            Cloud-Update-Quelle:{' '}
            {config?.updateSource ? <span className="n-mono">{config.updateSource}</span> : 'nicht eingerichtet'}
          </div>
          <button type="button" className="n-btn sm" onClick={() => ctx.navigate('updates')}>
            Update-Center öffnen
          </button>
        </section>

        {/* Benachrichtigungen */}
        <section className="n-panel settings-card">
          <SectionHead icon={<Bell size={16} />} title="Benachrichtigungen" />
          <label className="check-row">
            <input
              type="checkbox"
              checked={config?.notifications ?? true}
              disabled={!host.isDesktop}
              onChange={(e) => void ctx.persistConfig({ notifications: e.target.checked })}
            />
            <span>
              <strong>Windows-Benachrichtigungen anzeigen</strong>
              <span className="n-small n-muted">
                Hinweise zu abgeschlossenen Updates, automatischen Backups und fehlgeschlagenen Aktionen. Es werden keine Daten an
                Dritte gesendet.
              </span>
            </span>
          </label>
          <div className="n-small n-muted">Hinweise innerhalb des Launchers (Toasts) bleiben unabhängig davon aktiv.</div>
        </section>

        {/* Speicherorte */}
        <section className="n-panel settings-card">
          <SectionHead icon={<FolderOpen size={16} />} title="Standard-Speicherorte" />
          <div className="path-row">
            <div>
              <span className="meta-label">Dokumente & Projekte</span>
              <span className="n-mono n-small">{ctx.status?.docsDir || 'Dokumente/NeroEcosystem'}</span>
            </div>
            {host.isDesktop && ctx.status?.docsDir && (
              <button type="button" className="n-btn ghost sm" onClick={() => ctx.revealPath(ctx.status!.docsDir)}>
                Öffnen
              </button>
            )}
          </div>
          <div className="path-row">
            <div>
              <span className="meta-label">Konfiguration & Anwendungsdaten</span>
              <span className="n-mono n-small">{ctx.status?.dataDir || '%APPDATA%/NeroEcosystem'}</span>
            </div>
            {host.isDesktop && ctx.status?.dataDir && (
              <button type="button" className="n-btn ghost sm" onClick={() => ctx.revealPath(ctx.status!.dataDir)}>
                Öffnen
              </button>
            )}
          </div>
          <div className="path-row">
            <div>
              <span className="meta-label">Release-Ordner (Installer)</span>
              <span className="n-mono n-small">{ctx.status?.releaseDir || '–'}</span>
            </div>
            {host.isDesktop && (
              <div className="row-actions">
                <button type="button" className="n-btn ghost sm" onClick={ctx.selectReleaseDir}>
                  Ändern
                </button>
                {ctx.status?.releaseDirExists && (
                  <button type="button" className="n-btn ghost sm" onClick={() => void api.openReleaseFolder()}>
                    Öffnen
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="n-small n-muted">
            Dokumente werden im gemeinsamen Ordner abgelegt, damit alle Programme und die Projektsuche darauf zugreifen können.
          </div>
        </section>

        {/* Scan-Einstellungen */}
        <section className="n-panel settings-card">
          <SectionHead icon={<ScanSearch size={16} />} title="Scan-Einstellungen (PC-Erkennung)" />
          <label className="check-row">
            <input
              type="checkbox"
              checked={!!config?.scanExtended}
              disabled={!host.isDesktop}
              onChange={(e) => void ctx.persistConfig({ scanExtended: e.target.checked })}
            />
            <span>
              <strong>Erweiterten Laufwerksscan standardmäßig vorschlagen</strong>
              <span className="n-small n-muted">Durchsucht zusätzlich das Systemlaufwerk nach Nero-Ordnern und -Paketen.</span>
            </span>
          </label>
          <div className="field">
            <span>Zusätzliche Scan-Ordner</span>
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
                      onClick={() => void removeScanFolder(f)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="row-actions">
            <button type="button" className="n-btn sm" disabled={!host.isDesktop || folderBusy} onClick={() => void addScanFolder()}>
              Ordner hinzufügen
            </button>
            <button type="button" className="n-btn ghost sm" onClick={() => ctx.navigate('discovery')}>
              Zur PC-Erkennung
            </button>
          </div>
          <div className="n-small n-muted">
            Netzlaufwerke werden nie automatisch durchsucht – nur Ordner, die du hier ausdrücklich hinzufügst.
          </div>
        </section>

        {/* Backup */}
        <section className="n-panel settings-card">
          <SectionHead icon={<Archive size={16} />} title="Backup-Einstellungen" />
          <label className="check-row">
            <input
              type="checkbox"
              checked={!!config?.autoBackup}
              disabled={!host.isDesktop}
              onChange={(e) => void ctx.persistConfig({ autoBackup: e.target.checked })}
            />
            <span>
              <strong>Automatisches Backup</strong>
              <span className="n-small n-muted">
                Erstellt beim Launcher-Start ein ZIP-Archiv, wenn seit dem letzten Backup die gewählte Zahl an Tagen vergangen ist.
              </span>
            </span>
          </label>
          <label className="field">
            <span>Backup-Intervall (Tage)</span>
            <input
              className="n-input"
              type="number"
              min={1}
              max={90}
              value={backupDays}
              disabled={!config?.autoBackup}
              onChange={(e) => setBackupDays(e.target.value)}
              onBlur={commitBackupDays}
            />
          </label>
          <div className="path-row">
            <div>
              <span className="meta-label">Backup-Ordner</span>
              <span className="n-mono n-small">{ctx.status?.backupDir || '–'}</span>
            </div>
            {host.isDesktop && (
              <div className="row-actions">
                <button type="button" className="n-btn ghost sm" onClick={() => void api.openBackupFolder()}>
                  Öffnen
                </button>
              </div>
            )}
          </div>
          <div className="n-small n-muted">
            {(ctx.status?.backups.length || 0) > 0
              ? `${ctx.status!.backups.length} Backup(s) vorhanden · zuletzt ${formatDate(ctx.status!.backups[0].updatedAt)}.`
              : 'Noch keine Backups vorhanden.'}{' '}
            Backups enthalten Einstellungen und Anwendungsdaten, keine Dokumente.
          </div>
          <button type="button" className="n-btn sm" onClick={() => ctx.navigate('backup')}>
            Backup-Verwaltung öffnen
          </button>
        </section>

        {/* Datenschutz */}
        <section className="n-panel settings-card">
          <SectionHead icon={<Lock size={16} />} title="Datenschutz" />
          <ul className="notes-list">
            <li>Alle Daten bleiben lokal auf diesem Computer. Es gibt keine Cloud-Pflicht, kein Konto und keine Telemetrie.</li>
            <li>
              Der Launcher öffnet nur dann Netzwerkverbindungen, wenn du eine Cloud-Update-Quelle einträgst. Sonst stammen Updates
              ausschließlich aus dem lokalen Release-Ordner.
            </li>
            <li>Die PC-Erkennung liest nur Dateinamen, Größen und Windows-Versionsinformationen – keine Dokumentinhalte.</li>
            <li>Eigene Starts führt der Launcher nur nach deinem Klick aus; unbekannte Dateien werden nie automatisch gestartet.</li>
            <li>Update-Verlauf und Einstellungen liegen unter <span className="n-mono">%APPDATA%/NeroEcosystem</span> und lassen sich per Backup sichern.</li>
            <li>Dokumentenschutz in NeroText und NeroNotizen nutzt AES-256-GCM mit Passwort direkt auf dem Gerät.</li>
          </ul>
        </section>

        {/* Geräteübersicht */}
        <section className="n-panel settings-card settings-device">
          <SectionHead
            icon={<Cpu size={16} />}
            title="Geräteübersicht"
            aside={
              host.isDesktop ? (
                <button type="button" className="n-btn ghost sm" disabled={deviceBusy} onClick={() => void refreshDevice()}>
                  <RefreshCw size={13} className={deviceBusy ? 'n-spin' : ''} /> Aktualisieren
                </button>
              ) : null
            }
          />
          {host.isDesktop && device ? (
            <div className="detail-facts">
              <div>
                <span className="meta-label">Gerät</span>
                <span>{device.hostname}</span>
              </div>
              <div>
                <span className="meta-label">System</span>
                <span>
                  {device.platformLabel} {device.osVersion} ({device.arch})
                </span>
              </div>
              <div>
                <span className="meta-label">Prozessor</span>
                <span className="n-small">
                  {device.cpuModel} · {device.cpuCount} logische Kerne
                </span>
              </div>
              <div>
                <span className="meta-label">Arbeitsspeicher</span>
                <span>
                  {formatBytes(device.freeMem)} frei von {formatBytes(device.totalMem)}
                </span>
              </div>
              <div>
                <span className="meta-label">Systemlaufwerk</span>
                <span>
                  {device.disk
                    ? `${device.systemDrive}: ${formatBytes(device.disk.free)} frei von ${formatBytes(device.disk.total)}`
                    : 'Nicht verfügbar'}
                </span>
              </div>
              <div>
                <span className="meta-label">Launcher</span>
                <span>Version {shortVersion(ctx.apps.find((a) => a.id === 'nerolauncher')?.version || '2.1.0')}</span>
              </div>
            </div>
          ) : (
            <div className="n-small n-muted">
              <Info size={13} /> Die Geräteübersicht ist in der Windows-Version verfügbar. Auf Android zeigt die App-Verwaltung die
              installierten Nero-Apps.
            </div>
          )}
        </section>
      </div>

      <div className="settings-foot n-small n-muted">
        <Monitor size={13} /> NERO Launcher · Creative & Productivity Ecosystem · Einstellungen werden automatisch gespeichert.
        {ctx.updates && (
          <>
            {' '}
            · Update-Center: {ctx.updates.pendingUpdates} Update(s) ausstehend.
          </>
        )}
      </div>
    </div>
  );
}
