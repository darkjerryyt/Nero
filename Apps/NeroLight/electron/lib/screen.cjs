'use strict';
/** Bildschirmquellen und Farbanalyse für die Bildschirm-Farbsynchronisierung. */
const { analyzeBgraColor } = require('./color.cjs');

const THUMB_WIDTH = 160;
const THUMB_HEIGHT = 90;

/** Liefert die verfügbaren Bildschirme (id = desktopCapturer-Quellen-ID). */
async function listScreenSources(desktopCapturer, screen) {
  const displays = screen.getAllDisplays();
  const primaryDisplay = screen.getPrimaryDisplay();
  const primaryId = primaryDisplay ? String(primaryDisplay.id) : '';
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 0, height: 0 },
  });
  const list = [];
  for (let i = 0; i < sources.length; i += 1) {
    const source = sources[i];
    const display =
      displays.find((d) => String(d.id) === String(source.display_id)) || (sources.length === 1 ? displays[0] : null);
    list.push({
      id: String(source.id),
      label: String(source.name || `Bildschirm ${i + 1}`),
      width: display && display.size ? Number(display.size.width) || 0 : 0,
      height: display && display.size ? Number(display.size.height) || 0 : 0,
      primary: display ? String(display.id) === primaryId : false,
    });
  }
  return list;
}

/** Liest einen einzelnen Frame und ermittelt Durchschnitts- oder Dominanzfarbe. */
async function sampleScreenColor(desktopCapturer, displayId, mode) {
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: THUMB_WIDTH, height: THUMB_HEIGHT },
  });
  if (!sources.length) return { ok: false, error: 'Keine Bildschirmquelle verfügbar.' };
  let source = sources.find((s) => String(s.id) === String(displayId || ''));
  if (!source && sources.length === 1) source = sources[0];
  if (!source) return { ok: false, error: 'Bildschirm nicht gefunden – bitte Quelle neu laden.' };
  const thumb = source.thumbnail;
  if (!thumb || (typeof thumb.isEmpty === 'function' && thumb.isEmpty())) {
    return { ok: false, error: 'Bildschirm konnte nicht gelesen werden (geschützter Inhalt oder fehlende Rechte).' };
  }
  let size;
  let bitmap;
  try {
    size = thumb.getSize();
    bitmap = thumb.getBitmap();
  } catch (e) {
    return { ok: false, error: `Bildschirm konnte nicht gelesen werden: ${String((e && e.message) || e)}` };
  }
  return analyzeBgraColor(bitmap, size && size.width, size && size.height, mode === 'dominant' ? 'dominant' : 'average');
}

module.exports = { listScreenSources, sampleScreenColor, THUMB_WIDTH, THUMB_HEIGHT };
