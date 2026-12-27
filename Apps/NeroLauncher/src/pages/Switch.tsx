import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ExternalLink,
  FileText,
  FolderOpen,
  Info,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatBytes, host } from '@nero/platform';
import type { LauncherCtx } from '../ctx';
import { EmptyState, PageHead, SectionHead } from '../ui/Brand';
import * as api from '../launcher-api';
import {
  SOURCE_EXTENSIONS,
  convertFile,
  defaultTargetForExt,
  extensionOf,
  familyForExt,
  targetsForExt,
  lossNoteFor,
  FORMATS,
} from '../switch/convert';

interface SwitchResult {
  name: string;
  data: Uint8Array;
  mime: string;
  copied: boolean;
}

interface SwitchItem {
  id: number;
  file: File;
  name: string;
  ext: string;
  size: number;
  target: string;
  targets: string[];
  supported: boolean;
  status: 'idle' | 'busy' | 'done' | 'error';
  result?: SwitchResult;
  error?: string;
  savedPath?: string;
}

let nextId = 1;

function makeItem(file: File): SwitchItem {
  const ext = extensionOf(file.name);
  const supported = familyForExt(ext) !== null;
  const targets = targetsForExt(ext);
  return {
    id: nextId++,
    file,
    name: file.name,
    ext,
    size: file.size,
    target: defaultTargetForExt(ext),
    targets,
    supported,
    status: 'idle',
  };
}

function deltaLabel(before: number, after: number): string {
  if (!before || before === after) return 'gleiche Größe';
  const pct = Math.round(((after - before) / before) * 100);
  return pct < 0 ? `${Math.abs(pct)} % kleiner` : `${pct} % größer`;
}

export default function SwitchPage({ ctx }: { ctx: LauncherCtx }) {
  const [items, setItems] = useState<SwitchItem[]>([]);
  const [drag, setDrag] = useState(false);
  const [busyAll, setBusyAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemsRef = useRef<SwitchItem[]>(items);
  itemsRef.current = items;

  const accept = useMemo(() => SOURCE_EXTENSIONS.map((e) => `.${e}`).join(','), []);
  const converted = items.filter((i) => i.status === 'done' && i.result);
  const unsaved = converted.filter((i) => !i.savedPath);
  const busy = busyAll || items.some((i) => i.status === 'busy');

  function addFiles(list: FileList | File[] | null) {
    if (!list) return;
    const files = Array.from(list);
    if (!files.length) return;
    setItems((prev) => [...prev, ...files.map(makeItem)]);
  }

  function updateItem(id: number, patch: Partial<SwitchItem>) {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  }

  function removeItem(id: number) {
    setItems((prev) => prev.filter((i) => i.id !== id));
  }

  function setTarget(id: number, target: string) {
    updateItem(id, { target, status: 'idle', result: undefined, error: undefined, savedPath: undefined });
  }

  async function convertItem(id: number): Promise<void> {
    const item = itemsRef.current.find((i) => i.id === id);
    if (!item || !item.supported || !item.target) return;
    updateItem(id, { status: 'busy', error: undefined, savedPath: undefined });
    try {
      const bytes = new Uint8Array(await item.file.arrayBuffer());
      const res = await convertFile(item.name, bytes, item.target);
      updateItem(id, { status: 'done', result: { name: res.name, data: res.data, mime: res.mime, copied: res.copied } });
    } catch (e) {
      updateItem(id, { status: 'error', result: undefined, error: e instanceof Error ? e.message : String(e) });
    }
  }

  async function convertAll() {
    if (busy) return;
    setBusyAll(true);
    try {
      for (const it of itemsRef.current) {
        const current = itemsRef.current.find((x) => x.id === it.id);
        if (current && current.supported && current.target && current.status !== 'done') await convertItem(it.id);
      }
    } finally {
      setBusyAll(false);
    }
  }

  async function saveItem(id: number) {
    if (saving) return;
    const item = itemsRef.current.find((i) => i.id === id);
    if (!item?.result) return;
    setSaving(true);
    try {
      const res = await api.saveConvertedFile(item.result.name, item.result.data);
      if (res.ok && res.path) {
        updateItem(id, { savedPath: res.path });
        ctx.toast(`Gespeichert: ${res.path}`);
      } else if (res.error) {
        ctx.toast(res.error, 'err');
      }
    } finally {
      setSaving(false);
    }
  }

  async function saveAll() {
    if (saving) return;
    // Bereits einzeln gespeicherte Dateien nicht erneut schreiben (sonst Duplikate wie „Name (1).ext“).
    const pending = itemsRef.current.filter((i) => i.status === 'done' && i.result && !i.savedPath);
    if (!pending.length) return;
    setSaving(true);
    try {
      const res = await api.saveConvertedFiles(pending.map((i) => ({ name: i.result!.name, data: i.result!.data })));
      if (res.ok && res.saved) {
        const paths = new Map<number, string>();
        pending.forEach((it, i) => {
          const s = res.saved?.[i];
          if (s?.path) paths.set(it.id, s.path);
        });
        setItems((prev) => prev.map((i) => (paths.has(i.id) ? { ...i, savedPath: paths.get(i.id) } : i)));
        ctx.toast(`${res.saved.length} Datei(en) gespeichert in ${res.dir}`);
      } else if (res.error) {
        ctx.toast(res.error, 'err');
      }
    } finally {
      setSaving(false);
    }
  }

  async function openSaved(path: string) {
    const res = await api.openConvertedFile(path);
    if (!res.ok) ctx.toast(res.error || 'Datei konnte nicht geöffnet werden.', 'err');
  }

  async function revealSaved(path: string) {
    const res = await api.revealConvertedFile(path);
    if (!res.ok) ctx.toast(res.error || 'Ordner konnte nicht geöffnet werden.', 'err');
  }

  return (
    <div className="page switch-page">
      <PageHead
        kicker="NEROSWITCH"
        title="NeroSwitch – Datei-Konverter"
        description="Wandelt Dateien im Launcher um: Nero-Dateien in Word, Excel und PowerPoint sowie Dokumente, Tabellen, Präsentationen, Notizen und Bilder untereinander. Die Originale bleiben unverändert."
        actions={
          <>
            <button type="button" className="n-btn" disabled={busy} onClick={() => inputRef.current?.click()}>
              <Upload size={15} /> Dateien wählen
            </button>
            <button
              type="button"
              className="n-btn primary"
              disabled={busy || !items.some((i) => i.supported && i.status !== 'done')}
              onClick={() => void convertAll()}
            >
              {busyAll ? <RefreshCw size={15} className="n-spin" /> : <ArrowRightLeft size={15} />} Alle umwandeln
            </button>
          </>
        }
      />

      <div className="updates-meta n-panel">
        <div className="updates-meta-item">
          <FileText size={15} />
          <div>
            <span className="meta-label">In Office öffnen</span>
            <span className="n-small">
              .nerotext → .docx (Word), .nerotabelle → .xlsx (Excel), .neroslides → .pptx (PowerPoint), .neronotizen → .docx oder
              .html.
            </span>
          </div>
        </div>
        <div className="updates-meta-item">
          <ArrowRightLeft size={15} />
          <div>
            <span className="meta-label">Formate</span>
            <span className="n-small">
              Dokumente (NeroText, DOCX, ODT, RTF, HTML, TXT, MD), Tabellen (NeroTabelle, XLSX, ODS, CSV, TSV, JSON, XML),
              Präsentationen (NeroSlides, PPTX) und Bilder (PNG, JPG, WebP, BMP, GIF, NeroEdit-Projekte → PNG, JPG, WebP).
            </span>
          </div>
        </div>
        <div className="updates-meta-item">
          <Info size={15} />
          <div>
            <span className="meta-label">Grenzen (ehrlich)</span>
            <span className="n-small">
              Audio/Video, PDF, NeroCut, NeroPrint und unbekannte Endungen werden abgelehnt. Keine Umwandlung zwischen
              verschiedenen Formaten ist garantiert verlustfrei: Jede Zeile zeigt einen Hinweis, was das Zielformat nicht
              speichern kann (z. B. TXT/MD ohne Layout, PPTX ohne Animationen, JPEG/WebP verlustbehaftet). Gleiche Endung
              kopiert die Bytes unverändert.
            </span>
          </div>
        </div>
      </div>

      {!host.isDesktop && (
        <EmptyState icon={<Info size={22} />}>
          NeroSwitch läuft in der Windows-Version des Launchers. Im Browser werden Dateien nur heruntergeladen, ohne
          Ordnerauswahl.
        </EmptyState>
      )}

      <div
        className={`switch-drop ${drag ? 'drag' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          addFiles(e.dataTransfer.files);
        }}
      >
        <Upload size={24} />
        <strong>Dateien hierher ziehen oder klicken zum Auswählen</strong>
        <span className="n-small n-muted">Mehrere Dateien gleichzeitig möglich. Die Dateien werden nur lokal verarbeitet.</span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={accept}
          style={{ display: 'none' }}
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      <section>
        <SectionHead
          icon={<ArrowRightLeft size={16} />}
          title={`Dateien (${items.length})`}
          aside={
            unsaved.length > 0 ? (
              <button type="button" className="n-btn sm" disabled={saving} onClick={() => void saveAll()}>
                {saving ? <RefreshCw size={14} className="n-spin" /> : <Save size={14} />} Alle speichern ({unsaved.length})
              </button>
            ) : undefined
          }
        />
        {items.length === 0 ? (
          <EmptyState icon={<ArrowRightLeft size={22} />}>
            Noch keine Dateien. Wähle Dateien aus oder ziehe sie hierher – zum Beispiel eine .nerotabelle, um sie als .xlsx
            für Excel zu speichern.
          </EmptyState>
        ) : (
          <div className="switch-list n-panel">
            {items.map((item) => (
              <div key={item.id} className="switch-row">
                <span className="switch-icon">
                  <FileText size={18} />
                </span>
                <div className="switch-main">
                  <strong title={item.name}>{item.name}</strong>
                  <span className="n-small n-muted">
                    {item.supported
                      ? `${formatBytes(item.size)} · ${FORMATS[item.ext]?.label || item.ext.toUpperCase()}`
                      : `Endung .${item.ext || '?'} wird nicht unterstützt`}
                  </span>
                  {item.status === 'done' && item.result && (
                    <span className="n-small switch-ok">
                      <CheckCircle2 size={13} /> {item.result.name} · {formatBytes(item.result.data.length)} ·{' '}
                      {item.result.copied ? 'unverändert kopiert' : deltaLabel(item.size, item.result.data.length)} ·{' '}
                      {item.result.mime}
                    </span>
                  )}
                  {item.status === 'error' && (
                    <span className="n-small switch-err">
                      <AlertTriangle size={13} /> {item.error}
                    </span>
                  )}
                  {item.supported && item.target && lossNoteFor(item.ext, item.target) && (
                    <span className="n-small n-muted switch-warn">
                      <AlertTriangle size={13} /> Hinweis: {lossNoteFor(item.ext, item.target)}
                    </span>
                  )}
                  {item.savedPath && (
                    <span className="n-small n-muted switch-path" title={item.savedPath}>
                      Gespeichert: {item.savedPath}
                    </span>
                  )}
                </div>
                <div className="switch-actions">
                  {item.supported && (
                    <select
                      className="switch-select"
                      value={item.target}
                      disabled={item.status === 'busy'}
                      onChange={(e) => setTarget(item.id, e.target.value)}
                      aria-label={`Zielformat für ${item.name}`}
                    >
                      {item.targets.map((t) => (
                        <option key={t} value={t}>
                          → .{t} ({FORMATS[t]?.label || t.toUpperCase()})
                        </option>
                      ))}
                    </select>
                  )}
                  {item.supported && item.status !== 'done' && (
                    <button
                      type="button"
                      className="n-btn sm primary"
                      disabled={item.status === 'busy' || !item.target}
                      onClick={() => void convertItem(item.id)}
                    >
                      {item.status === 'busy' ? <RefreshCw size={13} className="n-spin" /> : <ArrowRightLeft size={13} />}{' '}
                      Umwandeln
                    </button>
                  )}
                  {item.status === 'done' && (
                    <>
                      {!item.savedPath && (
                        <button type="button" className="n-btn sm primary" disabled={saving} onClick={() => void saveItem(item.id)}>
                          <Save size={13} /> Speichern …
                        </button>
                      )}
                      {item.savedPath && (
                        <>
                          <button type="button" className="n-btn sm primary" onClick={() => void openSaved(item.savedPath!)}>
                            <ExternalLink size={13} /> Öffnen
                          </button>
                          <button type="button" className="n-btn sm ghost" onClick={() => void revealSaved(item.savedPath!)}>
                            <FolderOpen size={13} /> Im Ordner
                          </button>
                        </>
                      )}
                      <button type="button" className="n-btn sm ghost" onClick={() => void convertItem(item.id)} title="Erneut umwandeln">
                        <RefreshCw size={13} />
                      </button>
                    </>
                  )}
                  <button type="button" className="n-btn sm ghost" onClick={() => removeItem(item.id)} title="Entfernen" aria-label="Entfernen">
                    {item.supported ? <Trash2 size={13} /> : <X size={13} />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
