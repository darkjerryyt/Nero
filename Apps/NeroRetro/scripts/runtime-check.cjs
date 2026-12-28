'use strict';
/**
 * NeroRetro – manueller Laufzeit-Smoke-Test (nur Windows, ohne Electron-GUI).
 * Registriert die echten IPC-Handler mit einer temporären Datenwurzel, importiert
 * eine Kopie von winver.exe als Windows-Spiel und prüft echten Start (Fenster),
 * randloses Vollbild, Fenstergröße, Screenshot und sauberes Beenden.
 * Es werden ausschließlich temporäre Dateien unter %TEMP% verwendet.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const csc = [
  path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
].find((p) => fs.existsSync(p));

// Harmloses eigenes Testfenster (WinForms), wird zur Laufzeit in %TEMP% kompiliert.
// Kein Bestandteil der App und wird nach dem Test gelöscht.
const CS_SOURCE = `
using System;
using System.Windows.Forms;
public class NeroRetroTestWindow {
  [STAThread]
  public static void Main(string[] args) {
    Application.EnableVisualStyles();
    var form = new Form();
    form.Text = "NeroRetro Laufzeittest";
    form.Width = 820;
    form.Height = 620;
    form.StartPosition = FormStartPosition.CenterScreen;
    form.BackColor = System.Drawing.Color.FromArgb(18, 22, 22);
    Application.Run(form);
  }
}
`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'neroretro-runtime-'));
const appdata = path.join(tmp, 'appdata');
fs.mkdirSync(appdata, { recursive: true });

const handlers = new Map();
const ipc = require('../electron/ipc.cjs');
ipc.register({
  ipcMain: { handle: (ch, fn) => handlers.set(ch, fn) },
  app: { getVersion: () => '1.0.0', getPath: () => appdata },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  shell: { openPath: async () => '', showItemInFolder: () => undefined },
  dataDir: () => appdata,
  mainWindowRef: () => null,
});
const call = (name, payload) => handlers.get(`nero:retro:${name}`)(null, payload);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cleanup() {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
}

(async () => {
  const out = { ok: false, steps: [] };
  try {
    if (!csc) throw new Error('csc.exe (.NET Framework 4.x) nicht gefunden – Laufzeittest benötigt einen lokalen Compiler für das Testfenster.');
    const csFile = path.join(tmp, 'TestWindow.cs');
    const testExe = path.join(tmp, 'TestWindow.exe');
    fs.writeFileSync(csFile, CS_SOURCE, 'utf8');
    const cc = spawnSync(csc, ['/nologo', '/target:winexe', '/out:' + testExe, '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', csFile], { windowsHide: true, encoding: 'utf8' });
    if (cc.status !== 0 || !fs.existsSync(testExe)) throw new Error('Testfenster konnte nicht kompiliert werden: ' + ((cc.stdout || '') + (cc.stderr || '')).slice(0, 400));
    const srcDir = path.join(tmp, 'src', 'RuntimeVerify');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.copyFileSync(testExe, path.join(srcDir, 'GAME.EXE'));

    const analysis = await call('analyze-import', { paths: [srcDir] });
    out.analysis = { platform: analysis.drafts[0].detection.platform, fileType: analysis.drafts[0].detection.fileType, confidence: analysis.drafts[0].detection.confidence };
    const imported = await call('confirm-import', { draft: { sourcePath: srcDir, platform: 'win10', name: 'Laufzeitprüfung', year: '2026' } });
    if (!imported.ok) throw new Error('Import fehlgeschlagen: ' + imported.error);
    const game = imported.game;
    const profile = game.profiles[0];
    out.imported = { gameId: game.id, profileId: profile.id, emulator: profile.emulator };
    if (profile.emulator !== 'native') throw new Error('Unerwarteter Emulator: ' + profile.emulator);

    // Optional Randlos-Vollbild direkt beim Start testen (Profil vorher setzen)
    const upd = await call('profile-update', { gameId: game.id, profileId: profile.id, patch: { fullscreenMode: 'borderless' } });
    if (!upd.ok) throw new Error('Profil-Update fehlgeschlagen: ' + upd.error);

    const started = await call('session-start', { gameId: game.id, profileId: profile.id });
    out.startCall = { ok: started.ok, code: started.code || 'OK', error: started.error || '' };
    if (!started.ok) throw new Error('Start fehlgeschlagen: ' + started.error);

    let st;
    for (let i = 0; i < 40; i++) {
      await sleep(500);
      st = await call('session-get');
      if (st.session && (st.session.verified || st.session.resultReported)) break;
    }
    out.afterVerify = {
      active: st.active,
      verified: !!(st.session && st.session.verified),
      status: st.session && st.session.status,
      detail: st.session && st.session.verifyDetail,
      window: st.session && st.session.window ? { title: st.session.window.title, w: st.session.window.w, h: st.session.window.h } : null,
      fullscreen: !!(st.session && st.session.fullscreen),
      logs: st.session ? st.session.logs.slice(-4) : [],
    };
    if (!st.session || !st.session.verified) throw new Error('Start nicht bestätigt: ' + (st.session && st.session.verifyDetail));

    // Fenstergröße setzen
    const sizeRes = await call('session-window-size', { width: 640, height: 480 });
    out.windowSize = { ok: sizeRes.ok, error: sizeRes.error || '', window: sizeRes.session && sizeRes.session.window ? { w: sizeRes.session.window.w, h: sizeRes.session.window.h } : null };

    // Randloses Vollbild aus und wieder ein
    const fsOff = await call('session-fullscreen', { enabled: false });
    const fsOn = await call('session-fullscreen', { enabled: true });
    out.fullscreenToggle = { off: fsOff.ok, on: fsOn.ok, error: fsOff.error || fsOn.error || '' };
    const fsOff2 = await call('session-fullscreen', { enabled: false });
    out.fullscreenToggle.restored = fsOff2.ok;

    // Screenshot
    const shot = await call('session-screenshot');
    out.screenshot = { ok: shot.ok, method: shot.method || '', error: shot.error || '', sizeBytes: shot.screenshot ? shot.screenshot.sizeBytes : 0 };
    if (shot.ok && shot.screenshot) {
      const file = path.join(appdata, 'NeroRetro', 'screenshots', shot.screenshot.file);
      out.screenshot.exists = fs.existsSync(file);
      if (out.screenshot.exists) {
        const b = fs.readFileSync(file);
        out.screenshot.pngSignature = b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
      }
    }

    // Fokus / Zurück zu NeroRetro (ohne MainWindow nur Aufruf)
    const back = await call('session-back');
    out.back = { ok: back.ok };

    // Sauber beenden
    const t0 = Date.now();
    const stopped = await call('session-stop', { force: false });
    let ended = stopped.alreadyStopped || stopped.ok;
    for (let i = 0; i < 30; i++) {
      await sleep(300);
      const s2 = await call('session-get');
      if (!s2.active) { ended = true; break; }
    }
    const afterStop = await call('session-get');
    const lib = await call('library-get');
    const g2 = lib.library.games.find((g) => g.id === game.id);
    const compat = lib.library.compat.filter((c) => c.gameId === game.id);
    out.stop = {
      okCall: stopped.ok,
      alreadyStopped: !!stopped.alreadyStopped,
      activeAfter: afterStop.active,
      tookMs: Date.now() - t0,
      playtimeMs: g2 ? g2.playtimeMs : 0,
      launchCount: g2 ? g2.launchCount : 0,
      lastResult: g2 && g2.lastSession ? g2.lastSession.result : '',
      lastDetail: g2 && g2.lastSession ? g2.lastSession.detail : '',
      compat: compat.map((c) => ({ result: c.result, code: c.code, emulator: c.emulator, version: c.emulatorVersion || '' })),
    };
    out.ok = !!(out.afterVerify.verified && out.stop.activeAfter === false && out.stop.lastResult === 'verified' && out.stop.playtimeMs > 0 && out.screenshot.ok);
    if (!out.ok) out.note = 'Mindestens eine Laufzeitprüfung (Start bestätigt, Beenden, Spielzeit, Screenshot) war nicht erfolgreich.';
  } catch (e) {
    out.error = String((e && e.stack) || e);
    try {
      const st = await call('session-get');
      if (st.active) await call('session-stop', { force: true });
    } catch { /* ignore */ }
  } finally {
    cleanup();
  }
  console.log(JSON.stringify(out, null, 2));
  process.exit(out.ok ? 0 : 1);
})();
