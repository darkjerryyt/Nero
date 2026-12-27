import { bytesToDataUrl, chartToSvg, escapeHtml, type ChartSpec } from '@nero/platform';
import {
  SLIDE_H,
  SLIDE_W,
  type AssetMap,
  type InkElement,
  type MediaElement,
  type Presentation,
  type ShapeElement,
  type Slide,
  type SlideElement,
  type SlideTheme,
  type TableElement,
  type TextElement,
} from './types';
import { effectiveSlideBackground, masterElementsForSlide } from './model';

function valignFlex(v: TextElement['valign']): string {
  return v === 'middle' ? 'center' : v === 'bottom' ? 'flex-end' : 'flex-start';
}

function displayText(el: TextElement): string {
  if (!el.bullets) return el.text;
  return el.text
    .split('\n')
    .map((line) => (line.trim() ? `• ${line}` : ''))
    .join('\n');
}

function starSvg(w: number, h: number, fill: string, stroke: string, sw: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? 1 : 0.42;
    pts.push(`${(w / 2 + (w / 2) * r * Math.cos(angle)).toFixed(2)},${(h / 2 + (h / 2) * r * Math.sin(angle)).toFixed(2)}`);
  }
  return `<svg width="100%" height="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="overflow:visible"><polygon points="${pts.join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/></svg>`;
}

function shapeHtml(el: ShapeElement, pos: string): string {
  const fill = el.fill || 'transparent';
  const stroke = el.stroke || 'transparent';
  const sw = el.strokeWidth || 0;
  if (el.shape === 'line') {
    const th = Math.max(1, sw || 2);
    return `<div style="position:absolute;left:${el.x}px;top:${el.y + el.h / 2 - th / 2}px;width:${el.w}px;height:${th}px;background:${stroke};opacity:${el.opacity ?? 1};${el.rotation ? `transform:rotate(${el.rotation}deg);` : ''}"></div>`;
  }
  if (el.shape === 'arrow') {
    const color = stroke !== 'transparent' && sw > 0 ? stroke : el.fill;
    const swVal = Math.max(2, sw || 4);
    return `<div style="${pos}"><svg width="100%" height="100%" viewBox="0 0 ${el.w} ${el.h}" preserveAspectRatio="none" style="overflow:visible"><line x1="0" y1="${el.h / 2}" x2="${Math.max(1, el.w - swVal * 3)}" y2="${el.h / 2}" stroke="${color}" stroke-width="${swVal}" stroke-linecap="round"/><polygon points="${el.w},${el.h / 2} ${Math.max(0, el.w - swVal * 4)},${el.h / 2 - swVal * 2.4} ${Math.max(0, el.w - swVal * 4)},${el.h / 2 + swVal * 2.4}" fill="${color}"/></svg></div>`;
  }
  if (el.shape === 'triangle') {
    return `<div style="${pos}"><svg width="100%" height="100%" viewBox="0 0 ${el.w} ${el.h}" preserveAspectRatio="none" style="overflow:visible"><polygon points="${el.w / 2},0 ${el.w},${el.h} 0,${el.h}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/></svg></div>`;
  }
  if (el.shape === 'diamond') {
    return `<div style="${pos}"><svg width="100%" height="100%" viewBox="0 0 ${el.w} ${el.h}" preserveAspectRatio="none" style="overflow:visible"><polygon points="${el.w / 2},0 ${el.w},${el.h / 2} ${el.w / 2},${el.h} 0,${el.h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/></svg></div>`;
  }
  if (el.shape === 'star') {
    return `<div style="${pos}">${starSvg(el.w, el.h, fill, stroke, sw)}</div>`;
  }
  if (el.shape === 'callout') {
    const w = el.w;
    const h = el.h;
    const r = Math.min(30, w * 0.14);
    const d = `M${r} 0 H${w - r} Q${w} 0 ${w} ${Math.min(30, h * 0.2)} V${h * 0.72} Q${w} ${h * 0.86} ${w - r} ${h * 0.86} H${w * 0.34} L${w * 0.2} ${h} L${w * 0.22} ${h * 0.86} H${r} Q0 ${h * 0.86} 0 ${h * 0.72} V${Math.min(30, h * 0.2)} Q0 0 ${r} 0 Z`;
    return `<div style="${pos}"><svg width="100%" height="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="overflow:visible"><path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/></svg></div>`;
  }
  const radius = el.shape === 'ellipse' ? '50%' : el.shape === 'roundRect' ? `${Math.min(el.w, el.h) * 0.12}px` : '0';
  return `<div style="${pos}background:${fill};border:${sw > 0 && stroke !== 'transparent' ? `${sw}px solid ${stroke}` : 'none'};border-radius:${radius};"></div>`;
}

function inkHtml(el: InkElement, theme: SlideTheme): string {
  const pts = el.points || [];
  if (!pts.length) return '';
  const w = Math.max(1, el.w);
  const h = Math.max(1, el.h);
  const sw = Math.max(1, el.strokeWidth || 6);
  const pos = `position:absolute;left:${el.x}px;top:${el.y}px;width:${w}px;height:${h}px;opacity:${el.opacity ?? 1};`;
  const mark =
    pts.length === 1
      ? `<circle cx="${(pts[0].x * w).toFixed(2)}" cy="${(pts[0].y * h).toFixed(2)}" r="${(sw / 2).toFixed(2)}" fill="${escapeHtml(el.color || theme.accent)}"/>`
      : `<polyline points="${pts.map((p) => `${(p.x * w).toFixed(2)},${(p.y * h).toFixed(2)}`).join(' ')}" fill="none" stroke="${escapeHtml(el.color || theme.accent)}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  return `<div style="${pos}"><svg width="100%" height="100%" viewBox="0 0 ${w} ${h}" style="overflow:visible;display:block">${mark}</svg></div>`;
}

function mediaHtml(el: MediaElement, theme: SlideTheme, assets: AssetMap): string {
  const pos = `position:absolute;left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;opacity:${el.opacity ?? 1};`;
  const asset = assets[el.assetId];
  const isVideo = el.mediaType === 'video';
  if (asset && !isVideo) {
    return `<div style="${pos}"><audio controls src="${bytesToDataUrl(asset.bytes, asset.mime)}" style="width:100%"></audio></div>`;
  }
  if (asset && isVideo) {
    return `<div style="${pos}background:#000;"><video controls src="${bytesToDataUrl(asset.bytes, asset.mime)}" style="width:100%;height:100%;object-fit:contain"></video></div>`;
  }
  return `<div style="${pos}border:1px dashed ${theme.muted};display:flex;align-items:center;justify-content:center;color:${theme.muted};font-family:Segoe UI,Arial,sans-serif;font-size:18px;">${isVideo ? 'Video' : 'Audio'} fehlt</div>`;
}

function tableHtml(el: TableElement, pos: string): string {
  const rows = el.rows
    .map((row, ri) => {
      const isHeader = el.headerRow && ri === 0;
      const cells = row
        .map((cell) => {
          const style = `border:1px solid ${el.borderColor};padding:6px 10px;text-align:left;vertical-align:middle;word-break:break-word;${
            isHeader ? `background:${el.headerBg};font-weight:700;` : ''
          }`;
          return `<td style="${style}">${escapeHtml(cell).replace(/\n/g, '<br/>')}</td>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');
  return `<table style="${pos}border-collapse:collapse;table-layout:fixed;width:${el.w}px;height:${el.h}px;font-size:${el.fontSize}px;color:${el.color};font-family:Segoe UI,system-ui,Arial,sans-serif;">${rows}</table>`;
}

function chartSvgHtml(spec: ChartSpec, el: { w: number; h: number }, theme: SlideTheme): string {
  return chartToSvg(spec, {
    width: Math.max(120, Math.round(el.w)),
    height: Math.max(80, Math.round(el.h)),
    textColor: theme.text,
    background: 'transparent',
  });
}

function elementHtml(el: SlideElement, theme: SlideTheme, assets: AssetMap): string {
  const pos =
    `position:absolute;left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;` +
    `opacity:${el.opacity ?? 1};` +
    (el.rotation ? `transform:rotate(${el.rotation}deg);transform-origin:center center;` : '');

  if (el.kind === 'text') {
    const font = el.fontFamily || theme.bodyFont || 'Segoe UI, Arial, sans-serif';
    return (
      `<div style="${pos}display:flex;flex-direction:column;justify-content:${valignFlex(el.valign)};font-family:${font};` +
      `font-size:${el.fontSize}px;line-height:1.25;color:${el.color};font-weight:${el.bold ? 700 : 400};` +
      `font-style:${el.italic ? 'italic' : 'normal'};text-decoration:${el.underline ? 'underline' : 'none'};text-align:${el.align};">` +
      `<div style="width:100%;white-space:pre-wrap;word-break:break-word;">${escapeHtml(displayText(el))}</div></div>`
    );
  }
  if (el.kind === 'shape') return shapeHtml(el, pos);
  if (el.kind === 'ink') return inkHtml(el, theme);
  if (el.kind === 'media') return mediaHtml(el, theme, assets);
  if (el.kind === 'image') {
    const asset = assets[el.assetId];
    if (!asset) {
      return `<div style="${pos}border:1px dashed ${theme.muted};display:flex;align-items:center;justify-content:center;color:${theme.muted};font-family:Segoe UI,Arial,sans-serif;font-size:18px;">Bild fehlt</div>`;
    }
    const url = bytesToDataUrl(asset.bytes, asset.mime);
    return `<img src="${url}" alt="" style="${pos}object-fit:${el.fit};display:block;"/>`;
  }
  if (el.kind === 'chart') {
    return `<div style="${pos}">${chartSvgHtml(el.spec, { w: el.w, h: el.h }, theme)}</div>`;
  }
  return tableHtml(el, pos);
}

export function slideToHtml(
  slide: Slide,
  theme: SlideTheme,
  assets: AssetMap,
  masterElements: SlideElement[] = [],
  backgroundOverride?: string,
): string {
  const bg = backgroundOverride || slide.background || theme.bg;
  const master = masterElements.map((el) => elementHtml(el, theme, assets)).join('');
  const body = slide.elements.map((el) => elementHtml(el, theme, assets)).join('');
  return `<div class="slide" style="background:${bg};">${master}${body}</div>`;
}

export function presentationToPdfHtml(pres: Presentation, assets: AssetMap): string {
  const title = escapeHtml(pres.title || 'Präsentation');
  const slidesHtml = pres.slides
    .map((s, i) => slideToHtml(s, pres.theme, assets, masterElementsForSlide(pres, i), effectiveSlideBackground(pres, s)))
    .join('\n');
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8"/>
<title>${title}</title>
<style>
@page { size: ${SLIDE_W}px ${SLIDE_H}px; margin: 0; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; padding: 0; background: #ffffff; }
.slide { position: relative; width: ${SLIDE_W}px; height: ${SLIDE_H}px; overflow: hidden; page-break-after: always; break-after: page; }
.slide:last-child { page-break-after: auto; break-after: auto; }
img, svg { max-width: none; }
table { border-spacing: 0; }
</style>
</head>
<body>
${slidesHtml}
</body>
</html>`;
}

/** HTML für die Druck-/PDF-Ausgabe der Referentennotizen (optional). */
export function notesToHtml(pres: Presentation): string {
  const pages = pres.slides
    .map(
      (s, i) =>
        `<div class="page"><h2>Folie ${i + 1}: ${escapeHtml(pres.title)}</h2><p style="white-space:pre-wrap;">${escapeHtml(s.notes || '–')}</p></div>`,
    )
    .join('');
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Notizen</title><style>@page{size:A4;margin:18mm}body{font-family:Segoe UI,Arial,sans-serif;color:#111}.page{page-break-after:always}@media print{.page:last-child{page-break-after:auto}}</style></head><body>${pages}</body></html>`;
}
