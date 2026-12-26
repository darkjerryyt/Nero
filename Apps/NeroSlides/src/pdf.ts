import { bytesToDataUrl, chartToSvg, escapeHtml, type ChartSpec } from '@nero/platform';
import {
  SLIDE_H,
  SLIDE_W,
  type AssetMap,
  type Presentation,
  type ShapeElement,
  type Slide,
  type SlideElement,
  type SlideTheme,
  type TableElement,
  type TextElement,
} from './types';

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
  const radius = el.shape === 'ellipse' ? '50%' : el.shape === 'roundRect' ? `${Math.min(el.w, el.h) * 0.12}px` : '0';
  return `<div style="${pos}background:${fill};border:${sw > 0 && stroke !== 'transparent' ? `${sw}px solid ${stroke}` : 'none'};border-radius:${radius};"></div>`;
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
  const svg = chartToSvg(spec, {
    width: Math.max(120, Math.round(el.w)),
    height: Math.max(80, Math.round(el.h)),
    textColor: theme.text,
    background: 'transparent',
  });
  // chartToSvg liefert reines SVG-Markup (ohne foreignObject) – direkt einbetten.
  return svg;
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

export function slideToHtml(slide: Slide, theme: SlideTheme, assets: AssetMap): string {
  const bg = slide.background || theme.bg;
  const body = slide.elements.map((el) => elementHtml(el, theme, assets)).join('');
  return `<div class="slide" style="background:${bg};">${body}</div>`;
}

export function presentationToPdfHtml(pres: Presentation, assets: AssetMap): string {
  const title = escapeHtml(pres.title || 'Präsentation');
  const slidesHtml = pres.slides.map((s) => slideToHtml(s, pres.theme, assets)).join('\n');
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
