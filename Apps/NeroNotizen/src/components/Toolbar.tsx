import { useRef, useState } from 'react';
import {
  Bold,
  BookmarkPlus,
  Download,
  Eraser,
  GraduationCap,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Link2,
  ListChecks,
  MousePointer2,
  Paperclip,
  Pencil,
  Redo2,
  Save,
  Shapes,
  Table2,
  Type,
  Underline,
  Undo2,
} from 'lucide-react';
import { allPages, makeChecklistBlock, makeLinkBlock, makeTableBlock, makeTextBlock } from '../model/notebook';
import { currentNotebook, currentPage, useApp, type Tool } from '../model/store';
import type { ShapeKind } from '../model/types';
import { ExportDialog, StudyDialog, useDialogs } from './Dialogs';

const PEN_COLORS = ['#00FF00', '#E7F0EA', '#FF5D5D', '#5DB6FF', '#FFB020', '#B37BFF'];

const TOOLS: { id: Tool; label: string; icon: typeof Pencil }[] = [
  { id: 'select', label: 'Auswahl', icon: MousePointer2 },
  { id: 'pen', label: 'Stift', icon: Pencil },
  { id: 'highlighter', label: 'Textmarker', icon: Highlighter },
  { id: 'shape', label: 'Formen', icon: Shapes },
  { id: 'eraser', label: 'Radierer', icon: Eraser },
];

const SHAPE_OPTIONS: { id: ShapeKind; label: string }[] = [
  { id: 'line', label: 'Linie' },
  { id: 'arrow', label: 'Pfeil' },
  { id: 'rect', label: 'Rechteck' },
  { id: 'ellipse', label: 'Ellipse' },
];

function execFormat(cmd: string, value?: string): void {
  try {
    document.execCommand('styleWithCSS', false, 'true');
  } catch {
    /* ignore */
  }
  try {
    document.execCommand(cmd, false, value);
  } catch {
    /* ignore */
  }
}

function syncTextBlockFromDom(): void {
  const state = useApp.getState();
  if (!state.activePageId) return;
  const active = document.activeElement as HTMLElement | null;
  let el: HTMLElement | null = active && active.getAttribute('data-textblock') ? active : null;
  if (!el && state.selectedBlockId) {
    el = document.querySelector(`[data-textblock="${state.selectedBlockId}"]`) as HTMLElement | null;
  }
  if (!el) return;
  const blockId = el.getAttribute('data-textblock');
  if (!blockId) return;
  state.updateBlock(state.activePageId, blockId, { html: el.innerHTML }, { history: false });
}

function focusTextBlock(): HTMLElement | null {
  const state = useApp.getState();
  const active = document.activeElement as HTMLElement | null;
  if (active && active.getAttribute('data-textblock')) return active;
  if (!state.selectedBlockId) return null;
  const el = document.querySelector(`[data-textblock="${state.selectedBlockId}"]`) as HTMLElement | null;
  if (el) {
    el.focus();
    const sel = window.getSelection();
    if (sel && sel.rangeCount === 0) {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.addRange(range);
    }
  }
  return el;
}

export default function Toolbar() {
  const state = useApp();
  const page = currentPage(state);
  const notebook = currentNotebook(state);
  const dialogs = useDialogs();
  const selectedBlock = state.selectedBlockId ? page?.blocks.find((b) => b.id === state.selectedBlockId) ?? null : null;
  const [exportOpen, setExportOpen] = useState(false);
  const [studyOpen, setStudyOpen] = useState(false);
  const [fontSize, setFontSize] = useState('3');
  const colorRef = useRef<HTMLInputElement>(null);

  const applyCommand = (cmd: string, value?: string) => {
    focusTextBlock();
    execFormat(cmd, value);
    setTimeout(syncTextBlockFromDom, 0);
  };

  const insertOffset = () => {
    const n = page?.blocks.length ?? 0;
    return { x: 60 + (n % 6) * 26, y: 80 + (n % 8) * 32 };
  };

  const insertText = () => {
    const { x, y } = insertOffset();
    state.addBlock(makeTextBlock(x, y, '', 420, 140));
  };

  const insertTable = () => {
    const { x, y } = insertOffset();
    state.addBlock(makeTableBlock(x, y, 3, 3, ['Spalte 1', 'Spalte 2', 'Spalte 3'], 460, 170));
  };

  const insertChecklist = () => {
    const { x, y } = insertOffset();
    state.addBlock(makeChecklistBlock(x, y, 'Aufgaben', ['', '', ''], 340, 190));
  };

  const insertLink = () => {
    const pages = notebook ? allPages(notebook).map((p) => p.page.id).filter((id) => id !== page?.id) : [];
    const { x, y } = insertOffset();
    state.addBlock(makeLinkBlock(x, y, pages[0]));
  };

  const saveAsTemplate = async () => {
    if (!page) return;
    const name = await dialogs.askText({
      title: 'Aktuelle Seite als Vorlage speichern',
      label: 'Name der Vorlage',
      initial: page.title,
      okLabel: 'Vorlage speichern',
    });
    if (!name || !name.trim()) return;
    useApp.getState().saveCurrentPageAsTemplate(name.trim());
  };

  const showPenOptions = state.tool === 'pen' || state.tool === 'highlighter' || state.tool === 'shape';
  const flashcardCount = notebook?.flashcards?.length ?? 0;

  return (
    <div className="n-toolbar nn-toolbar">
      <div className="nn-tool-group" role="group" aria-label="Zeichenwerkzeuge">
        {TOOLS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              className={`n-btn sm${state.tool === t.id ? ' active' : ''}`}
              title={t.label}
              onClick={() => state.setTool(t.id)}
            >
              <Icon size={15} />
              <span className="nn-btn-label">{t.label}</span>
            </button>
          );
        })}
        {state.tool === 'shape' && (
          <select
            className="n-select nn-size-select"
            title="Form"
            aria-label="Form"
            value={state.shapeKind}
            onChange={(e) => state.setShapeKind(e.target.value as ShapeKind)}
          >
            {SHAPE_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        )}
      </div>

      {showPenOptions && (
        <>
          <div className="n-sep" />
          <div className="nn-pen-opts">
            {PEN_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`nn-swatch${state.penColor === c ? ' active' : ''}`}
                style={{ background: c }}
                title={`Farbe ${c}`}
                aria-label={`Farbe ${c}`}
                onClick={() => state.setPen(c)}
              />
            ))}
            <label className="nn-width-wrap" title="Strichstärke">
              <input
                type="range"
                min={1}
                max={24}
                step={1}
                value={state.penWidth}
                onChange={(e) => state.setPen(state.penColor, Number(e.target.value))}
                aria-label="Strichstärke"
              />
              <span className="nn-width-val">{state.penWidth}</span>
            </label>
          </div>
        </>
      )}

      <div className="n-sep" />

      <div className="nn-tool-group" role="group" aria-label="Einfügen">
        <button type="button" className="n-btn sm" title="Textblock einfügen" onClick={insertText}>
          <Type size={15} /> <span className="nn-btn-label">Text</span>
        </button>
        <button type="button" className="n-btn sm" title="Bild einfügen" onClick={() => void state.insertImage()}>
          <ImageIcon size={15} /> <span className="nn-btn-label">Bild</span>
        </button>
        <button type="button" className="n-btn sm" title="Tabelle einfügen" onClick={insertTable}>
          <Table2 size={15} /> <span className="nn-btn-label">Tabelle</span>
        </button>
        <button type="button" className="n-btn sm" title="Checkliste einfügen" onClick={insertChecklist}>
          <ListChecks size={15} /> <span className="nn-btn-label">Checkliste</span>
        </button>
        <button type="button" className="n-btn sm" title="Anhang einfügen" onClick={() => void state.insertAttachment()}>
          <Paperclip size={15} /> <span className="nn-btn-label">Anhang</span>
        </button>
        <button type="button" className="n-btn sm" title="Link einfügen" onClick={insertLink}>
          <Link2 size={15} /> <span className="nn-btn-label">Link</span>
        </button>
      </div>

      {selectedBlock?.type === 'text' && state.tool === 'select' && (
        <>
          <div className="n-sep" />
          <div className="nn-tool-group" role="group" aria-label="Textformatierung">
            <button
              type="button"
              className="n-btn icon sm"
              title="Fett"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyCommand('bold')}
            >
              <Bold size={15} />
            </button>
            <button
              type="button"
              className="n-btn icon sm"
              title="Kursiv"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyCommand('italic')}
            >
              <Italic size={15} />
            </button>
            <button
              type="button"
              className="n-btn icon sm"
              title="Unterstrichen"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyCommand('underline')}
            >
              <Underline size={15} />
            </button>
            <select
              className="n-select nn-size-select"
              title="Schriftgröße"
              value={fontSize}
              onChange={(e) => {
                setFontSize(e.target.value);
                applyCommand('fontSize', e.target.value);
              }}
            >
              <option value="1">XS</option>
              <option value="2">S</option>
              <option value="3">M</option>
              <option value="4">L</option>
              <option value="5">XL</option>
              <option value="6">XXL</option>
              <option value="7">XXXL</option>
            </select>
            <label className="nn-textcolor" title="Textfarbe">
              <span className="nn-textcolor-dot" />
              <input
                ref={colorRef}
                type="color"
                className="nn-color-input sm"
                defaultValue="#e7f0ea"
                aria-label="Textfarbe"
                onChange={(e) => applyCommand('foreColor', e.target.value)}
              />
            </label>
            <button
              type="button"
              className="n-btn icon sm"
              title="Textmarker-Farbe"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyCommand('hiliteColor', 'rgba(0,255,0,0.28)')}
            >
              <Highlighter size={14} />
            </button>
          </div>
        </>
      )}

      <div className="nn-tool-spacer" />

      <div className="nn-tool-group" role="group" aria-label="Lernen, Vorlagen, Verlauf und Datei">
        <button
          type="button"
          className="n-btn sm"
          title="Lernkarten und Lernmodus"
          onClick={() => setStudyOpen(true)}
        >
          <GraduationCap size={15} /> <span className="nn-btn-label">Lernkarten</span>
          {flashcardCount > 0 && <span className="nn-tool-count">{flashcardCount}</span>}
        </button>
        <button
          type="button"
          className="n-btn sm"
          title="Aktuelle Seite als eigene Vorlage speichern"
          disabled={!page}
          onClick={() => void saveAsTemplate()}
        >
          <BookmarkPlus size={15} /> <span className="nn-btn-label">Vorlage</span>
        </button>
        <button
          type="button"
          className="n-btn icon sm"
          title="Rückgängig (Strg+Z)"
          disabled={!state.history.length}
          onClick={() => state.undo()}
        >
          <Undo2 size={15} />
        </button>
        <button
          type="button"
          className="n-btn icon sm"
          title="Wiederholen (Strg+Y)"
          disabled={!state.future.length}
          onClick={() => state.redo()}
        >
          <Redo2 size={15} />
        </button>
        <button type="button" className="n-btn sm" title="Exportieren" onClick={() => setExportOpen(true)}>
          <Download size={15} /> <span className="nn-btn-label">Export</span>
        </button>
        <button
          type="button"
          className="n-btn sm primary"
          title="Notizbuch als Datei speichern (Strg+S)"
          disabled={state.saving}
          onClick={() => void state.saveNotebookAs()}
        >
          <Save size={15} /> <span className="nn-btn-label">Speichern</span>
        </button>
      </div>

      {exportOpen && <ExportDialog onClose={() => setExportOpen(false)} />}
      {studyOpen && <StudyDialog onClose={() => setStudyOpen(false)} />}
    </div>
  );
}
