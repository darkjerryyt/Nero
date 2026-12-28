/**
 * NeroSwitch – Datei-Konvertierung für den Launcher.
 *
 * Die eigentlichen Format-Engines liegen in den Nero-Programmen und werden erst
 * beim Umwandeln nachgeladen (Code-Splitting). Unterstützt werden:
 *  - Dokumente: NeroText, DOCX, ODT, RTF, HTML, TXT, Markdown
 *  - Tabellen: NeroTabelle, XLSX, ODS, CSV, TSV, JSON, XML (Ausgabe ohne JSON/XML)
 *  - Präsentationen: NeroSlides, PPTX, druckbares HTML
 *  - Notizen: NeroNotizen → HTML, DOCX, Markdown, TXT
 *  - Bilder: PNG, JPG/JPEG, WebP, BMP, GIF → PNG, JPG, WebP
 *
 * Nicht unterstützt (ehrlich): Audio/Video, NeroCut, NeroPrint, NeroEdit und
 * unbekannte Endungen. Eine Konvertierung in ein reines Textformat verliert
 * Layout; Formate derselben Familie erhalten Formatierung so weit wie möglich.
 */

export type SwitchFamily = 'document' | 'table' | 'slides' | 'notes' | 'image';
export type SwitchTarget = string;

export interface SwitchFormatInfo {
  ext: string;
  label: string;
  family: SwitchFamily;
  mime: string;
}

const DOC_MIMES: Record<string, string> = {
  nerotext: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  html: 'text/html',
  htm: 'text/html',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
};

const TABLE_MIMES: Record<string, string> = {
  nerotabelle: 'application/zip',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  json: 'application/json',
  xml: 'application/xml',
  txt: 'text/plain',
};

const SLIDES_MIMES: Record<string, string> = {
  neroslides: 'application/zip',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const NOTES_MIMES: Record<string, string> = {
  neronotizen: 'application/zip',
};

const IMAGE_MIMES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  bmp: 'image/bmp',
  gif: 'image/gif',
  neroedit: 'application/zip',
};

export const FORMATS: Record<string, SwitchFormatInfo> = buildFormats();

function buildFormats(): Record<string, SwitchFormatInfo> {
  const out: Record<string, SwitchFormatInfo> = {};
  const add = (map: Record<string, string>, family: SwitchFamily, labels: Record<string, string>) => {
    for (const [ext, mime] of Object.entries(map)) out[ext] = { ext, label: labels[ext] || ext.toUpperCase(), family, mime };
  };
  add(DOC_MIMES, 'document', { nerotext: 'NeroText', docx: 'Word (DOCX)', odt: 'OpenDocument Text', rtf: 'RTF', html: 'HTML', htm: 'HTML', txt: 'Text', md: 'Markdown', markdown: 'Markdown' });
  add(TABLE_MIMES, 'table', { nerotabelle: 'NeroTabelle', xlsx: 'Excel (XLSX)', ods: 'OpenDocument Tabelle', csv: 'CSV', tsv: 'TSV', json: 'JSON', xml: 'XML', txt: 'Text' });
  out.txt = { ext: 'txt', label: 'Text', family: 'document', mime: 'text/plain' };
  add(SLIDES_MIMES, 'slides', { neroslides: 'NeroSlides', pptx: 'PowerPoint (PPTX)' });
  add(NOTES_MIMES, 'notes', { neronotizen: 'NeroNotizen' });
  add(IMAGE_MIMES, 'image', { png: 'PNG', jpg: 'JPEG', jpeg: 'JPEG', webp: 'WebP', bmp: 'BMP', gif: 'GIF', neroedit: 'NeroEdit' });
  return out;
}

/** Endungen, die der Launcher als Quelldateien annimmt. */
export const SOURCE_EXTENSIONS: string[] = Object.keys(FORMATS);

export function extensionOf(fileName: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(fileName || '');
  return m ? m[1].toLowerCase() : '';
}

export function baseNameOf(fileName: string): string {
  return String(fileName || 'datei').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_') || 'datei';
}

export function familyForExt(ext: string): SwitchFamily | null {
  return FORMATS[String(ext || '').toLowerCase()]?.family ?? null;
}

function targetsForDocument(): string[] {
  return ['docx', 'nerotext', 'odt', 'rtf', 'html', 'md', 'txt'];
}

function targetsForTable(): string[] {
  return ['xlsx', 'nerotabelle', 'ods', 'csv', 'tsv', 'html'];
}

function targetsForSlides(): string[] {
  return ['pptx', 'neroslides', 'html'];
}

function targetsForNotes(): string[] {
  return ['docx', 'html', 'md', 'txt'];
}

function targetsForImage(_ext: string): string[] {
  return ['png', 'jpg', 'webp'];
}

/**
 * Hinweis zu möglichem Datenverlust je Formatpaar. Leer = gleiche Endung
 * (bytegenau kopiert) oder keine bekannte Einschränkung.
 */
export function lossNoteFor(srcExt: string, targetExt: string): string {
  const s = normalizeExt(srcExt);
  const t = normalizeExt(targetExt);
  if (!s || !t || s === t) return '';
  const info = FORMATS[s];
  if (!info) return '';
  if (!targetsForExt(s).map(normalizeExt).includes(t)) return '';
  switch (info.family) {
    case 'document':
      if (t === 'txt' || t === 'md') return 'Layout, Formatierungen und Bilder gehen verloren.';
      return 'Formatierung, Listen, Tabellen, Bilder und Hyperlinks werden übernommen; Wasserzeichen, Abschnittslayout und einzelne Spezialfunktionen können fehlen.';
    case 'table':
      if (t === 'csv' || t === 'tsv' || t === 'txt') return 'Nur das aktive Blatt; Formeln werden als Werte gespeichert, Formatierung und weitere Blätter gehen verloren.';
      if (t === 'html') return 'Druckansicht ohne Bearbeitung; Formeln erscheinen als Werte.';
      if (t === 'xlsx') return 'Formeln, Formatierung, Fixierung, Filter, Validierung, bedingte Formatierung und benannte Bereiche werden übernommen; Diagramme, Sparklines, Blattschutz und Pivot-Tabellen fehlen.';
      return 'Formeln und Formatierung werden weitgehend übernommen.';
    case 'slides':
      if (t === 'pptx') return 'Freihandzeichnungen, Video/Audio, Animationen und echte Diagramme (als Tabelle) werden nicht übernommen.';
      if (t === 'html') return 'Nur Anzeige-/Druckansicht; Animationen und Bearbeitung entfallen.';
      return '';
    case 'notes':
      if (t === 'docx') return 'Handschrift-Striche, Seitenhintergründe, Lernkarten und Aufgaben-Metadaten entfallen.';
      if (t === 'html') return 'Handschrift und Bilder bleiben erhalten; Lernkarten und Aufgaben-Metadaten entfallen.';
      return 'Nur Textinhalt: Layout, Handschrift, Bilder, Lernkarten und Metadaten entfallen.';
    case 'image':
      if (s === 'neroedit') return 'Ebenen werden zu einem Bild zusammengeführt; Ebenen, Namen und Deckkraft-Einstellungen gehen verloren.';
      if (s === 'gif') return 'GIF-Animationen werden nur als erstes Bild übernommen; EXIF-Metadaten entfallen.';
      if (t === 'jpg') return 'JPEG ist verlustbehaftet und kennt keine Transparenz; EXIF-Metadaten entfallen.';
      if (t === 'webp') return 'WebP ist verlustbehaftet (Qualität 92); EXIF-Metadaten entfallen.';
      return 'PNG ist für Bildpunkte verlustfrei; EXIF-Metadaten entfallen.';
    default:
      return '';
  }
}

/** Mögliche Zielendungen für eine Quelldatei; leere Liste = nicht unterstützt. */
export function targetsForExt(ext: string): string[] {
  const e = String(ext || '').toLowerCase();
  const info = FORMATS[e];
  if (!info) return [];
  let targets: string[];
  switch (info.family) {
    case 'document':
      targets = targetsForDocument();
      break;
    case 'table':
      // .json/.xml sind nur Importformate; .txt wird als Dokument gelesen.
      targets = targetsForTable();
      break;
    case 'slides':
      targets = targetsForSlides();
      break;
    case 'notes':
      targets = targetsForNotes();
      break;
    case 'image':
      targets = targetsForImage(e);
      break;
    default:
      targets = [];
  }
  // Gleiche Endung (bzw. jpg/jpeg, htm/html, md/markdown) nicht als Ziel anbieten.
  const norm = (x: string) => (x === 'jpeg' ? 'jpg' : x === 'htm' ? 'html' : x === 'markdown' ? 'md' : x);
  return targets.filter((t) => norm(t) !== norm(e));
}

/** Sinnvolles Standardziel: Nero-Dateien → Office-Format, sonst erstes Ziel. */
export function defaultTargetForExt(ext: string): string {
  const e = String(ext || '').toLowerCase();
  const preferred: Record<string, string> = {
    nerotext: 'docx',
    docx: 'nerotext',
    neronotizen: 'docx',
    nerotabelle: 'xlsx',
    xlsx: 'nerotabelle',
    neroslides: 'pptx',
    pptx: 'neroslides',
    png: 'jpg',
    jpg: 'png',
    jpeg: 'png',
    webp: 'png',
    bmp: 'png',
    gif: 'png',
    neroedit: 'png',
    rtf: 'docx',
    odt: 'docx',
  };
  const targets = targetsForExt(e);
  if (preferred[e] && targets.includes(preferred[e])) return preferred[e];
  return targets[0] || '';
}

export interface ConvertResult {
  data: Uint8Array;
  mime: string;
  name: string;
  /** true, wenn die Bytes unverändert übernommen wurden (gleiche Endung). */
  copied: boolean;
}

const encoder = new TextEncoder();

function textBytes(text: string): Uint8Array {
  return encoder.encode(text);
}

function normalizeExt(ext: string): string {
  const e = String(ext || '').toLowerCase();
  if (e === 'jpeg') return 'jpg';
  if (e === 'htm') return 'html';
  if (e === 'markdown') return 'md';
  return e;
}

function mimeFor(ext: string): string {
  return FORMATS[ext]?.mime || 'application/octet-stream';
}

/**
 * Wandelt eine Datei um. Wirft bei nicht unterstützten Formaten oder defekten
 * Dateien einen Error mit deutscher Meldung.
 */
export async function convertFile(fileName: string, data: Uint8Array, targetExt: string): Promise<ConvertResult> {
  const srcExt = extensionOf(fileName);
  const target = normalizeExt(targetExt);
  const info = FORMATS[srcExt];
  if (!info) {
    throw new Error(`Die Endung .${srcExt || '?'} wird von NeroSwitch nicht unterstützt.`);
  }
  const allowed = targetsForExt(srcExt).map(normalizeExt);
  const srcNorm = normalizeExt(srcExt);
  if (target === srcNorm) {
    // Identische Endung: Bytes unverändert kopieren (kein Datenverlust).
    return { data, mime: mimeFor(target), name: `${baseNameOf(fileName)}.${target}`, copied: true };
  }
  if (!allowed.includes(target)) {
    throw new Error(`.${srcExt} kann nicht in .${target} umgewandelt werden.`);
  }
  let out: Uint8Array;
  switch (info.family) {
    case 'document':
      out = await convertDocument(srcExt, data, target);
      break;
    case 'table':
      out = await convertTable(fileName, data, target);
      break;
    case 'slides':
      out = await convertSlides(srcExt, data, target);
      break;
    case 'notes':
      out = await convertNotes(data, target);
      break;
    case 'image':
      out = srcExt === 'neroedit' ? await convertNeroEdit(data, target) : await convertImage(data, info.mime, target);
      break;
    default:
      throw new Error(`Die Endung .${srcExt} wird von NeroSwitch nicht unterstützt.`);
  }
  return { data: out, mime: mimeFor(target), name: `${baseNameOf(fileName)}.${target}`, copied: false };
}

/* ------------------------------------------------------------------ */
/* Dokumente (NeroText)                                                */
/* ------------------------------------------------------------------ */

async function convertDocument(srcExt: string, data: Uint8Array, target: string): Promise<Uint8Array> {
  const model = await import('../../../NeroText/src/core/model');
  const docx = await import('../../../NeroText/src/core/docx');
  const formats = await import('../../../NeroText/src/core/formats');
  let doc;
  switch (srcExt) {
    case 'nerotext':
      doc = model.deserializeNeroText(data);
      break;
    case 'docx':
      doc = docx.importDocx(data);
      break;
    case 'odt':
      doc = formats.importOdt(data);
      break;
    case 'rtf':
      doc = formats.importRtf(data);
      break;
    case 'html':
    case 'htm':
      doc = formats.importHtml(data);
      break;
    case 'txt':
      doc = formats.importTxt(data);
      break;
    case 'md':
    case 'markdown':
      doc = formats.importMarkdown(data);
      break;
    default:
      throw new Error(`.${srcExt} ist kein unterstütztes Dokumentformat.`);
  }
  switch (target) {
    case 'nerotext':
      return model.serializeNeroText(doc);
    case 'docx':
      return docx.buildDocx(doc);
    case 'odt':
      return formats.exportOdt(doc);
    case 'rtf':
      return formats.exportRtf(doc);
    case 'html':
      return formats.exportHtml(doc);
    case 'txt':
      return formats.exportTxt(doc);
    case 'md':
      return formats.exportMarkdown(doc);
    default:
      throw new Error(`.${target} ist kein unterstütztes Dokumentziel.`);
  }
}

/* ------------------------------------------------------------------ */
/* Tabellen (NeroTabelle)                                              */
/* ------------------------------------------------------------------ */

async function convertTable(fileName: string, data: Uint8Array, target: string): Promise<Uint8Array> {
  const io = await import('../../../NeroTabelle/src/core/io');
  const wb = io.loadWorkbookFromBytes(fileName, data);
  switch (target) {
    case 'nerotabelle':
      return io.serializeWorkbook(wb);
    case 'xlsx':
      return io.exportXlsx(wb);
    case 'ods':
      return io.exportOds(wb);
    case 'csv':
      return textBytes(io.workbookToCsv(wb, ';'));
    case 'tsv':
      return textBytes(io.workbookToCsv(wb, '\t'));
    case 'html':
      // Liefert ein vollständiges Dokument mit allen Blättern.
      return textBytes(io.workbookToPrintHtml(wb));
    default:
      throw new Error(`.${target} ist kein unterstütztes Tabellenformat.`);
  }
}

/* ------------------------------------------------------------------ */
/* Präsentationen (NeroSlides)                                         */
/* ------------------------------------------------------------------ */

async function convertSlides(srcExt: string, data: Uint8Array, target: string): Promise<Uint8Array> {
  const model = await import('../../../NeroSlides/src/model');
  const pptx = await import('../../../NeroSlides/src/pptx');
  let doc;
  if (srcExt === 'neroslides') doc = model.deserializePresentation(data);
  else if (srcExt === 'pptx') doc = pptx.importPptx(data);
  else throw new Error(`.${srcExt} ist kein unterstütztes Präsentationsformat.`);
  switch (target) {
    case 'neroslides':
      return model.serializePresentation(doc.presentation, doc.assets);
    case 'pptx':
      return pptx.exportPptx(doc.presentation, doc.assets);
    case 'html': {
      const pdf = await import('../../../NeroSlides/src/pdf');
      return textBytes(pdf.presentationToPdfHtml(doc.presentation, doc.assets));
    }
    default:
      throw new Error(`.${target} ist kein unterstütztes Präsentationsziel.`);
  }
}

/* ------------------------------------------------------------------ */
/* Notizen (NeroNotizen)                                               */
/* ------------------------------------------------------------------ */

const NOTE_THEME = {
  paper: '#ffffff',
  ink: '#111827',
  muted: '#6b7280',
  line: '#d1d5db',
  accent: '#1d4ed8',
  pageBg: '#f3f4f6',
};

function dataUrlFromBytes(bytes: Uint8Array, mime: string): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime || 'application/octet-stream'};base64,${btoa(binary)}`;
}

async function convertNotes(data: Uint8Array, target: string): Promise<Uint8Array> {
  const ser = await import('../../../NeroNotizen/src/model/serialization');
  const exp = await import('../../../NeroNotizen/src/model/exportHtml');
  const md = await import('../../../NeroNotizen/src/model/markdown');
  const parsed = ser.parseNotebookBytes(data);
  if (target === 'md') return textBytes(md.notebookToMarkdown(parsed.notebook));
  const assetMap = new Map(parsed.assets.map((a) => [a.id, dataUrlFromBytes(a.bytes, a.mime)]));
  const access = (id: string): string | null => assetMap.get(id) ?? null;
  const html = exp.buildNotebookDocument(parsed.notebook, [], NOTE_THEME, access);
  if (target === 'html') return textBytes(html);
  if (target === 'txt') {
    const dom = new DOMParser().parseFromString(html, 'text/html');
    const text = (dom.body?.textContent || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return textBytes(text + '\n');
  }
  if (target === 'docx') {
    const bodyMatch = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html);
    const bodyHtml = bodyMatch ? bodyMatch[1] : html;
    const model = await import('../../../NeroText/src/core/model');
    const docx = await import('../../../NeroText/src/core/docx');
    const doc = { ...model.createEmptyDocument(), title: parsed.notebook.title || 'Notizen', html: bodyHtml };
    return docx.buildDocx(doc);
  }
  throw new Error(`.${target} ist kein unterstütztes Notizziel.`);
}

/* ------------------------------------------------------------------ */
/* Bilder (Browser-Canvas der Electron-Oberfläche)                     */
/* ------------------------------------------------------------------ */

async function encodeCanvas(canvas: HTMLCanvasElement, target: string): Promise<Uint8Array> {
  const outMime = target === 'jpg' ? 'image/jpeg' : `image/${target}`;
  const outBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outMime, target === 'png' ? undefined : 0.92));
  if (!outBlob) throw new Error(`Das Bild konnte nicht als ${target.toUpperCase()} gespeichert werden.`);
  return new Uint8Array(await outBlob.arrayBuffer());
}

/** Führt die Ebenen eines NeroEdit-Projekts zu einem RGBA-Bild zusammen. */
export async function flattenNeroEditRgba(data: Uint8Array): Promise<{ width: number; height: number; rgba: Uint8ClampedArray }> {
  const project = await import('../../../NeroEdit/src/core/project');
  const blend = await import('../../../NeroEdit/src/core/blend');
  const doc = project.parseProject(data);
  const rgba = blend.compositeLayers(
    doc.layers.map((l) => ({ data: l.data, visible: l.visible, opacity: l.opacity, blend: l.blend })),
    doc.width,
    doc.height,
  );
  return { width: doc.width, height: doc.height, rgba };
}

async function convertNeroEdit(data: Uint8Array, target: string): Promise<Uint8Array> {
  if (typeof document === 'undefined') throw new Error('Bildumwandlung ist nur in der Launcher-Oberfläche verfügbar.');
  const flat = await flattenNeroEditRgba(data);
  const src = document.createElement('canvas');
  src.width = flat.width;
  src.height = flat.height;
  const srcCtx = src.getContext('2d');
  if (!srcCtx) throw new Error('Canvas ist nicht verfügbar.');
  srcCtx.putImageData(new ImageData(flat.rgba.slice(), flat.width, flat.height), 0, 0);
  if (target !== 'jpg') return encodeCanvas(src, target);
  // JPEG kennt keine Transparenz: auf Weiß legen.
  const out = document.createElement('canvas');
  out.width = flat.width;
  out.height = flat.height;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('Canvas ist nicht verfügbar.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, flat.width, flat.height);
  ctx.drawImage(src, 0, 0);
  return encodeCanvas(out, target);
}

async function convertImage(data: Uint8Array, srcMime: string, target: string): Promise<Uint8Array> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    throw new Error('Bildumwandlung ist nur in der Launcher-Oberfläche verfügbar.');
  }
  const blob = new Blob([data as unknown as BlobPart], { type: srcMime });
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new Error('Das Bild konnte nicht gelesen werden (Format oder Datei defekt).');
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas ist nicht verfügbar.');
    if (target === 'jpg') {
      // JPEG kennt keine Transparenz: auf Weiß legen, damit nichts schwarz wird.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(bitmap, 0, 0);
    return await encodeCanvas(canvas, target);
  } finally {
    bitmap.close();
  }
}

