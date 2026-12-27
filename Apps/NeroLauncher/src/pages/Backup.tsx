import { Archive, FolderOpen, History, Info, RefreshCw, RotateCcw, ShieldCheck } from 'lucide-react';
import { formatBytes, formatDate, host } from '@nero/platform';
import type { LauncherCtx } from '../ctx';
import { EmptyState, PageHead, SectionHead } from '../ui/Brand';

export default function BackupPage({ ctx }: { ctx: LauncherCtx }) {
  const backups = ctx.status?.backups || [];
  const total = backups.reduce((sum, b) => sum + b.size, 0);
  const busy = ctx.busyKey === 'backup';

  return (
    <div className="page backup-page">
      <PageHead
        kicker="DATENSICHERUNG"
        title="Backup"
        description="Sichert Profile, Einstellungen, eigene Starts und Anwendungsdaten als ZIP-Archiv auf diesem Computer. Dokumente und Projekte bleiben in ihrem Ordner und werden nicht angefasst."
        actions={
          host.isDesktop ? (
            <button type="button" className="n-btn primary" disabled={busy || !ctx.status} onClick={ctx.createBackup}>
              {busy ? <RefreshCw size={15} className="n-spin" /> : <Archive size={15} />} Backup erstellen
            </button>
          ) : undefined
        }
      />

      {!host.isDesktop && (
        <EmptyState icon={<Info size={22} />}>Backups werden in der Windows-Version des Launchers erstellt und wiederhergestellt.</EmptyState>
      )}

      {host.isDesktop && (
        <>
          <div className="backup-meta n-panel">
            <div className="updates-meta-item">
              <FolderOpen size={15} />
              <div>
                <span className="meta-label">Backup-Ordner</span>
                <span className="n-mono n-small">{ctx.status?.backupDir || '–'}</span>
              </div>
            </div>
            <div className="updates-meta-item">
              <ShieldCheck size={15} />
              <div>
                <span className="meta-label">Automatisches Backup</span>
                <span className="n-small">
                  {ctx.config?.autoBackup
                    ? `Aktiv – alle ${ctx.config.backupDays} Tage beim Launcher-Start (eine laufende Sicherung wird nicht doppelt erstellt).`
                    : 'Aus – Backups werden nur manuell erstellt. Aktivierung in den Einstellungen.'}
                </span>
              </div>
            </div>
          </div>

          <section>
            <SectionHead
              icon={<History size={16} />}
              title={`Vorhandene Backups (${backups.length})`}
              aside={<span className="n-small n-muted">{formatBytes(total)} gesamt</span>}
            />
            {backups.length === 0 ? (
              <EmptyState icon={<Archive size={22} />}>Noch keine Backups. Erstelle das erste Archiv über „Backup erstellen“.</EmptyState>
            ) : (
              <div className="backup-list n-panel">
                {backups.map((b) => (
                  <div key={b.name} className="backup-row">
                    <span className="backup-icon">
                      <Archive size={18} />
                    </span>
                    <div className="backup-info">
                      <strong>{b.name}</strong>
                      <span className="n-small n-muted">
                        {formatDate(b.updatedAt)} · {formatBytes(b.size)}
                      </span>
                    </div>
                    <button type="button" className="n-btn sm" disabled={busy} onClick={() => ctx.askRestore(b.name)}>
                      <RotateCcw size={14} /> Wiederherstellen
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="n-panel backup-info">
            <SectionHead icon={<Info size={16} />} title="Was gesichert wird" />
            <ul className="notes-list">
              <li>Benutzerprofil, Design-Einstellungen und Launcher-Konfiguration (Startseite, Updateplan, Scan-Ordner).</li>
              <li>Eigene Spiele & Programme, zuletzt verwendete Projekte, Favoriten und der Update-Verlauf.</li>
              <li>Anwendungsdaten der Nero-Programme unter <span className="n-mono">%APPDATA%/NeroEcosystem</span> (z. B. Vorlagen, eigene Stile, Sitzungsdaten).</li>
              <li>Nicht gesichert werden Dokumente, Projekte, Installer und Programmdateien – sie bleiben unverändert an ihrem Ort.</li>
              <li>Bei der Wiederherstellung werden Konfigurationsdateien ersetzt; der Launcher lädt die Daten danach neu.</li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
