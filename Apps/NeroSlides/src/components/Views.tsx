import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Plus,
  Trash2,
} from 'lucide-react';
import type { AssetMap, Presentation, Slide, SlideTheme } from '../types';
import { AutoSlide } from './SlideView';

/* ------------------------------------------------------------------ */
/* Linke Folienleiste                                                  */
/* ------------------------------------------------------------------ */

export function SlideList({
  pres,
  assets,
  currentSlide,
  onSelect,
  onAdd,
}: {
  pres: Presentation;
  assets: AssetMap;
  currentSlide: number;
  onSelect: (index: number) => void;
  onAdd: () => void;
}) {
  return (
    <aside className="slide-list">
      <div className="n-sidebar-head">
        <span>Folien ({pres.slides.length})</span>
      </div>
      <div className="slide-list-body">
        {pres.slides.map((slide, i) => (
          <button
            key={slide.id}
            className={`slide-thumb${i === currentSlide ? ' active' : ''}`}
            onClick={() => onSelect(i)}
            title={`Folie ${i + 1}`}
          >
            <span className="slide-thumb-no">{i + 1}</span>
            <div className="slide-thumb-frame">
              <AutoSlide slide={slide} theme={pres.theme} assets={assets} />
            </div>
          </button>
        ))}
        <button className="slide-add-btn" onClick={onAdd} title="Neue Folie nach der aktuellen">
          <Plus size={16} /> Neue Folie
        </button>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Folienübersicht (Sorter)                                            */
/* ------------------------------------------------------------------ */

export function SorterView({
  pres,
  assets,
  currentSlide,
  onSelect,
  onMove,
  onDuplicate,
  onDelete,
  onAdd,
}: {
  pres: Presentation;
  assets: AssetMap;
  currentSlide: number;
  onSelect: (index: number) => void;
  onMove: (from: number, to: number) => void;
  onDuplicate: (index: number) => void;
  onDelete: (index: number) => void;
  onAdd: () => void;
}) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  return (
    <div className="sorter-view">
      <div className="sorter-head">
        <div>
          <h2>Folienübersicht</h2>
          <p className="n-muted n-small">
            Klicken zum Bearbeiten · Ziehen zum Umsortieren · {pres.slides.length} Folien
          </p>
        </div>
        <button className="n-btn primary" onClick={onAdd}>
          <Plus size={15} /> Neue Folie
        </button>
      </div>
      <div className="sorter-grid">
        {pres.slides.map((slide, i) => (
          <div
            key={slide.id}
            className={`sorter-card${i === currentSlide ? ' active' : ''}${dragOver === i ? ' drag-over' : ''}`}
            draggable
            onDragStart={(e) => {
              setDragFrom(i);
              try {
                e.dataTransfer.setData('text/plain', String(i));
                e.dataTransfer.effectAllowed = 'move';
              } catch {
                /* ignore */
              }
            }}
            onDragEnd={() => {
              setDragFrom(null);
              setDragOver(null);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (dragFrom !== null && dragFrom !== i) setDragOver(i);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const from = dragFrom ?? Number(e.dataTransfer.getData('text/plain'));
              if (Number.isFinite(from) && from !== i) onMove(from, i);
              setDragFrom(null);
              setDragOver(null);
            }}
          >
            <div className="sorter-card-head">
              <span className="sorter-no">Folie {i + 1}</span>
              <div className="sorter-actions">
                <button
                  className="n-btn icon sm ghost"
                  title="Nach links"
                  disabled={i === 0}
                  onClick={() => onMove(i, i - 1)}
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  className="n-btn icon sm ghost"
                  title="Nach rechts"
                  disabled={i === pres.slides.length - 1}
                  onClick={() => onMove(i, i + 1)}
                >
                  <ChevronRight size={14} />
                </button>
                <button className="n-btn icon sm ghost" title="Duplizieren" onClick={() => onDuplicate(i)}>
                  <Copy size={14} />
                </button>
                <button className="n-btn icon sm ghost danger" title="Löschen" onClick={() => onDelete(i)}>
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
            <button
              className="sorter-thumb"
              onClick={() => onSelect(i)}
              title={`Folie ${i + 1} bearbeiten`}
            >
              <AutoSlide slide={slide} theme={pres.theme} assets={assets} />
            </button>
          </div>
        ))}
        <button className="sorter-add" onClick={onAdd}>
          <Plus size={22} />
          <span>Neue Folie</span>
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Notizen-Ansicht                                                     */
/* ------------------------------------------------------------------ */

export function NotesView({
  pres,
  assets,
  slideIndex,
  onSelectSlide,
  onNotesChange,
}: {
  pres: Presentation;
  assets: AssetMap;
  slideIndex: number;
  onSelectSlide: (index: number) => void;
  onNotesChange: (text: string) => void;
}) {
  const slide = pres.slides[slideIndex] ?? pres.slides[0];
  const total = pres.slides.length;
  if (!slide) return null;
  return (
    <div className="notes-view">
      <div className="notes-left">
        <div className="notes-head">
          <div>
            <h2>Notizen</h2>
            <p className="n-muted n-small">
              Folie {slideIndex + 1} von {total}
            </p>
          </div>
          <div className="n-row">
            <button
              className="n-btn icon sm"
              disabled={slideIndex === 0}
              onClick={() => onSelectSlide(slideIndex - 1)}
              title="Vorherige Folie"
            >
              <ChevronLeft size={15} />
            </button>
            <button
              className="n-btn icon sm"
              disabled={slideIndex >= total - 1}
              onClick={() => onSelectSlide(slideIndex + 1)}
              title="Nächste Folie"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
        <div className="notes-preview">
          <AutoSlide slide={slide} theme={pres.theme} assets={assets} />
        </div>
        <p className="n-muted n-small">
          Diese Notizen erscheinen in der Referentenansicht und werden mit der Präsentation gespeichert.
        </p>
      </div>
      <div className="notes-right">
        <label className="n-label" htmlFor="notes-textarea">
          Notizen für Vortragende
        </label>
        <textarea
          id="notes-textarea"
          className="n-textarea notes-textarea"
          value={slide.notes}
          placeholder="Stichpunkte, Sprechtext, Hinweise zur Folie …"
          onChange={(e) => onNotesChange(e.target.value)}
          spellCheck
        />
      </div>
    </div>
  );
}

export type { Slide, SlideTheme };
