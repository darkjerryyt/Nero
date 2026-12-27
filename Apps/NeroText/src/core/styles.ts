import type { CustomStyle, StyleProps } from './model';
import { localId } from './model';

/* ------------------------------------------------------------------ */
/* Formatvorlagen                                                      */
/* ------------------------------------------------------------------ */

export interface BuiltInStyle {
  id: string;
  name: string;
  /** HTML-Tag, auf das die Vorlage angewendet wird (p = Absatz mit eigenen Eigenschaften). */
  tag: 'p' | 'h1' | 'h2' | 'h3' | 'blockquote' | 'pre';
  description: string;
  props: StyleProps;
}

export const BUILT_IN_STYLES: BuiltInStyle[] = [
  {
    id: 'normal',
    name: 'Standard',
    tag: 'p',
    description: 'Fließtext, Calibri 11 pt',
    props: {},
  },
  {
    id: 'title',
    name: 'Titel',
    tag: 'p',
    description: 'Großer Dokumenttitel',
    props: { fontSize: '30px', fontWeight: 'bold', color: '#11261a', marginBottom: '10px', textAlign: 'center' },
  },
  {
    id: 'subtitle',
    name: 'Untertitel',
    tag: 'p',
    description: 'Untertitel unter dem Titel',
    props: { fontSize: '18px', fontStyle: 'italic', color: '#44564b', marginBottom: '18px', textAlign: 'center' },
  },
  {
    id: 'heading1',
    name: 'Überschrift 1',
    tag: 'h1',
    description: 'Hauptüberschrift (für Inhaltsverzeichnis)',
    props: { fontSize: '2em', fontWeight: 'bold' },
  },
  {
    id: 'heading2',
    name: 'Überschrift 2',
    tag: 'h2',
    description: 'Zwischenüberschrift (für Inhaltsverzeichnis)',
    props: { fontSize: '1.5em', fontWeight: 'bold' },
  },
  {
    id: 'heading3',
    name: 'Überschrift 3',
    tag: 'h3',
    description: 'Unterüberschrift (für Inhaltsverzeichnis)',
    props: { fontSize: '1.22em', fontWeight: 'bold' },
  },
  {
    id: 'quote',
    name: 'Zitat',
    tag: 'blockquote',
    description: 'Hervorgehobenes Zitat',
    props: { fontStyle: 'italic', color: '#444444' },
  },
  {
    id: 'code',
    name: 'Code',
    tag: 'pre',
    description: 'Monospace-Block',
    props: { fontFamily: 'Consolas, Courier New, monospace' },
  },
];

const PROP_TO_CSS: Record<keyof StyleProps, string> = {
  fontFamily: 'font-family',
  fontSize: 'font-size',
  fontWeight: 'font-weight',
  fontStyle: 'font-style',
  color: 'color',
  backgroundColor: 'background-color',
  textAlign: 'text-align',
  lineHeight: 'line-height',
  marginTop: 'margin-top',
  marginBottom: 'margin-bottom',
  marginLeft: 'margin-left',
  textDecoration: 'text-decoration',
  textTransform: 'text-transform',
};

const ALLOWED_PROPS = Object.keys(PROP_TO_CSS) as (keyof StyleProps)[];

/** Wandelt StyleProps in CSS-Eigenschaftsnamen um (nur bekannte, sichere Eigenschaften). */
export function stylePropsToCss(props: StyleProps): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ALLOWED_PROPS) {
    const value = props[key];
    if (typeof value !== 'string' || !value.trim()) continue;
    if (/[;{}<>]|expression|url\s*\(|javascript:/i.test(value)) continue;
    out[PROP_TO_CSS[key]] = value.trim();
  }
  return out;
}

/** Erzeugt eine eigene Absatzformatvorlage (validiert die Eigenschaften). */
export function createCustomStyle(name: string, props: StyleProps, basedOn?: string): CustomStyle {
  const cleanName = name.trim().slice(0, 60);
  if (!cleanName) throw new Error('Bitte einen Namen für die Formatvorlage eingeben.');
  const css = stylePropsToCss(props);
  const safeProps: StyleProps = {};
  for (const key of ALLOWED_PROPS) {
    const val = props[key];
    if (typeof val === 'string' && css[PROP_TO_CSS[key]]) (safeProps as Record<string, string>)[key] = val.trim();
  }
  return { id: localId('style'), name: cleanName, basedOn, props: safeProps };
}

/** Findet eine Formatvorlage (eingebaut oder eigene) nach ID. */
export function findStyle(id: string, custom: CustomStyle[] = []): BuiltInStyle | CustomStyle | null {
  return BUILT_IN_STYLES.find((s) => s.id === id) ?? custom.find((s) => s.id === id) ?? null;
}

/** Setzt die Eigenschaften einer Formatvorlage als Inline-Stile auf ein Blockelement. */
export function applyStylePropsToElement(el: HTMLElement, props: StyleProps): void {
  const css = stylePropsToCss(props);
  for (const [prop, value] of Object.entries(css)) {
    try {
      el.style.setProperty(prop, value);
    } catch {
      /* einzelne ungültige Werte überspringen */
    }
  }
}

/** Entfernt alle von Formatvorlagen gesetzten Eigenschaften von einem Blockelement. */
export function clearStylePropsFromElement(el: HTMLElement): void {
  for (const prop of Object.values(PROP_TO_CSS)) {
    try {
      el.style.removeProperty(prop);
    } catch {
      /* ignore */
    }
  }
  if (!el.getAttribute('style')) el.removeAttribute('style');
}

/** Liest die wichtigsten Inline-Eigenschaften eines Blocks (für „Format übernehmen“). */
export function captureStyleFromElement(el: HTMLElement | null): StyleProps {
  if (!el) return {};
  const out: StyleProps = {};
  const style = el.style;
  for (const key of ALLOWED_PROPS) {
    const cssName = PROP_TO_CSS[key];
    const value = style.getPropertyValue(cssName);
    if (value) (out as Record<string, string>)[key] = value;
  }
  return out;
}

export const STYLE_PRESET_COLORS = ['#11261a', '#44564b', '#0a7a00', '#0b57d0', '#b3261e', '#8a5a00', '#6a1b9a', '#00695c'];
