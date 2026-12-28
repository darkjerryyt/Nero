'use strict';
/**
 * Gemeinsame Electron-Hauptprozess-Fabrik für alle Nero-Anwendungen.
 *
 * Jede App hat eine kleine electron/main.cjs:
 *   require('./nero-main.cjs').createNeroApp({ appId, productName, ... })
 *
 * Bereitgestellte Kanäle (alle mit Präfix "nero:"):
 *   info, open-file, save-file, read-path, save-pdf,
 *   platform-get, platform-set, kv-get, kv-set, kv-del, kv-keys,
 *   notify, open-external, launch-args, show-item
 */
const { app, BrowserWindow, ipcMain, dialog, shell, Notification } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

function safeBase(name) {
  return String(name || 'datei').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 180) || 'datei';
}

function encodeBase64(buf) {
  return Buffer.from(buf).toString('base64');
}

function parseLaunchArgs(argv) {
  const out = {};
  for (const arg of argv) {
    if (typeof arg !== 'string') continue;
    let m = /^--recent=(.+)$/.exec(arg);
    if (m) out.recent = m[1];
    m = /^--open=(.+)$/.exec(arg);
    if (m) out.open = m[1].replace(/^"|"$/g, '');
  }
  return out;
}

function createNeroApp(config) {
  const appId = config.appId;
  const productName = config.productName || appId;
  const win = config.windowOptions || {};
  const defaultExtensions = Array.isArray(config.extensions) ? config.extensions : [];
  const docsFolder = config.docsFolder || productName;

  app.setName(productName);
  // Windows: AppUserModelID für Benachrichtigungen / Taskleiste
  if (process.platform === 'win32') app.setAppUserModelId(`app.nero.${appId}`);

  const lock = app.requestSingleInstanceLock();
  if (!lock) {
    app.quit();
    return;
  }

  const dataDir = () => path.join(app.getPath('appData'), 'NeroEcosystem');
  const kvDir = () => path.join(dataDir(), 'kv');
  const docsDir = () => path.join(app.getPath('documents'), 'NeroEcosystem', docsFolder);
  const platformFile = () => path.join(dataDir(), 'platform.json');

  function ensureDir(dir) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      /* ignore */
    }
  }

  ensureDir(dataDir());
  ensureDir(kvDir());
  ensureDir(docsDir());

  let mainWindow = null;

  const smokeOut = process.env.NERO_SMOKE_OUT || '';
  const smokeEvalFile = process.env.NERO_SMOKE_EVAL_FILE || '';

  function createWindow() {
    ensureDir(platformFile().replace(/platform\.json$/, '') + 'logs');
    mainWindow = new BrowserWindow({
      width: win.width || 1280,
      height: win.height || 840,
      minWidth: win.minWidth || 900,
      minHeight: win.minHeight || 600,
      backgroundColor: '#070a09',
      title: config.title || productName,
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        spellcheck: config.spellcheck !== false,
      },
    });
    mainWindow.once('ready-to-show', () => {
      if (smokeOut) return; // Smoke-Test: Fenster bleibt unsichtbar
      try {
        mainWindow.show();
      } catch {
        /* ignore */
      }
    });
    mainWindow.on('closed', () => {
      mainWindow = null;
    });
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (/^(https?|mailto):/i.test(url)) shell.openExternal(url).catch(() => undefined);
      return { action: 'deny' };
    });
    mainWindow.webContents.on('will-navigate', (event, url) => {
      const current = mainWindow ? mainWindow.webContents.getURL() : '';
      if (url !== current && !url.startsWith('file:') && !url.startsWith('http://localhost') && !url.startsWith('http://127.0.0.1')) {
        event.preventDefault();
        if (/^(https?|mailto):/i.test(url)) shell.openExternal(url).catch(() => undefined);
      }
    });
    const devUrl = process.env.NERO_DEV_URL;
    if (smokeOut) {
      // Unsichtbarer Selbsttest: prüft, ob die Oberfläche gerendert wurde, schreibt das Ergebnis
      // in eine Datei und beendet die App. Wird nur über Umgebungsvariablen aktiviert.
      mainWindow.webContents.once('did-finish-load', () => {
        setTimeout(async () => {
          let result = { ok: false, appId, productName };
          try {
            const info = await mainWindow.webContents.executeJavaScript(
              `(() => ({ title: document.title, hasApp: !!document.querySelector('.n-app'), hasRootChild: !!(document.getElementById('root') && document.getElementById('root').firstElementChild), text: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 400) }))()`,
            );
            result = { ok: !!info.hasApp, appId, productName, ...info };
            const errors = await mainWindow.webContents.executeJavaScript(
              `(() => Array.isArray(window.__neroErrors) ? window.__neroErrors.slice(0, 5) : [])()`,
            );
            result.errors = errors;
            if (smokeEvalFile) {
              try {
                const code = await fsp.readFile(smokeEvalFile, 'utf8');
                result.evalResult = await mainWindow.webContents.executeJavaScript(code, true);
              } catch (e) {
                result.evalError = String((e && e.stack) || e);
              }
            }
          } catch (e) {
            result = { ok: false, appId, productName, error: String((e && e.message) || e) };
          }
          try {
            await fsp.writeFile(smokeOut, JSON.stringify(result, null, 2), 'utf8');
          } catch {
            /* ignore */
          }
          app.quit();
        }, 1800);
      });
    }
    if (devUrl) {
      mainWindow.loadURL(devUrl);
    } else {
      mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
    }
  }

  /* ------------------------- IPC: Basis ------------------------- */

  ipcMain.handle('nero:info', () => ({
    platform: 'windows',
    appId,
    version: app.getVersion(),
    dataDir: dataDir(),
    docsDir: docsDir(),
  }));

  ipcMain.handle('nero:open-file', async (_ev, payload) => {
    const extensions = Array.isArray(payload && payload.extensions) && payload.extensions.length
      ? payload.extensions
      : defaultExtensions;
    const res = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Datei öffnen',
      defaultPath: docsDir(),
      properties: ['openFile'],
      filters: extensions.length
        ? [
            { name: productName, extensions: extensions.map((e) => String(e).replace(/^\./, '')) },
            { name: 'Alle Dateien', extensions: ['*'] },
          ]
        : [{ name: 'Alle Dateien', extensions: ['*'] }],
    });
    if (res.canceled || !res.filePaths.length) return null;
    const filePath = res.filePaths[0];
    const buf = await fsp.readFile(filePath);
    return { name: path.basename(filePath), path: filePath, dataBase64: encodeBase64(buf) };
  });

  ipcMain.handle('nero:save-file', async (_ev, payload) => {
    const p = payload || {};
    const suggested = safeBase(p.suggestedName || `Unbenannt.${(p.extensions && p.extensions[0]) || defaultExtensions[0] || 'dat'}`);
    const extensions = Array.isArray(p.extensions) && p.extensions.length ? p.extensions : defaultExtensions;
    const dir = path.join(docsDir(), p.subdir ? safeBase(p.subdir) : '');
    ensureDir(dir);
    const res = await dialog.showSaveDialog(mainWindow || undefined, {
      title: 'Speichern unter',
      defaultPath: path.join(dir, suggested),
      filters: extensions.length
        ? [
            { name: productName, extensions: extensions.map((e) => String(e).replace(/^\./, '')) },
            { name: 'Alle Dateien', extensions: ['*'] },
          ]
        : undefined,
    });
    if (res.canceled || !res.filePath) return { name: suggested, cancelled: true };
    const data = Buffer.from(String(p.dataBase64 || ''), 'base64');
    await fsp.writeFile(res.filePath, data);
    return { name: path.basename(res.filePath), path: res.filePath };
  });

  ipcMain.handle('nero:read-path', async (_ev, payload) => {
    try {
      const filePath = String((payload && payload.path) || '');
      if (!filePath) return null;
      const buf = await fsp.readFile(filePath);
      return { name: path.basename(filePath), path: filePath, dataBase64: encodeBase64(buf) };
    } catch {
      return null;
    }
  });

  ipcMain.handle('nero:save-pdf', async (_ev, payload) => {
    const p = payload || {};
    const suggested = safeBase(p.suggestedName || 'Dokument.pdf').replace(/\.pdf$/i, '') + '.pdf';
    ensureDir(docsDir());
    const res = await dialog.showSaveDialog(mainWindow || undefined, {
      title: 'PDF speichern',
      defaultPath: path.join(docsDir(), suggested),
      filters: [{ name: 'PDF-Dokument', extensions: ['pdf'] }],
    });
    if (res.canceled || !res.filePath) return { name: suggested, cancelled: true };
    const tmpFile = path.join(app.getPath('temp'), `nero-pdf-${Date.now()}.html`);
    await fsp.writeFile(tmpFile, String(p.html || '<html><body></body></html>'), 'utf8');
    const pdfWin = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    try {
      await pdfWin.loadFile(tmpFile);
      await new Promise((r) => setTimeout(r, 250));
      const pdf = await pdfWin.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        preferCSSPageSize: true,
      });
      await fsp.writeFile(res.filePath, pdf);
    } finally {
      try {
        pdfWin.destroy();
      } catch {
        /* ignore */
      }
      fsp.unlink(tmpFile).catch(() => undefined);
    }
    return { name: path.basename(res.filePath), path: res.filePath };
  });

  /* ------------------------- IPC: Plattformzustand ------------------------- */

  function readPlatformStateSync() {
    try {
      return JSON.parse(fs.readFileSync(platformFile(), 'utf8')) || {};
    } catch {
      return {};
    }
  }

  async function writePlatformState(state) {
    ensureDir(dataDir());
    const tmp = platformFile() + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(state ?? {}, null, 2), 'utf8');
    await fsp.rename(tmp, platformFile());
  }

  async function patchPlatformSettings(patch) {
    const state = readPlatformStateSync();
    state.settings = { ...(state.settings && typeof state.settings === 'object' ? state.settings : {}), ...(patch || {}) };
    await writePlatformState(state);
    return state.settings;
  }

  ipcMain.handle('nero:platform-get', async () => {
    try {
      const raw = await fsp.readFile(platformFile(), 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  });

  ipcMain.handle('nero:platform-set', async (_ev, payload) => {
    try {
      await writePlatformState(payload ?? {});
      return true;
    } catch (e) {
      console.error('[Nero] platform-set fehlgeschlagen', e);
      return false;
    }
  });

  /* ------------------------- Erscheinungsbild (gemeinsam) ------------------------- */

  const BG_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp', gif: 'image/gif' };
  const BG_RE = /^background\.(png|jpg|jpeg|webp|bmp|gif)$/i;

  function currentBackgroundName() {
    const st = readPlatformStateSync();
    const name = st && st.settings && typeof st.settings.bgImage === 'string' ? st.settings.bgImage : '';
    return BG_RE.test(name) ? name : '';
  }

  async function pickAppearanceImage() {
    try {
      const res = await dialog.showOpenDialog(mainWindow || undefined, {
        title: 'Hintergrundbild wählen',
        properties: ['openFile'],
        filters: [{ name: 'Bilder', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }],
      });
      if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, cancelled: true };
      const src = res.filePaths[0];
      const ext = path.extname(src).slice(1).toLowerCase();
      if (!BG_MIME[ext]) return { ok: false, error: 'Nur PNG, JPG, WebP, BMP oder GIF werden unterstützt.' };
      let stat;
      try {
        stat = fs.statSync(src);
      } catch {
        return { ok: false, error: 'Bild nicht gefunden.' };
      }
      if (stat.size > 10 * 1024 * 1024) return { ok: false, error: 'Das Bild ist zu groß (maximal 10 MB).' };
      ensureDir(dataDir());
      for (const old of fs.readdirSync(dataDir())) {
        if (BG_RE.test(old)) {
          try {
            fs.rmSync(path.join(dataDir(), old), { force: true });
          } catch {
            /* alte Datei darf bleiben */
          }
        }
      }
      const name = `background.${ext}`;
      fs.copyFileSync(src, path.join(dataDir(), name));
      await patchPlatformSettings({ bgImage: name });
      return { ok: true, bgImage: name, fileName: path.basename(src) };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  async function clearAppearanceImage() {
    try {
      const name = currentBackgroundName();
      if (name) {
        try {
          fs.rmSync(path.join(dataDir(), name), { force: true });
        } catch {
          /* ignore */
        }
      }
      const st = readPlatformStateSync();
      if (st.settings && typeof st.settings === 'object') {
        st.settings.bgImage = '';
        await writePlatformState(st);
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  async function getAppearanceImage() {
    try {
      const name = currentBackgroundName();
      if (!name) return { ok: true, bgImage: '', dataUrl: null };
      const file = path.join(dataDir(), name);
      if (!fs.existsSync(file)) return { ok: true, bgImage: '', dataUrl: null };
      const ext = name.split('.').pop().toLowerCase();
      const data = await fsp.readFile(file);
      return { ok: true, bgImage: name, dataUrl: `data:${BG_MIME[ext] || 'image/png'};base64,${data.toString('base64')}` };
    } catch (e) {
      return { ok: false, bgImage: '', dataUrl: null, error: String((e && e.message) || e) };
    }
  }

  ipcMain.handle('nero:appearance-image-pick', pickAppearanceImage);
  ipcMain.handle('nero:appearance-image-clear', clearAppearanceImage);
  ipcMain.handle('nero:appearance-image-get', getAppearanceImage);

  /* ------------------------- IPC: KV-Speicher ------------------------- */

  const keyFile = (key) => path.join(kvDir(), crypto.createHash('sha1').update(String(key)).digest('hex') + '.kv');

  ipcMain.handle('nero:kv-get', async (_ev, payload) => {
    try {
      const raw = await fsp.readFile(keyFile(payload && payload.key), 'utf8');
      const idx = raw.indexOf('\n');
      return { value: idx >= 0 ? raw.slice(idx + 1) : raw };
    } catch {
      return { value: null };
    }
  });

  ipcMain.handle('nero:kv-set', async (_ev, payload) => {
    try {
      ensureDir(kvDir());
      const key = String((payload && payload.key) || '');
      const value = String((payload && payload.value) || '');
      await fsp.writeFile(keyFile(key), JSON.stringify(key) + '\n' + value, 'utf8');
      return true;
    } catch (e) {
      console.error('[Nero] kv-set fehlgeschlagen', e);
      return false;
    }
  });

  ipcMain.handle('nero:kv-del', async (_ev, payload) => {
    try {
      await fsp.unlink(keyFile(payload && payload.key));
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('nero:kv-keys', async (_ev, payload) => {
    const prefix = String((payload && payload.prefix) || '');
    const keys = [];
    try {
      const names = await fsp.readdir(kvDir());
      for (const name of names) {
        if (!name.endsWith('.kv')) continue;
        try {
          const fd = await fsp.open(path.join(kvDir(), name), 'r');
          const buf = Buffer.alloc(2048);
          const { bytesRead } = await fd.read(buf, 0, buf.length, 0);
          await fd.close();
          const firstLine = buf.subarray(0, bytesRead).toString('utf8').split('\n')[0];
          const key = JSON.parse(firstLine);
          if (typeof key === 'string' && key.startsWith(prefix)) keys.push(key);
        } catch {
          /* beschädigte Datei überspringen */
        }
      }
    } catch {
      /* Verzeichnis fehlt */
    }
    return { keys };
  });

  /* ------------------------- IPC: Sonstiges ------------------------- */

  ipcMain.handle('nero:notify', (_ev, payload) => {
    try {
      if (Notification.isSupported()) {
        new Notification({ title: String((payload && payload.title) || productName), body: String((payload && payload.body) || '') }).show();
      }
    } catch {
      /* ignore */
    }
    return true;
  });

  ipcMain.handle('nero:open-external', async (_ev, payload) => {
    const url = String((payload && payload.url) || '');
    if (/^(https?|mailto):/i.test(url)) await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('nero:show-item', (_ev, payload) => {
    const p = String((payload && payload.path) || '');
    if (p) shell.showItemInFolder(p);
    return true;
  });

  ipcMain.handle('nero:launch-args', () => parseLaunchArgs(process.argv.slice(1)));

  /* App-spezifische Kanäle (z. B. Launcher-Verwaltung) */
  if (typeof config.setup === 'function') {
    config.setup({
      ipcMain,
      app,
      BrowserWindow,
      dialog,
      shell,
      spawnSync,
      fsp,
      fs,
      path,
      dataDir,
      docsDir,
      mainWindowRef: () => mainWindow,
      parseLaunchArgs,
      getPlatformState: readPlatformStateSync,
      patchPlatformSettings,
      pickAppearanceImage,
      clearAppearanceImage,
      getAppearanceImage,
    });
  }

  /* ------------------------- App-Lebenszyklus ------------------------- */

  app.on('second-instance', (_ev, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      mainWindow.webContents.send('nero:second-instance', parseLaunchArgs(argv));
    }
  });

  app.whenReady().then(() => {
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}

module.exports = { createNeroApp };
