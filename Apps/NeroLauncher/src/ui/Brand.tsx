import type { ReactNode } from 'react';
import {
  Activity,
  AppWindow,
  Archive,
  ArrowRightLeft,
  Boxes,
  Clapperboard,
  FileSearch,
  FileText,
  FolderKanban,
  Gamepad2,
  HardDrive,
  Joystick,
  Keyboard,
  LayoutDashboard,
  Library,
  Lightbulb,
  NotebookPen,
  Paintbrush,
  Play,
  Presentation,
  RefreshCw,
  Star,
  Table2,
  Trash2,
  Video,
  Wifi,
  X,
} from 'lucide-react';
import { formatBytes, formatDate, type RecentEntry } from '@nero/platform';
import { APP_BY_ID, type AppDefinition } from '../apps';
import type { AppStatus, FoundFile } from '../launcher-api';

export type GlyphKey = AppDefinition['iconKey'] | 'launcher';

/* ------------------------------------------------------------------ */
/* Markenzeichen                                                       */
/* ------------------------------------------------------------------ */

export function NeroMark({ size = 36, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      className={`nero-mark ${className}`}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="nero-mark-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#d6ffd0" />
          <stop offset="0.42" stopColor="#00ff00" />
          <stop offset="1" stopColor="#00a86b" />
        </linearGradient>
        <radialGradient id="nero-mark-bg" cx="30%" cy="20%" r="90%">
          <stop offset="0" stopColor="#15251d" />
          <stop offset="1" stopColor="#070b09" />
        </radialGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="17" fill="url(#nero-mark-bg)" stroke="rgba(0,255,0,.38)" strokeWidth="1.4" />
      <path d="M19 45V19l26 26V19" fill="none" stroke="url(#nero-mark-grad)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="45" cy="19" r="3.2" fill="#00ff00" />
      <path d="M10 54h44" stroke="rgba(0,255,0,.22)" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

export function GlyphIcon({ iconKey, size = 22 }: { iconKey: GlyphKey; size?: number }) {
  const Icon =
    iconKey === 'text'
      ? FileText
      : iconKey === 'table'
        ? Table2
        : iconKey === 'notes'
          ? NotebookPen
          : iconKey === 'slides'
            ? Presentation
            : iconKey === 'edit'
              ? Paintbrush
              : iconKey === 'cut'
                ? Clapperboard
                : iconKey === 'print'
                  ? Boxes
                  : iconKey === 'control'
                    ? Gamepad2
                    : iconKey === 'monitor'
                      ? Activity
                      : iconKey === 'ping'
                        ? Wifi
                        : iconKey === 'input'
                          ? Keyboard
                          : iconKey === 'gamehub'
                            ? Library
                            : iconKey === 'storage'
                              ? HardDrive
                              : iconKey === 'replay'
                                ? Video
                                : iconKey === 'retro'
                                  ? Joystick
                                  : iconKey === 'light'
                                    ? Lightbulb
                                    : iconKey === 'launcher'
                                  ? LayoutDashboard
                                  : AppWindow;
  return <Icon size={size} />;
}

export function AppGlyph({
  app,
  size = 22,
  tile = 46,
}: {
  app: { iconKey: GlyphKey; accent?: string };
  size?: number;
  tile?: number;
}) {
  return (
    <span
      className="app-glyph"
      style={{ ['--tile-accent' as string]: app.accent || '#00FF00', width: tile, height: tile, borderRadius: Math.round(tile * 0.3) }}
    >
      <GlyphIcon iconKey={app.iconKey} size={size} />
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Hilfsfunktionen                                                     */
/* ------------------------------------------------------------------ */

export function shortVersion(v: string | null | undefined): string {
  if (!v) return '';
  const parts = v.trim().replace(/^v/i, '').split('.');
  while (parts.length > 3 && parts[parts.length - 1] === '0') parts.pop();
  return parts.slice(0, 3).join('.');
}

export function versionsDiffer(installed: string | null | undefined, target: string): boolean {
  if (!installed) return false;
  const a = installed.trim().replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const b = target.trim().replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return true;
  return false;
}

export function statusLabel(app: AppStatus): { text: string; cls: string } {
  if (!app) return { text: 'Unbekannt', cls: '' };
  if (!app.installed && app.runnable && app.source === 'portable-release') return { text: 'Startbereit (portabel)', cls: 'ok' };
  if (app.installed) return { text: 'Installiert', cls: 'ok' };
  return { text: 'Nicht installiert', cls: '' };
}

export function greetingFor(date = new Date()): string {
  const h = date.getHours();
  if (h < 5) return 'Gute Nacht';
  if (h < 11) return 'Guten Morgen';
  if (h < 18) return 'Hallo';
  return 'Guten Abend';
}

export const NEWS = [
  {
    date: 'Dezember 2026',
    tag: 'Neu: NeroLight',
    title: 'NeroLight 1.0 – eine Lichtsteuerung für Govee, WLED, Hue und Home Assistant',
    text: 'NeroLight löst die frühere Govee-Lichtsteuerung ab und steuert Leuchten vieler Hersteller gemeinsam: Govee per LAN oder Cloud, WLED, Philips Hue und alle Home-Assistant-Lichter, dazu Szenen und Bildschirm-Farbsync.',
  },
  {
    date: 'Dezember 2026',
    tag: 'Release 2.0',
    title: 'NERO ECOSYSTEM 2.0 – Premium Office & Software Platform',
    text: 'NeroText, NeroTabelle, NeroNotizen und NeroSlides erscheinen in Version 2.0 mit Abschnitten, Formel-Engine, Lernkarten, Folienmastern und vielem mehr. Der Launcher kommt mit neuem Design, PC-Erkennung und Update-Center.',
  },
  {
    date: 'Dezember 2026',
    tag: 'PC Discovery',
    title: 'Vorhandene Nero-Programme automatisch erkennen',
    text: 'Der Launcher durchsucht Registry, Installationsordner, Verknüpfungen, Projekte und optional weitere Laufwerke. Er ordnet nur Programme zu, deren Metadaten bestätigt sind, und ändert nichts ohne deine Bestätigung.',
  },
  {
    date: 'Dezember 2026',
    tag: 'Update-Center',
    title: 'Updates, Prüfsummen und Rollback',
    text: 'Installationspakete aus dem Release-Ordner werden mit SHA-256 geprüft. Frühere Versionen bleiben erhalten und lassen sich als Rollback installieren. Der Update-Verlauf bleibt lokal.',
  },
  {
    date: 'Dezember 2026',
    tag: 'Gaming Suite',
    title: 'NERO GAMING SUITE 1.0 – sieben neue Gaming-Programme',
    text: 'NeroControl, NeroMonitor, NeroPing, NeroInput, NeroGameHub, NeroStorage und NeroReplay erscheinen als eigenständige Windows-Programme mit einheitlichem Gaming-Design und sind im Launcher unter GAMING gebündelt.',
  },
  {
    date: 'Dezember 2026',
    tag: 'Offline',
    title: 'Alles bleibt auf deinem Gerät',
    text: 'Keine Pflicht-Cloud, keine Abos, keine Telemetrie. Dokumentenschutz mit Passwort nutzt AES-256-GCM direkt auf dem Gerät.',
  },
];

/* ------------------------------------------------------------------ */
/* Bausteine der Oberfläche                                            */
/* ------------------------------------------------------------------ */

export function PageHead({
  kicker,
  title,
  description,
  actions,
  back,
}: {
  kicker?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div className="page-head-text">
        {back}
        {kicker && <div className="kicker">{kicker}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-head-actions">{actions}</div>}
    </div>
  );
}

export function SectionHead({ icon, title, aside }: { icon?: ReactNode; title: ReactNode; aside?: ReactNode }) {
  return (
    <div className="section-head">
      <h2>
        {icon}
        {title}
      </h2>
      {aside}
    </div>
  );
}

export function EmptyState({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="n-empty n-panel empty-state">
      {icon && <div className="n-empty-icon">{icon}</div>}
      <div>{children}</div>
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
  foot,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  foot?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="n-backdrop" onClick={onClose}>
      <div className={`n-dialog ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="n-dialog-head">
          <span>{title}</span>
          <button type="button" className="n-btn icon ghost sm" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>
        <div className="n-dialog-body">{children}</div>
        {foot && <div className="n-dialog-foot">{foot}</div>}
      </div>
    </div>
  );
}

export function RecentRow({
  entry,
  busy,
  onOpen,
  onFavorite,
  onRemove,
  showPath,
}: {
  entry: RecentEntry;
  busy: boolean;
  onOpen: () => void;
  onFavorite: () => void;
  onRemove: () => void;
  showPath?: boolean;
}) {
  const app = APP_BY_ID[entry.app];
  return (
    <div className={`recent-row ${busy ? 'busy' : ''}`} onDoubleClick={onOpen}>
      <div className="recent-icon">{app ? <AppGlyph app={app} size={18} tile={36} /> : <FolderKanban size={19} />}</div>
      <div className="recent-info" onClick={onOpen} title={entry.path || entry.name}>
        <div className="recent-name">
          {entry.name}
          {entry.favorite && (
            <span className="n-badge ok fav-badge">
              <Star size={11} fill="currentColor" /> Favorit
            </span>
          )}
        </div>
        <div className="recent-meta n-small n-muted">
          <span>{app ? app.name : entry.app}</span>
          <span>·</span>
          <span>{formatDate(entry.updatedAt)}</span>
          {entry.size ? (
            <>
              <span>·</span>
              <span>{formatBytes(entry.size)}</span>
            </>
          ) : null}
          {showPath && entry.path && (
            <>
              <span>·</span>
              <span className="n-mono recent-path">{entry.path}</span>
            </>
          )}
        </div>
      </div>
      <div className="recent-actions">
        <button
          type="button"
          className={`n-btn icon sm ghost ${entry.favorite ? 'fav' : ''}`}
          title={entry.favorite ? 'Favorit entfernen' : 'Als Favorit markieren'}
          onClick={(e) => {
            e.stopPropagation();
            onFavorite();
          }}
        >
          <Star size={15} fill={entry.favorite ? 'currentColor' : 'none'} />
        </button>
        <button
          type="button"
          className="n-btn sm primary"
          disabled={busy}
          title="In der passenden Anwendung öffnen"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
        >
          {busy ? <RefreshCw size={14} className="n-spin" /> : <Play size={14} />} Öffnen
        </button>
        <button
          type="button"
          className="n-btn icon sm ghost"
          title="Aus Verlauf entfernen"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <Trash2 size={15} />
        </button>
      </div>
    </div>
  );
}

export function FileResults({
  files,
  loading,
  query,
  onOpen,
  onReveal,
}: {
  files: FoundFile[];
  loading: boolean;
  query: string;
  onOpen: (f: FoundFile) => void;
  onReveal: (f: FoundFile) => void;
}) {
  if (loading) {
    return (
      <div className="n-panel n-small n-muted loading-line">
        <RefreshCw size={14} className="n-spin" /> Suche läuft …
      </div>
    );
  }
  if (!files.length) {
    return (
      <div className="n-panel n-small n-muted loading-line">
        <FileSearch size={14} /> Keine Dateien für „{query}“ im Nero-Ordner gefunden.
      </div>
    );
  }
  return (
    <div className="recent-list n-panel">
      {files.map((f) => {
        const app = f.app ? APP_BY_ID[f.app] : undefined;
        return (
          <div key={f.path} className="recent-row">
            <div className="recent-icon">{app ? <AppGlyph app={app} size={18} tile={36} /> : <FileText size={19} />}</div>
            <div className="recent-info">
              <div className="recent-name">{f.name}</div>
              <div className="recent-meta n-small n-muted">
                <span>{app ? app.name : 'Datei'}</span>
                <span>·</span>
                <span>{formatDate(f.updatedAt)}</span>
                <span>·</span>
                <span>{formatBytes(f.size)}</span>
                <span>·</span>
                <span className="n-mono recent-path">{f.path}</span>
              </div>
            </div>
            <div className="recent-actions">
              <button type="button" className="n-btn sm primary" onClick={() => onOpen(f)} title={app ? `Mit ${app.name} öffnen` : 'Keine passende App'} disabled={!app}>
                <Play size={14} /> Öffnen
              </button>
              <button type="button" className="n-btn icon sm ghost" title="Pfad anzeigen" onClick={() => onReveal(f)}>
                <FolderKanban size={15} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ExtraIcon({ ex }: { ex: { icon: string | null; kind: 'game' | 'program' } }) {
  if (ex.icon) return <img src={ex.icon} alt="" />;
  return ex.kind === 'game' ? <Gamepad2 size={22} /> : <AppWindow size={22} />;
}

export const NAV_META: Record<string, { label: string; icon: ReactNode }> = {
  home: { label: 'Übersicht', icon: <LayoutDashboard size={17} /> },
  apps: { label: 'Programme', icon: <Boxes size={17} /> },
  discovery: { label: 'PC-Erkennung', icon: <FileSearch size={17} /> },
  updates: { label: 'Updates', icon: <RefreshCw size={17} /> },
  switch: { label: 'NeroSwitch', icon: <ArrowRightLeft size={17} /> },
  projects: { label: 'Projekte', icon: <FolderKanban size={17} /> },
  extras: { label: 'Spiele & Programme', icon: <Gamepad2 size={17} /> },
  gaming: { label: 'Gaming', icon: <Gamepad2 size={17} /> },
  backup: { label: 'Backup', icon: <Archive size={17} /> },
  settings: { label: 'Einstellungen', icon: <Boxes size={17} /> },
};
