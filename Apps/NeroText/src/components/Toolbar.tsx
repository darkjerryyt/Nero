import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  BookOpen,
  FilePlus2,
  GitCompare,
  Image as ImageIcon,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  MessageSquarePlus,
  Minus,
  Palette,
  Redo2,
  Scissors,
  Search,
  Settings as SettingsIcon,
  Strikethrough,
  Table,
  Underline,
  Undo2,
} from 'lucide-react';
import type { ReactNode } from 'react';

export interface ToolbarState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  ul: boolean;
  ol: boolean;
  align: 'left' | 'center' | 'right' | 'justify' | '';
  block: string;
}

interface BtnProps {
  title: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
}

export function ToolBtn({ title, onClick, active, disabled, children }: BtnProps) {
  return (
    <button
      type="button"
      className={`n-btn icon sm${active ? ' active' : ''}`}
      title={title}
      aria-label={title}
      aria-pressed={active ? 'true' : undefined}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

interface Props {
  state: ToolbarState;
  trackChanges: boolean;
  commentCount: number;
  fontFamily: string;
  fontSize: string;
  lineHeight: string;
  color: string;
  onCommand: (cmd: string, value?: string) => void;
  onBlockStyle: (value: string) => void;
  onFontFamily: (value: string) => void;
  onFontSize: (value: string) => void;
  onLineHeight: (value: string) => void;
  onColor: (value: string) => void;
  onInsertTable: () => void;
  onInsertImage: () => void;
  onInsertHr: () => void;
  onInsertPageBreak: () => void;
  onInsertToc: () => void;
  onFind: () => void;
  onAddComment: () => void;
  onToggleTrackChanges: () => void;
  onNew: () => void;
  onOpen: () => void;
  onOpenSettings: () => void;
  onOpenAppearance: () => void;
}

const FONTS = ['Segoe UI', 'Calibri', 'Arial', 'Georgia', 'Times New Roman', 'Verdana', 'Tahoma', 'Courier New', 'Consolas'];
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72];
const STYLES: { value: string; label: string }[] = [
  { value: 'p', label: 'Normal' },
  { value: 'h1', label: 'Überschrift 1' },
  { value: 'h2', label: 'Überschrift 2' },
  { value: 'h3', label: 'Überschrift 3' },
  { value: 'blockquote', label: 'Zitat' },
  { value: 'pre', label: 'Code' },
];

export default function Toolbar(props: Props) {
  const { state, onCommand } = props;
  const blockValue = STYLES.some((s) => s.value === state.block) ? state.block : 'p';

  return (
    <>
      <div className="nero-titlebar n-titlebar">
        <div className="n-brand">
          <span className="n-logo">N</span>
          <span>NeroText</span>
          <span className="n-brand-sub">Textverarbeitung</span>
        </div>
        <div className="nero-titlebar-actions">
          <button type="button" className="n-btn sm" onClick={props.onNew} title="Neues Dokument (Strg+N)">
            <FilePlus2 size={14} /> <span className="hide-narrow">Neu</span>
          </button>
          <button type="button" className="n-btn sm" onClick={props.onOpen} title="Dokument öffnen (Strg+O)">
            <BookOpen size={14} /> <span className="hide-narrow">Öffnen</span>
          </button>
        </div>
      </div>

      <div className="n-toolbar nero-toolbar" role="toolbar" aria-label="Formatierung">
        <ToolBtn title="Rückgängig (Strg+Z)" onClick={() => onCommand('undo')}>
          <Undo2 size={15} />
        </ToolBtn>
        <ToolBtn title="Wiederholen (Strg+Y)" onClick={() => onCommand('redo')}>
          <Redo2 size={15} />
        </ToolBtn>
        <span className="n-sep" />

        <select
          className="n-select sm nero-select-style"
          title="Formatvorlage"
          value={blockValue}
          onChange={(e) => props.onBlockStyle(e.target.value)}
        >
          {STYLES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>

        <select
          className="n-select sm nero-select-font"
          title="Schriftart"
          value={props.fontFamily}
          onChange={(e) => props.onFontFamily(e.target.value)}
        >
          <option value="">Schriftart</option>
          {FONTS.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>

        <select
          className="n-select sm nero-select-size"
          title="Schriftgröße"
          value={props.fontSize}
          onChange={(e) => props.onFontSize(e.target.value)}
        >
          <option value="">Größe</option>
          {SIZES.map((s) => (
            <option key={s} value={String(s)}>
              {s}
            </option>
          ))}
        </select>

        <select
          className="n-select sm nero-select-line"
          title="Zeilenabstand"
          value={props.lineHeight}
          onChange={(e) => props.onLineHeight(e.target.value)}
        >
          <option value="">Abstand</option>
          <option value="1.0">1,0</option>
          <option value="1.15">1,15</option>
          <option value="1.5">1,5</option>
          <option value="2.0">2,0</option>
        </select>

        <span className="n-sep" />
        <ToolBtn title="Fett (Strg+B)" active={state.bold} onClick={() => onCommand('bold')}>
          <Bold size={15} />
        </ToolBtn>
        <ToolBtn title="Kursiv (Strg+I)" active={state.italic} onClick={() => onCommand('italic')}>
          <Italic size={15} />
        </ToolBtn>
        <ToolBtn title="Unterstrichen (Strg+U)" active={state.underline} onClick={() => onCommand('underline')}>
          <Underline size={15} />
        </ToolBtn>
        <ToolBtn title="Durchgestrichen" active={state.strike} onClick={() => onCommand('strikeThrough')}>
          <Strikethrough size={15} />
        </ToolBtn>

        <label className="nero-color-pick" title="Textfarbe">
          <span className="nero-color-swatch" style={{ background: props.color || '#e7f0ea' }} />
          <input
            type="color"
            value={/^#[0-9a-f]{6}$/i.test(props.color) ? props.color : '#000000'}
            onChange={(e) => props.onColor(e.target.value)}
            aria-label="Textfarbe"
          />
        </label>

        <span className="n-sep" />
        <ToolBtn title="Linksbündig" active={state.align === 'left'} onClick={() => onCommand('justifyLeft')}>
          <AlignLeft size={15} />
        </ToolBtn>
        <ToolBtn title="Zentriert" active={state.align === 'center'} onClick={() => onCommand('justifyCenter')}>
          <AlignCenter size={15} />
        </ToolBtn>
        <ToolBtn title="Rechtsbündig" active={state.align === 'right'} onClick={() => onCommand('justifyRight')}>
          <AlignRight size={15} />
        </ToolBtn>
        <ToolBtn title="Blocksatz" active={state.align === 'justify'} onClick={() => onCommand('justifyFull')}>
          <AlignJustify size={15} />
        </ToolBtn>

        <span className="n-sep" />
        <ToolBtn title="Aufzählung" active={state.ul} onClick={() => onCommand('insertUnorderedList')}>
          <List size={15} />
        </ToolBtn>
        <ToolBtn title="Nummerierung" active={state.ol} onClick={() => onCommand('insertOrderedList')}>
          <ListOrdered size={15} />
        </ToolBtn>
        <ToolBtn title="Einzug verkleinern" onClick={() => onCommand('outdent')}>
          <IndentDecrease size={15} />
        </ToolBtn>
        <ToolBtn title="Einzug vergrößern" onClick={() => onCommand('indent')}>
          <IndentIncrease size={15} />
        </ToolBtn>

        <span className="n-sep" />
        <ToolBtn title="Tabelle einfügen" onClick={props.onInsertTable}>
          <Table size={15} />
        </ToolBtn>
        <ToolBtn title="Bild einfügen" onClick={props.onInsertImage}>
          <ImageIcon size={15} />
        </ToolBtn>
        <ToolBtn title="Horizontale Linie" onClick={props.onInsertHr}>
          <Minus size={15} />
        </ToolBtn>
        <ToolBtn title="Seitenumbruch" onClick={props.onInsertPageBreak}>
          <Scissors size={15} />
        </ToolBtn>
        <ToolBtn title="Inhaltsverzeichnis einfügen/aktualisieren" onClick={props.onInsertToc}>
          <BookOpen size={15} />
        </ToolBtn>

        <span className="n-sep" />
        <ToolBtn title="Suchen und Ersetzen (Strg+F)" onClick={props.onFind}>
          <Search size={15} />
        </ToolBtn>
        <ToolBtn title="Kommentar hinzufügen" onClick={props.onAddComment}>
          <MessageSquarePlus size={15} />
          {props.commentCount > 0 && <span className="nero-btn-count">{props.commentCount}</span>}
        </ToolBtn>
        <ToolBtn
          title={props.trackChanges ? 'Änderungsverfolgung aktiv' : 'Änderungsverfolgung einschalten'}
          active={props.trackChanges}
          onClick={props.onToggleTrackChanges}
        >
          <GitCompare size={15} />
        </ToolBtn>
        <span className="n-grow" />
        <ToolBtn title="Design & Hintergrund" onClick={props.onOpenAppearance}>
          <Palette size={15} />
        </ToolBtn>
        <ToolBtn title="Einstellungen, Seite und Kopf-/Fußzeile" onClick={props.onOpenSettings}>
          <SettingsIcon size={15} />
        </ToolBtn>
      </div>
    </>
  );
}
