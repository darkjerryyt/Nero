import { useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { FilterId, FilterParams } from '../core/filters';
import type { NeroSettings } from '@nero/platform';

function Shell({ title, children, footer, onClose }: { title: string; children: ReactNode; footer: ReactNode; onClose: () => void }) {
  return (
    <div className="n-backdrop" onClick={onClose}>
      <div className="n-dialog ed-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="n-dialog-head">
          <span>{title}</span>
          <button type="button" className="n-btn icon ghost sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="n-dialog-body">{children}</div>
        <div className="n-dialog-foot">{footer}</div>
      </div>
    </div>
  );
}

export type NewDocBackground = 'white' | 'transparent' | 'fg' | 'bg';

export function NewDocDialog({
  onCancel,
  onCreate,
}: {
  onCancel: () => void;
  onCreate: (w: number, h: number, bg: NewDocBackground) => void;
}) {
  const [w, setW] = useState(1280);
  const [h, setH] = useState(720);
  const [bg, setBg] = useState<NewDocBackground>('white');
  const presets: [string, number, number][] = [
    ['HD 1280 × 720', 1280, 720],
    ['Full HD 1920 × 1080', 1920, 1080],
    ['Quadrat 1080 × 1080', 1080, 1080],
    ['Hochformat 1080 × 1920', 1080, 1920],
    ['Klein 800 × 600', 800, 600],
    ['A4 (300 dpi) 2480 × 3508', 2480, 3508],
  ];
  return (
    <Shell
      title="Neues Bild"
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="n-btn" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" className="n-btn primary" onClick={() => onCreate(w, h, bg)}>
            Erstellen
          </button>
        </>
      }
    >
      <div className="ed-form">
        <div className="n-row">
          <div className="n-field">
            <label htmlFor="new-w">Breite (Pixel)</label>
            <input id="new-w" className="n-input" type="number" min={1} max={8192} value={w} onChange={(e) => setW(Number(e.target.value))} />
          </div>
          <div className="n-field">
            <label htmlFor="new-h">Höhe (Pixel)</label>
            <input id="new-h" className="n-input" type="number" min={1} max={8192} value={h} onChange={(e) => setH(Number(e.target.value))} />
          </div>
        </div>
        <div className="n-field">
          <label>Vorlagen</label>
          <div className="ed-preset-grid">
            {presets.map(([label, pw, ph]) => (
              <button
                key={label}
                type="button"
                className="n-btn sm"
                onClick={() => {
                  setW(pw);
                  setH(ph);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="n-field">
          <label htmlFor="new-bg">Hintergrund</label>
          <select id="new-bg" className="n-select" value={bg} onChange={(e) => setBg(e.target.value as NewDocBackground)}>
            <option value="white">Weiß</option>
            <option value="transparent">Transparent</option>
            <option value="fg">Vordergrundfarbe</option>
            <option value="bg">Hintergrundfarbe</option>
          </select>
        </div>
      </div>
    </Shell>
  );
}

export function ResizeDialog({
  width,
  height,
  onCancel,
  onApply,
}: {
  width: number;
  height: number;
  onCancel: () => void;
  onApply: (w: number, h: number) => void;
}) {
  const [w, setW] = useState(width);
  const [h, setH] = useState(height);
  const [lock, setLock] = useState(true);
  const ratio = width / Math.max(1, height);
  function changeW(v: number) {
    setW(v);
    if (lock && v > 0) setH(Math.max(1, Math.round(v / ratio)));
  }
  function changeH(v: number) {
    setH(v);
    if (lock && v > 0) setW(Math.max(1, Math.round(v * ratio)));
  }
  return (
    <Shell
      title="Bildgröße ändern"
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="n-btn" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" className="n-btn primary" onClick={() => onApply(w, h)}>
            Übernehmen
          </button>
        </>
      }
    >
      <div className="ed-form">
        <div className="n-row">
          <div className="n-field">
            <label htmlFor="resize-w">Breite (Pixel)</label>
            <input id="resize-w" className="n-input" type="number" min={1} max={8192} value={w} onChange={(e) => changeW(Number(e.target.value))} />
          </div>
          <div className="n-field">
            <label htmlFor="resize-h">Höhe (Pixel)</label>
            <input id="resize-h" className="n-input" type="number" min={1} max={8192} value={h} onChange={(e) => changeH(Number(e.target.value))} />
          </div>
        </div>
        <label className="ed-check">
          <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} /> Seitenverhältnis beibehalten ({width} × {height})
        </label>
        <p className="n-small n-muted">Alle Ebenen werden bilinear skaliert. Eine vorhandene Auswahl wird aufgehoben.</p>
      </div>
    </Shell>
  );
}

const FILTERS: { id: FilterId; label: string }[] = [
  { id: 'brightness', label: 'Helligkeit & Kontrast' },
  { id: 'grayscale', label: 'Graustufen' },
  { id: 'sepia', label: 'Sepia' },
  { id: 'invert', label: 'Farben invertieren' },
  { id: 'threshold', label: 'Schwellenwert' },
  { id: 'blur', label: 'Weichzeichnen (Box-Blur)' },
  { id: 'sharpen', label: 'Schärfen' },
  { id: 'pixelate', label: 'Verpixeln' },
];

export function FilterDialog({ onCancel, onApply }: { onCancel: () => void; onApply: (id: FilterId, params: FilterParams) => void }) {
  const [id, setId] = useState<FilterId>('brightness');
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(20);
  const [radius, setRadius] = useState(4);
  const [amount, setAmount] = useState(0.8);
  const [level, setLevel] = useState(128);
  const [size, setSize] = useState(8);
  const params: FilterParams = { brightness, contrast, radius, amount, level, size };
  return (
    <Shell
      title="Filter & Anpassungen"
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="n-btn" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" className="n-btn primary" onClick={() => onApply(id, params)}>
            Anwenden
          </button>
        </>
      }
    >
      <div className="ed-form">
        <div className="n-field">
          <label htmlFor="filter-id">Filter</label>
          <select id="filter-id" className="n-select" value={id} onChange={(e) => setId(e.target.value as FilterId)}>
            {FILTERS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
        {id === 'brightness' && (
          <>
            <label className="ed-opt">
              Helligkeit <input type="range" min={-100} max={100} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} />
              <span className="n-mono n-small">{brightness}</span>
            </label>
            <label className="ed-opt">
              Kontrast <input type="range" min={-100} max={100} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} />
              <span className="n-mono n-small">{contrast}</span>
            </label>
          </>
        )}
        {id === 'blur' && (
          <label className="ed-opt">
            Radius <input type="range" min={1} max={30} value={radius} onChange={(e) => setRadius(Number(e.target.value))} />
            <span className="n-mono n-small">{radius} px</span>
          </label>
        )}
        {id === 'sharpen' && (
          <label className="ed-opt">
            Stärke <input type="range" min={0} max={2} step={0.1} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
            <span className="n-mono n-small">{amount.toFixed(1)}</span>
          </label>
        )}
        {id === 'threshold' && (
          <label className="ed-opt">
            Schwellenwert <input type="range" min={0} max={255} value={level} onChange={(e) => setLevel(Number(e.target.value))} />
            <span className="n-mono n-small">{level}</span>
          </label>
        )}
        {id === 'pixelate' && (
          <label className="ed-opt">
            Blockgröße <input type="range" min={2} max={40} value={size} onChange={(e) => setSize(Number(e.target.value))} />
            <span className="n-mono n-small">{size} px</span>
          </label>
        )}
        <p className="n-small n-muted">
          Der Filter wirkt auf die aktive Ebene. Ist eine Auswahl aktiv, wird nur der ausgewählte Bereich verändert. Rückgängig mit Strg+Z.
        </p>
      </div>
    </Shell>
  );
}

export function SettingsDialog({
  initial,
  onCancel,
  onSave,
}: {
  initial: NeroSettings;
  onCancel: () => void;
  onSave: (patch: Partial<NeroSettings>) => void;
}) {
  const [theme, setTheme] = useState<NeroSettings['theme']>(initial.theme);
  const [accent, setAccent] = useState(initial.accent);
  const [autosave, setAutosave] = useState(initial.autosaveSeconds);
  const [name, setName] = useState(initial.userName);
  return (
    <Shell
      title="Einstellungen"
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="n-btn" onClick={onCancel}>
            Abbrechen
          </button>
          <button
            type="button"
            className="n-btn primary"
            onClick={() =>
              onSave({
                theme,
                accent,
                autosaveSeconds: Math.min(600, Math.max(5, Number(autosave) || 20)),
                userName: name.trim(),
              })
            }
          >
            Speichern
          </button>
        </>
      }
    >
      <div className="ed-form">
        <div className="n-field">
          <label htmlFor="ed-name">Anzeigename</label>
          <input id="ed-name" className="n-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Dein Name" />
        </div>
        <div className="n-field">
          <label htmlFor="ed-theme">Theme</label>
          <select id="ed-theme" className="n-select" value={theme} onChange={(e) => setTheme(e.target.value as NeroSettings['theme'])}>
            <option value="dark">Dunkel</option>
            <option value="light">Hell</option>
            <option value="system">System</option>
          </select>
        </div>
        <div className="n-field">
          <label htmlFor="ed-accent">Akzentfarbe</label>
          <div className="n-row">
            <input id="ed-accent" type="color" className="ed-color-input" value={accent} onChange={(e) => setAccent(e.target.value.toUpperCase())} />
            <span className="n-mono n-small n-muted">{accent}</span>
          </div>
        </div>
        <div className="n-field">
          <label htmlFor="ed-autosave">Auto-Speichern (Sekunden)</label>
          <input id="ed-autosave" className="n-input" type="number" min={5} max={600} value={autosave} onChange={(e) => setAutosave(Number(e.target.value))} />
        </div>
        <p className="n-small n-muted">Die Einstellungen gelten über NeroEdit hinaus für alle Nero-Anwendungen auf diesem Gerät.</p>
      </div>
    </Shell>
  );
}

const SHORTCUTS: [string, string][] = [
  ['V / M / L / W', 'Verschieben / Rechteckauswahl / Lasso / Zauberstab'],
  ['B / P / E', 'Pinsel / Bleistift / Radierer'],
  ['G / S / I', 'Farbeimer / Verlauf / Pipette'],
  ['T / U / O / N', 'Text / Rechteck / Ellipse / Linie'],
  ['C / H', 'Zuschneiden / Hand (verschieben)'],
  ['X', 'Vorder- und Hintergrundfarbe tauschen'],
  ['[ / ]', 'Werkzeuggröße verkleinern / vergrößern'],
  ['Strg+Z / Strg+Y', 'Rückgängig / Wiederholen'],
  ['Strg+S / Strg+O / Strg+E', 'Speichern (.neroedit) / Öffnen / PNG exportieren'],
  ['Strg+A / Strg+D', 'Alles auswählen / Auswahl aufheben'],
  ['Strg+Umschalt+I', 'Auswahl umkehren'],
  ['Strg+C / Strg+X / Strg+V', 'Kopieren / Ausschneiden / Einfügen'],
  ['Entf / Rücktaste', 'Auswahl löschen'],
  ['Strg+0 / Strg+1', 'Einpassen / 100 %'],
  ['Strg+Mausrad, Strg+= / Strg+-', 'Zoomen'],
  ['Leertaste + Ziehen', 'Ansicht verschieben'],
  ['Esc', 'Auswahl aufheben / laufende Aktion abbrechen'],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Shell
      title="Tastenkürzel & Hilfe"
      onClose={onClose}
      footer={
        <button type="button" className="n-btn primary" onClick={onClose}>
          Schließen
        </button>
      }
    >
      <div className="ed-shortcuts">
        {SHORTCUTS.map(([k, d]) => (
          <div key={k} className="ed-shortcut-row">
            <span className="n-mono ed-kbd">{k}</span>
            <span className="n-small">{d}</span>
          </div>
        ))}
        <p className="n-small n-muted">
          NeroEdit speichert Projekte im offenen Format .neroedit (ZIP mit Ebenen-Metadaten und RGBA-Bilddaten). PNG-, JPG- und PDF-Export
          sowie Autosave und Verlauf sind in Nero Launcher und der gemeinsamen Nero-Plattform integriert.
        </p>
      </div>
    </Shell>
  );
}

export function RecoveryDialog({ name, onRestore, onDiscard }: { name: string; onRestore: () => void; onDiscard: () => void }) {
  return (
    <Shell
      title="Automatische Sicherung gefunden"
      onClose={onDiscard}
      footer={
        <>
          <button type="button" className="n-btn" onClick={onDiscard}>
            Verwerfen
          </button>
          <button type="button" className="n-btn primary" onClick={onRestore}>
            Wiederherstellen
          </button>
        </>
      }
    >
      <p className="n-small" style={{ margin: 0 }}>
        Für „{name}“ liegt eine automatische Sicherung vor, die nicht gespeichert wurde. Möchtest du sie wiederherstellen?
      </p>
    </Shell>
  );
}
