import { useState } from 'react';
import type { NeroSettings } from '@nero/platform';
import { Modal } from './Dialogs';
import {
  defaultPageBorder,
  defaultWatermark,
  documentSections,
  normalizeSectionSpec,
  type DocumentContent,
  type PageBorder,
  type PageBorderStyle,
  type PageFormat,
  type PageLayout,
  type SectionSpec,
  type Watermark,
} from '../core/model';

export interface DocumentSettingsDialogProps {
  settings: Pick<NeroSettings, 'userName' | 'theme' | 'accent' | 'autosaveSeconds'>;
  doc: DocumentContent;
  onSave: (
    globalPatch: Pick<NeroSettings, 'userName' | 'theme' | 'accent' | 'autosaveSeconds'>,
    docPatch: Partial<DocumentContent>,
  ) => void;
  onClose: () => void;
}

function clamp(v: number): number {
  return Math.min(80, Math.max(0, Number.isFinite(v) ? v : 20));
}

export function DocumentSettingsDialog(props: DocumentSettingsDialogProps) {
  const [tab, setTab] = useState<'design' | 'page' | 'decor'>('design');
  const [userName, setUserName] = useState(props.settings.userName);
  const [theme, setTheme] = useState(props.settings.theme);
  const [accent, setAccent] = useState(props.settings.accent);
  const [autosave, setAutosave] = useState(props.settings.autosaveSeconds);

  const [title, setTitle] = useState(props.doc.title);
  const [sections, setSections] = useState<SectionSpec[]>(() => documentSections(props.doc).map((s) => normalizeSectionSpec(s)));
  const [active, setActive] = useState(0);
  const [watermark, setWatermark] = useState<Watermark>({ ...defaultWatermark(), ...props.doc.watermark });
  const [background, setBackground] = useState(props.doc.background || '');
  const [border, setBorder] = useState<PageBorder>({ ...defaultPageBorder(), ...props.doc.pageBorder });

  const sec = sections[Math.min(active, sections.length - 1)] ?? sections[0];
  const updateSection = (patch: Partial<SectionSpec>) => {
    setSections((list) => list.map((s, i) => (i === active ? normalizeSectionSpec({ ...s, ...patch }) : s)));
  };
  const updatePage = (patch: Partial<PageLayout>) => updateSection({ page: { ...sec.page, ...patch } });
  const updateMargins = (side: keyof PageLayout['marginMm'], value: number) =>
    updateSection({ page: { ...sec.page, marginMm: { ...sec.page.marginMm, [side]: clamp(value) } } });

  const save = () => {
    const first = sections[0];
    const docPatch: Partial<DocumentContent> = {
      title: title.trim() || 'Unbenannt',
      page: first.page,
      header: first.header,
      footer: first.footer,
      showPageNumbers: first.showPageNumbers,
      columns: first.columns,
      firstPageHeader: first.firstPageHeader,
      differentFirstPage: first.differentFirstPage,
      sections: sections.slice(1).map((s) => normalizeSectionSpec(s)),
      watermark,
      background: /^#[0-9a-fA-F]{6}$/.test(background) ? background : '',
      pageBorder: border,
    };
    props.onSave(
      {
        userName: userName.trim(),
        theme,
        accent: /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : '#00FF00',
        autosaveSeconds: Math.min(600, Math.max(5, Number(autosave) || 20)),
      },
      docPatch,
    );
  };

  return (
    <Modal
      title="Einstellungen & Seiteneinrichtung"
      onClose={props.onClose}
      wide
      footer={
        <>
          <button type="button" className="n-btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button type="button" className="n-btn primary" onClick={save}>
            Übernehmen
          </button>
        </>
      }
    >
      <div className="n-tabs" style={{ margin: '-16px -18px 0', borderRadius: 0 }}>
        <button type="button" className={`n-tab${tab === 'design' ? ' active' : ''}`} onClick={() => setTab('design')}>
          Design &amp; Verhalten
        </button>
        <button type="button" className={`n-tab${tab === 'page' ? ' active' : ''}`} onClick={() => setTab('page')}>
          Seite, Abschnitte &amp; Spalten
        </button>
        <button type="button" className={`n-tab${tab === 'decor' ? ' active' : ''}`} onClick={() => setTab('decor')}>
          Wasserzeichen, Rahmen &amp; Hintergrund
        </button>
      </div>

      {tab === 'design' && (
        <div className="n-col" style={{ gap: 14 }}>
          <div className="nero-grid-2">
            <div className="n-field">
              <label htmlFor="nt-user">Ihr Name (für Kommentare)</label>
              <input id="nt-user" className="n-input" value={userName} onChange={(e) => setUserName(e.target.value)} placeholder="z. B. Alex" />
            </div>
            <div className="n-field">
              <label htmlFor="nt-theme">Design</label>
              <select id="nt-theme" className="n-select" value={theme} onChange={(e) => setTheme(e.target.value as NeroSettings['theme'])}>
                <option value="dark">Dunkel (Standard)</option>
                <option value="light">Hell</option>
                <option value="system">Wie Windows</option>
              </select>
            </div>
            <div className="n-field">
              <label htmlFor="nt-accent">Akzentfarbe</label>
              <div className="n-row">
                <input
                  id="nt-accent"
                  type="color"
                  value={accent}
                  onChange={(e) => setAccent(e.target.value)}
                  style={{ width: 46, height: 34, padding: 2, background: 'transparent', border: '1px solid var(--line2)', borderRadius: 8 }}
                />
                <span className="n-mono n-small">{accent.toUpperCase()}</span>
                <button type="button" className="n-btn sm" onClick={() => setAccent('#00FF00')}>
                  Standard #00FF00
                </button>
              </div>
            </div>
            <div className="n-field">
              <label htmlFor="nt-autosave">Automatisches Speichern (Sekunden)</label>
              <input id="nt-autosave" className="n-input" type="number" min={5} max={600} value={autosave} onChange={(e) => setAutosave(Number(e.target.value))} />
            </div>
          </div>
          <p className="n-muted n-small" style={{ margin: 0 }}>
            Alle Einstellungen gelten für das gesamte Nero-Ökosystem. Dokumente, Autosaves und Einstellungen bleiben lokal auf diesem Gerät.
          </p>
        </div>
      )}

      {tab === 'page' && (
        <div className="n-col" style={{ gap: 14 }}>
          <div className="n-field">
            <label htmlFor="nt-title">Dokumenttitel</label>
            <input id="nt-title" className="n-input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="n-card n-col" style={{ gap: 10 }}>
            <div className="n-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span className="n-label">Abschnitt:</span>
              {sections.map((_, i) => (
                <button key={i} type="button" className={`n-btn sm${active === i ? ' active' : ''}`} onClick={() => setActive(i)}>
                  Abschnitt {i + 1}
                </button>
              ))}
              <span className="n-small n-muted">{sections.length} Abschnitt(e) · neue Abschnitte über „Einfügen → Abschnittswechsel“</span>
            </div>
            <div className="nero-grid-3">
              <div className="n-field">
                <label htmlFor="nt-format">Seitenformat</label>
                <select
                  id="nt-format"
                  className="n-select"
                  value={sec.page.format}
                  onChange={(e) => updatePage({ format: e.target.value as PageFormat })}
                >
                  <option value="A4">A4 (210 × 297 mm)</option>
                  <option value="Letter">Letter (215,9 × 279,4 mm)</option>
                </select>
              </div>
              <div className="n-field">
                <label htmlFor="nt-orient">Ausrichtung</label>
                <select
                  id="nt-orient"
                  className="n-select"
                  value={sec.page.orientation}
                  onChange={(e) => updatePage({ orientation: e.target.value as PageLayout['orientation'] })}
                >
                  <option value="portrait">Hochformat</option>
                  <option value="landscape">Querformat</option>
                </select>
              </div>
              <div className="n-field">
                <label htmlFor="nt-columns">Spalten</label>
                <select id="nt-columns" className="n-select" value={sec.columns} onChange={(e) => updateSection({ columns: Number(e.target.value) })}>
                  <option value={1}>Eine Spalte</option>
                  <option value={2}>Zwei Spalten</option>
                  <option value={3}>Drei Spalten</option>
                </select>
              </div>
            </div>
            <div>
              <div className="n-label" style={{ marginBottom: 6 }}>
                Seitenränder (mm)
              </div>
              <div className="nero-grid-4">
                {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
                  <div className="n-field" key={side}>
                    <label htmlFor={`nt-m-${side}`}>{({ top: 'Oben', right: 'Rechts', bottom: 'Unten', left: 'Links' } as const)[side]}</label>
                    <input
                      id={`nt-m-${side}`}
                      className="n-input"
                      type="number"
                      min={0}
                      max={80}
                      value={sec.page.marginMm[side]}
                      onChange={(e) => updateMargins(side, Number(e.target.value))}
                    />
                  </div>
                ))}
              </div>
            </div>
            <div className="nero-grid-2">
              <div className="n-field">
                <label htmlFor="nt-header">Kopfzeile (Abschnitt {active + 1})</label>
                <textarea id="nt-header" className="n-textarea" rows={2} value={sec.header} onChange={(e) => updateSection({ header: e.target.value })} placeholder="z. B. Projektbericht 2026" />
              </div>
              <div className="n-field">
                <label htmlFor="nt-footer">Fußzeile (Abschnitt {active + 1})</label>
                <textarea id="nt-footer" className="n-textarea" rows={2} value={sec.footer} onChange={(e) => updateSection({ footer: e.target.value })} placeholder="z. B. Vertraulich" />
              </div>
            </div>
            <div className="nero-grid-2">
              <label className="n-row n-small" style={{ gap: 8 }}>
                <input type="checkbox" checked={sec.showPageNumbers} onChange={(e) => updateSection({ showPageNumbers: e.target.checked })} />
                Seitenzahlen in der Fußzeile anzeigen („Seite X von Y“)
              </label>
              <label className="n-row n-small" style={{ gap: 8 }}>
                <input type="checkbox" checked={sec.differentFirstPage} onChange={(e) => updateSection({ differentFirstPage: e.target.checked })} />
                Abweichende Kopfzeile auf der ersten Seite des Abschnitts
              </label>
            </div>
            {sec.differentFirstPage && (
              <div className="n-field">
                <label htmlFor="nt-first-header">Kopfzeile der ersten Seite (Abschnitt {active + 1}, leer = keine Kopfzeile)</label>
                <textarea id="nt-first-header" className="n-textarea" rows={2} value={sec.firstPageHeader} onChange={(e) => updateSection({ firstPageHeader: e.target.value })} />
              </div>
            )}
          </div>
          <p className="n-muted n-small" style={{ margin: 0 }}>
            Jeder Abschnitt hat eigenes Format, eigene Ränder, Spalten sowie Kopf- und Fußzeile. Die Vorschau und der PDF-Export stellen
            Abschnitte und Spalten einzeln dar; beim Druck über @page gilt das Format des ersten Abschnitts.
          </p>
        </div>
      )}

      {tab === 'decor' && (
        <div className="n-col" style={{ gap: 14 }}>
          <div className="n-card n-col" style={{ gap: 10 }}>
            <strong>Wasserzeichen</strong>
            <div className="nero-grid-3">
              <div className="n-field" style={{ gridColumn: '1 / span 2' }}>
                <label htmlFor="nt-wm-text">Text (leer = kein Wasserzeichen)</label>
                <input id="nt-wm-text" className="n-input" value={watermark.text} onChange={(e) => setWatermark({ ...watermark, text: e.target.value })} placeholder="z. B. VERTRAULICH, ENTWURF" />
              </div>
              <div className="n-field">
                <label htmlFor="nt-wm-color">Farbe</label>
                <input
                  id="nt-wm-color"
                  type="color"
                  value={watermark.color}
                  onChange={(e) => setWatermark({ ...watermark, color: e.target.value })}
                  style={{ width: 46, height: 32, padding: 2, background: 'transparent', border: '1px solid var(--line2)', borderRadius: 8 }}
                />
              </div>
            </div>
            <div className="n-field">
              <label htmlFor="nt-wm-opacity">Deckkraft: {Math.round(watermark.opacity * 100)} %</label>
              <input
                id="nt-wm-opacity"
                type="range"
                min={0.02}
                max={0.6}
                step={0.01}
                value={watermark.opacity}
                onChange={(e) => setWatermark({ ...watermark, opacity: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="n-card n-col" style={{ gap: 10 }}>
            <strong>Seitenhintergrund</strong>
            <div className="n-row" style={{ gap: 10 }}>
              <input
                type="color"
                aria-label="Hintergrundfarbe"
                value={background || '#ffffff'}
                onChange={(e) => setBackground(e.target.value)}
                style={{ width: 46, height: 32, padding: 2, background: 'transparent', border: '1px solid var(--line2)', borderRadius: 8 }}
              />
              <span className="n-small n-muted">{background ? background.toUpperCase() : 'Weiß (Standard)'}</span>
              {background && (
                <button type="button" className="n-btn sm ghost" onClick={() => setBackground('')}>
                  Auf Weiß zurücksetzen
                </button>
              )}
            </div>
          </div>

          <div className="n-card n-col" style={{ gap: 10 }}>
            <strong>Seitenrahmen</strong>
            <div className="nero-grid-3">
              <div className="n-field">
                <label htmlFor="nt-border-style">Stil</label>
                <select id="nt-border-style" className="n-select" value={border.style} onChange={(e) => setBorder({ ...border, style: e.target.value as PageBorderStyle })}>
                  <option value="none">Kein Rahmen</option>
                  <option value="line">Einfach</option>
                  <option value="double">Doppelt</option>
                  <option value="dashed">Gestrichelt</option>
                  <option value="dotted">Gepunktet</option>
                </select>
              </div>
              <div className="n-field">
                <label htmlFor="nt-border-color">Farbe</label>
                <input
                  id="nt-border-color"
                  type="color"
                  value={border.color}
                  onChange={(e) => setBorder({ ...border, color: e.target.value })}
                  style={{ width: 46, height: 32, padding: 2, background: 'transparent', border: '1px solid var(--line2)', borderRadius: 8 }}
                />
              </div>
              <div className="n-field">
                <label htmlFor="nt-border-width">Stärke (1–8)</label>
                <input
                  id="nt-border-width"
                  type="number"
                  min={1}
                  max={8}
                  className="n-input"
                  value={border.width}
                  onChange={(e) => setBorder({ ...border, width: Math.min(8, Math.max(1, Number(e.target.value) || 1)) })}
                />
              </div>
            </div>
          </div>
          <p className="n-muted n-small" style={{ margin: 0 }}>
            Wasserzeichen, Hintergrund und Seitenrahmen gelten für das gesamte Dokument und erscheinen in Vorschau und PDF-Export.
          </p>
        </div>
      )}
    </Modal>
  );
}
