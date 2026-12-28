'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const electron = require('electron');

const DEFAULT_SETTINGS = {
  bufferSeconds: 30,
  resolution: '1080p',
  fps: 30,
  bitrateMbps: 8,
  encoderPreference: 'auto',
  quality: 'balanced',
  mic: false,
  systemAudio: true,
  hotkeys: {
    toggle: 'CommandOrControl+Shift+F9',
    replay: 'CommandOrControl+Shift+F10',
    screenshot: 'CommandOrControl+Shift+F11',
  },
  autoRecordGames: [],
  saveDir: '',
};

function pad2(n) {
  return String(Math.floor(n)).padStart(2, '0');
}

function stamp(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}_${pad2(date.getHours())}-${pad2(date.getMinutes())}-${pad2(date.getSeconds())}`;
}

function clampNum(v, min, max, fallback) {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function normalizeSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const hk = r.hotkeys && typeof r.hotkeys === 'object' ? r.hotkeys : {};
  const hotkey = (v, fb) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : fb);
  return {
    bufferSeconds: Math.round(clampNum(r.bufferSeconds, 5, 600, 30)),
    resolution: r.resolution === '720p' || r.resolution === 'native' ? r.resolution : '1080p',
    fps: r.fps === 15 || r.fps === 60 ? r.fps : 30,
    bitrateMbps: Math.round(clampNum(r.bitrateMbps, 2, 50, 8) * 10) / 10,
    encoderPreference: ['vp9', 'vp8', 'h264'].includes(r.encoderPreference) ? r.encoderPreference : 'auto',
    quality: r.quality === 'low' || r.quality === 'high' ? r.quality : 'balanced',
    mic: !!r.mic,
    systemAudio: r.systemAudio !== false,
    hotkeys: {
      toggle: hotkey(hk.toggle, DEFAULT_SETTINGS.hotkeys.toggle),
      replay: hotkey(hk.replay, DEFAULT_SETTINGS.hotkeys.replay),
      screenshot: hotkey(hk.screenshot, DEFAULT_SETTINGS.hotkeys.screenshot),
    },
    autoRecordGames: Array.isArray(r.autoRecordGames)
      ? (() => {
          const seen = new Set();
          const out = [];
          for (const raw of r.autoRecordGames) {
            const g = String(raw).trim().replace(/\.exe$/i, '');
            if (!g || g.length > 80) continue;
            const key = g.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(g);
            if (out.length >= 30) break;
          }
          return out;
        })()
      : [],
    saveDir: typeof r.saveDir === 'string' ? r.saveDir.trim().slice(0, 500) : '',
  };
}

function toBuffer(data) {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data));
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (Array.isArray(data)) return Buffer.from(data);
  if (data && data.type === 'Buffer' && Array.isArray(data.data)) return Buffer.from(data.data);
  if (data && typeof data.length === 'number') {
    try {
      return Buffer.from(data);
    } catch {
      /* ignore */
    }
  }
  throw new Error('Ungültige Dateidaten.');
}

function safeName(name) {
  const s = String(name || '')
    .replace(/[\r\n\t]/g, ' ')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  return s.slice(0, 120) || 'Clip';
}

function cleanTags(tags) {
  if (!Array.isArray(tags)) return [];
  return Array.from(new Set(tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean))).slice(0, 30);
}

function cleanText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

exports.register = function register(ctx, meta) {
  const { ipcMain, app, dialog, shell, dataDir, docsDir } = ctx;
  const { session, desktopCapturer, globalShortcut } = electron;
  const baseDir = path.join(dataDir(), 'gaming', 'neroreplay');
  const clipsDir = path.join(docsDir(), 'Clips');
  const shotsDir = path.join(docsDir(), 'Screenshots');
  const clipsFile = path.join(baseDir, 'clips.json');
  const settingsFile = path.join(baseDir, 'settings.json');
  for (const d of [baseDir, clipsDir, shotsDir]) {
    try {
      fs.mkdirSync(d, { recursive: true });
    } catch {
      /* ignore */
    }
  }

  let selectedSourceId = null;
  let registeredAccels = [];
  let settings = loadSettings();

  function loadSettings() {
    try {
      return normalizeSettings(JSON.parse(fs.readFileSync(settingsFile, 'utf8')));
    } catch {
      return normalizeSettings({});
    }
  }

  function saveSettings(next) {
    settings = normalizeSettings(next);
    try {
      const tmp = `${settingsFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf8');
      fs.renameSync(tmp, settingsFile);
    } catch {
      /* ignore */
    }
    return settings;
  }

  function loadStore() {
    try {
      const parsed = JSON.parse(fs.readFileSync(clipsFile, 'utf8'));
      if (parsed && Array.isArray(parsed.clips)) return parsed;
    } catch {
      /* leerer Bestand */
    }
    return { clips: [] };
  }

  function saveStore(store) {
    const tmp = `${clipsFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmp, clipsFile);
  }

  const folderFor = (clip) => (clip.folder === 'Screenshots' ? shotsDir : clipsDir);
  const clipPath = (clip) =>
    clip && typeof clip.dir === 'string' && clip.dir ? path.join(clip.dir, clip.fileName) : path.join(folderFor(clip), clip.fileName);
  const customSaveDir = () => (settings.saveDir && fs.existsSync(settings.saveDir) ? settings.saveDir : '');

  function makeFileName(source, type, ext) {
    const prefix = type === 'screenshot' ? 'screenshot' : source === 'instant' ? 'replay' : source === 'trim' ? 'trim' : 'recording';
    const safeExt = String(ext || 'webm').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webm';
    return `${prefix}_${stamp()}_${Math.random().toString(36).slice(2, 6)}.${safeExt}`;
  }

  function cleanMeta(raw, defaults) {
    const m = raw && typeof raw === 'object' ? raw : {};
    const source = ['manual', 'instant', 'trim', 'screenshot'].includes(m.source) ? m.source : defaults.source;
    const type = defaults.type || 'video';
    const tags = cleanTags(m.tags);
    const now = Date.now();
    const defaultName =
      source === 'instant'
        ? 'Instant Replay'
        : source === 'trim'
          ? 'Trim'
          : source === 'screenshot'
            ? 'Screenshot'
            : 'Aufnahme';
    return {
      name: safeName(m.name || defaultName),
      durationMs: Math.max(0, Math.round(Number(m.durationMs) || 0)),
      width: Number.isFinite(Number(m.width)) ? Math.max(0, Math.round(Number(m.width))) : 0,
      height: Number.isFinite(Number(m.height)) ? Math.max(0, Math.round(Number(m.height))) : 0,
      fps: Number.isFinite(Number(m.fps)) ? Math.max(0, Math.round(Number(m.fps))) : 0,
      mimeType: typeof m.mimeType === 'string' && m.mimeType.slice(0, 120) ? m.mimeType.slice(0, 120) : type === 'screenshot' ? 'image/png' : 'video/webm',
      hasAudio: !!m.hasAudio,
      microphone: !!m.microphone,
      systemAudio: !!m.systemAudio,
      tags,
      favorite: !!m.favorite,
      game: cleanText(m.game, 100),
      note: cleanText(m.note, 600),
      source,
      type,
      derivedFrom: typeof m.derivedFrom === 'string' ? m.derivedFrom.slice(0, 80) : '',
      createdAt: now,
    };
  }

  function saveClipData(payload, defaults) {
    const body = payload && typeof payload === 'object' ? payload : {};
    let bytes;
    try {
      bytes = toBuffer(body.bytes);
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
    if (!bytes || bytes.length === 0) return { ok: false, error: 'Die Aufnahme enthält keine Daten.' };
    const m = cleanMeta(body.meta, defaults);
    const folder = m.type === 'screenshot' ? 'Screenshots' : 'Clips';
    const customDir = customSaveDir();
    const dir = customDir || (m.type === 'screenshot' ? shotsDir : clipsDir);
    try {
      fs.mkdirSync(dir, { recursive: true });
      let fileName = makeFileName(m.source, m.type, m.type === 'screenshot' ? 'png' : 'webm');
      let guard = 0;
      while (fs.existsSync(path.join(dir, fileName)) && guard++ < 5) {
        fileName = makeFileName(m.source, m.type, m.type === 'screenshot' ? 'png' : 'webm');
      }
      const fullPath = path.join(dir, fileName);
      fs.writeFileSync(fullPath, bytes);
      const clip = {
        id: `clip-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`,
        type: m.type,
        name: m.name,
        fileName,
        folder,
        dir: customDir || undefined,
        size: bytes.length,
        durationMs: m.durationMs,
        createdAt: m.createdAt,
        width: m.width || undefined,
        height: m.height || undefined,
        fps: m.fps || undefined,
        mimeType: m.mimeType,
        hasAudio: m.hasAudio,
        microphone: m.microphone,
        systemAudio: m.systemAudio,
        tags: m.tags,
        favorite: m.favorite,
        game: m.game || undefined,
        note: m.note || undefined,
        source: m.source,
        derivedFrom: m.derivedFrom || undefined,
      };
      const store = loadStore();
      store.clips.unshift(clip);
      saveStore(store);
      return { ok: true, clip };
    } catch (e) {
      return { ok: false, error: `Speichern fehlgeschlagen: ${String((e && e.message) || e)}` };
    }
  }

  /* ------------------------- Quellen und Aufnahme ------------------------- */

  ipcMain.handle('nero:gaming:replay-sources', async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 320, height: 180 },
        fetchWindowIcons: false,
      });
      return {
        ok: true,
        sources: sources
          .filter((s) => s && s.id)
          .map((s) => ({
            id: s.id,
            name: s.name || s.id,
            type: s.id.startsWith('screen:') ? 'screen' : 'window',
            thumbnail: s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : '',
          })),
      };
    } catch (e) {
      return { ok: false, sources: [], error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:gaming:replay-select-source', (_ev, payload) => {
    const id = payload && typeof payload.id === 'string' ? payload.id : '';
    selectedSourceId = id || null;
    return { ok: true, selected: selectedSourceId };
  });

  try {
    app.whenReady().then(() => {
      try {
        if (session && session.defaultSession && typeof session.defaultSession.setDisplayMediaRequestHandler === 'function') {
          session.defaultSession.setDisplayMediaRequestHandler(
            async (_request, callback) => {
              try {
                const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
                const chosen =
                  sources.find((s) => s.id === selectedSourceId) ||
                  sources.find((s) => s.id.startsWith('screen:')) ||
                  sources[0];
                if (!chosen) {
                  callback({});
                  return;
                }
                callback({ video: chosen, audio: 'loopback' });
              } catch {
                callback({});
              }
            },
            { useSystemPicker: false },
          );
        }
      } catch {
        /* Handler nicht verfügbar: Renderer meldet Fehler */
      }
    });
  } catch {
    /* ignore */
  }

  /* ------------------------- Hotkeys ------------------------- */

  function unregisterOwnHotkeys() {
    try {
      for (const accel of registeredAccels) globalShortcut.unregister(accel);
    } catch {
      /* ignore */
    }
    registeredAccels = [];
  }

  function registerHotkeys(hotkeys) {
    const hk = normalizeSettings({ ...settings, hotkeys }).hotkeys;
    unregisterOwnHotkeys();
    if (process.env.NERO_SMOKE_OUT) {
      return { ok: true, skipped: true, reason: 'smoke', registered: [], failed: [], hotkeys: hk };
    }
    const registered = [];
    const failed = [];
    for (const [action, accel] of Object.entries(hk)) {
      if (!accel) continue;
      try {
        if (registeredAccels.includes(accel)) {
          failed.push({ action, accelerator: accel, error: 'Doppelt belegt' });
          continue;
        }
        const ok = globalShortcut.register(accel, () => {
          try {
            const win = ctx.mainWindowRef && ctx.mainWindowRef();
            if (win && !win.isDestroyed()) win.webContents.send('nero:gaming:replay-hotkey', { action });
          } catch {
            /* ignore */
          }
        });
        if (ok) {
          registeredAccels.push(accel);
          registered.push({ action, accelerator: accel });
        } else {
          failed.push({ action, accelerator: accel, error: 'Bereits belegt oder ungültig' });
        }
      } catch (e) {
        failed.push({ action, accelerator: accel, error: String((e && e.message) || e) });
      }
    }
    return { ok: failed.length === 0, skipped: false, registered, failed, hotkeys: hk };
  }

  ipcMain.handle('nero:gaming:replay-hotkeys-register', (_ev, payload) => {
    try {
      const hk = payload && payload.hotkeys ? payload.hotkeys : settings.hotkeys;
      return registerHotkeys(hk);
    } catch (e) {
      return { ok: false, skipped: false, registered: [], failed: [{ action: '*', accelerator: '', error: String((e && e.message) || e) }] };
    }
  });

  try {
    app.whenReady().then(() => {
      registerHotkeys(settings.hotkeys);
      app.on('will-quit', () => {
        try {
          unregisterOwnHotkeys();
          if (globalShortcut && typeof globalShortcut.unregisterAll === 'function') globalShortcut.unregisterAll();
        } catch {
          /* ignore */
        }
      });
    });
  } catch {
    /* ignore */
  }

  /* ------------------------- Einstellungen ------------------------- */

  ipcMain.handle('nero:gaming:replay-settings-get', () => ({ ok: true, settings: loadSettings() }));

  ipcMain.handle('nero:gaming:replay-settings-set', (_ev, payload) => {
    const next = saveSettings(payload && payload.settings);
    const hotkeys = registerHotkeys(next.hotkeys);
    return { ok: true, settings: next, hotkeys };
  });

  ipcMain.handle('nero:gaming:replay-pick-save-dir', async () => {
    const res = await dialog.showOpenDialog(ctx.mainWindowRef ? ctx.mainWindowRef() : undefined, {
      title: 'Speicherordner für Aufnahmen und Exporte wählen',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, cancelled: true };
    return { ok: true, path: res.filePaths[0] };
  });

  /* ------------------------- Clip-Verwaltung ------------------------- */

  ipcMain.handle('nero:gaming:replay-clips-list', () => {
    const store = loadStore();
    const clips = store.clips
      .filter((c) => c && typeof c.id === 'string')
      .map((c) => ({ ...c, path: clipPath(c), exists: fs.existsSync(clipPath(c)) }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return { ok: true, clips, clipsDir, shotsDir };
  });

  ipcMain.handle('nero:gaming:replay-clip-save', (_ev, payload) => saveClipData(payload, { type: payload && payload.meta && payload.meta.type === 'screenshot' ? 'screenshot' : 'video', source: 'manual' }));

  ipcMain.handle('nero:gaming:replay-clip-trim-save', (_ev, payload) => saveClipData(payload, { type: 'video', source: 'trim' }));

  ipcMain.handle('nero:gaming:replay-screenshot-save', (_ev, payload) => saveClipData(payload, { type: 'screenshot', source: 'screenshot' }));

  ipcMain.handle('nero:gaming:replay-clip-read', async (_ev, payload) => {
    try {
      const id = payload && payload.id;
      const store = loadStore();
      const clip = store.clips.find((c) => c.id === id);
      if (!clip) return { ok: false, error: 'Clip nicht gefunden.' };
      const p = clipPath(clip);
      const buf = fs.readFileSync(p);
      return { ok: true, bytes: new Uint8Array(buf), mimeType: clip.mimeType || 'video/webm', fileName: clip.fileName };
    } catch (e) {
      return { ok: false, error: `Clip konnte nicht gelesen werden: ${String((e && e.message) || e)}` };
    }
  });

  ipcMain.handle('nero:gaming:replay-clip-update', (_ev, payload) => {
    try {
      const body = payload && typeof payload === 'object' ? payload : {};
      const patch = body.patch && typeof body.patch === 'object' ? body.patch : {};
      const store = loadStore();
      const clip = store.clips.find((c) => c.id === body.id);
      if (!clip) return { ok: false, error: 'Clip nicht gefunden.' };
      if (patch.name !== undefined) {
        if (typeof patch.name !== 'string' || !patch.name.trim()) return { ok: false, error: 'Name darf nicht leer sein.' };
        clip.name = safeName(patch.name);
      }
      if (patch.tags !== undefined) clip.tags = cleanTags(patch.tags);
      if (patch.favorite !== undefined) clip.favorite = !!patch.favorite;
      if (patch.game !== undefined) clip.game = cleanText(patch.game, 100) || undefined;
      if (patch.note !== undefined) clip.note = cleanText(patch.note, 600) || undefined;
      saveStore(store);
      return { ok: true, clip: { ...clip, path: clipPath(clip), exists: fs.existsSync(clipPath(clip)) } };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:gaming:replay-clip-delete', async (_ev, payload) => {
    try {
      const id = payload && payload.id;
      const store = loadStore();
      const idx = store.clips.findIndex((c) => c.id === id);
      if (idx < 0) return { ok: false, error: 'Clip nicht gefunden.' };
      const clip = store.clips[idx];
      const p = clipPath(clip);
      if (fs.existsSync(p)) {
        await shell.trashItem(p);
      }
      store.clips.splice(idx, 1);
      saveStore(store);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: `Löschen fehlgeschlagen: ${String((e && e.message) || e)}` };
    }
  });

  ipcMain.handle('nero:gaming:replay-clip-export', async (_ev, payload) => {
    try {
      const id = payload && payload.id;
      const store = loadStore();
      const clip = store.clips.find((c) => c.id === id);
      if (!clip) return { ok: false, error: 'Clip nicht gefunden.' };
      const src = clipPath(clip);
      if (!fs.existsSync(src)) return { ok: false, error: 'Clip-Datei fehlt auf dem Datenträger.' };
      const outDir = settings.saveDir && fs.existsSync(settings.saveDir) ? settings.saveDir : dirForExport(clip);
      const res = await dialog.showSaveDialog(ctx.mainWindowRef ? ctx.mainWindowRef() : undefined, {
        title: 'Clip exportieren',
        defaultPath: path.join(outDir, `${safeName(clip.name)}${path.extname(clip.fileName) || '.webm'}`),
      });
      if (res.canceled || !res.filePath) return { ok: false, cancelled: true };
      fs.mkdirSync(path.dirname(res.filePath), { recursive: true });
      fs.copyFileSync(src, res.filePath);
      return { ok: true, path: res.filePath };
    } catch (e) {
      return { ok: false, error: `Export fehlgeschlagen: ${String((e && e.message) || e)}` };
    }
  });

  function dirForExport(clip) {
    return exportsDir(clip);
  }
  function exportsDir(clip) {
    return clip.folder === 'Screenshots' ? shotsDir : clipsDir;
  }

  ipcMain.handle('nero:gaming:replay-open-folder', async (_ev, payload) => {
    try {
      const wantsShots = !payload || payload.folder !== 'Screenshots' ? false : true;
      const which = !wantsShots && customSaveDir() ? customSaveDir() : wantsShots ? shotsDir : clipsDir;
      fs.mkdirSync(which, { recursive: true });
      const err = await shell.openPath(which);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:gaming:replay-clip-reveal', (_ev, payload) => {
    try {
      const store = loadStore();
      const clip = store.clips.find((c) => c.id === (payload && payload.id));
      if (!clip) return { ok: false, error: 'Clip nicht gefunden.' };
      const p = clipPath(clip);
      if (fs.existsSync(p)) shell.showItemInFolder(p);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  /* Standardmäßig genutzter Speicherordner (nur Anzeige) */
  ipcMain.handle('nero:gaming:replay-info', () => ({
    ok: true,
    clipsDir,
    shotsDir,
    dataDir: baseDir,
    version: app.getVersion(),
    productName: meta.productName || 'NeroReplay',
    platform: process.platform,
  }));
};
