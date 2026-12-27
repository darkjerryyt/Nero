import type React from 'react';
import { useEffect, useMemo, useRef } from 'react';
import { Copy, Download, ExternalLink, GripHorizontal, Plus, Trash2, X } from 'lucide-react';
import { formatBytes } from '@nero/platform';
import { useAssetVersion } from '../hooks';
import { getAssetUrl } from '../model/assets';
import { extractWikiLinks } from '../model/links';
import { newChecklistItem } from '../model/notebook';
import {
  PRIORITY_LABELS,
  fromDateInputValue,
  fromDateTimeLocalValue,
  priorityOf,
  toDateInputValue,
  toDateTimeLocalValue,
} from '../model/tasks';
import type {
  AttachmentBlock,
  Block,
  ChecklistBlock,
  ChecklistItem,
  ImageBlock,
  LinkBlock,
  TableBlock,
  TextBlock,
} from '../model/types';
import { PAGE_H, PAGE_W } from '../model/types';

export interface BlockProps {
  block: Block;
  scale: number;
  selected: boolean;
  selectable: boolean;
  allPages: { id: string; label: string }[];
  onSelect: () => void;
  onUpdate: (patch: Partial<Block>, opts?: { history?: boolean }) => void;
  onBeginAction: () => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onOpenLink: (block: LinkBlock) => void;
  onExportAttachment: (block: AttachmentBlock) => void;
  onOpenWikiPage?: (title: string) => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/* ------------------------- Text ------------------------- */

function TextBlockInner({
  block,
  onUpdate,
  onOpenWikiPage,
}: {
  block: TextBlock;
  onUpdate: BlockProps['onUpdate'];
  onOpenWikiPage?: (title: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (document.activeElement !== el && el.innerHTML !== block.html) {
      el.innerHTML = block.html;
    }
  }, [block.html]);

  const links = useMemo(() => extractWikiLinks(block.html || ''), [block.html]);
  const uniqueLinks = useMemo(() => {
    const seen = new Set<string>();
    return links.filter((l) => {
      const k = l.title.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [links]);

  return (
    <div className="nn-text-wrap">
      <div
        ref={ref}
        className={`nn-text${uniqueLinks.length ? ' has-links' : ''}`}
        contentEditable
        suppressContentEditableWarning
        spellCheck
        data-textblock={block.id}
        data-placeholder="Text schreiben… ([[Seitentitel]] verlinkt intern)"
        onInput={(e) => onUpdate({ html: e.currentTarget.innerHTML }, { history: false })}
        onBlur={(e) => onUpdate({ html: e.currentTarget.innerHTML }, { history: false })}
      />
      {uniqueLinks.length > 0 && (
        <div className="nn-wiki-links" contentEditable={false}>
          {uniqueLinks.slice(0, 5).map((l) => (
            <button
              key={l.title.toLowerCase()}
              type="button"
              className="nn-wiki-chip"
              title={`Interne Seite öffnen: ${l.title}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onOpenWikiPage?.(l.title);
              }}
            >
              ↗ {l.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------- Bild ------------------------- */

function ImageBlockInner({ block }: { block: ImageBlock }) {
  const url = getAssetUrl(block.assetId);
  if (!url) {
    return <div className="nn-block-missing">Bild nicht verfügbar</div>;
  }
  return <img className="nn-image" src={url} alt={block.alt ?? block.assetId} draggable={false} />;
}

/* ------------------------- Tabelle ------------------------- */

function TableBlockInner({ block, onUpdate }: { block: TableBlock; onUpdate: BlockProps['onUpdate'] }) {
  const rows = block.rows;
  const setCell = (r: number, c: number, value: string) => {
    const next = rows.map((row, ri) => (ri === r ? row.map((cell, ci) => (ci === c ? value : cell)) : row));
    onUpdate({ rows: next }, { history: false });
  };
  return (
    <div className="nn-table-wrap">
      <table className="nn-table">
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c}>
                  <input
                    className={`nn-cell${r === 0 ? ' head' : ''}`}
                    value={cell}
                    placeholder={r === 0 ? `Spalte ${c + 1}` : ''}
                    onChange={(e) => setCell(r, c, e.target.value)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------- Checkliste ------------------------- */

function ChecklistBlockInner({ block, onUpdate }: { block: ChecklistBlock; onUpdate: BlockProps['onUpdate'] }) {
  const items = block.items;
  const patchItem = (idx: number, patch: Partial<ChecklistItem>) => {
    const next = items.map((it, i) => {
      if (i !== idx) return it;
      const merged = { ...it, ...patch };
      if ('reminderAt' in patch) merged.reminderNotifiedAt = null;
      if (patch.done === true && merged.reminderAt != null) merged.reminderNotifiedAt = merged.reminderAt;
      return merged;
    });
    onUpdate({ items: next }, { history: false });
  };
  const update = (next: typeof items) => onUpdate({ items: next }, { history: false });
  return (
    <div className="nn-checklist">
      <input
        className="nn-check-title"
        value={block.title ?? ''}
        placeholder="Überschrift"
        onChange={(e) => onUpdate({ title: e.target.value }, { history: false })}
      />
      <div className="nn-check-items">
        {items.map((it, idx) => {
          const prio = priorityOf(it);
          const showMeta = !!it.text.trim() || !!it.priority || !!it.dueAt || !!it.reminderAt;
          return (
            <div className={`nn-check-item${it.done ? ' done' : ''} prio-${prio}`} key={it.id}>
              <div className="nn-check-main">
                <input
                  type="checkbox"
                  checked={it.done}
                  onChange={(e) => patchItem(idx, { done: e.target.checked })}
                  aria-label="Erledigt"
                />
                <input
                  className="nn-check-text"
                  value={it.text}
                  placeholder="Aufgabe…"
                  onChange={(e) => patchItem(idx, { text: e.target.value })}
                />
                <button
                  type="button"
                  className="nn-mini-btn nn-check-del"
                  title="Punkt löschen"
                  onClick={() => update(items.filter((_, i) => i !== idx))}
                >
                  <X size={13} />
                </button>
              </div>
              {showMeta && (
                <div className="nn-check-meta">
                  <span className={`nn-prio-dot prio-${prio}`} title={`Priorität: ${PRIORITY_LABELS[prio]}`} />
                  <select
                    className="nn-check-prio"
                    title="Priorität"
                    value={it.priority ?? 'medium'}
                    onChange={(e) => patchItem(idx, { priority: e.target.value as ChecklistItem['priority'] })}
                  >
                    <option value="low">Niedrig</option>
                    <option value="medium">Mittel</option>
                    <option value="high">Hoch</option>
                  </select>
                  <label className="nn-check-field" title="Fällig am">
                    <span>Fällig</span>
                    <input
                      type="date"
                      value={toDateInputValue(it.dueAt)}
                      onChange={(e) => patchItem(idx, { dueAt: fromDateInputValue(e.target.value) })}
                    />
                  </label>
                  <label className="nn-check-field" title="Erinnerung (Datum und Uhrzeit)">
                    <span>Erinnerung</span>
                    <input
                      type="datetime-local"
                      value={toDateTimeLocalValue(it.reminderAt)}
                      onChange={(e) => patchItem(idx, { reminderAt: fromDateTimeLocalValue(e.target.value) })}
                    />
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <button type="button" className="nn-mini-btn nn-check-add" onClick={() => update([...items, newChecklistItem('')])}>
        <Plus size={13} /> Punkt
      </button>
    </div>
  );
}

/* ------------------------- Anhang ------------------------- */

function AttachmentBlockInner({
  block,
  onExportAttachment,
}: {
  block: AttachmentBlock;
  onExportAttachment: BlockProps['onExportAttachment'];
}) {
  return (
    <div className="nn-attachment">
      <div className="nn-att-icon">📎</div>
      <div className="nn-att-info">
        <div className="nn-att-name" title={block.name}>
          {block.name}
        </div>
        <div className="nn-att-meta">{formatBytes(block.size)}</div>
      </div>
      <button
        type="button"
        className="n-btn sm"
        title="Anhang exportieren"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onExportAttachment(block);
        }}
      >
        <Download size={14} /> Öffnen
      </button>
    </div>
  );
}

/* ------------------------- Link ------------------------- */

function LinkBlockInner({
  block,
  allPages,
  onUpdate,
  onOpenLink,
}: {
  block: LinkBlock;
  allPages: { id: string; label: string }[];
  onUpdate: BlockProps['onUpdate'];
  onOpenLink: BlockProps['onOpenLink'];
}) {
  const hasTarget = !!(block.targetPageId || block.url);
  return (
    <div className="nn-link">
      <input
        className="nn-link-label"
        value={block.label}
        placeholder="Link-Beschriftung"
        onChange={(e) => onUpdate({ label: e.target.value }, { history: false })}
      />
      <select
        className="nn-link-select"
        value={block.targetPageId ?? ''}
        onChange={(e) => onUpdate({ targetPageId: e.target.value || undefined }, { history: false })}
      >
        <option value="">— Zielseite im Notizbuch —</option>
        {allPages.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
      <div className="nn-link-row">
        <input
          className="nn-link-url"
          value={block.url ?? ''}
          placeholder="oder https://…"
          onChange={(e) => onUpdate({ url: e.target.value || undefined }, { history: false })}
        />
        <button
          type="button"
          className="n-btn sm primary"
          disabled={!hasTarget}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onOpenLink(block);
          }}
        >
          <ExternalLink size={13} /> Öffnen
        </button>
      </div>
    </div>
  );
}

/* ------------------------- Rahmen mit Griffen ------------------------- */

export default function BlockView({
  block,
  scale,
  selected,
  selectable,
  allPages,
  onSelect,
  onUpdate,
  onBeginAction,
  onRemove,
  onDuplicate,
  onOpenLink,
  onExportAttachment,
  onOpenWikiPage,
}: BlockProps) {
  useAssetVersion();

  const startMove = (e: React.PointerEvent) => {
    if (!selectable || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect();
    onBeginAction();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { x: block.x, y: block.y, w: block.w, h: block.h };
    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      onUpdate(
        {
          x: clamp(orig.x + dx, 0, Math.max(0, PAGE_W - orig.w)),
          y: clamp(orig.y + dy, 0, Math.max(0, PAGE_H - orig.h)),
        },
        { history: false },
      );
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startResize = (e: React.PointerEvent) => {
    if (!selectable || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect();
    onBeginAction();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { w: block.w, h: block.h };
    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      onUpdate(
        {
          w: clamp(orig.w + dx, 80, PAGE_W - block.x),
          h: clamp(orig.h + dy, 40, PAGE_H - block.y),
        },
        { history: false },
      );
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const addTableRow = () => {
    if (block.type !== 'table') return;
    const cols = Math.max(1, block.rows[0]?.length ?? 3);
    onUpdate({ rows: [...block.rows.map((r) => [...r]), Array.from({ length: cols }, () => '')] });
  };
  const addTableCol = () => {
    if (block.type !== 'table') return;
    onUpdate({ rows: block.rows.map((r) => [...r, '']) });
  };
  const removeTableRow = () => {
    if (block.type !== 'table' || block.rows.length <= 1) return;
    onUpdate({ rows: block.rows.slice(0, -1) });
  };
  const removeTableCol = () => {
    if (block.type !== 'table' || (block.rows[0]?.length ?? 0) <= 1) return;
    onUpdate({ rows: block.rows.map((r) => r.slice(0, -1)) });
  };

  return (
    <div
      className={`nn-block type-${block.type}${selected ? ' selected' : ''}${selectable ? '' : ' disabled'}`}
      data-block-id={block.id}
      style={{ left: block.x, top: block.y, width: block.w, height: block.h }}
      onPointerDown={(e) => {
        if (!selectable) return;
        e.stopPropagation();
        if (!selected) onSelect();
      }}
    >
      {selectable && (
        <div className="nn-block-handle" onPointerDown={startMove} title="Verschieben">
          <GripHorizontal size={14} />
          <span className="nn-handle-label">
            {block.type === 'text'
              ? 'Text'
              : block.type === 'image'
                ? 'Bild'
                : block.type === 'table'
                  ? 'Tabelle'
                  : block.type === 'checklist'
                    ? 'Checkliste'
                    : block.type === 'attachment'
                      ? 'Anhang'
                      : 'Link'}
          </span>
          <span className="nn-handle-spacer" />
          <button
            type="button"
            className="nn-handle-btn"
            title="Duplizieren"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDuplicate();
            }}
          >
            <Copy size={13} />
          </button>
          <button
            type="button"
            className="nn-handle-btn danger"
            title="Block löschen"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
          >
            <Trash2 size={13} />
          </button>
        </div>
      )}

      <div className="nn-block-body">
        {block.type === 'text' && <TextBlockInner block={block} onUpdate={onUpdate} onOpenWikiPage={onOpenWikiPage} />}
        {block.type === 'image' && <ImageBlockInner block={block} />}
        {block.type === 'table' && <TableBlockInner block={block} onUpdate={onUpdate} />}
        {block.type === 'checklist' && <ChecklistBlockInner block={block} onUpdate={onUpdate} />}
        {block.type === 'attachment' && <AttachmentBlockInner block={block} onExportAttachment={onExportAttachment} />}
        {block.type === 'link' && (
          <LinkBlockInner block={block} allPages={allPages} onUpdate={onUpdate} onOpenLink={onOpenLink} />
        )}
      </div>

      {selectable && selected && block.type === 'table' && (
        <div className="nn-block-tools">
          <button type="button" className="nn-mini-btn" onPointerDown={(e) => e.stopPropagation()} onClick={addTableRow}>
            + Zeile
          </button>
          <button type="button" className="nn-mini-btn" onPointerDown={(e) => e.stopPropagation()} onClick={addTableCol}>
            + Spalte
          </button>
          <button
            type="button"
            className="nn-mini-btn"
            disabled={block.rows.length <= 1}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={removeTableRow}
          >
            − Zeile
          </button>
          <button
            type="button"
            className="nn-mini-btn"
            disabled={(block.rows[0]?.length ?? 0) <= 1}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={removeTableCol}
          >
            − Spalte
          </button>
        </div>
      )}

      {selectable && selected && (
        <div className="nn-block-resize" onPointerDown={startResize} title="Größe ändern" />
      )}
    </div>
  );
}
