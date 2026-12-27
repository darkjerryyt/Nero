import { APPS } from '/apps-meta.js';

const grid = document.getElementById('app-grid');
const sourceUrl = document.getElementById('source-url');
const copyBtn = document.getElementById('copy-url');
const countChip = document.getElementById('count-chip');
const updatedAt = document.getElementById('updated-at');

const manifestUrl = `${location.origin}/updates.json`;
sourceUrl.textContent = manifestUrl;

copyBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(manifestUrl);
    copyBtn.textContent = 'Kopiert ✓';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(sourceUrl);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    copyBtn.textContent = 'Adresse markiert';
  }
  setTimeout(() => (copyBtn.textContent = 'Adresse kopieren'), 1800);
});

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(ts) {
  const n = Number(ts);
  if (!n) return '–';
  try {
    return new Date(n).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return new Date(n).toLocaleString();
  }
}

function render(apps) {
  grid.textContent = '';
  const byId = new Map(apps.map((a) => [a.appId, a]));
  countChip.textContent = `${byId.size} veröffentlichte${byId.size === 1 ? 's' : ''} Update${byId.size === 1 ? '' : 's'}`;
  const newest = apps.reduce((max, a) => Math.max(max, Number(a.uploadedAt) || 0), 0);
  updatedAt.textContent = newest ? `Zuletzt aktualisiert: ${formatDate(newest)}` : 'Noch keine Updates veröffentlicht';

  for (const app of APPS) {
    const entry = byId.get(app.id);
    const card = el('article', `card${entry ? ' has-update' : ''}`);

    const head = el('div', 'card-head');
    const glyph = el('span', 'glyph', app.glyph);
    glyph.style.background = app.accent;
    head.appendChild(glyph);
    const title = el('div', 'card-title');
    title.appendChild(el('strong', '', app.name));
    title.appendChild(el('span', '', app.id));
    head.appendChild(title);
    card.appendChild(head);

    card.appendChild(el('p', '', app.description));

    if (entry) {
      const meta = el('div', 'card-meta');
      const item = (label, value, mono) => {
        const box = el('div');
        box.appendChild(el('span', 'label', label));
        box.appendChild(el('span', `value${mono ? ' mono' : ''}`, value));
        return box;
      };
      meta.appendChild(item('Version', `v${entry.version}`));
      meta.appendChild(item('Größe', formatBytes(entry.size)));
      meta.appendChild(item('Veröffentlicht', formatDate(entry.uploadedAt)));
      meta.appendChild(item('SHA-256', entry.sha256 ? `${entry.sha256.slice(0, 12)}…${entry.sha256.slice(-8)}` : '–', true));
      card.appendChild(meta);

      if (entry.notes) card.appendChild(el('div', 'notes', entry.notes));
      if (entry.previous) card.appendChild(el('div', 'notes', `Vorherige Version v${entry.previous.version} bleibt für Rollback verfügbar.`));

      const actions = el('div', 'card-actions');
      const dl = el('a', 'btn primary', 'Herunterladen');
      dl.href = entry.url || `/files/${encodeURIComponent(entry.file)}`;
      dl.setAttribute('download', entry.file || '');
      actions.appendChild(dl);
      actions.appendChild(el('span', 'badge ok', 'Für Launcher'));
      card.appendChild(actions);
    } else {
      const meta = el('div', 'card-meta');
      const box = el('div');
      box.appendChild(el('span', 'label', 'Status'));
      box.appendChild(el('span', 'value', 'Noch kein Update veröffentlicht'));
      meta.appendChild(box);
      card.appendChild(meta);
    }
    grid.appendChild(card);
  }
}

async function load() {
  try {
    const res = await fetch('/updates.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    render(Array.isArray(data.apps) ? data.apps : []);
  } catch (e) {
    grid.textContent = '';
    grid.appendChild(el('div', 'alert err', `Updates konnten nicht geladen werden: ${e instanceof Error ? e.message : String(e)}`));
  }
}

void load();
