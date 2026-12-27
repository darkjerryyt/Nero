import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { AssetMap, Presentation, Slide, SlideTheme } from '../types';
import { effectiveSlideBackground, masterElementsForSlide, sectionGroups } from '../model';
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
  const groups = sectionGroups(pres);
  return (
    <aside className="slide-list">
      <div className="n-sidebar-head">
        <span>Folien ({pres.slides.length})</span>
      </div>
      <div className="slide-list-body">
        {groups.map((group) => (
          <div key={group.name ?? '__none'} className="slide-group">
            {group.name && (
              <div className="slide-group-head" title={`Abschnitt: ${group.name}`}>
                <span>{group.name}</span>
                <em>{group.items.length}</em>
              </div>
            )}
            {group.items.map(({ slide, index }) => (
              <button
                key={slide.id}
                className={`slide-thumb${index === currentSlide ? ' active' : ''}`}
                onClick={() => onSelect(index)}
                title={`Folie ${index + 1}${slide.section ? ` · ${slide.section}` : ''}`}
              >
                <span className="slide-thumb-no">{index + 1}</span>
                <div className="slide-thumb-frame">
                  <AutoSlide
                    slide={slide}
                    theme={pres.theme}
                    assets={assets}
                    masterElements={masterElementsForSlide(pres, index)}
                    background={effectiveSlideBackground(pres, slide)}
                  />
                </div>
              </button>
            ))}
          </div>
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
  onRenameSection,
}: {
  pres: Presentation;
  assets: AssetMap;
  currentSlide: number;
  onSelect: (index: number) => void;
  onMove: (from: number, to: number) => void;
  onDuplicate: (index: number) => void;
  onDelete: (index: number) => void;
  onAdd: () => void;
  onRenameSection?: (oldName: string, newName: string) => void;
}) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [editingSection, setEditingSection] = useState<string | null>(null);
  const [sectionDraft, setSectionDraft] = useState('');
  const groups = sectionGroups(pres);

  const commitSection = (oldName: string) => {
    const next = sectionDraft.trim();
    setEditingSection(null);
    if (next && next !== oldName) onRenameSection?.(oldName, next);
  };

  return (
    <div className="sorter-view">
      <div className="sorter-head">
        <div>
          <h2>Folienübersicht</h2>
          <p className="n-muted n-small">
            Klicken zum Bearbeiten · Ziehen zum Umsortieren · {pres.slides.length} Folien
            {groups.some((g) => g.name) ? ` · ${groups.filter((g) => g.name).length} Abschnitt(e)` : ''}
          </p>
        </div>
        <button className="n-btn primary" onClick={onAdd}>
          <Plus size={15} /> Neue Folie
        </button>
      </div>
      {groups.map((group) => (
        <section key={group.name ?? '__none'} className="sorter-section">
          <header className="sorter-section-head">
            {group.name && editingSection === group.name ? (
              <input
                className="n-input sorter-section-input"
                autoFocus
                value={sectionDraft}
                aria-label="Abschnitt umbenennen"
                onChange={(e) => setSectionDraft(e.target.value)}
                onBlur={() => commitSection(group.name!)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitSection(group.name!);
                  if (e.key === 'Escape') setEditingSection(null);
                }}
              />
            ) : (
              <h3>
                {group.name || 'Ohne Abschnitt'}
                <span className="n-badge">{group.items.length}</span>
              </h3>
            )}
            {group.name && onRenameSection && editingSection !== group.name && (
              <button
                className="n-btn icon sm ghost"
                title={`Abschnitt „${group.name}“ umbenennen`}
                onClick={() => {
                  setEditingSection(group.name);
                  setSectionDraft(group.name || '');
                }}
              >
                <Pencil size={13} />
              </button>
            )}
          </header>
          <div className="sorter-grid">
            {group.items.map(({ slide, index: i }) => (
              <div
                key={slide.id}
                className={`sorter-card${i === currentSlide ? ' active' : ''}${dragOver === i ? ' drag-over' : ''}`}
                draggable={editingSection === null}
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
                  <AutoSlide
                    slide={slide}
                    theme={pres.theme}
                    assets={assets}
                    masterElements={masterElementsForSlide(pres, i)}
                    background={effectiveSlideBackground(pres, slide)}
                  />
                </button>
              </div>
            ))}
          </div>
        </section>
      ))}
      <div className="sorter-add-row">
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
  const next = pres.slides[slideIndex + 1] ?? null;
  return (
    <div className="notes-view">
      <div className="notes-left">
        <div className="notes-head">
          <div>
            <h2>Notizen</h2>
            <p className="n-muted n-small">
              Folie {slideIndex + 1} von {total}
              {slide.section ? ` · ${slide.section}` : ''}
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
          <AutoSlide
            slide={slide}
            theme={pres.theme}
            assets={assets}
            masterElements={masterElementsForSlide(pres, slideIndex)}
            background={effectiveSlideBackground(pres, slide)}
          />
        </div>
        {next && (
          <div className="notes-next">
            <div className="n-small n-muted">Nächste Folie</div>
            <AutoSlide
              slide={next}
              theme={pres.theme}
              assets={assets}
              masterElements={masterElementsForSlide(pres, slideIndex + 1)}
              background={effectiveSlideBackground(pres, next)}
            />
          </div>
        )}
        <p className="n-muted n-small">
          Diese Notizen erscheinen in der Referentenansicht, als Untertitel im Präsentationsmodus und werden mit der Präsentation gespeichert.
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
