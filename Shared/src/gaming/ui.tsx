import { useState, type ReactNode } from 'react';
import { Activity, Globe, Moon, Palette, Sun } from 'lucide-react';
import { AppearanceDialog } from '../appearance';
import type { GamingLang, GamingTheme } from './core';

export interface ShellSection {
  id: string;
  label: string;
  icon?: ReactNode;
  badge?: string | number;
}

export function GamingShell({
  appId,
  name,
  subtitle,
  sections,
  active,
  onSection,
  version,
  lang,
  theme,
  onLang,
  onTheme,
  headerRight,
  children,
}: {
  appId: string;
  name: string;
  subtitle: string;
  sections: ShellSection[];
  active: string;
  onSection: (id: string) => void;
  version: string;
  lang: GamingLang;
  theme: GamingTheme;
  onLang: (lang: GamingLang) => void;
  onTheme: (theme: GamingTheme) => void;
  headerRight?: ReactNode;
  children: ReactNode;
}) {
  const activeSection = sections.find((s) => s.id === active);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  return (
    <div className={`n-app g-app g-app-${appId}`}>
      <div className="g-layout">
        <aside className="g-sidebar">
          <div className="g-brand">
            <span className="g-brand-mark">N</span>
            <span className="g-brand-text">
              <strong>NERO</strong>
              <span>GAMING</span>
            </span>
          </div>
          <div className="g-app-title">
            <Activity size={15} />
            <span>{name}</span>
          </div>
          <nav className="g-nav" aria-label={lang === 'de' ? 'Bereiche' : 'Sections'}>
            {sections.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`g-nav-btn ${active === s.id ? 'active' : ''}`}
                aria-current={active === s.id ? 'page' : undefined}
                onClick={() => onSection(s.id)}
              >
                {s.icon && <span className="g-nav-icon">{s.icon}</span>}
                <span className="g-nav-label">{s.label}</span>
                {s.badge !== undefined && <span className="g-nav-badge">{s.badge}</span>}
              </button>
            ))}
          </nav>
          <div className="g-sidebar-foot">
            <div className="g-locale">
              <button
                type="button"
                className={`g-locale-btn ${lang === 'de' ? 'active' : ''}`}
                onClick={() => onLang('de')}
                title="Deutsch"
              >
                <Globe size={12} /> DE
              </button>
              <button
                type="button"
                className={`g-locale-btn ${lang === 'en' ? 'active' : ''}`}
                onClick={() => onLang('en')}
                title="English"
              >
                EN
              </button>
            </div>
            <button
              type="button"
              className="g-theme-btn"
              onClick={() => onTheme(theme === 'light' ? 'dark' : 'light')}
              title={theme === 'light' ? (lang === 'de' ? 'Dunkles Design' : 'Dark theme') : lang === 'de' ? 'Helles Design' : 'Light theme'}
            >
              {theme === 'light' ? <Moon size={13} /> : <Sun size={13} />}
              <span>{theme === 'light' ? (lang === 'de' ? 'Dunkel' : 'Dark') : lang === 'de' ? 'Hell' : 'Light'}</span>
            </button>
            <button
              type="button"
              className="g-theme-btn"
              onClick={() => setAppearanceOpen(true)}
              title={lang === 'de' ? 'Design & Hintergrund' : 'Design & background'}
            >
              <Palette size={13} />
              <span>{lang === 'de' ? 'Design' : 'Design'}</span>
            </button>
            <div className="g-version">
              <span className="g-dot" /> {name} v{version}
            </div>
          </div>
        </aside>

        <div className="g-main">
          <header className="g-topbar">
            <div className="g-topbar-title">
              <span className="g-topbar-app">{name}</span>
              <span className="g-topbar-sep">/</span>
              <span>{activeSection?.label || subtitle}</span>
            </div>
            <div className="g-topbar-right">
              <span className="g-offline-pill">
                <span className="g-dot" /> {lang === 'de' ? 'Lokal · Offline' : 'Local · Offline'}
              </span>
              {headerRight}
            </div>
          </header>
          <main className="g-content">{children}</main>
        </div>
      </div>
      <AppearanceDialog open={appearanceOpen} onClose={() => setAppearanceOpen(false)} lang={lang} />
    </div>
  );
}

export function PageHead({
  kicker,
  title,
  description,
  actions,
}: {
  kicker?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="g-page-head">
      <div>
        {kicker && <div className="g-kicker">{kicker}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="g-page-actions">{actions}</div>}
    </div>
  );
}

export function Panel({
  title,
  hint,
  actions,
  children,
  className = '',
}: {
  title?: ReactNode;
  hint?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`g-panel ${className}`}>
      {(title || actions) && (
        <div className="g-panel-head">
          <div>
            {title && <h2>{title}</h2>}
            {hint && <span className="g-panel-hint">{hint}</span>}
          </div>
          {actions && <div className="g-panel-actions">{actions}</div>}
        </div>
      )}
      <div className="g-panel-body">{children}</div>
    </section>
  );
}

export function MetricCard({
  label,
  value,
  unit,
  sub,
  tone = 'default',
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
  tone?: 'default' | 'ok' | 'warn' | 'err' | 'accent';
}) {
  return (
    <div className={`g-metric tone-${tone}`}>
      <div className="g-metric-label">{label}</div>
      <div className="g-metric-value">
        <span>{value}</span>
        {unit && <small>{unit}</small>}
      </div>
      {sub && <div className="g-metric-sub">{sub}</div>}
    </div>
  );
}

export function Pill({
  tone = 'default',
  children,
}: {
  tone?: 'default' | 'ok' | 'warn' | 'err' | 'accent';
  children: ReactNode;
}) {
  return <span className={`g-pill tone-${tone}`}>{children}</span>;
}

export function EmptyState({ title, text }: { title: string; text?: string }) {
  return (
    <div className="g-empty">
      <strong>{title}</strong>
      {text && <span>{text}</span>}
    </div>
  );
}

export function SimBanner({ text }: { text: string }) {
  return (
    <div className="g-sim-banner" role="status">
      <span className="g-sim-tag">SIMULATION</span>
      <span>{text}</span>
    </div>
  );
}

export function Notice({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'warn' | 'err' | 'ok';
  children: ReactNode;
}) {
  return <div className={`g-notice tone-${tone}`}>{children}</div>;
}

export function Sparkline({
  values,
  height = 56,
  width = 240,
  color = '#00FF00',
  label,
}: {
  values: number[];
  height?: number;
  width?: number;
  color?: string;
  label?: string;
}) {
  const nums = values.filter((v) => Number.isFinite(v));
  if (nums.length < 2) {
    return (
      <div className="g-spark-empty" style={{ height }}>
        {label || '—'}
      </div>
    );
  }
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const step = width / (nums.length - 1);
  const points = nums
    .map((v, i) => `${(i * step).toFixed(2)},${(height - 4 - ((v - min) / span) * (height - 8)).toFixed(2)}`)
    .join(' ');
  const area = `0,${height} ${points} ${width},${height}`;
  return (
    <svg
      className="g-spark"
      width="100%"
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label || 'Verlauf'}
    >
      <polygon points={area} fill={color} opacity="0.09" />
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function GaugeRing({
  value,
  max = 100,
  size = 128,
  label,
  unit,
  tone = 'accent',
}: {
  value: number;
  max?: number;
  size?: number;
  label?: string;
  unit?: string;
  tone?: 'accent' | 'warn' | 'err' | 'ok';
}) {
  const pct = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const r = 44;
  const c = 2 * Math.PI * r;
  const color = tone === 'warn' ? '#ffb020' : tone === 'err' ? '#ff5d5d' : tone === 'ok' ? '#00e676' : '#00FF00';
  return (
    <div className="g-ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="8" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${c * pct} ${c}`}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <div className="g-ring-center">
        <strong>{Math.round(value)}</strong>
        {unit && <span>{unit}</span>}
        {label && <em>{label}</em>}
      </div>
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="g-modal-backdrop" role="presentation" onClick={onClose}>
      <div className={`g-modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="g-modal-head">
          <h2>{title}</h2>
          <button type="button" className="g-btn ghost sm" onClick={onClose} aria-label="Schließen">
            ✕
          </button>
        </div>
        <div className="g-modal-body">{children}</div>
      </div>
    </div>
  );
}
