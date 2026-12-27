import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { escapeHtml } from '@nero/platform';
import { sanitizeHtml } from '../core/model';

function enableStyleWithCss(): void {
  try {
    (document.execCommand as unknown as (cmd: string, ui?: boolean, value?: unknown) => boolean)('styleWithCSS', false, true);
  } catch {
    /* ignore */
  }
}
import { markDeletedRange, markInsertedText } from '../core/trackChanges';

export interface EditorHandle {
  getEl(): HTMLElement | null;
  getHtml(): string;
  setHtml(html: string): void;
  focus(): void;
  exec(cmd: string, value?: string): void;
  insertHtml(html: string): void;
  restoreSelection(): void;
}

interface Props {
  trackChanges: boolean;
  readOnly?: boolean;
  onChange: () => void;
  onSelection: () => void;
}

const Editor = forwardRef<EditorHandle, Props>(function Editor(props, ref) {
  const elRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef(props.trackChanges);
  const changeRef = useRef(props.onChange);
  const selectionRef = useRef(props.onSelection);
  const lastRange = useRef<Range | null>(null);
  const readOnlyRef = useRef(!!props.readOnly);
  readOnlyRef.current = !!props.readOnly;
  trackRef.current = props.trackChanges;
  changeRef.current = props.onChange;
  selectionRef.current = props.onSelection;

  const getEl = () => elRef.current;

  const restoreSelection = () => {
    const el = elRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel) return;
    if (sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer)) return;
    const saved = lastRange.current;
    if (saved && el.contains(saved.startContainer) && el.contains(saved.endContainer)) {
      try {
        sel.removeAllRanges();
        sel.addRange(saved.cloneRange());
      } catch {
        /* ignore */
      }
    }
  };

  useImperativeHandle(ref, () => ({
    getEl,
    getHtml() {
      const el = elRef.current;
      if (!el) return '<p><br></p>';
      const hasContent = (el.textContent || '').trim().length > 0 || el.querySelector('img,table,hr,.nero-toc');
      if (!hasContent) return '<p><br></p>';
      return el.innerHTML;
    },
    setHtml(html: string) {
      const el = elRef.current;
      if (!el) return;
      el.innerHTML = html || '<p><br></p>';
      lastRange.current = null;
      enableStyleWithCss();
    },
    focus() {
      elRef.current?.focus();
    },
    restoreSelection,
    exec(cmd: string, value?: string) {
      const el = elRef.current;
      if (!el) return;
      restoreSelection();
      el.focus();
      try {
        enableStyleWithCss();
        document.execCommand(cmd, false, value as string | undefined);
      } catch (e) {
        console.warn('[NeroText] Befehl fehlgeschlagen', cmd, e);
      }
      changeRef.current();
      selectionRef.current();
    },
    insertHtml(html: string) {
      const el = elRef.current;
      if (!el) return;
      restoreSelection();
      el.focus();
      try {
        document.execCommand('insertHTML', false, html);
      } catch {
        el.insertAdjacentHTML('beforeend', html);
      }
      changeRef.current();
    },
  }));

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    if (!el.innerHTML.trim()) el.innerHTML = '<p><br></p>';
    enableStyleWithCss();

    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (el.contains(range.commonAncestorContainer)) {
        lastRange.current = range.cloneRange();
        selectionRef.current();
      }
    };

    const onBeforeInputNative = (ev: Event) => {
      if (readOnlyRef.current) {
        ev.preventDefault();
        return;
      }
      if (!trackRef.current) return;
      const e = ev as InputEvent;
      const type = e.inputType || '';
      if (type === 'insertText' || type === 'insertReplacementText') {
        const text = e.data ?? '';
        if (!text) return;
        e.preventDefault();
        markInsertedText(el, text);
        changeRef.current();
        return;
      }
      if (/^delete/.test(type)) {
        e.preventDefault();
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        const dir: 'backward' | 'forward' | 'selection' = !range.collapsed
          ? 'selection'
          : type.includes('Forward')
            ? 'forward'
            : 'backward';
        markDeletedRange(el, dir);
        changeRef.current();
      }
    };

    document.addEventListener('selectionchange', onSelectionChange);
    el.addEventListener('beforeinput', onBeforeInputNative);
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange);
      el.removeEventListener('beforeinput', onBeforeInputNative);
    };
  }, []);

  const handleInput = () => {
    if (props.readOnly) return;
    changeRef.current();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const el = elRef.current;
    if (!el) return;
    if (props.readOnly) {
      e.preventDefault();
      return;
    }
    const cd = e.clipboardData;
    if (!cd) return;
    e.preventDefault();
    const plain = cd.getData('text/plain') || '';
    if (trackRef.current) {
      if (plain) markInsertedText(el, plain);
      changeRef.current();
      return;
    }
    const html = cd.getData('text/html');
    let insert = '';
    if (html && html.trim()) {
      insert = sanitizeHtml(html);
      // Reiner Text in Block-Elementen, falls die Bereinigung nur Inline-Inhalt liefert
      if (!/<(p|h[1-6]|ul|ol|table|blockquote|pre|div)\b/i.test(insert)) {
        insert = `<p>${insert}</p>`;
      }
    } else {
      insert = plain
        .split(/\r?\n/)
        .map((line) => `<p>${escapeHtml(line) || '<br>'}</p>`)
        .join('');
    }
    if (!insert) return;
    el.focus();
    try {
      document.execCommand('insertHTML', false, insert);
    } catch {
      el.insertAdjacentHTML('beforeend', insert);
    }
    changeRef.current();
  };

  return (
    <div
      ref={elRef}
      className="nero-paper-content nero-editor"
      contentEditable={!props.readOnly}
      suppressContentEditableWarning
      spellCheck
      lang="de"
      role="textbox"
      aria-multiline="true"
      aria-label="Dokumentinhalt"
      onInput={handleInput}
      onPaste={handlePaste}
      onKeyUp={() => selectionRef.current()}
      onMouseUp={() => selectionRef.current()}
    />
  );
});

export default Editor;
