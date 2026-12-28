'use strict';
/**
 * NeroGameHub – Hauptprozess-IPC.
 * Nur lokale, explizit angeforderte Lese-/Startaktionen; keine Datei wird verändert oder gelöscht.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');
const { scanGames } = require('./scanners.cjs');
const { findAppExe, runPowerShellJson } = require('./gaming-core.cjs');

const SUITE_APPS = [
  { appId: 'neromonitor', productName: 'NeroMonitor' },
  { appId: 'neroping', productName: 'NeroPing' },
  { appId: 'neroreplay', productName: 'NeroReplay' },
  { appId: 'nerocontrol', productName: 'NeroControl' },
];

function splitArgs(input) {
  const out = [];
  const text = String(input || '').trim();
  if (!text) return out;
  let cur = '';
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) {
        out.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur) out.push(cur);
  return out.slice(0, 40);
}

function safeShortcutName(name) {
  return String(name || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function psSingle(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

exports.register = function register(ctx, _meta) {
  const { ipcMain, app, shell } = ctx;

  ipcMain.handle('nero:gaming:gamehub-scan', async () => {
    try {
      const result = await scanGames({ runPowerShellJson });
      return { ok: true, ...result };
    } catch (e) {
      return { ok: false, games: [], launchers: [], scannedAt: Date.now(), durationMs: 0, errors: [String((e && e.message) || e)], error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:gaming:gamehub-open-folder', async (_ev, payload) => {
    try {
      const dir = String((payload && payload.path) || '');
      if (!dir) return { ok: false, error: 'Kein Pfad angegeben.' };
      const st = await fsp.stat(dir);
      if (!st.isDirectory()) return { ok: false, error: 'Pfad ist kein Ordner.' };
      const err = await shell.openPath(dir);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:gaming:gamehub-launch', async (_ev, payload) => {
    try {
      const exePath = String((payload && payload.exePath) || '');
      const args = splitArgs(payload && payload.args);
      if (!exePath || !/\.(exe|lnk|bat|cmd)$/i.test(exePath)) return { ok: false, error: 'Ungültige Startdatei.' };
      const st = await fsp.stat(exePath).catch(() => null);
      if (!st || !st.isFile()) return { ok: false, error: 'Startdatei nicht gefunden.' };
      if (/\.lnk$/i.test(exePath)) {
        const err = await shell.openPath(exePath);
        return err ? { ok: false, error: err } : { ok: true };
      }
      const child = spawn(exePath, args, {
        cwd: path.dirname(exePath),
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:gaming:gamehub-shortcut', async (_ev, payload) => {
    try {
      const exePath = String((payload && payload.exePath) || '');
      const args = String((payload && payload.args) || '').trim().slice(0, 500);
      const rawName = safeShortcutName(payload && payload.name);
      if (!rawName) return { ok: false, error: 'Ungültiger Name.' };
      if (!/\.(exe|bat|cmd)$/i.test(exePath)) return { ok: false, error: 'Verknüpfungen werden nur für .exe/.bat/.cmd erstellt.' };
      const st = await fsp.stat(exePath).catch(() => null);
      if (!st || !st.isFile()) return { ok: false, error: 'Startdatei nicht gefunden.' };
      const desktop = app.getPath('desktop');
      const lnk = path.join(desktop, `${rawName}.lnk`);
      if (fs.existsSync(lnk)) return { ok: false, error: 'Eine Verknüpfung mit diesem Namen existiert bereits.' };
      const script = `
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut(${psSingle(lnk)})
$sc.TargetPath = ${psSingle(exePath)}
$sc.Arguments = ${psSingle(args)}
$sc.WorkingDirectory = ${psSingle(path.dirname(exePath))}
$sc.Save()
if (Test-Path -LiteralPath ${psSingle(lnk)}) { 'OK' } else { 'FEHLT' }
`;
      const res = await runPowerShellJson(`[pscustomobject]@{ result = (& { ${script} } | Out-String).Trim() } | ConvertTo-Json -Compress`, { timeoutMs: 10000 });
      const resultText = res && res.ok && res.value ? String(res.value.result || '') : '';
      if (!resultText.includes('OK') || !fs.existsSync(lnk)) return { ok: false, error: res.error || 'Verknüpfung konnte nicht erstellt werden.' };
      return { ok: true, path: lnk };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:gaming:gamehub-import-cover', async (_ev, payload) => {
    try {
      const file = String((payload && payload.path) || '');
      if (!file) return { ok: false, error: 'Kein Bildpfad angegeben.' };
      const ext = path.extname(file).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : null;
      if (!mime) return { ok: false, error: 'Nur PNG, JPG, WebP oder GIF werden unterstützt.' };
      const st = await fsp.stat(file).catch(() => null);
      if (!st || !st.isFile()) return { ok: false, error: 'Bilddatei nicht gefunden.' };
      if (st.size > 1.5 * 1024 * 1024) return { ok: false, error: 'Bild ist größer als 1,5 MB.' };
      const data = await fsp.readFile(file);
      return { ok: true, dataUrl: `data:${mime};base64,${data.toString('base64')}`, bytes: data.length, name: path.basename(file) };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:gaming:gamehub-suite-apps', async () => {
    const out = [];
    for (const item of SUITE_APPS) {
      let exePath = null;
      try {
        exePath = await findAppExe(item.productName, item.appId);
      } catch {
        exePath = null;
      }
      out.push({ ...item, exePath, installed: !!exePath });
    }
    return { ok: true, apps: out };
  });
};
