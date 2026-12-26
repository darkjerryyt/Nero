import { packNeroFile, unpackNeroFile } from '@nero/platform';
import type { BlendMode, Layer, ProjectContent, ProjectLayerMeta } from './types';
import { BLEND_MODES, MAX_DIMENSION, MAX_PIXELS } from './types';

const VALID_BLENDS = new Set<string>(BLEND_MODES.map((b) => b.id));

export function serializeProject(doc: {
  width: number;
  height: number;
  activeLayerId: string;
  layers: Layer[];
}): Uint8Array {
  if (!doc.layers.length) throw new Error('Das Projekt enthält keine Ebene.');
  const assets: Record<string, Uint8Array> = {};
  const meta: ProjectLayerMeta[] = [];
  for (const layer of doc.layers) {
    const asset = `layers/${layer.id}.rgba`;
    if (layer.data.length !== doc.width * doc.height * 4) {
      throw new Error(`Ebene „${layer.name}“ hat eine ungültige Größe.`);
    }
    assets[asset] = new Uint8Array(layer.data.buffer, layer.data.byteOffset, layer.data.byteLength).slice();
    meta.push({
      id: layer.id,
      name: layer.name,
      visible: layer.visible,
      opacity: Math.max(0, Math.min(1, layer.opacity)),
      blend: layer.blend,
      asset,
    });
  }
  const content: ProjectContent = {
    width: doc.width,
    height: doc.height,
    activeLayerId: doc.activeLayerId,
    layers: meta,
  };
  return packNeroFile({ app: 'neroedit', kind: 'image' }, content, assets);
}

export function parseProject(bytes: Uint8Array): {
  width: number;
  height: number;
  activeLayerId: string;
  layers: Layer[];
} {
  const file = unpackNeroFile(bytes);
  if (file.header.app !== 'neroedit') {
    throw new Error('Diese Datei ist kein NeroEdit-Projekt.');
  }
  const c = file.content as Partial<ProjectContent> | null;
  if (!c || typeof c !== 'object') throw new Error('Projektinhalt fehlt.');
  const width = Number(c.width);
  const height = Number(c.height);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error('Ungültige Bildgröße im Projekt.');
  }
  if (width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) {
    throw new Error('Das Bild ist zu groß (maximal 8192 × 8192 Pixel).');
  }
  if (!Array.isArray(c.layers) || c.layers.length === 0) {
    throw new Error('Das Projekt enthält keine Ebenen.');
  }
  const layers: Layer[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < c.layers.length; i++) {
    const m = c.layers[i] as Partial<ProjectLayerMeta>;
    if (!m || typeof m.asset !== 'string' || typeof m.id !== 'string' || !m.id || ids.has(m.id)) {
      throw new Error(`Ebene ${i + 1} ist ungültig.`);
    }
    ids.add(m.id);
    const raw = file.assets[m.asset];
    if (!raw) throw new Error(`Bilddaten der Ebene „${m.name || m.id}“ fehlen.`);
    if (raw.length !== width * height * 4) {
      throw new Error(`Bilddaten der Ebene „${m.name || m.id}“ haben eine falsche Größe.`);
    }
    const blend: BlendMode = VALID_BLENDS.has(String(m.blend)) ? (m.blend as BlendMode) : 'normal';
    layers.push({
      id: m.id,
      name: typeof m.name === 'string' && m.name.trim() ? m.name.slice(0, 80) : `Ebene ${i + 1}`,
      visible: m.visible !== false,
      opacity: typeof m.opacity === 'number' && Number.isFinite(m.opacity) ? Math.max(0, Math.min(1, m.opacity)) : 1,
      blend,
      data: new Uint8ClampedArray(raw),
    });
  }
  const activeLayerId = typeof c.activeLayerId === 'string' && ids.has(c.activeLayerId) ? c.activeLayerId : layers[layers.length - 1].id;
  return { width, height, activeLayerId, layers };
}
