import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { ChartSpec } from '@nero/platform';
import { extFromMime, mimeFromName } from './assets';
import {
  effectiveSlideBackground,
  masterElementsForSlide,
  normalizePresentation,
  THEMES,
} from './model';
import {
  SLIDE_H,
  SLIDE_W,
  type AssetMap,
  type ChartElement,
  type DocData,
  type Presentation,
  type ShapeElement,
  type ShapeKind,
  type Slide,
  type SlideElement,
  type SlideTheme,
  type TableElement,
  type TextElement,
} from './types';

const EMU = 9525; // 1 px (96 dpi) in EMU
const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = {
  slide: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide',
  slideLayout: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout',
  slideMaster: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster',
  notesSlide: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide',
  notesMaster: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster',
  theme: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme',
  image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  chart: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart',
  presProps: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps',
  viewProps: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps',
  tableStyles: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles',
  officeDocument: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
  core: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  app: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties',
};

export interface PptxChartImage {
  bytes: Uint8Array;
  ext: string;
}

export interface PptxExportOptions {
  /** Vorgerenderte Diagramm-Bilder (Element-ID → PNG). Ohne sie werden Diagramme als Tabelle exportiert. */
  chartImages?: Record<string, PptxChartImage>;
}

export function esc(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const NAMED_COLORS: Record<string, string> = {
  white: 'FFFFFF',
  black: '000000',
  red: 'FF0000',
  green: '008000',
  blue: '0000FF',
  yellow: 'FFFF00',
  orange: 'FFA500',
  gray: '808080',
  grey: '808080',
  purple: '800080',
  cyan: '00FFFF',
  transparent: '',
  none: '',
};

/** CSS-Farbe → 6-stelliger RGB-Hex (ohne #) oder null für transparent. */
export function pptxHex(color: string | undefined | null, fallback = '000000'): string | null {
  if (!color) return null;
  const c = String(color).trim().toLowerCase();
  if (c === 'transparent' || c === 'none') return null;
  if (NAMED_COLORS[c] !== undefined) return NAMED_COLORS[c] || null;
  if (/^#[0-9a-f]{6}$/.test(c)) return c.slice(1).toUpperCase();
  if (/^#[0-9a-f]{3}$/.test(c)) {
    return c
      .slice(1)
      .split('')
      .map((x) => x + x)
      .join('')
      .toUpperCase();
  }
  if (/^[0-9a-f]{6}$/.test(c)) return c.toUpperCase();
  return fallback;
}

function xfrmXml(el: { x: number; y: number; w: number; h: number; rotation?: number }, lineOnly = false): string {
  const x = Math.round(el.x * EMU);
  const y = Math.round(el.y * EMU);
  const cx = Math.max(1, Math.round(el.w * EMU));
  const cy = lineOnly ? 1 : Math.max(1, Math.round(el.h * EMU));
  const rot = el.rotation ? ` rot="${Math.round(el.rotation * 60000)}"` : '';
  return `<a:xfrm${rot}><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`;
}

function groupPropsXml(): string {
  return (
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
  );
}

/* ------------------------------------------------------------------ */
/* PPTX-Export                                                         */
/* ------------------------------------------------------------------ */

function firstFontFamily(value: string | undefined): string {
  return (value || '').split(',')[0].replace(/["']/g, '').trim();
}

function textBodyXml(el: TextElement): string {
  const align = el.align === 'center' ? 'ctr' : el.align === 'right' ? 'r' : 'l';
  const anchor = el.valign === 'middle' ? 'ctr' : el.valign === 'bottom' ? 'b' : 't';
  const color = pptxHex(el.color, '000000') ?? '000000';
  const sz = Math.max(100, Math.round(el.fontSize * 75));
  const opacity = el.opacity != null && el.opacity < 1 ? `<a:alpha val="${Math.round(el.opacity * 100000)}"/>` : '';
  const face = firstFontFamily(el.fontFamily);
  const rPr =
    `<a:rPr lang="de-DE" sz="${sz}" b="${el.bold ? 1 : 0}" i="${el.italic ? 1 : 0}"` +
    `${el.underline ? ' u="sng"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${color}">${opacity}</a:srgbClr></a:solidFill>` +
    `${face ? `<a:latin typeface="${esc(face)}"/>` : ''}</a:rPr>`;
  const lines = (el.text || '').split('\n');
  const paras = lines
    .map((line) => {
      const bullet = el.bullets && line.trim().length > 0;
      const pPr = bullet
        ? `<a:pPr algn="${align}" marL="285750" indent="-285750"><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>`
        : `<a:pPr algn="${align}"/>`;
      if (!line) return `<a:p>${pPr}<a:endParaRPr lang="de-DE" sz="${sz}"/></a:p>`;
      return `<a:p>${pPr}<a:r>${rPr}<a:t>${esc(line)}</a:t></a:r></a:p>`;
    })
    .join('');
  const bodyPr =
    `<a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="${anchor}">` +
    '<a:normAutofit/></a:bodyPr>';
  return `<p:txBody>${bodyPr}<a:lstStyle/>${paras}</p:txBody>`;
}

function textShapeXml(el: TextElement, id: number, label = ''): string {
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${label}Text ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>${xfrmXml(el)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `${textBodyXml(el)}</p:sp>`
  );
}

function shapeXml(el: ShapeElement, id: number, label = ''): string {
  const opacity = el.opacity != null && el.opacity < 1 ? el.opacity : 1;
  const alpha = opacity < 1 ? `<a:alpha val="${Math.round(opacity * 100000)}"/>` : '';

  if (el.shape === 'line') {
    // Waagerechte Linie in der vertikalen Mitte des Elements (Präsetsgeometrie "line").
    const rect = { x: el.x, y: el.y + el.h / 2, w: el.w, h: 0, rotation: el.rotation };
    const color = pptxHex(el.stroke, 'FFFFFF') ?? 'FFFFFF';
    const lnW = Math.max(1, Math.round((el.strokeWidth || 2) * EMU));
    return (
      `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${label}Linie ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr>${xfrmXml(rect, true)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom>` +
      `<a:ln w="${lnW}"><a:solidFill><a:srgbClr val="${color}">${alpha}</a:srgbClr></a:solidFill></a:ln></p:spPr></p:sp>`
    );
  }

  const prstMap: Record<string, string> = {
    arrow: 'rightArrow',
    diamond: 'diamond',
    star: 'star5',
    callout: 'wedgeRoundRectCallout',
  };
  const prst = prstMap[el.shape] || el.shape;
  const fillColor = el.shape === 'arrow' ? pptxHex(el.stroke, 'FFFFFF') ?? pptxHex(el.fill, 'FFFFFF') : pptxHex(el.fill);
  const fillXml = fillColor
    ? `<a:solidFill><a:srgbClr val="${fillColor}">${alpha}</a:srgbClr></a:solidFill>`
    : '<a:noFill/>';
  const strokeHex = pptxHex(el.stroke);
  const lnXml =
    el.shape !== 'arrow' && strokeHex && el.strokeWidth > 0
      ? `<a:ln w="${Math.max(1, Math.round(el.strokeWidth * EMU))}"><a:solidFill><a:srgbClr val="${strokeHex}"/></a:solidFill></a:ln>`
      : '<a:ln><a:noFill/></a:ln>';
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${label}Form ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>${xfrmXml(el)}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${fillXml}${lnXml}</p:spPr></p:sp>`
  );
}

function picXml(
  box: { x: number; y: number; w: number; h: number; rotation?: number; opacity?: number },
  id: number,
  rId: string,
  name: string,
): string {
  return (
    `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${esc(name)} ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr>${xfrmXml(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
  );
}

function tableXml(el: TableElement, id: number): string {
  const cols = Math.max(1, el.rows[0]?.length ?? 1);
  const colW = Math.round((el.w * EMU) / cols);
  const rowH = Math.round((el.h * EMU) / Math.max(1, el.rows.length));
  const grid = Array.from({ length: cols }, () => `<a:gridCol w="${colW}"/>`).join('');
  const border = pptxHex(el.borderColor, '888888') ?? '888888';
  const color = pptxHex(el.color, 'FFFFFF') ?? 'FFFFFF';
  const headerBg = pptxHex(el.headerBg, '1A2A22') ?? '1A2A22';
  const sz = Math.max(100, Math.round(el.fontSize * 75));

  const rowsXml = el.rows
    .map((row, ri) => {
      const isHeader = el.headerRow && ri === 0;
      const cells = row
        .map((cell) => {
          const fill = isHeader
            ? `<a:solidFill><a:srgbClr val="${headerBg}"/></a:solidFill>`
            : '<a:noFill/>';
          const lines = String(cell ?? '').split('\n');
          const paras = lines
            .map(
              (line) =>
                `<a:p><a:r><a:rPr lang="de-DE" sz="${sz}" b="${isHeader ? 1 : 0}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:rPr><a:t>${esc(line)}</a:t></a:r></a:p>`,
            )
            .join('');
          const ln = (side: string) =>
            `<a:ln${side} w="9525"><a:solidFill><a:srgbClr val="${border}"/></a:solidFill></a:ln${side}>`;
          return (
            `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${paras || '<a:p><a:endParaRPr lang="de-DE"/></a:p>'}</a:txBody>` +
            `<a:tcPr marL="45720" marR="45720" marT="22860" marB="22860">${ln('L')}${ln('R')}${ln('T')}${ln('B')}${fill}</a:tcPr></a:tc>`
          );
        })
        .join('');
      return `<a:tr h="${rowH}">${cells}</a:tr>`;
    })
    .join('');

  return (
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Tabelle ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
    `<p:xfrm><a:off x="${Math.round(el.x * EMU)}" y="${Math.round(el.y * EMU)}"/><a:ext cx="${Math.max(1, Math.round(el.w * EMU))}" cy="${Math.max(1, Math.round(el.h * EMU))}"/></p:xfrm>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">` +
    `<a:tbl><a:tblPr firstRow="${el.headerRow ? 1 : 0}" bandRow="1"/><a:tblGrid>${grid}</a:tblGrid>${rowsXml}</a:tbl>` +
    '</a:graphicData></a:graphic></p:graphicFrame>'
  );
}

function chartAsTable(el: ChartElement, theme: SlideTheme): TableElement {
  const labels = el.spec.labels;
  const rows: string[][] = [['', ...labels]];
  for (const s of el.spec.series) {
    rows.push([s.name || 'Reihe', ...labels.map((_, i) => String(s.values[i] ?? ''))]);
  }
  return {
    id: el.id,
    kind: 'table',
    x: el.x,
    y: el.y,
    w: el.w,
    h: el.h,
    rows,
    headerRow: true,
    fontSize: 16,
    color: theme.text,
    borderColor: theme.muted,
    headerBg: theme.panel,
    rotation: el.rotation,
    opacity: el.opacity,
  };
}

function contentTypesXml(mediaExts: string[], slideCount: number, notesCount: number): string {
  const defaults = new Set<string>(['rels', 'xml', ...mediaExts]);
  const defXml = Array.from(defaults)
    .map((ext) => {
      const ct =
        ext === 'rels'
          ? 'application/vnd.openxmlformats-package.relationships+xml'
          : ext === 'xml'
            ? 'application/xml'
            : ext === 'jpg' || ext === 'jpeg'
              ? 'image/jpeg'
              : ext === 'svg'
                ? 'image/svg+xml'
                : `image/${ext}`;
      return `<Default Extension="${ext}" ContentType="${ct}"/>`;
    })
    .join('');
  const overrides = [
    '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>',
    '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>',
    '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>',
    '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>',
    '<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>',
    '<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>',
    '<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>',
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
  ];
  for (let i = 1; i <= slideCount; i++) {
    overrides.push(
      `<Override PartName="/ppt/slides/slide${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    );
  }
  if (notesCount > 0) {
    overrides.push(
      '<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>',
    );
    for (let i = 1; i <= notesCount; i++) {
      overrides.push(
        `<Override PartName="/ppt/notesSlides/notesSlide${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`,
      );
    }
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${defXml}${overrides.join('')}</Types>`;
}

function relsXml(rels: { id: string; type: string; target: string }[]): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    rels
      .map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${esc(r.target)}"/>`)
      .join('') +
    '</Relationships>'
  );
}

const THEME_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Nero">
<a:themeElements>
<a:clrScheme name="Nero">
<a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
<a:dk2><a:srgbClr val="1F2A24"/></a:dk2><a:lt2><a:srgbClr val="E9F0EC"/></a:lt2>
<a:accent1><a:srgbClr val="00C853"/></a:accent1><a:accent2><a:srgbClr val="00B8D4"/></a:accent2>
<a:accent3><a:srgbClr val="FFB020"/></a:accent3><a:accent4><a:srgbClr val="FF5D5D"/></a:accent4>
<a:accent5><a:srgbClr val="7C6BFF"/></a:accent5><a:accent6><a:srgbClr val="8BC34A"/></a:accent6>
<a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink>
</a:clrScheme>
<a:fontScheme name="Nero">
<a:majorFont><a:latin typeface="Segoe UI"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>
<a:minorFont><a:latin typeface="Segoe UI"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>
</a:fontScheme>
<a:fmtScheme name="Nero">
<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="28575"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
</a:fmtScheme>
</a:themeElements>
</a:theme>`;

const SLIDE_MASTER_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${groupPropsXml()}</p:spTree></p:cSld>
<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
<p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`;

const SLIDE_LAYOUT_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Leer"><p:spTree>${groupPropsXml()}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

const NOTES_MASTER_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notesMaster ${NS}><p:cSld><p:spTree>${groupPropsXml()}
<p:sp><p:nvSpPr><p:cNvPr id="2" name="Bildplatzhalter"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="381000" y="685800"/><a:ext cx="6096000" cy="3429000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notizenplatzhalter"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="4343400"/><a:ext cx="5486400" cy="4114800"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="de-DE"/></a:p></p:txBody></p:sp>
</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:notesMaster>`;

function notesSlideXml(notes: string): string {
  const paras = notes
    .split('\n')
    .map((line) =>
      line.trim()
        ? `<a:p><a:r><a:rPr lang="de-DE" dirty="0"/><a:t>${esc(line)}</a:t></a:r></a:p>`
        : '<a:p><a:endParaRPr lang="de-DE"/></a:p>',
    )
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:notes ${NS}><p:cSld><p:spTree>${groupPropsXml()}` +
    '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Bildplatzhalter"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>' +
    `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notizen"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/>` +
    `<p:txBody><a:bodyPr/><a:lstStyle/>${paras || '<a:p><a:endParaRPr lang="de-DE"/></a:p>'}</p:txBody></p:sp>` +
    '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>'
  );
}

export function exportPptx(pres: Presentation, assets: AssetMap, opts: PptxExportOptions = {}): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const theme = pres.theme;
  const mediaFiles: Record<string, Uint8Array> = {};
  const mediaMap = new Map<string, string>();
  let mediaCounter = 0;
  const registerMedia = (key: string, bytes: Uint8Array, extRaw: string): string => {
    const existing = mediaMap.get(key);
    if (existing) return existing;
    let ext = (extRaw || 'png').toLowerCase().replace(/^\./, '');
    if (ext === 'jpeg') ext = 'jpg';
    if (!['png', 'jpg', 'gif', 'bmp'].includes(ext)) ext = 'png';
    const name = `image${++mediaCounter}.${ext}`;
    mediaFiles[name] = bytes;
    mediaMap.set(key, name);
    return name;
  };

  const slides = pres.slides;
  const hasNotes = slides.some((s) => (s.notes || '').trim().length > 0);
  const notesNumbers = new Map<number, number>();
  if (hasNotes) {
    slides.forEach((s, i) => {
      if ((s.notes || '').trim()) notesNumbers.set(i, notesNumbers.size + 1);
    });
  }
  const notesCounter = notesNumbers.size;

  const slideIds: string[] = [];
  const presRels: { id: string; type: string; target: string }[] = [];
  let presRid = 1;
  const addPresRel = (type: string, target: string): string => {
    const id = `rId${presRid++}`;
    presRels.push({ id, type, target });
    return id;
  };
  const masterRel = addPresRel(REL.slideMaster, 'slideMasters/slideMaster1.xml');
  const notesMasterRel = hasNotes ? addPresRel(REL.notesMaster, 'notesMasters/notesMaster1.xml') : null;
  addPresRel(REL.theme, 'theme/theme1.xml');
  addPresRel(REL.presProps, 'presProps.xml');
  addPresRel(REL.viewProps, 'viewProps.xml');
  addPresRel(REL.tableStyles, 'tableStyles.xml');

  const firstSlideRelIndex = presRid;
  for (let i = 0; i < slides.length; i++) addPresRel(REL.slide, `slides/slide${i + 1}.xml`);
  // Notizenfolien hängen nur an der jeweiligen Folie (slide -> notesSlide); der
  // Präsentationsteil darf laut OOXML-Schema nicht direkt auf notesSlide verweisen.

  slides.forEach((slide, si) => {
    const relItems: { id: string; type: string; target: string }[] = [
      { id: 'rId1', type: REL.slideLayout, target: '../slideLayouts/slideLayout1.xml' },
    ];
    let relCounter = 2;
    const addRel = (type: string, target: string): string => {
      const id = `rId${relCounter++}`;
      relItems.push({ id, type, target });
      return id;
    };

    let notesText = (slide.notes || '').trim();
    if (notesText) {
      const n = notesNumbers.get(si) ?? 1;
      addRel(REL.notesSlide, `../notesSlides/notesSlide${n}.xml`);
      files[`ppt/notesSlides/notesSlide${n}.xml`] = strToU8(notesSlideXml(slide.notes));
      files[`ppt/notesSlides/_rels/notesSlide${n}.xml.rels`] = strToU8(
        relsXml([
          { id: 'rId1', type: REL.notesMaster, target: '../notesMasters/notesMaster1.xml' },
          { id: 'rId2', type: REL.slide, target: `../slides/slide${si + 1}.xml` },
        ]),
      );
    }

    let shapeId = 2;
    const elementsXml: string[] = [];
    // Master- und Feldelemente liegen hinter den Folienelementen.
    const masterEls = masterElementsForSlide(pres, si);
    const allElements = [...masterEls, ...slide.elements];
    for (const el of allElements) {
      const id = shapeId++;
      const label = el.id.startsWith('master-') ? 'NeroMaster ' : '';
      if (el.kind === 'text') {
        elementsXml.push(textShapeXml(el, id, label));
      } else if (el.kind === 'shape') {
        elementsXml.push(shapeXml(el, id, label));
      } else if (el.kind === 'table') {
        elementsXml.push(tableXml(el, id));
      } else if (el.kind === 'image') {
        const asset = assets[el.assetId];
        if (!asset) continue;
        const ext = (el.assetId.split('.').pop() || extFromMime(asset.mime) || 'png').toLowerCase();
        const mediaName = registerMedia(`asset:${el.assetId}`, asset.bytes, ext);
        const rId = addRel(REL.image, `../media/${mediaName}`);
        elementsXml.push(picXml(el, id, rId, 'Bild'));
      } else if (el.kind === 'chart') {
        const rendered = opts.chartImages?.[el.id];
        if (rendered) {
          const mediaName = registerMedia(`chart:${el.id}`, rendered.bytes, rendered.ext || 'png');
          const rId = addRel(REL.image, `../media/${mediaName}`);
          elementsXml.push(picXml(el, id, rId, 'Diagramm'));
        } else {
          elementsXml.push(tableXml(chartAsTable(el, theme), id));
        }
      }
      // Freihandzeichnungen und Medien werden nicht als PowerPoint-Objekt exportiert.
    }

    const bgColor = pptxHex(effectiveSlideBackground(pres, slide), 'FFFFFF') ?? 'FFFFFF';
    const bg = `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${bgColor}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>`;
    const trXml = slideTransitionXml(slide.transition);
    const slideXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<p:sld ${NS}><p:cSld>${bg}<p:spTree>${groupPropsXml()}${elementsXml.join('')}</p:spTree></p:cSld>` +
      `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${trXml}</p:sld>`;
    files[`ppt/slides/slide${si + 1}.xml`] = strToU8(slideXml);
    files[`ppt/slides/_rels/slide${si + 1}.xml.rels`] = strToU8(relsXml(relItems));
    slideIds.push(`<p:sldId id="${256 + si}" r:id="${slides.length ? `rId${firstSlideRelIndex + si}` : ''}"/>`);
  });

  // Präsentationsdatei
  const presentationXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<p:presentation ${NS}>` +
    `<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${masterRel}"/></p:sldMasterIdLst>` +
    (notesMasterRel ? `<p:notesMasterIdLst><p:notesMasterId r:id="${notesMasterRel}"/></p:notesMasterIdLst>` : '') +
    `<p:sldIdLst>${slideIds.join('')}</p:sldIdLst>` +
    '<p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/>' +
    '</p:presentation>';
  files['ppt/presentation.xml'] = strToU8(presentationXml);
  files['ppt/_rels/presentation.xml.rels'] = strToU8(relsXml(presRels));

  // Master, Layout, Theme
  files['ppt/slideMasters/slideMaster1.xml'] = strToU8(SLIDE_MASTER_XML);
  files['ppt/slideMasters/_rels/slideMaster1.xml.rels'] = strToU8(
    relsXml([
      { id: 'rId1', type: REL.slideLayout, target: '../slideLayouts/slideLayout1.xml' },
      { id: 'rId2', type: REL.theme, target: '../theme/theme1.xml' },
    ]),
  );
  files['ppt/slideLayouts/slideLayout1.xml'] = strToU8(SLIDE_LAYOUT_XML);
  files['ppt/slideLayouts/_rels/slideLayout1.xml.rels'] = strToU8(
    relsXml([{ id: 'rId1', type: REL.slideMaster, target: '../slideMasters/slideMaster1.xml' }]),
  );
  files['ppt/theme/theme1.xml'] = strToU8(THEME_XML);
  if (hasNotes) {
    files['ppt/notesMasters/notesMaster1.xml'] = strToU8(NOTES_MASTER_XML);
    files['ppt/notesMasters/_rels/notesMaster1.xml.rels'] = strToU8(
      relsXml([{ id: 'rId1', type: REL.theme, target: '../theme/theme1.xml' }]),
    );
  }

  files['ppt/presProps.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentationPr ${NS}/>`,
  );
  files['ppt/viewProps.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:viewPr ${NS}/>`,
  );
  files['ppt/tableStyles.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>',
  );

  // Medien
  for (const [name, bytes] of Object.entries(mediaFiles)) {
    files[`ppt/media/${name}`] = bytes;
  }

  // Dokumenteigenschaften
  files['docProps/core.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      `<dc:title>${esc(pres.title || 'Präsentation')}</dc:title><dc:creator>NeroSlides</dc:creator>` +
      '<cp:lastModifiedBy>NeroSlides</cp:lastModifiedBy></cp:coreProperties>',
  );
  files['docProps/app.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" ' +
      'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      `<Application>NeroSlides</Application><PresentationFormat>Widescreen</PresentationFormat><Slides>${slides.length}</Slides><Notes>${notesCounter}</Notes></Properties>`,
  );

  // Paketbeziehungen + Inhaltstypen
  files['_rels/.rels'] = strToU8(
    relsXml([
      { id: 'rId1', type: REL.officeDocument, target: 'ppt/presentation.xml' },
      { id: 'rId2', type: REL.core, target: 'docProps/core.xml' },
      { id: 'rId3', type: REL.app, target: 'docProps/app.xml' },
    ]),
  );
  const mediaExts = Object.keys(mediaFiles).map((n) => (n.split('.').pop() || 'png').toLowerCase());
  files['[Content_Types].xml'] = strToU8(contentTypesXml(mediaExts, slides.length, notesCounter));

  return zipSync(files, { level: 6 });
}

/* ------------------------------------------------------------------ */
/* PPTX-Import                                                         */
/* ------------------------------------------------------------------ */

const SCHEME_COLORS: Record<string, string> = {
  bg1: 'FFFFFF',
  lt1: 'FFFFFF',
  tx1: '111111',
  dk1: '111111',
  bg2: 'EEF3F1',
  lt2: 'EEF3F1',
  tx2: '333333',
  dk2: '1F2A24',
  accent1: '4472C4',
  accent2: 'ED7D31',
  accent3: 'A5A5A5',
  accent4: 'FFC000',
  accent5: '5B9BD5',
  accent6: '70AD47',
  hlink: '0563C1',
  folHlink: '954F72',
  phClr: '888888',
};

function parseXml(xml: string): Document {
  if (typeof DOMParser === 'undefined') throw new Error('XML-Parser nicht verfügbar');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (!doc || doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Ungültige XML-Daten in der PowerPoint-Datei');
  }
  return doc;
}

function descendants(el: Element, local: string): Element[] {
  return Array.from(el.getElementsByTagName('*')).filter((c) => c.localName === local);
}

function children(el: Element, local: string): Element[] {
  return Array.from(el.children).filter((c) => c.localName === local);
}

function firstDesc(el: Element, local: string): Element | null {
  const list = descendants(el, local);
  return list.length ? list[0] : null;
}

function firstChild(el: Element, local: string): Element | null {
  for (const c of Array.from(el.children)) if (c.localName === local) return c;
  return null;
}

function relAttr(el: Element, local: 'id' | 'embed' | 'link'): string | null {
  for (const a of Array.from(el.attributes)) {
    if (a.localName === local && (a.name.startsWith('r:') || (a.namespaceURI || '').includes('relationships'))) {
      return a.value;
    }
  }
  return el.getAttribute(`r:${local}`);
}

function colorFrom(el: Element | null): string | null {
  if (!el) return null;
  const srgb = descendants(el, 'srgbClr')[0];
  if (srgb) {
    const v = srgb.getAttribute('val');
    if (v) return `#${v.toLowerCase()}`;
  }
  const scheme = descendants(el, 'schemeClr')[0];
  if (scheme) {
    const v = scheme.getAttribute('val') || '';
    if (SCHEME_COLORS[v]) return `#${SCHEME_COLORS[v].toLowerCase()}`;
  }
  const sys = descendants(el, 'sysClr')[0];
  if (sys) {
    const v = sys.getAttribute('lastClr');
    if (v) return `#${v.toLowerCase()}`;
  }
  const prst = descendants(el, 'prstClr')[0];
  if (prst) {
    const v = (prst.getAttribute('val') || '').toLowerCase();
    const hex = NAMED_COLORS[v];
    if (hex) return `#${hex.toLowerCase()}`;
  }
  return null;
}

function resolvePath(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (baseDir ? baseDir.split('/') : []).concat(target.split('/'));
  const out: string[] = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') out.pop();
    else out.push(p);
  }
  return out.join('/');
}

function relsPathFor(partPath: string): string {
  const idx = partPath.lastIndexOf('/');
  const dir = idx >= 0 ? partPath.slice(0, idx) : '';
  const name = idx >= 0 ? partPath.slice(idx + 1) : partPath;
  return `${dir ? dir + '/' : ''}_rels/${name}.rels`;
}

function parseRels(xml: string | undefined): Map<string, { target: string; type: string }> {
  const map = new Map<string, { target: string; type: string }>();
  if (!xml) return map;
  try {
    const doc = parseXml(xml);
    for (const el of descendants(doc.documentElement, 'Relationship')) {
      const id = el.getAttribute('Id');
      const target = el.getAttribute('Target');
      const type = el.getAttribute('Type') || '';
      if (id && target) map.set(id, { target, type });
    }
  } catch {
    /* defekte Beziehungen ignorieren */
  }
  return map;
}

function xfrmBox(el: Element, sx: number, sy: number): { x: number; y: number; w: number; h: number; rotation: number } | null {
  const xfrm = firstDesc(el, 'xfrm');
  if (!xfrm) return null;
  const off = firstChild(xfrm, 'off');
  const ext = firstChild(xfrm, 'ext');
  if (!off || !ext) return null;
  const x = Number(off.getAttribute('x') || 0) / EMU;
  const y = Number(off.getAttribute('y') || 0) / EMU;
  const w = Number(ext.getAttribute('cx') || 0) / EMU;
  const h = Number(ext.getAttribute('cy') || 0) / EMU;
  const rot = Number(xfrm.getAttribute('rot') || 0) / 60000;
  return {
    x: Math.round(x * sx),
    y: Math.round(y * sy),
    w: Math.max(8, Math.round(w * sx)),
    h: Math.max(8, Math.round(h * sy)),
    rotation: Math.round(rot),
  };
}

function textFromTxBody(txBody: Element): {
  text: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string | null;
  align: 'left' | 'center' | 'right';
  valign: 'top' | 'middle' | 'bottom';
  fontFamily: string | null;
  bullets: boolean;
} {
  const paragraphs = children(txBody, 'p');
  const lines: string[] = [];
  let fontSize = 0;
  let bold = false;
  let italic = false;
  let underline = false;
  let color: string | null = null;
  let align: 'left' | 'center' | 'right' = 'left';
  let valign: 'top' | 'middle' | 'bottom' = 'top';
  let fontFamily: string | null = null;
  let bullets = false;

  for (const p of paragraphs) {
    let line = '';
    for (const child of Array.from(p.children)) {
      if (child.localName === 'r') {
        const t = firstChild(child, 't');
        if (t) line += t.textContent || '';
        const rPr = firstChild(child, 'rPr');
        if (rPr && !fontSize) {
          const sz = Number(rPr.getAttribute('sz') || 0);
          if (sz > 0) fontSize = Math.round(sz / 75);
          bold = rPr.getAttribute('b') === '1' || rPr.getAttribute('b') === 'true';
          italic = rPr.getAttribute('i') === '1' || rPr.getAttribute('i') === 'true';
          const u = rPr.getAttribute('u');
          underline = !!u && u !== 'none';
          color = colorFrom(rPr) ?? color;
          const latin = firstChild(rPr, 'latin');
          const face = latin?.getAttribute('typeface');
          if (face && !fontFamily) fontFamily = face;
        }
      } else if (child.localName === 'br') {
        line += '\n';
      } else if (child.localName === 'fld') {
        const t = firstChild(child, 't');
        if (t) line += t.textContent || '';
      }
    }
    const pPr = firstChild(p, 'pPr');
    if (pPr && lines.length === 0) {
      const algn = pPr.getAttribute('algn');
      if (algn === 'ctr') align = 'center';
      else if (algn === 'r') align = 'right';
    }
    if (pPr && (firstChild(pPr, 'buChar') || firstChild(pPr, 'buAutoNum'))) bullets = true;
    lines.push(line);
  }
  // Überflüssige Leerzeilen am Ende entfernen
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();

  const bodyPr = firstChild(txBody, 'bodyPr');
  if (bodyPr) {
    const anchor = bodyPr.getAttribute('anchor');
    if (anchor === 'ctr') valign = 'middle';
    else if (anchor === 'b') valign = 'bottom';
  }

  return {
    text: lines.join('\n'),
    fontSize: fontSize > 0 ? Math.min(200, Math.max(8, fontSize)) : 24,
    bold,
    italic,
    underline,
    color,
    align,
    valign,
    fontFamily,
    bullets,
  };
}

function prstToShape(prst: string): ShapeKind {
  if (prst === 'roundRect') return 'roundRect';
  if (prst === 'ellipse' || prst === 'circle') return 'ellipse';
  if (prst === 'triangle' || prst === 'rtTriangle') return 'triangle';
  if (prst === 'line' || prst === 'straightConnector1') return 'line';
  if (prst === 'rightArrow' || prst === 'arrow' || prst === 'leftArrow' || prst === 'upArrow' || prst === 'downArrow') {
    return 'arrow';
  }
  if (prst === 'diamond') return 'diamond';
  if (prst === 'star5' || prst === 'star4' || prst === 'star6') return 'star';
  if (prst === 'wedgeRoundRectCallout' || prst === 'wedgeRectCallout' || prst === 'callout1' || prst === 'callout2') return 'callout';
  return 'rect';
}

function slideTransitionXml(tr: { type: string; durationMs: number } | undefined): string {
  if (!tr || tr.type === 'none') return '';
  const kind =
    tr.type === 'push' || tr.type === 'wipe' || tr.type === 'zoom' || tr.type === 'fade'
      ? tr.type
      : 'fade';
  return `<p:transition spd="med"><p:${kind}/></p:transition>`;
}

function parseChartXml(xml: string): ChartSpec | null {
  try {
    const doc = parseXml(xml);
    const root = doc.documentElement;
    if (!root) return null;
    let type: ChartSpec['type'] = 'bar';
    let chartEl: Element | null = null;
    for (const name of ['barChart', 'bar3DChart', 'lineChart', 'line3DChart', 'pieChart', 'pie3DChart', 'doughnutChart']) {
      const found = firstDesc(root, name);
      if (found) {
        chartEl = found;
        type = name.startsWith('pie') || name.startsWith('doughnut') ? 'pie' : name.startsWith('line') ? 'line' : 'bar';
        break;
      }
    }
    if (!chartEl) return null;
    const titleEl = firstChild(chartEl, 'title');
    let title = '';
    if (titleEl) {
      title = descendants(titleEl, 't').map((t) => t.textContent || '').join('').trim();
    }
    const sers = children(chartEl, 'ser');
    const labels: string[] = [];
    const series: ChartSpec['series'] = [];
    for (const ser of sers) {
      const tx = firstChild(ser, 'tx');
      const nameTxt = tx ? descendants(tx, 'v').map((v) => v.textContent || '').join('').trim() : '';
      const cat = firstChild(ser, 'cat');
      const catVals = cat ? descendants(cat, 'v').map((v) => v.textContent || '') : [];
      const val = firstChild(ser, 'val');
      const numVals = val
        ? descendants(val, 'v').map((v) => {
            const n = Number((v.textContent || '').replace(',', '.'));
            return Number.isFinite(n) ? n : 0;
          })
        : [];
      if (!labels.length && catVals.length) labels.push(...catVals);
      const color = colorFrom(firstChild(ser, 'spPr'));
      series.push({ name: nameTxt || `Reihe ${series.length + 1}`, values: numVals, color: color || undefined });
    }
    if (!series.length) return null;
    // Fehlende Kategorien ergänzen
    const maxLen = series.reduce((m, s) => Math.max(m, s.values.length), 0);
    while (labels.length < maxLen) labels.push(`Kategorie ${labels.length + 1}`);
    return { neroChart: 1, title, type, labels, series };
  } catch {
    return null;
  }
}

export function isPptx(data: Uint8Array): boolean {
  try {
    const files = unzipSync(data);
    return !!files['ppt/presentation.xml'] || !!files['[Content_Types].xml'];
  } catch {
    return false;
  }
}

export function importPptx(data: Uint8Array, fallbackTheme?: SlideTheme): DocData {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data);
  } catch {
    throw new Error('Keine gültige PowerPoint-Datei (ZIP-Container nicht lesbar)');
  }
  const normalized: Record<string, Uint8Array> = {};
  for (const [name, bytes] of Object.entries(files)) normalized[name.replace(/\\/g, '/')] = bytes;

  const presXmlBytes = normalized['ppt/presentation.xml'];
  if (!presXmlBytes) throw new Error('Keine gültige PowerPoint-Datei (ppt/presentation.xml fehlt)');

  const textOf = (path: string): string | undefined => {
    const b = normalized[path];
    if (!b) return undefined;
    try {
      return strFromU8(b);
    } catch {
      return undefined;
    }
  };

  const presDoc = parseXml(strFromU8(presXmlBytes));
  const presRoot = presDoc.documentElement;
  const presRels = parseRels(textOf('ppt/_rels/presentation.xml.rels'));
  const presBaseDir = 'ppt';

  // Folienreihenfolge
  const slidePaths: string[] = [];
  const sldIdLst = firstDesc(presRoot, 'sldIdLst');
  if (sldIdLst) {
    for (const sldId of descendants(sldIdLst, 'sldId')) {
      const rid = relAttr(sldId, 'id');
      if (!rid) continue;
      const rel = presRels.get(rid);
      if (!rel) continue;
      const p = resolvePath(presBaseDir, rel.target);
      if (normalized[p]) slidePaths.push(p);
    }
  }
  if (slidePaths.length === 0) throw new Error('Die PowerPoint-Datei enthält keine lesbaren Folien');

  // Foliengröße
  const sldSz = firstDesc(presRoot, 'sldSz');
  const sldCx = Number(sldSz?.getAttribute('cx') || 12192000);
  const sldCy = Number(sldSz?.getAttribute('cy') || 6858000);
  const slideWpx = sldCx / EMU || SLIDE_W;
  const slideHpx = sldCy / EMU || SLIDE_H;
  const sx = SLIDE_W / slideWpx;
  const sy = SLIDE_H / slideHpx;

  // Dokumenttitel
  let title = 'Präsentation';
  const coreXml = textOf('docProps/core.xml');
  if (coreXml) {
    try {
      const coreDoc = parseXml(coreXml);
      const t = firstDesc(coreDoc.documentElement, 'title');
      if (t?.textContent?.trim()) title = t.textContent.trim();
    } catch {
      /* optional */
    }
  }

  const baseTheme = fallbackTheme ? { ...fallbackTheme } : { ...THEMES[0] };
  const allColors: string[] = [];
  const assets: AssetMap = {};
  let assetCounter = 0;
  const slides: Slide[] = [];

  for (const slidePath of slidePaths) {
    const slideXml = textOf(slidePath);
    if (!slideXml) continue;
    const doc = parseXml(slideXml);
    const cSld = firstDesc(doc.documentElement, 'cSld');
    const spTree = cSld ? firstDesc(cSld, 'spTree') : null;
    const slideDir = slidePath.slice(0, slidePath.lastIndexOf('/'));
    const slideRels = parseRels(textOf(relsPathFor(slidePath)));
    const elements: SlideElement[] = [];

    // Hintergrund
    let background: string | undefined;
    if (cSld) {
      const bg = firstChild(cSld, 'bg');
      if (bg) {
        const c = colorFrom(bg);
        if (c) background = c;
      }
    }

    const pushText = (
      box: { x: number; y: number; w: number; h: number; rotation?: number },
      style: ReturnType<typeof textFromTxBody>,
      defaultColor: string,
      bullets = false,
    ) => {
      elements.push({
        id: `el-pptx-${elements.length}-${Math.random().toString(36).slice(2, 7)}`,
        kind: 'text',
        x: box.x,
        y: box.y,
        w: box.w,
        h: box.h,
        rotation: box.rotation,
        opacity: 1,
        text: style.text,
        fontSize: style.fontSize,
        bold: style.bold,
        italic: style.italic,
        underline: style.underline,
        color: style.color || defaultColor,
        align: style.align,
        valign: style.valign,
        fontFamily: style.fontFamily || undefined,
        bullets: bullets || style.bullets,
      });
    };

    if (spTree) {
      for (const child of Array.from(spTree.children)) {
        const name = child.localName;
        if (name === 'sp') {
          // Foliennummer, Fußzeile und Datum sind Felder und werden nicht als Text importiert.
          const ph = firstDesc(child, 'ph');
          const phType = ph?.getAttribute('type') || '';
          if (phType === 'sldNum' || phType === 'ftr' || phType === 'dt' || phType === 'hdr') continue;
          if (phType === 'sldImg') continue;
          // Eigene Master-/Feldschriften (NeroMaster) werden beim Import nicht als Folientext dupliziert.
          const nameAttr = firstDesc(child, 'cNvPr')?.getAttribute('name') || '';
          if (nameAttr.startsWith('NeroMaster')) continue;
          const box = xfrmBox(child, sx, sy);
          if (!box) continue;
          const spPr = firstChild(child, 'spPr');
          const prstGeom = spPr ? firstDesc(spPr, 'prstGeom') : null;
          const prst = prstGeom?.getAttribute('prst') || 'rect';
          const txBoxEl = firstDesc(child, 'cNvSpPr');
          const isTextBox = txBoxEl?.getAttribute('txBox') === '1';
          const txBody = firstChild(child, 'txBody');
          const style = txBody ? textFromTxBody(txBody) : null;
          const hasText = !!style && style.text.trim().length > 0;
          const fillEl = spPr ? firstChild(spPr, 'solidFill') : null;
          const fillColor = colorFrom(fillEl);
          const lnEl = spPr ? firstChild(spPr, 'ln') : null;
          const lineColor = colorFrom(lnEl);
          const lineW = lnEl ? Number(lnEl.getAttribute('w') || 0) / EMU : 0;
          const treatAsShape = !isTextBox && (prst !== 'rect' || fillColor || lineColor);

          if (treatAsShape) {
            const shape = prstToShape(prst);
            if (fillColor) allColors.push(fillColor);
            if (shape === 'line') {
              elements.push({
                id: `el-pptx-${elements.length}-${Math.random().toString(36).slice(2, 7)}`,
                kind: 'shape',
                x: box.x,
                y: box.y,
                w: box.w,
                h: box.h,
                rotation: box.rotation,
                opacity: 1,
                shape: 'line',
                fill: 'transparent',
                stroke: lineColor || fillColor || baseTheme.accent,
                strokeWidth: Math.max(1, Math.round(lineW || 2)),
              });
            } else {
              elements.push({
                id: `el-pptx-${elements.length}-${Math.random().toString(36).slice(2, 7)}`,
                kind: 'shape',
                x: box.x,
                y: box.y,
                w: box.w,
                h: box.h,
                rotation: box.rotation,
                opacity: 1,
                shape,
                fill: fillColor || (shape === 'arrow' ? lineColor || baseTheme.accent : 'transparent'),
                stroke: lineColor || 'transparent',
                strokeWidth: lineColor ? Math.max(1, Math.round(lineW || 1)) : 0,
              });
            }
            if (hasText && style) {
              pushText({ ...box, x: box.x + 12, y: box.y + 10, w: Math.max(30, box.w - 24), h: Math.max(20, box.h - 20) }, style, baseTheme.text);
            }
          } else if (hasText && style) {
            style.text = style.text;
            pushText(box, style, baseTheme.text, false);
          }
        } else if (name === 'pic') {
          const box = xfrmBox(child, sx, sy);
          if (!box) continue;
          const blip = firstDesc(child, 'blip');
          const embed = blip ? relAttr(blip, 'embed') : null;
          const rel = embed ? slideRels.get(embed) : null;
          if (!rel) continue;
          const mediaPath = resolvePath(slideDir, rel.target);
          const bytes = normalized[mediaPath];
          if (!bytes) continue;
          const ext = (mediaPath.split('.').pop() || 'png').toLowerCase();
          const key = `img-pptx-${++assetCounter}.${ext}`;
          assets[key] = { bytes, mime: mimeFromName(key) };
          elements.push({
            id: `el-pptx-${elements.length}-${Math.random().toString(36).slice(2, 7)}`,
            kind: 'image',
            x: box.x,
            y: box.y,
            w: box.w,
            h: box.h,
            rotation: box.rotation,
            opacity: 1,
            assetId: key,
            fit: 'contain',
          });
        } else if (name === 'graphicFrame') {
          const box = xfrmBox(child, sx, sy);
          if (!box) continue;
          const tbl = firstDesc(child, 'tbl');
          if (tbl) {
            const rows: string[][] = [];
            for (const tr of children(tbl, 'tr')) {
              const cells = children(tr, 'tc').map((tc) => {
                const txBody = firstChild(tc, 'txBody');
                const paras = txBody ? children(txBody, 'p') : children(tc, 'p');
                return paras.map((p) => descendants(p, 't').map((t) => t.textContent || '').join('')).join('\n');
              });
              if (cells.length) rows.push(cells);
            }
            if (rows.length) {
              const cols = rows.reduce((m, r) => Math.max(m, r.length), 0);
              const rectified = rows.map((r) => {
                const out = r.slice();
                while (out.length < cols) out.push('');
                return out;
              });
              elements.push({
                id: `el-pptx-${elements.length}-${Math.random().toString(36).slice(2, 7)}`,
                kind: 'table',
                x: box.x,
                y: box.y,
                w: box.w,
                h: box.h,
                rotation: box.rotation,
                opacity: 1,
                rows: rectified,
                headerRow: true,
                fontSize: 16,
                color: baseTheme.text,
                borderColor: baseTheme.muted,
                headerBg: baseTheme.panel,
              });
            }
            continue;
          }
          // Diagramm?
          const chartRef = firstDesc(child, 'chart');
          const rid = chartRef ? relAttr(chartRef, 'id') : null;
          const chartRel = rid ? slideRels.get(rid) : null;
          if (chartRel) {
            const chartPath = resolvePath(slideDir, chartRel.target);
            const chartXml = textOf(chartPath);
            const spec = chartXml ? parseChartXml(chartXml) : null;
            if (spec) {
              elements.push({
                id: `el-pptx-${elements.length}-${Math.random().toString(36).slice(2, 7)}`,
                kind: 'chart',
                x: box.x,
                y: box.y,
                w: box.w,
                h: box.h,
                rotation: box.rotation,
                opacity: 1,
                spec,
              });
              continue;
            }
          }
          // Unbekanntes Objekt: sichtbarer Hinweis
          elements.push({
            id: `el-pptx-${elements.length}-${Math.random().toString(36).slice(2, 7)}`,
            kind: 'text',
            x: box.x,
            y: box.y,
            w: box.w,
            h: box.h,
            opacity: 0.7,
            text: 'Objekt aus PowerPoint (nicht unterstützt)',
            fontSize: 16,
            bold: false,
            italic: true,
            underline: false,
            color: baseTheme.muted,
            align: 'center',
            valign: 'middle',
            bullets: false,
          });
        }
      }
    }

    // Notizen
    let notes = '';
    for (const rel of slideRels.values()) {
      if (rel.type.includes('/notesSlide')) {
        const notesPath = resolvePath(slideDir, rel.target);
        const notesXml = textOf(notesPath);
        if (notesXml) {
          try {
            const ndoc = parseXml(notesXml);
            const parts: string[] = [];
            for (const sp of descendants(ndoc.documentElement, 'sp')) {
              const ph = firstDesc(sp, 'ph');
              if (ph && ph.getAttribute('type') === 'body') {
                const txBody = firstChild(sp, 'txBody');
                if (txBody) {
                  const st = textFromTxBody(txBody);
                  if (st.text.trim()) parts.push(st.text);
                }
              }
            }
            notes = parts.join('\n');
          } catch {
            /* Notizen optional */
          }
        }
      }
    }

    slides.push({
      id: `sl-pptx-${slides.length + 1}-${Math.random().toString(36).slice(2, 7)}`,
      layout: elements.length === 0 ? 'blank' : 'blank',
      background,
      elements,
      notes,
      transition: { type: 'none', durationMs: 400 },
    });
  }

  const theme: SlideTheme = { ...baseTheme };
  const presentation = normalizePresentation({
    title,
    theme,
    slides,
  });
  return { presentation, assets };
}
