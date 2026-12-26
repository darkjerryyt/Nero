import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Layers, Plus, Trash2 } from 'lucide-react';
import { BLEND_MODES, type Layer } from '../core/types';
import type { Editor } from '../editor';

function LayerThumb({ layer, width, height, version }: { layer: Layer; width: number; height: number; version: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const s = 44;
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, s, s);
    try {
      const src = document.createElement('canvas');
      src.width = width;
      src.height = height;
      const sctx = src.getContext('2d');
      if (!sctx) return;
      sctx.putImageData(new ImageData(new Uint8ClampedArray(layer.data), width, height), 0, 0);
      const scale = Math.min(s / width, s / height);
      const dw = Math.max(1, Math.round(width * scale));
      const dh = Math.max(1, Math.round(height * scale));
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(src, Math.round((s - dw) / 2), Math.round((s - dh) / 2), dw, dh);
    } catch {
      /* Vorschau ist optional */
    }
  }, [layer, layer.data, width, height, version]);
  return <canvas ref={ref} className="layer-thumb" width={44} height={44} />;
}

export default function LayersPanel({ editor, version }: { editor: Editor; version: number }) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const layersTopFirst = editor.layers.slice().reverse();
  const active = editor.activeLayer;
  const activeIdx = editor.layerIndex(active.id);

  function commitRename() {
    if (renaming) {
      const v = renameValue.trim();
      if (v) editor.updateLayer(renaming, { name: v });
    }
    setRenaming(null);
  }

  return (
    <aside className="layers-panel">
      <div className="layers-head">
        <Layers size={15} />
        <span>Ebenen</span>
        <span className="n-muted n-small">({editor.layers.length})</span>
        <span className="grow" />
        <button type="button" className="n-btn icon sm ghost" title="Neue Ebene" onClick={() => editor.addLayer()}>
          <Plus size={14} />
        </button>
        <button type="button" className="n-btn icon sm ghost" title="Ebene duplizieren" onClick={() => editor.duplicateLayer()}>
          <Copy size={14} />
        </button>
      </div>

      <div className="layers-list">
        {layersTopFirst.map((l) => (
          <div
            key={l.id}
            className={`layer-row ${l.id === editor.activeLayerId ? 'active' : ''} ${l.visible ? '' : 'layer-off'}`}
            onClick={() => editor.setActiveLayer(l.id)}
          >
            <button
              type="button"
              className="n-btn icon sm ghost"
              title={l.visible ? 'Ausblenden' : 'Einblenden'}
              onClick={(e) => {
                e.stopPropagation();
                editor.updateLayer(l.id, { visible: !l.visible }, false);
              }}
            >
              {l.visible ? <Eye size={14} /> : <EyeOff size={14} />}
            </button>
            <LayerThumb layer={l} width={editor.width} height={editor.height} version={version} />
            <div className="layer-name-wrap">
              {renaming === l.id ? (
                <input
                  className="n-input layer-rename"
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                  onClick={(e) => e.stopPropagation()}
                />
              ) : (
                <div
                  className="layer-name"
                  title="Doppelklick zum Umbenennen"
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setRenaming(l.id);
                    setRenameValue(l.name);
                  }}
                >
                  {l.name}
                </div>
              )}
              <div className="layer-sub n-small n-muted">
                {Math.round(l.opacity * 100)}% · {BLEND_MODES.find((b) => b.id === l.blend)?.label || l.blend}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="layers-controls">
        <label className="ed-opt layers-opt">
          Deckkraft
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(active.opacity * 100)}
            onChange={(e) => editor.updateLayer(active.id, { opacity: Number(e.target.value) / 100 }, false)}
          />
          <span className="n-mono n-small">{Math.round(active.opacity * 100)}%</span>
        </label>
        <label className="ed-opt layers-opt">
          Modus
          <select
            className="n-select"
            value={active.blend}
            onChange={(e) => editor.updateLayer(active.id, { blend: e.target.value as Layer['blend'] })}
          >
            {BLEND_MODES.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
        <div className="layers-buttons">
          <button
            type="button"
            className="n-btn icon sm"
            title="Ebene nach oben"
            disabled={activeIdx >= editor.layers.length - 1}
            onClick={() => editor.moveLayer(active.id, 1)}
          >
            <ArrowUp size={14} />
          </button>
          <button
            type="button"
            className="n-btn icon sm"
            title="Ebene nach unten"
            disabled={activeIdx <= 0}
            onClick={() => editor.moveLayer(active.id, -1)}
          >
            <ArrowDown size={14} />
          </button>
          <button
            type="button"
            className="n-btn sm"
            title="Mit Ebene darunter zusammenführen"
            disabled={activeIdx <= 0}
            onClick={() => editor.mergeDown()}
          >
            Zusammenführen
          </button>
          <button type="button" className="n-btn sm" title="Alle sichtbaren Ebenen zu einer reduzieren" onClick={() => editor.flatten()}>
            Reduzieren
          </button>
          <button
            type="button"
            className="n-btn icon sm ghost"
            title="Ebene löschen"
            disabled={editor.layers.length <= 1}
            onClick={() => editor.removeLayer()}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    </aside>
  );
}
