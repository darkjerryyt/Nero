import { escapeXml } from './util';

/* ------------------------------------------------------------------ */
/* Gemeinsame Austauschformate zwischen den Nero-Anwendungen           */
/* ------------------------------------------------------------------ */

export interface OutlineSection {
  heading: string;
  level: number;
  bullets: string[];
}

export interface Outline {
  title: string;
  sections: OutlineSection[];
}

/**
 * Erzeugt eine Gliederung aus einem NeroText-Dokument (HTML).
 * Überschriften (h1–h4) werden Abschnitte, Absätze/Listen/Tabellen werden Stichpunkte.
 */
export function outlineFromHtml(html: string): Outline {
  const outline: Outline = { title: '', sections: [] };
  if (typeof DOMParser === 'undefined') return outline;
  const doc = new DOMParser().parseFromString(`<div id="nero-root">${html || ''}</div>`, 'text/html');
  const root = doc.getElementById('nero-root');
  if (!root) return outline;

  let current: OutlineSection | null = null;
  const clean = (s: string) => (s || '').replace(/\s+/g, ' ').trim();

  const addBullet = (text: string) => {
    const t = clean(text);
    if (!t) return;
    if (!current) {
      current = { heading: outline.title || 'Folie', level: 1, bullets: [] };
      outline.sections.push(current);
    }
    current.bullets.push(t);
  };

  const visit = (el: Element) => {
    for (const node of Array.from(el.children)) {
      const tag = node.tagName.toLowerCase();
      if (/^h[1-4]$/.test(tag)) {
        const text = clean(node.textContent || '');
        if (!text) continue;
        if (tag === 'h1' && !outline.title) outline.title = text;
        current = { heading: text, level: Number(tag[1]), bullets: [] };
        outline.sections.push(current);
      } else if (tag === 'li') {
        addBullet(node.textContent || '');
      } else if (tag === 'table') {
        for (const row of Array.from(node.querySelectorAll('tr'))) {
          const cells = Array.from(row.querySelectorAll('th,td')).map((c) => clean(c.textContent || ''));
          if (cells.some(Boolean)) addBullet(cells.join(' | '));
        }
      } else if (tag === 'p' || tag === 'blockquote' || tag === 'pre') {
        addBullet(node.textContent || '');
      } else if (tag === 'ul' || tag === 'ol') {
        visit(node);
      } else if (tag === 'img') {
        const alt = clean(node.getAttribute('alt') || '');
        if (alt) addBullet(alt);
      } else {
        visit(node);
      }
    }
  };
  visit(root);
  if (!outline.title) outline.title = outline.sections[0]?.heading || 'Präsentation';
  // Leere Abschnitte behalten (Titelfolie), aber komplett leere Folien ohne Stichpunkte sind erlaubt.
  return outline;
}

/* ------------------------------------------------------------------ */
/* Diagramme als eigenständige Spezifikation + SVG-Renderer            */
/* ------------------------------------------------------------------ */

export type ChartType = 'bar' | 'line' | 'pie';

export interface ChartSeries {
  name: string;
  values: number[];
  color?: string;
}

export interface ChartSpec {
  /** Kennung, damit Apps das Format erkennen. */
  neroChart?: 1;
  title?: string;
  type: ChartType;
  labels: string[];
  series: ChartSeries[];
}

export const CHART_PALETTE = [
  '#00FF00',
  '#00C8FF',
  '#FFB020',
  '#FF5D5D',
  '#B37BFF',
  '#3FE0A0',
  '#FF7AD9',
  '#9BFF4D',
  '#FFD84D',
  '#4D8DFF',
];

export function isChartSpec(value: unknown): value is ChartSpec {
  if (!value || typeof value !== 'object') return false;
  const c = value as ChartSpec;
  return (
    (c.type === 'bar' || c.type === 'line' || c.type === 'pie') &&
    Array.isArray(c.labels) &&
    Array.isArray(c.series)
  );
}

function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = Math.pow(10, exp);
  const n = value / base;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * base;
}

function fmt(v: number): string {
  if (!Number.isFinite(v)) return '';
  if (Math.abs(v) >= 1000) return v.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  return String(Math.round(v * 100) / 100).replace('.', ',');
}

/**
 * Rendert ein Diagramm als SVG-Text. Wird von NeroTabelle, NeroText und NeroSlides genutzt,
 * damit Diagramme überall gleich aussehen und ohne Abhängigkeiten funktionieren.
 */
export function chartToSvg(
  specInput: ChartSpec,
  opts: {
    width?: number;
    height?: number;
    background?: string;
    textColor?: string;
    palette?: string[];
  } = {},
): string {
  const spec: ChartSpec = {
    type: specInput?.type ?? 'bar',
    title: specInput?.title ?? '',
    labels: Array.isArray(specInput?.labels) ? specInput.labels.map(String) : [],
    series: Array.isArray(specInput?.series)
      ? specInput.series.map((s) => ({
          name: String(s.name ?? ''),
          values: Array.isArray(s.values) ? s.values.map((v) => Number(v) || 0) : [],
          color: s.color,
        }))
      : [],
  };
  const width = opts.width ?? 720;
  const height = opts.height ?? 420;
  const bg = opts.background ?? 'transparent';
  const ink = opts.textColor ?? 'currentColor';
  const palette = opts.palette ?? CHART_PALETTE;
  const font = `font-family="Segoe UI, system-ui, -apple-system, Arial, sans-serif"`;
  const colorOf = (i: number, s?: ChartSeries) => s?.color || palette[i % palette.length];

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" ${font}>`,
  );
  parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="${bg}"/>`);
  let top = 18;
  if (spec.title) {
    parts.push(
      `<text x="${width / 2}" y="28" text-anchor="middle" font-size="17" font-weight="600" fill="${ink}">${escapeXml(spec.title)}</text>`,
    );
    top = 44;
  }

  const legendItems = spec.series.map((s, i) => ({ label: s.name || `Reihe ${i + 1}`, color: colorOf(i, s) }));
  const showLegend = spec.type !== 'pie' && legendItems.length > 1;
  const legendH = showLegend ? 26 : 0;

  if (spec.type === 'pie') {
    const values = (spec.series[0]?.values ?? []).map((v) => Math.max(0, v));
    const total = values.reduce((a, b) => a + b, 0);
    const left = 24;
    const legendW = Math.min(240, width * 0.38);
    const pieSize = Math.min(width - left - legendW - 24, height - top - 24);
    const cx = left + pieSize / 2;
    const cy = top + (height - top - 20) / 2;
    const r = pieSize / 2;
    if (total <= 0) {
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${ink}" stroke-opacity="0.25" stroke-width="2"/>`,
      );
      parts.push(
        `<text x="${cx}" y="${cy}" text-anchor="middle" font-size="13" fill="${ink}" fill-opacity="0.6">Keine Daten</text>`,
      );
    } else {
      let angle = -Math.PI / 2;
      const count = values.length;
      for (let i = 0; i < count; i++) {
        const v = values[i];
        if (v <= 0) continue;
        const frac = v / total;
        if (frac >= 0.9999) {
          parts.push(
            `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${palette[i % palette.length]}" stroke="rgba(0,0,0,.25)" stroke-width="1"/>`,
          );
          angle += Math.PI * 2;
          continue;
        }
        const a2 = angle + frac * Math.PI * 2;
        const x1 = cx + r * Math.cos(angle);
        const y1 = cy + r * Math.sin(angle);
        const x2 = cx + r * Math.cos(a2);
        const y2 = cy + r * Math.sin(a2);
        const large = a2 - angle > Math.PI ? 1 : 0;
        parts.push(
          `<path d="M${cx} ${cy} L${x1.toFixed(2)} ${y1.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${palette[i % palette.length]}" stroke="rgba(0,0,0,.25)" stroke-width="1"/>`,
        );
        if (frac > 0.06) {
          const mid = (angle + a2) / 2;
          const lx = cx + r * 0.64 * Math.cos(mid);
          const ly = cy + r * 0.64 * Math.sin(mid);
          parts.push(
            `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="12" font-weight="600" fill="rgba(0,0,0,.75)">${Math.round(frac * 100)}%</text>`,
          );
        }
        angle = a2;
      }
    }
    // Legende rechts
    const lx = left + pieSize + 20;
    let ly = top + 14;
    const step = Math.min(24, (height - top - 30) / Math.max(1, spec.labels.length));
    for (let i = 0; i < spec.labels.length; i++) {
      const v = values[i] ?? 0;
      const pct = total > 0 ? `${Math.round((v / total) * 1000) / 10}%` : '';
      parts.push(
        `<rect x="${lx}" y="${ly - 10}" width="11" height="11" rx="3" fill="${palette[i % palette.length]}"/>`,
      );
      parts.push(
        `<text x="${lx + 17}" y="${ly}" font-size="12" fill="${ink}">${escapeXml(spec.labels[i] ?? '')} (${fmt(v)}${pct ? `, ${pct}` : ''})</text>`,
      );
      ly += step;
    }
  } else {
    const left = 58;
    const right = 22;
    const bottom = 52;
    const plotLeft = left;
    const plotTop = top + legendH + 8;
    const plotW = Math.max(40, width - left - right);
    const plotH = Math.max(40, height - plotTop - bottom);
    const allValues = spec.series.flatMap((s) => s.values);
    const maxVal = allValues.length ? Math.max(...allValues) : 0;
    const minVal = allValues.length ? Math.min(...allValues) : 0;
    const yMax = niceMax(Math.max(0, maxVal));
    const yMin = minVal < 0 ? -niceMax(Math.abs(minVal)) : 0;
    const span = yMax - yMin || 1;
    const yOf = (v: number) => plotTop + plotH - ((v - yMin) / span) * plotH;
    const baseline = yOf(0);
    const gridCount = 5;

    // Hilfslinien + Y-Achse
    for (let g = 0; g <= gridCount; g++) {
      const val = yMin + (span * g) / gridCount;
      const y = yOf(val);
      parts.push(
        `<line x1="${plotLeft}" y1="${y.toFixed(1)}" x2="${plotLeft + plotW}" y2="${y.toFixed(1)}" stroke="${ink}" stroke-opacity="${val === 0 ? 0.35 : 0.12}" stroke-width="1"/>`,
      );
      parts.push(
        `<text x="${plotLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="${ink}" fill-opacity="0.75">${escapeXml(fmt(val))}</text>`,
      );
    }
    parts.push(
      `<line x1="${plotLeft}" y1="${baseline.toFixed(1)}" x2="${plotLeft + plotW}" y2="${baseline.toFixed(1)}" stroke="${ink}" stroke-opacity="0.5" stroke-width="1"/>`,
    );

    const count = Math.max(1, spec.labels.length);
    const groupW = plotW / count;
    const labelEvery = Math.max(1, Math.ceil(count / Math.max(1, Math.floor(plotW / 52))));

    if (spec.type === 'bar') {
      const seriesCount = Math.max(1, spec.series.length);
      const groupPad = groupW * 0.18;
      const innerW = groupW - groupPad * 2;
      const barW = Math.max(2, innerW / seriesCount - 2);
      for (let li = 0; li < count; li++) {
        const gx = plotLeft + li * groupW + groupPad;
        for (let si = 0; si < spec.series.length; si++) {
          const v = spec.series[si].values[li] ?? 0;
          const y = yOf(v);
          const barY = Math.min(y, baseline);
          const barH = Math.max(1, Math.abs(baseline - y));
          const x = gx + si * (innerW / seriesCount);
          parts.push(
            `<rect x="${x.toFixed(1)}" y="${barY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="2" fill="${colorOf(si, spec.series[si])}"><title>${escapeXml(`${spec.series[si].name}: ${spec.labels[li]} = ${fmt(v)}`)}</title></rect>`,
          );
        }
      }
    } else {
      for (let si = 0; si < spec.series.length; si++) {
        const s = spec.series[si];
        const pts: string[] = [];
        for (let li = 0; li < count; li++) {
          const v = s.values[li] ?? 0;
          const x = plotLeft + groupW * (li + 0.5);
          const y = yOf(v);
          pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
        }
        if (pts.length) {
          parts.push(
            `<polyline points="${pts.join(' ')}" fill="none" stroke="${colorOf(si, s)}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`,
          );
        }
        for (let li = 0; li < count; li++) {
          const v = s.values[li] ?? 0;
          const x = plotLeft + groupW * (li + 0.5);
          const y = yOf(v);
          parts.push(
            `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="${colorOf(si, s)}"><title>${escapeXml(`${s.name}: ${spec.labels[li]} = ${fmt(v)}`)}</title></circle>`,
          );
        }
      }
    }

    // X-Beschriftung
    for (let li = 0; li < count; li++) {
      if (li % labelEvery !== 0 && li !== count - 1) continue;
      const x = plotLeft + groupW * (li + 0.5);
      const raw = spec.labels[li] ?? '';
      const label = raw.length > 14 ? raw.slice(0, 13) + '…' : raw;
      parts.push(
        `<text x="${x.toFixed(1)}" y="${(plotTop + plotH + 18).toFixed(1)}" text-anchor="middle" font-size="11" fill="${ink}" fill-opacity="0.8">${escapeXml(label)}</text>`,
      );
    }

    // Legende oben
    if (showLegend) {
      let lx = plotLeft;
      for (const item of legendItems) {
        parts.push(`<rect x="${lx}" y="${plotTop - 22}" width="11" height="11" rx="3" fill="${item.color}"/>`);
        parts.push(
          `<text x="${lx + 16}" y="${plotTop - 12}" font-size="11.5" fill="${ink}">${escapeXml(item.label)}</text>`,
        );
        lx += 26 + item.label.length * 6.6;
      }
    }
  }

  parts.push('</svg>');
  return parts.join('');
}

/** SVG-Markup als Data-URL für <img src>. */
export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function makeChartSpec(partial: Partial<ChartSpec>): ChartSpec {
  return {
    neroChart: 1,
    title: partial.title ?? '',
    type: partial.type ?? 'bar',
    labels: partial.labels ?? [],
    series: partial.series ?? [],
  };
}
