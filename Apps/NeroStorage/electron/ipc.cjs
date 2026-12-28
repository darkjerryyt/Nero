'use strict';
// NeroStorage – app-spezifische IPC-Kanäle (Präfix nero:gaming:storage-...).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { runPowerShellJson } = require('./gaming-core.cjs');
const { normalizePath, isProtectedPath, previewDelete, scanTree } = require('./scan.cjs');

function register(ctx, meta) {
  const { ipcMain, app, shell, dataDir, docsDir } = ctx;
  const appId = meta && meta.appId ? meta.appId : 'nerostorage';
  const appDataDir = path.join(dataDir(), 'gaming', appId);
  const historyFile = path.join(appDataDir, 'delete-history.json');

  let state = {
    running: false,
    state: 'idle', // idle | running | done | cancelled | error
    root: null,
    currentPath: '',
    scannedFiles: 0,
    scannedBytes: 0,
    scannedDirs: 0,
    startedAt: null,
    finishedAt: null,
    error: null,
    result: null,
  };
  let cancelFlag = false;
  let allowed = new Set();
  let scannedRoots = [];

  function ensureDir(dir) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      /* ignore */
    }
  }

  function statusSnapshot() {
    return {
      running: state.running,
      state: state.state,
      root: state.root,
      currentPath: state.currentPath,
      scannedFiles: state.scannedFiles,
      scannedBytes: state.scannedBytes,
      scannedDirs: state.scannedDirs,
      startedAt: state.startedAt,
      finishedAt: state.finishedAt,
      error: state.error,
      result: state.result,
    };
  }

  async function getDrives() {
    const fallback = [];
    if (process.platform === 'win32') {
      try {
        const script = `
$drives = @(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=2 OR DriveType=3 OR DriveType=4" | ForEach-Object {
  @{ id = [string]$_.DeviceID; label = [string]$_.VolumeName; fileSystem = [string]$_.FileSystem; driveType = [int]$_.DriveType; total = [int64]$_.Size; free = [int64]$_.FreeSpace }
})
$drives | ConvertTo-Json -Depth 3 -Compress`;
        const res = await runPowerShellJson(script, { timeoutMs: 10000 });
        if (res.ok && res.value) {
          const arr = Array.isArray(res.value) ? res.value : [res.value];
          const mapped = arr
            .filter((d) => d && d.id)
            .map((d) => ({
              id: String(d.id),
              label: d.label || '',
              fileSystem: d.fileSystem || '',
              driveType: Number(d.driveType) || 3,
              total: Number(d.total) || 0,
              free: Number(d.free) || 0,
            }));
          if (mapped.length) return { ok: true, source: 'powershell-cim', drives: mapped };
        }
      } catch {
        /* Fallback unten */
      }
      for (let c = 65; c <= 90; c++) {
        const letter = String.fromCharCode(c);
        const root = `${letter}:\\`;
        try {
          if (!fs.existsSync(root)) continue;
          const st = fs.statfsSync(root);
          const total = Number(st.blocks) * Number(st.bsize);
          const free = Number(st.bavail) * Number(st.bsize);
          if (!Number.isFinite(total) || total <= 0) continue;
          fallback.push({
            id: `${letter}:`,
            label: '',
            fileSystem: '',
            driveType: letter === 'C' ? 3 : 3,
            total,
            free,
          });
        } catch {
          /* Laufwerk nicht bereit */
        }
      }
    }
    return { ok: true, source: 'node-fallback', drives: fallback };
  }

  async function loadHistory() {
    try {
      const parsed = JSON.parse(await fsp.readFile(historyFile, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async function appendHistory(entries) {
    if (!entries.length) return;
    ensureDir(appDataDir);
    const hist = await loadHistory();
    const next = [...entries, ...hist].slice(0, 200);
    try {
      const tmp = `${historyFile}.tmp`;
      await fsp.writeFile(tmp, JSON.stringify(next, null, 2), 'utf8');
      await fsp.rename(tmp, historyFile);
    } catch {
      /* Historie ist optional */
    }
  }

  ipcMain.handle('nero:gaming:storage-drives', () => getDrives());

  ipcMain.handle('nero:gaming:storage-defaults', () => ({
    homeDir: os.homedir(),
    downloadsDir: path.join(os.homedir(), 'Downloads'),
    localAppData: process.env.LOCALAPPDATA || '',
    tempDir: os.tmpdir(),
    docsDir: docsDir(),
    drives: process.platform === 'win32' ? ['C:\\'] : ['/'],
  }));

  ipcMain.handle('nero:gaming:storage-scan-start', async (_ev, payload) => {
    if (state.running) return { ok: false, error: 'Es läuft bereits eine Analyse.' };
    const p = payload || {};
    const root = path.resolve(String(p.root || os.homedir()));
    try {
      const st = await fsp.stat(root);
      if (!st.isDirectory()) return { ok: false, error: 'Der gewählte Pfad ist kein Ordner.' };
    } catch {
      return { ok: false, error: 'Der gewählte Ordner existiert nicht.' };
    }
    cancelFlag = false;
    state = {
      running: true,
      state: 'running',
      root,
      currentPath: root,
      scannedFiles: 0,
      scannedBytes: 0,
      scannedDirs: 0,
      startedAt: Date.now(),
      finishedAt: null,
      error: null,
      result: null,
    };
    allowed = new Set();
    scannedRoots = [root];

    const options = {
      exclusions: Array.isArray(p.exclusions) ? p.exclusions.map(String).filter(Boolean).slice(0, 100) : [],
      oldDays: Number.isFinite(Number(p.oldDays)) ? Number(p.oldDays) : 30,
      minLargeBytes: Number.isFinite(Number(p.minLargeBytes)) ? Number(p.minLargeBytes) : 100 * 1024 * 1024,
      shouldCancel: () => cancelFlag,
    };

    scanTree(root, options, (prog) => {
      state.currentPath = prog.currentPath || state.currentPath;
      state.scannedFiles = prog.scannedFiles || 0;
      state.scannedBytes = prog.scannedBytes || 0;
      state.scannedDirs = prog.scannedDirs || 0;
    })
      .then((result) => {
        state.result = result;
        state.scannedFiles = result.scannedFiles;
        state.scannedBytes = result.scannedBytes;
        state.scannedDirs = result.scannedDirs;
        state.finishedAt = result.finishedAt;
        state.running = false;
        state.root = result.root;
        scannedRoots = Array.isArray(result.roots) ? result.roots : [result.root];
        allowed = new Set(result.candidates.map((c) => normalizePath(c.path)));
        state.state = result.cancelled ? 'cancelled' : result.errors.length && !result.scannedFiles ? 'error' : 'done';
        if (state.state === 'error') state.error = result.errors[0] || 'Analyse fehlgeschlagen.';
      })
      .catch((e) => {
        state.running = false;
        state.finishedAt = Date.now();
        state.state = 'error';
        state.error = String((e && e.message) || e);
      });
    return { ok: true, root };
  });

  ipcMain.handle('nero:gaming:storage-scan-status', () => statusSnapshot());

  ipcMain.handle('nero:gaming:storage-scan-cancel', () => {
    if (!state.running) return { ok: false, error: 'Keine Analyse aktiv.' };
    cancelFlag = true;
    return { ok: true };
  });

  ipcMain.handle('nero:gaming:storage-preview-delete', (_ev, payload) => {
    const paths = Array.isArray(payload && payload.paths) ? payload.paths : [];
    if (!allowed.size) {
      return {
        ok: false,
        error: 'Keine geprüften Kandidaten vorhanden. Bitte zuerst eine Analyse ausführen.',
        items: [],
      };
    }
    const items = previewDelete(paths, allowed, scannedRoots);
    return {
      ok: true,
      items,
      totalAllowed: items.filter((i) => i.allowed).reduce((a, b) => a + b.size, 0),
      allowedCount: items.filter((i) => i.allowed).length,
      deniedCount: items.filter((i) => !i.allowed).length,
    };
  });

  ipcMain.handle('nero:gaming:storage-delete', async (_ev, payload) => {
    if (!payload || payload.confirm !== true) {
      return { ok: false, error: 'Löschen erfordert eine ausdrückliche Bestätigung.', results: [] };
    }
    const paths = Array.isArray(payload.paths) ? payload.paths : [];
    if (!paths.length) return { ok: false, error: 'Keine Dateien ausgewählt.', results: [] };
    if (!allowed.size) return { ok: false, error: 'Keine geprüften Kandidaten vorhanden.', results: [] };
    const checked = previewDelete(paths, allowed, scannedRoots);
    const results = [];
    const historyEntries = [];
    for (const item of checked) {
      if (!item.allowed) {
        results.push({ path: item.path, ok: false, error: item.reason, size: item.size });
        continue;
      }
      try {
        await shell.trashItem(item.path);
        allowed.delete(normalizePath(item.path));
        results.push({ path: item.path, ok: true, size: item.size });
        historyEntries.push({
          at: Date.now(),
          path: item.path,
          size: item.size,
          action: 'recycle-bin',
        });
      } catch (e) {
        results.push({ path: item.path, ok: false, error: String((e && e.message) || e), size: item.size });
      }
    }
    await appendHistory(historyEntries);
    const okCount = results.filter((r) => r.ok).length;
    return {
      ok: okCount > 0 || results.length === 0,
      results,
      movedCount: okCount,
      failedCount: results.length - okCount,
      movedBytes: results.filter((r) => r.ok).reduce((a, b) => a + (b.size || 0), 0),
    };
  });

  ipcMain.handle('nero:gaming:storage-history', () => loadHistory());

  ipcMain.handle('nero:gaming:storage-open-path', async (_ev, payload) => {
    const p = String((payload && payload.path) || '');
    if (!p) return { ok: false, error: 'Kein Pfad.' };
    try {
      if (!fs.existsSync(p)) return { ok: false, error: 'Pfad existiert nicht.' };
      if (isProtectedPath(p) && payload && payload.action === 'open') return { ok: false, error: 'Geschützter Systempfad.' };
      if (payload && payload.action === 'reveal') {
        shell.showItemInFolder(p);
        return { ok: true };
      }
      if (fs.statSync(p).isDirectory()) {
        const err = await shell.openPath(p);
        return err ? { ok: false, error: err } : { ok: true };
      }
      shell.showItemInFolder(p);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  app.on('before-quit', () => {
    cancelFlag = true;
  });
}

module.exports = { register };
