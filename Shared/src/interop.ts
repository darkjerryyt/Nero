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

export type ChartType = 'bar' | 'barh' | 'line' | 'area' | 'pie' | 'doughnut' | 'scatter';

export interface ChartSeries {
  name: string;
  values: number[];
  color?: string;
  /** Optionale X-Werte (nur für Streudiagramme); sonst werden die Beschriftungen bzw. der Index genutzt. */
  x?: number[];
}

export interface ChartSpec {
  /** Kennung, damit Apps das Format erkennen. */
  neroChart?: 1;
  title?: string;
  type: ChartType;
  labels: string[];
  series: ChartSeries[];
  /** Datenbeschriftungen an Balken/Linien/Flächen anzeigen. */
  dataLabels?: boolean;
  /** Lineare Trendlinie(n) für Balken/Linien/Flächen/Streudiagramme zeichnen. */
  trendline?: boolean;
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

export const CHART_TYPES: { id: ChartType; name: string }[] = [
  { id: 'bar', name: 'Säulen' },
  { id: 'barh', name: 'Balken (horizontal)' },
  { id: 'line', name: 'Linie' },
  { id: 'area', name: 'Fläche' },
  { id: 'pie', name: 'Kreis' },
  { id: 'doughnut', name: 'Ring' },
  { id: 'scatter', name: 'Punkte (XY)' },
];

export function isChartSpec(value: unknown): value is ChartSpec {
  if (!value || typeof value !== 'object') return false;
  const c = value as ChartSpec;
  return (
    CHART_TYPES.some((t) => t.id === c.type) &&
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
          x: Array.isArray(s.x) ? s.x.map((v) => Number(v) || 0) : undefined,
        }))
      : [],
    dataLabels: !!specInput?.dataLabels,
    trendline: !!specInput?.trendline,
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

  const isPie = spec.type === 'pie' || spec.type === 'doughnut';
  const legendItems = spec.series.map((s, i) => ({ label: s.name || `Reihe ${i + 1}`, color: colorOf(i, s) }));
  const showLegend = !isPie && spec.type !== 'scatter' && legendItems.length > 1;
  const legendH = showLegend ? 26 : 0;
  const labelFmt = (v: number) => escapeXml(fmt(v));
  const linearTrend = (values: number[]): { a: number; b: number } | null => {
    const n = values.length;
    if (n < 2) return null;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (let i = 0; i < n; i++) {
      sx += i;
      sy += values[i];
      sxx += i * i;
      sxy += i * values[i];
    }
    const den = n * sxx - sx * sx;
    if (den === 0) return null;
    const b = (n * sxy - sx * sy) / den;
    const a = (sy - b * sx) / n;
    return { a, b };
  };

  if (isPie) {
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
      const wedgeParts: string[] = [];
      let angle = -Math.PI / 2;
      const count = values.length;
      for (let i = 0; i < count; i++) {
        const v = values[i];
        if (v <= 0) continue;
        const frac = v / total;
        if (frac >= 0.9999) {
          wedgeParts.push(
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
        wedgeParts.push(
          `<path d="M${cx} ${cy} L${x1.toFixed(2)} ${y1.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${palette[i % palette.length]}" stroke="rgba(0,0,0,.25)" stroke-width="1"/>`,
        );
        if (frac > 0.06) {
          const mid = (angle + a2) / 2;
          const lx = cx + r * 0.64 * Math.cos(mid);
          const ly = cy + r * 0.64 * Math.sin(mid);
          wedgeParts.push(
            `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="12" font-weight="600" fill="rgba(0,0,0,.75)">${Math.round(frac * 100)}%</text>`,
          );
        }
        angle = a2;
      }
      if (spec.type === 'doughnut') {
        const hole = r * 0.55;
        parts.push(
          `<defs><mask id="nero-donut-hole"><rect x="0" y="0" width="${width}" height="${height}" fill="white"/><circle cx="${cx}" cy="${cy}" r="${hole.toFixed(2)}" fill="black"/></mask></defs>`,
        );
        parts.push(`<g mask="url(#nero-donut-hole)">${wedgeParts.join('')}</g>`);
        parts.push(
          `<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-size="15" font-weight="700" fill="${ink}">${labelFmt(total)}</text>`,
        );
      } else {
        parts.push(wedgeParts.join(''));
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
  } else if (spec.type === 'scatter') {
    const left = 58;
    const right = 22;
    const bottom = 52;
    const plotLeft = left;
    const plotTop = top + legendH + 8;
    const plotW = Math.max(40, width - left - right);
    const plotH = Math.max(40, height - plotTop - bottom);
    const seriesX = (s: ChartSeries, i: number): number => {
      if (s.x && s.x.length) return s.x[i] ?? 0;
      const fromLabel = Number(String(spec.labels[i] ?? '').replace(',', '.'));
      return Number.isFinite(fromLabel) && String(spec.labels[i] ?? '').trim() !== '' ? fromLabel : i + 1;
    };
    const allX: number[] = [];
    const allY: number[] = [];
    spec.series.forEach((s) => {
      s.values.forEach((v, i) => {
        allX.push(seriesX(s, i));
        allY.push(v);
      });
    });
    const xMaxRaw = allX.length ? Math.max(...allX) : 1;
    const xMinRaw = allX.length ? Math.min(...allX) : 0;
    const yMaxRaw = allY.length ? Math.max(...allY) : 0;
    const yMinRaw = allY.length ? Math.min(...allY) : 0;
    const yMax = niceMax(Math.max(0, yMaxRaw));
    const yMin = yMinRaw < 0 ? -niceMax(Math.abs(yMinRaw)) : 0;
    const xMin = xMinRaw < 0 ? -niceMax(Math.abs(xMinRaw)) : 0;
    const xMax = xMaxRaw === xMin ? xMin + 1 : niceMax(Math.max(0, xMaxRaw));
    const xSpan = xMax - xMin || 1;
    const ySpan = yMax - yMin || 1;
    const xOf = (v: number) => plotLeft + ((v - xMin) / xSpan) * plotW;
    const yOf = (v: number) => plotTop + plotH - ((v - yMin) / ySpan) * plotH;
    const gridCount = 5;
    for (let g = 0; g <= gridCount; g++) {
      const yv = yMin + (ySpan * g) / gridCount;
      const xv = xMin + (xSpan * g) / gridCount;
      const y = yOf(yv);
      const x = xOf(xv);
      parts.push(
        `<line x1="${plotLeft}" y1="${y.toFixed(1)}" x2="${plotLeft + plotW}" y2="${y.toFixed(1)}" stroke="${ink}" stroke-opacity="${yv === 0 ? 0.35 : 0.12}" stroke-width="1"/>`,
      );
      parts.push(
        `<text x="${plotLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="${ink}" fill-opacity="0.75">${escapeXml(fmt(yv))}</text>`,
      );
      parts.push(
        `<line x1="${x.toFixed(1)}" y1="${plotTop}" x2="${x.toFixed(1)}" y2="${plotTop + plotH}" stroke="${ink}" stroke-opacity="0.08" stroke-width="1"/>`,
      );
      parts.push(
        `<text x="${x.toFixed(1)}" y="${(plotTop + plotH + 18).toFixed(1)}" text-anchor="middle" font-size="11" fill="${ink}" fill-opacity="0.75">${escapeXml(fmt(xv))}</text>`,
      );
    }
    spec.series.forEach((s, si) => {
      const color = colorOf(si, s);
      s.values.forEach((v, i) => {
        const xv = seriesX(s, i);
        const px = xOf(xv);
        const py = yOf(v);
        parts.push(
          `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="${color}" fill-opacity="0.9" stroke="${bg === 'transparent' ? '#ffffff' : bg}" stroke-width="1"><title>${escapeXml(`${s.name || `Reihe ${si + 1}`}: (${fmt(xv)} | ${fmt(v)})`)}</title></circle>`,
        );
      });
      if (spec.trendline && s.values.length >= 2) {
        const tr = linearTrend(s.values);
        if (tr) {
          const pts: string[] = [];
          const n = s.values.length;
          for (let i = 0; i < n; i++) {
            const xv = seriesX(s, i);
            pts.push(`${xOf(xv).toFixed(1)},${yOf(tr.a + tr.b * i).toFixed(1)}`);
          }
          parts.push(
            `<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="1.8" stroke-dasharray="6 4" stroke-opacity="0.85"/>`,
          );
        }
      }
    });
    if (spec.series.length > 1) {
      let lx = plotLeft;
      spec.series.forEach((s, si) => {
        parts.push(`<circle cx="${lx + 6}" cy="${plotTop - 16}" r="5" fill="${colorOf(si, s)}"/>`);
        const label = s.name || `Reihe ${si + 1}`;
        parts.push(
          `<text x="${lx + 16}" y="${plotTop - 12}" font-size="11.5" fill="${ink}">${escapeXml(label)}</text>`,
        );
        lx += 28 + label.length * 6.6;
      });
    }
  } else if (spec.type === 'barh') {
    const left = 96;
    const right = 28;
    const topPad = top + legendH + 8;
    const bottom = 38;
    const plotLeft = left;
    const plotW = Math.max(40, width - left - right);
    const plotH = Math.max(40, height - topPad - bottom);
    const allValues = spec.series.flatMap((s) => s.values);
    const maxVal = allValues.length ? Math.max(...allValues) : 0;
    const minVal = allValues.length ? Math.min(...allValues) : 0;
    const xMax = niceMax(Math.max(0, maxVal));
    const xMin = minVal < 0 ? -niceMax(Math.abs(minVal)) : 0;
    const span = xMax - xMin || 1;
    const xOf = (v: number) => plotLeft + ((v - xMin) / span) * plotW;
    const zeroX = xOf(0);
    for (let g = 0; g <= 5; g++) {
      const val = xMin + (span * g) / 5;
      const x = xOf(val);
      parts.push(
        `<line x1="${x.toFixed(1)}" y1="${topPad}" x2="${x.toFixed(1)}" y2="${topPad + plotH}" stroke="${ink}" stroke-opacity="${val === 0 ? 0.35 : 0.12}" stroke-width="1"/>`,
      );
      parts.push(
        `<text x="${x.toFixed(1)}" y="${(topPad + plotH + 18).toFixed(1)}" text-anchor="middle" font-size="11" fill="${ink}" fill-opacity="0.75">${escapeXml(fmt(val))}</text>`,
      );
    }
    const count = Math.max(1, spec.labels.length);
    const groupH = plotH / count;
    const seriesCount = Math.max(1, spec.series.length);
    const groupPad = groupH * 0.18;
    const innerH = groupH - groupPad * 2;
    const barH = Math.max(2, innerH / seriesCount - 2);
    for (let li = 0; li < count; li++) {
      const gy = topPad + li * groupH + groupPad;
      const raw = spec.labels[li] ?? '';
      const label = raw.length > 14 ? raw.slice(0, 13) + '…' : raw;
      parts.push(
        `<text x="${plotLeft - 8}" y="${(topPad + li * groupH + groupH / 2 + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="${ink}" fill-opacity="0.8">${escapeXml(label)}</text>`,
      );
      for (let si = 0; si < spec.series.length; si++) {
        const v = spec.series[si].values[li] ?? 0;
        const x = xOf(v);
        const bx = Math.min(x, zeroX);
        const bw = Math.max(1, Math.abs(x - zeroX));
        const y = gy + si * (innerH / seriesCount);
        parts.push(
          `<rect x="${bx.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${barH.toFixed(1)}" rx="2" fill="${colorOf(si, spec.series[si])}"><title>${escapeXml(`${spec.series[si].name}: ${spec.labels[li]} = ${fmt(v)}`)}</title></rect>`,
        );
        if (spec.dataLabels) {
          parts.push(
            `<text x="${(x + (v >= 0 ? 5 : -5)).toFixed(1)}" y="${(y + barH / 2 + 4).toFixed(1)}" text-anchor="${v >= 0 ? 'start' : 'end'}" font-size="10.5" fill="${ink}">${labelFmt(v)}</text>`,
          );
        }
      }
    }
    if (showLegend) {
      let lx = plotLeft;
      for (const item of legendItems) {
        parts.push(`<rect x="${lx}" y="${topPad - 22}" width="11" height="11" rx="3" fill="${item.color}"/>`);
        parts.push(
          `<text x="${lx + 16}" y="${topPad - 12}" font-size="11.5" fill="${ink}">${escapeXml(item.label)}</text>`,
        );
        lx += 26 + item.label.length * 6.6;
      }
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
          if (spec.dataLabels) {
            parts.push(
              `<text x="${(x + barW / 2).toFixed(1)}" y="${(barY - 4).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="${ink}">${labelFmt(v)}</text>`,
            );
          }
        }
      }
      if (spec.trendline) {
        spec.series.forEach((s, si) => {
          if (s.values.length < 2) return;
          const tr = linearTrend(s.values.slice(0, count));
          if (!tr) return;
          const x1 = plotLeft + groupW * 0.5;
          const x2 = plotLeft + groupW * (count - 0.5);
          parts.push(
            `<line x1="${x1.toFixed(1)}" y1="${yOf(tr.a).toFixed(1)}" x2="${x2.toFixed(1)}" y2="${yOf(tr.a + tr.b * (count - 1)).toFixed(1)}" stroke="${colorOf(si, s)}" stroke-width="1.8" stroke-dasharray="6 4" stroke-opacity="0.85"/>`,
          );
        });
      }
    } else {
      // line oder area
      for (let si = 0; si < spec.series.length; si++) {
        const s = spec.series[si];
        const pts: string[] = [];
        for (let li = 0; li < count; li++) {
          const v = s.values[li] ?? 0;
          const x = plotLeft + groupW * (li + 0.5);
          const y = yOf(v);
          pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
        }
        if (pts.length && spec.type === 'area') {
          const firstX = (plotLeft + groupW * 0.5).toFixed(1);
          const lastX = (plotLeft + groupW * (count - 0.5)).toFixed(1);
          parts.push(
            `<polygon points="${firstX},${baseline.toFixed(1)} ${pts.join(' ')} ${lastX},${baseline.toFixed(1)}" fill="${colorOf(si, s)}" fill-opacity="0.28" stroke="none"/>`,
          );
        }
        if (pts.length) {
          parts.push(
            `<polyline points="${pts.join(' ')}" fill="none" stroke="${colorOf(si, s)}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`,
          );
        }
        if (spec.trendline && s.values.length >= 2) {
          const tr = linearTrend(s.values.slice(0, count));
          if (tr) {
            const x1 = plotLeft + groupW * 0.5;
            const x2 = plotLeft + groupW * (count - 0.5);
            parts.push(
              `<line x1="${x1.toFixed(1)}" y1="${yOf(tr.a).toFixed(1)}" x2="${x2.toFixed(1)}" y2="${yOf(tr.a + tr.b * (count - 1)).toFixed(1)}" stroke="${colorOf(si, s)}" stroke-width="1.8" stroke-dasharray="6 4" stroke-opacity="0.85"/>`,
            );
          }
        }
        for (let li = 0; li < count; li++) {
          const v = s.values[li] ?? 0;
          const x = plotLeft + groupW * (li + 0.5);
          const y = yOf(v);
          parts.push(
            `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="${colorOf(si, s)}"><title>${escapeXml(`${s.name}: ${spec.labels[li]} = ${fmt(v)}`)}</title></circle>`,
          );
          if (spec.dataLabels) {
            parts.push(
              `<text x="${x.toFixed(1)}" y="${(y - 7).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="${ink}">${labelFmt(v)}</text>`,
            );
          }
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
    dataLabels: partial.dataLabels,
    trendline: partial.trendline,
  };
}
