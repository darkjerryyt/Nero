'use strict';
/**
 * NeroRetro – Sitzungsverwaltung für Emulator- und Kompatibilitätsstarts.
 * Startet Prozesse ohne Shell, prüft den Spielstart (Fenster + Prozess bzw.
 * Android-Installation/App-Prozess), verwaltet das externe Emulatorfenster
 * über die Win32-Hilfe, Screenshots, Beenden und Spielzeit.
 */
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn, spawnSync } = require('child_process');
const win = require('./winhelper.cjs');
const emu = require('./emulators.cjs');
const { randomId } = require('./plan.cjs');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function captureBuffer(exe, args, timeoutMs = 25000) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      resolve({ ok: false, code: -1, buffer: Buffer.alloc(0), stderr: String((e && e.message) || e) });
      return;
    }
    const chunks = [];
    let stderr = '';
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(r);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish({ ok: false, code: -2, buffer: Buffer.concat(chunks), stderr, timeout: true });
    }, timeoutMs);
    child.stdout.on('data', (d) => chunks.push(Buffer.from(d)));
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('error', (e) => finish({ ok: false, code: -1, buffer: Buffer.concat(chunks), stderr: String((e && e.message) || e) }));
    child.on('close', (code) => finish({ ok: code === 0, code, buffer: Buffer.concat(chunks), stderr }));
  });
}

function qmpCommand(port, commands, timeoutMs = 8000) {
  return new Promise((resolve) => {
    if (!port) {
      resolve({ ok: false, error: 'Kein QMP-Port.' });
      return;
    }
    let socket;
    let done = false;
    let buffer = '';
    let idx = 0;
    let greetingSeen = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { socket && socket.destroy(); } catch { /* ignore */ }
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, error: 'QMP-Zeitüberschreitung.' }), timeoutMs);
    const sendNext = () => {
      if (idx >= commands.length) {
        finish({ ok: true });
        return;
      }
      const cmd = commands[idx++];
      try {
        socket.write(JSON.stringify(cmd) + '\r\n');
      } catch (e) {
        finish({ ok: false, error: String((e && e.message) || e) });
      }
    };
    const handleMessage = (msg) => {
      if (!msg) return;
      if (msg.greeting !== undefined || (!greetingSeen && !msg.return && !msg.error)) {
        greetingSeen = true;
        sendNext();
        return;
      }
      if (msg.error) {
        finish({ ok: false, error: msg.error.desc || JSON.stringify(msg.error) });
        return;
      }
      sendNext();
    };
    try {
      socket = net.connect({ host: '127.0.0.1', port }, () => { /* warten auf Begrüßung */ });
    } catch (e) {
      finish({ ok: false, error: String((e && e.message) || e) });
      return;
    }
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        try { handleMessage(JSON.parse(line)); } catch { /* Begrüßung kann mit \r enden */ }
      }
    });
    socket.on('error', (e) => finish({ ok: false, error: String((e && e.message) || e) }));
    socket.on('close', () => {
      if (!done) finish({ ok: idx >= commands.length, error: idx >= commands.length ? '' : 'QMP-Verbindung geschlossen.' });
    });
  });
}

function parseResolution(value) {
  const m = /^(\d{3,5})x(\d{3,5})$/.exec(String(value || ''));
  if (!m) return null;
  const w = Number(m[1]);
  const h = Number(m[2]);
  if (w < 240 || h < 160 || w > 7680 || h > 4320) return null;
  return { w, h };
}

class SessionManager {
  constructor(opts) {
    this.root = opts.root;
    this.getMainWindow = opts.getMainWindow || (() => null);
    this.onEvent = opts.onEvent || (() => undefined);
    this.onResult = opts.onResult || (() => undefined);
    this.onEnd = opts.onEnd || (() => undefined);
    this.active = null;
    this.lastSession = null;
    this.seq = 0;
  }

  emit(type, extra = {}) {
    try {
      this.onEvent({ type, at: Date.now(), ...extra });
    } catch { /* ignore */ }
  }

  getStatus() {
    const s = this.active || this.lastSession;
    if (!s) return { active: false, session: null };
    const isActive = this.active === s;
    return {
      active: isActive,
      session: {
        id: s.id,
        gameId: s.gameId,
        gameName: s.gameName,
        profileId: s.profileId,
        profileName: s.profileName,
        platform: s.platform,
        emulator: s.emulator,
        emulatorLabel: s.emulatorLabel,
        kind: s.kind,
        sessionType: s.sessionType,
        status: s.status,
        verified: s.verified,
        verifyDetail: s.verifyDetail,
        resultCode: s.resultCode || '',
        resultReported: !!s.resultReported,
        startedAt: s.startedAt,
        endedAt: s.endedAt || 0,
        uptimeMs: s.endedAt ? s.endedAt - s.startedAt : Date.now() - s.startedAt,
        pid: s.pid || 0,
        window: s.window || null,
        fullscreen: !!s.fullscreen,
        restoring: !!s.restoreState,
        logs: s.logs.slice(-24),
        android: s.android ? { serial: s.android.serial, packageName: s.android.packageName, avdName: s.android.avdName } : null,
        notes: s.notes || [],
        qmpPort: s.qmpPort || 0,
      },
    };
  }

  pushLog(session, line) {
    const t = String(line || '').replace(/\s+$/, '');
    if (!t) return;
    session.logs.push(t.slice(0, 400));
    if (session.logs.length > 120) session.logs.splice(0, session.logs.length - 120);
  }

  async start({ game, profile, plan }) {
    if (this.active) return { ok: false, code: 'SESSION_ACTIVE', error: 'Es läuft bereits eine NeroRetro-Sitzung. Bitte zuerst beenden.' };
    if (!plan || !plan.ok) return { ok: false, code: plan?.code || 'PLAN_FAILED', error: plan?.error || 'Startplan konnte nicht erstellt werden.', setup: plan?.setup };
    const id = randomId('sess');
    const session = {
      id,
      gameId: game.id,
      gameName: game.name,
      profileId: profile.id,
      profileName: profile.name,
      platform: profile.platform,
      emulator: plan.emulator,
      emulatorLabel: plan.emulator === 'native' ? 'Windows-Kompatibilität' : (plan.emulator || ''),
      emulatorVersion: plan.emulatorVersion || '',
      kind: plan.kind,
      sessionType: plan.sessionType,
      status: 'starting',
      verified: false,
      verifyDetail: 'Start wird geprüft …',
      resultReported: false,
      resultCode: '',
      startedAt: Date.now(),
      endedAt: 0,
      pid: 0,
      window: null,
      fullscreen: false,
      restoreState: null,
      logs: [],
      notes: plan.notes || [],
      warnings: plan.warnings || [],
      qmpPort: plan.qmpPort || 0,
      android: plan.android ? { ...plan.android } : null,
      stopping: false,
      ended: false,
      exitCode: null,
      promise: null,
      resolveExit: null,
      plan,
      profile,
      game,
    };
    this.active = session;
    this.lastSession = session;
    this.emit('session', { session: this.getStatus().session });

    // Vorbereitende Schritte: VM-Datenträger, Konfigurationsdateien
    try {
      if (plan.createDisk) {
        const c = plan.createDisk;
        if (!fs.existsSync(path.dirname(c.args[3] || ''))) fs.mkdirSync(path.dirname(c.args[3]), { recursive: true });
        const res = await emu.run(c.exePath, c.args, { timeoutMs: 60000 });
        if (!res.ok) {
          this.pushLog(session, (res.stderr || res.stdout || '').slice(-1500));
          return this.failBeforeSpawn(session, 'VM_CREATE_FAILED', `VM-Datenträger konnte nicht erstellt werden (qemu-img Code ${res.code}).`);
        }
        this.pushLog(session, 'VM-Datenträger erstellt: ' + c.args[3]);
      }
      for (const f of plan.filesToWrite || []) {
        fs.mkdirSync(path.dirname(f.path), { recursive: true });
        fs.writeFileSync(f.path, f.content, 'utf8');
      }
    } catch (e) {
      return this.failBeforeSpawn(session, 'PREPARE_FAILED', String((e && e.message) || e));
    }

    let child;
    try {
      child = spawn(plan.exePath, plan.args || [], {
        cwd: plan.cwd || undefined,
        env: plan.env || process.env,
        windowsHide: false,
        detached: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      return this.failBeforeSpawn(session, 'SPAWN_FAILED', String((e && e.message) || e));
    }
    session.promise = new Promise((resolve) => { session.resolveExit = resolve; });
    session.pid = child.pid || 0;
    session.child = child;
    session.status = 'verifying';
    if (child.stdout) child.stdout.on('data', (d) => this.pushLog(session, d.toString('utf8')));
    if (child.stderr) child.stderr.on('data', (d) => this.pushLog(session, d.toString('utf8')));
    child.on('error', (e) => {
      this.pushLog(session, 'Prozessfehler: ' + String((e && e.message) || e));
      if (!session.ended) {
        if (!session.resultReported) this.reportResult(session, 'failed', 'SPAWN_FAILED', 'Emulatorprozess konnte nicht gestartet werden: ' + String((e && e.message) || e));
        this.handleExit(session, -1, null);
      }
    });
    child.on('exit', (code, signal) => this.handleExit(session, code, signal));
    this.emit('session', { session: this.getStatus().session });

    if (plan.android) this.verifyAndroid(session).catch((e) => this.pushLog(session, 'Android-Prüfung: ' + String((e && e.message) || e)));
    else this.verifyExternal(session).catch((e) => this.pushLog(session, 'Startprüfung: ' + String((e && e.message) || e)));
    return { ok: true, session: this.getStatus().session };
  }

  failBeforeSpawn(session, code, error) {
    session.ended = true;
    session.endedAt = Date.now();
    session.status = 'failed';
    session.verifyDetail = error;
    session.exitCode = -1;
    if (this.active === session) this.active = null;
    this.reportResult(session, 'failed', code, error);
    try { this.onEnd(session); } catch { /* ignore */ }
    this.emit('session', { session: this.getStatus().session });
    return { ok: false, code, error, recorded: true, session: this.getStatus().session };
  }

  reportResult(session, result, code, detail) {
    if (session.resultReported) return;
    session.resultReported = true;
    session.resultCode = code;
    session.result = result;
    session.verifyDetail = detail;
    try {
      this.onResult(session, { result, code, detail, exitCode: session.exitCode });
    } catch (e) {
      this.pushLog(session, 'Ergebnisprotokollierung: ' + String((e && e.message) || e));
    }
    this.emit('result', { session: this.getStatus().session, result, code, detail });
  }

  async waitWindow(session, timeoutMs) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until && !session.ended && !session.stopping) {
      const found = await win.findWindow(session.pid);
      if (found && found.ok && found.found) return found;
      await sleep(900);
    }
    return null;
  }

  async applyInitialWindowMode(session) {
    const w = session.window;
    if (!w || !w.hwnd) return;
    if (session.profile.fullscreenMode === 'borderless') {
      const res = await win.borderless(w.hwnd);
      if (res && res.ok) {
        session.fullscreen = true;
        session.restoreState = { style: res.oldStyle, exstyle: res.oldEx, x: res.oldX, y: res.oldY, w: res.oldW, h: res.oldH };
        w.x = res.x; w.y = res.y; w.w = res.w; w.h = res.h;
      }
    }
  }

  async verifyExternal(session) {
    for (let i = 0; i < 24; i++) {
      if (session.ended || session.stopping) return;
      const found = await this.waitWindow(session, 1000);
      if (found) {
        session.window = { hwnd: String(found.hwnd), title: found.title || '', x: found.x, y: found.y, w: found.w, h: found.h, style: found.style, exstyle: found.exstyle };
        await this.applyInitialWindowMode(session);
        const alive = this.isAlive(session);
        if (alive && !session.ended) {
          session.verified = true;
          session.status = 'running';
          session.verifyDetail = `Fenster erkannt („${session.window.title || 'Emulator'}“), Prozess läuft.`;
          this.reportResult(session, 'verified', 'START_VERIFIED', session.verifyDetail);
          this.emit('session', { session: this.getStatus().session });
        }
        return;
      }
      if (!this.isAlive(session)) return;
    }
    if (session.ended || session.stopping) return;
    if (this.isAlive(session)) {
      session.status = 'running';
      session.verifyDetail = 'Prozess läuft, aber es wurde kein Emulatorfenster erkannt. Start nicht bestätigt.';
      this.reportResult(session, 'unverified', 'WINDOW_TIMEOUT', session.verifyDetail);
      this.emit('session', { session: this.getStatus().session });
    }
  }

  adb(session, args, timeoutMs = 20000) {
    const serial = session.android.serial;
    return emu.run(session.android.adb, ['-s', serial, ...args], { timeoutMs });
  }

  async waitAndroidBoot(session, timeoutMs = 240000) {
    const until = Date.now() + timeoutMs;
    let deviceSeen = false;
    while (Date.now() < until && !session.ended && !session.stopping) {
      const st = await this.adb(session, ['get-state'], 5000);
      if (st.ok && /device/.test(st.stdout || '')) {
        deviceSeen = true;
        const boot = await this.adb(session, ['shell', 'getprop', 'sys.boot_completed'], 5000);
        if (boot.ok && String(boot.stdout || '').trim() === '1') return { ok: true };
      }
      if (!this.isAlive(session)) return { ok: false, code: 'PROCESS_EXITED', error: 'Android-Emulator wurde beendet.' };
      await sleep(deviceSeen ? 2200 : 3000);
    }
    return { ok: false, code: deviceSeen ? 'BOOT_TIMEOUT' : 'ADB_TIMEOUT', error: deviceSeen ? 'Android-Start hat das Zeitlimit überschritten.' : 'ADB hat das virtuelle Gerät nicht gefunden.' };
  }

  async verifyAndroid(session) {
    const a = session.android;
    const p = session.profile;
    const winFoundPromise = this.waitWindow(session, 30000).then((w) => {
      if (w) {
        session.window = { hwnd: String(w.hwnd), title: w.title || '', x: w.x, y: w.y, w: w.w, h: w.h, style: w.style, exstyle: w.exstyle };
        this.applyInitialWindowMode(session).catch(() => undefined);
      }
    });
    const boot = await this.waitAndroidBoot(session);
    if (!boot.ok) {
      if (session.ended) return;
      this.reportResult(session, 'failed', boot.code, boot.error);
      session.status = 'failed';
      this.emit('session', { session: this.getStatus().session });
      await this.stop(true).catch(() => undefined);
      return;
    }
    this.pushLog(session, 'Android gebootet: ' + a.serial);
    const inst = await this.adb(session, ['install', '-r', a.apkPath], 300000);
    const outText = (inst.stdout || '') + '\n' + (inst.stderr || '');
    if (!/Success/i.test(outText)) {
      this.pushLog(session, outText.slice(-1000));
      session.status = 'failed';
      this.reportResult(session, 'failed', 'ANDROID_INSTALL_FAILED', 'APK-Installation fehlgeschlagen: ' + (outText.split(/\r?\n/).filter(Boolean).slice(-2).join(' ') || 'ohne Meldung'));
      this.emit('session', { session: this.getStatus().session });
      await this.stop(true).catch(() => undefined);
      return;
    }
    // Auflösung / DPI
    const res = parseResolution(p.resolution);
    if (res) await this.adb(session, ['shell', 'wm', 'size', `${res.w}x${res.h}`], 10000);
    if (p.dpi > 0) await this.adb(session, ['shell', 'wm', 'density', String(p.dpi)], 10000);
    // Netzwerk im Gast abschalten
    if (a.disableNetwork) {
      await this.adb(session, ['shell', 'svc', 'wifi', 'disable'], 8000);
      await this.adb(session, ['shell', 'svc', 'data', 'disable'], 8000);
    }
    // Lautstärke (Android-Medienstrom, 0..15)
    if (typeof a.volume === 'number' && a.volume >= 0) {
      const steps = Math.max(0, Math.min(15, Math.round((a.volume / 100) * 15)));
      await this.adb(session, ['shell', 'media', 'volume', '--stream', '3', '--set', String(steps)], 8000);
    }
    if (!a.packageName) {
      session.status = 'failed';
      this.reportResult(session, 'failed', 'APK_PACKAGE_UNKNOWN', 'Paketname der APK unbekannt; App kann nicht automatisch gestartet werden.');
      await this.stop(true).catch(() => undefined);
      return;
    }
    const startRes = await this.adb(session, ['shell', 'monkey', '-p', a.packageName, '-c', 'android.intent.category.LAUNCHER', '1'], 25000);
    this.pushLog(session, 'monkey: ' + ((startRes.stdout || '') + (startRes.stderr || '')).trim().slice(-300));
    let appPid = '';
    for (let i = 0; i < 16; i++) {
      if (session.ended || session.stopping) return;
      const pid = await this.adb(session, ['shell', 'pidof', a.packageName], 5000);
      appPid = String(pid.stdout || '').trim().split(/\s+/)[0] || '';
      if (appPid) break;
      await sleep(1000);
    }
    await winFoundPromise;
    if (session.ended || session.stopping) return;
    const alive = this.isAlive(session);
    if (alive && appPid && session.window) {
      session.verified = true;
      session.status = 'running';
      session.verifyDetail = `APK installiert und gestartet (${a.packageName}, PID ${appPid}), Emulatorfenster erkannt.`;
      this.reportResult(session, 'verified', 'START_VERIFIED', session.verifyDetail);
    } else if (alive) {
      session.status = 'running';
      session.verifyDetail = appPid
        ? `App-Prozess läuft (PID ${appPid}), aber Emulatorfenster nicht erkannt. Start nicht bestätigt.`
        : `APK installiert, App-Prozess ${a.packageName} aber nicht gefunden. Start nicht bestätigt.`;
      this.reportResult(session, 'unverified', appPid ? 'WINDOW_TIMEOUT' : 'LAUNCH_UNVERIFIED', session.verifyDetail);
    }
    this.emit('session', { session: this.getStatus().session });
  }

  isAlive(session) {
    if (!session || session.ended) return false;
    try {
      if (session.child && session.child.exitCode !== null) return false;
      process.kill(session.pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  handleExit(session, code, signal) {
    if (session.ended) return;
    session.ended = true;
    session.endedAt = Date.now();
    session.exitCode = code;
    if (this.active === session) this.active = null;
    if (!session.stopping) {
      if (!session.resultReported) {
        session.status = 'failed';
        const detail = code === null || code === undefined
          ? `Prozess wurde beendet (Signal ${signal || 'unbekannt'}), bevor ein Fenster/Start bestätigt war.`
          : `Prozess endete mit Code ${code}, bevor ein Fenster/Start bestätigt war.`;
        this.reportResult(session, 'failed', 'PROCESS_EXITED', detail);
      } else {
        session.status = session.verified ? 'stopped' : 'failed';
      }
    } else {
      session.status = 'stopped';
      if (!session.resultReported) {
        this.reportResult(session, session.verified ? 'verified' : 'failed', session.verified ? 'STOPPED_BY_USER' : 'STOPPED_BY_USER', 'Sitzung vor der Startbestätigung vom Nutzer beendet.');
      }
    }
    try {
      if (session.resolveExit) session.resolveExit({ code, signal });
    } catch { /* ignore */ }
    try { this.onEnd(session); } catch (e) { this.pushLog(session, 'Sitzungsende: ' + String((e && e.message) || e)); }
    this.emit('session', { session: this.getStatus().session });
  }

  async stop(force = false) {
    const session = this.active;
    if (!session) return { ok: true, alreadyStopped: true };
    session.stopping = true;
    session.status = 'stopping';
    this.emit('session', { session: this.getStatus().session });
    if (session.android && session.window) {
      await this.adb(session, ['emu', 'kill'], 8000).catch(() => undefined);
    } else if (session.sessionType === 'qemu' && session.qmpPort) {
      await qmpCommand(session.qmpPort, [{ execute: 'qmp_capabilities' }, { execute: 'quit' }], 4000).catch(() => undefined);
    }
    if (this.isAlive(session) && session.window && session.window.hwnd) {
      await win.closeWindow(session.window.hwnd).catch(() => undefined);
    }
    if (!force && this.isAlive(session)) {
      await Promise.race([session.promise, sleep(8000)]);
    }
    if (this.isAlive(session)) {
      await sleep(force ? 300 : 800);
      if (this.isAlive(session) && process.platform === 'win32') {
        try {
          spawnSync('taskkill.exe', ['/PID', String(session.pid), '/T', '/F'], { windowsHide: true, timeout: 10000 });
        } catch { /* ignore */ }
      }
      await Promise.race([session.promise, sleep(2500)]);
      if (this.isAlive(session)) {
        try { process.kill(session.pid); } catch { /* ignore */ }
        await Promise.race([session.promise, sleep(1200)]);
      }
      if (this.active === session && this.isAlive(session) === false) this.handleExit(session, null, 'forced');
    }
    return { ok: !this.active, session: this.getStatus().session };
  }

  async focusEmulator() {
    const s = this.active;
    if (!s) return { ok: false, error: 'Keine aktive Sitzung.' };
    if (!s.window || !s.window.hwnd) return { ok: false, error: 'Emulatorfenster ist noch nicht erkannt.' };
    return win.focusWindow(s.window.hwnd);
  }

  focusMainWindow() {
    const mw = this.getMainWindow();
    if (mw) {
      try {
        if (mw.isMinimized()) mw.restore();
        mw.show();
        mw.focus();
      } catch { /* ignore */ }
    }
    return { ok: true };
  }

  async setFullscreen(enabled) {
    const s = this.active;
    if (!s) return { ok: false, error: 'Keine aktive Sitzung.' };
    if (!s.window || !s.window.hwnd) return { ok: false, error: 'Emulatorfenster ist noch nicht erkannt.' };
    if (enabled) {
      if (s.fullscreen) return { ok: true, fullscreen: true };
      const res = await win.borderless(s.window.hwnd);
      if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'Vollbild konnte nicht gesetzt werden.' };
      s.fullscreen = true;
      s.restoreState = { style: res.oldStyle, exstyle: res.oldEx, x: res.oldX, y: res.oldY, w: res.oldW, h: res.oldH };
      s.window.x = res.x; s.window.y = res.y; s.window.w = res.w; s.window.h = res.h;
      this.emit('session', { session: this.getStatus().session });
      return { ok: true, fullscreen: true };
    }
    if (!s.fullscreen || !s.restoreState) return { ok: true, fullscreen: false };
    const res = await win.restoreWindow(s.window.hwnd, s.restoreState);
    if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'Fenster konnte nicht wiederhergestellt werden.' };
    s.fullscreen = false;
    s.window.x = res.x; s.window.y = res.y; s.window.w = res.w; s.window.h = res.h;
    s.restoreState = null;
    this.emit('session', { session: this.getStatus().session });
    return { ok: true, fullscreen: false };
  }

  async setWindowSize(width, height) {
    const s = this.active;
    if (!s) return { ok: false, error: 'Keine aktive Sitzung.' };
    if (!s.window || !s.window.hwnd) return { ok: false, error: 'Emulatorfenster ist noch nicht erkannt.' };
    const w = Math.max(240, Math.min(7680, Math.round(Number(width) || 0)));
    const h = Math.max(160, Math.min(4320, Math.round(Number(height) || 0)));
    if (s.fullscreen) {
      const off = await this.setFullscreen(false);
      if (!off.ok) return off;
    }
    const res = await win.placeWindow(s.window.hwnd, { clientW: w, clientH: h, x: Math.max(20, s.window.x || 60), y: Math.max(20, s.window.y || 40) });
    if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'Fenstergröße konnte nicht gesetzt werden.' };
    s.window.x = res.x; s.window.y = res.y; s.window.w = res.w; s.window.h = res.h;
    this.emit('session', { session: this.getStatus().session });
    return { ok: true, width: w, height: h };
  }

  async screenshot(outFile) {
    const s = this.active;
    if (!s) return { ok: false, error: 'Keine aktive Sitzung.' };
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    let method = '';
    let error = '';
    if (s.android && s.android.serial) {
      const cap = await captureBuffer(s.android.adb, ['-s', s.android.serial, 'exec-out', 'screencap', '-p'], 25000);
      if (cap.ok && cap.buffer.length > 100 && cap.buffer[0] === 0x89 && cap.buffer[1] === 0x50) {
        fs.writeFileSync(outFile, cap.buffer);
        method = 'adb-screencap';
      } else {
        error = 'ADB-Screencap fehlgeschlagen: ' + (cap.stderr || '').slice(0, 160);
      }
    }
    if (!method && s.sessionType === 'qemu' && s.qmpPort) {
      try {
        const res = await qmpCommand(s.qmpPort, [
          { execute: 'qmp_capabilities' },
          { execute: 'screendump', arguments: { filename: outFile, format: 'png' } },
        ], 12000);
        if (res.ok && fs.existsSync(outFile) && fs.statSync(outFile).size > 100) method = 'qemu-qmp-screendump';
        else if (fs.existsSync(outFile)) {
          try { fs.unlinkSync(outFile); } catch { /* ignore */ }
        }
        if (!method && !res.ok) error = res.error || 'QEMU-Screendump fehlgeschlagen.';
      } catch (e) {
        error = String((e && e.message) || e);
      }
    }
    if (!method && s.window && s.window.hwnd) {
      const res = await win.screenshot(s.window.hwnd, outFile);
      if (res && res.ok && fs.existsSync(outFile) && fs.statSync(outFile).size > 100) method = res.method === 'screen' ? 'fenster-screenshot' : 'fenster-screenshot';
      else error = (res && res.error) || error || 'Fenster-Screenshot fehlgeschlagen.';
    }
    if (!method) {
      if (fs.existsSync(outFile)) { try { fs.unlinkSync(outFile); } catch { /* ignore */ } }
      return { ok: false, error: error || 'Screenshot nicht möglich (kein Fenster erkannt).' };
    }
    return { ok: true, path: outFile, method, sizeBytes: fs.statSync(outFile).size };
  }

  androidSnapshot(action, name) {
    const s = this.active;
    if (!s || !s.android) return { ok: false, error: 'Keine aktive Android-Sitzung.' };
    const clean = String(name || '').trim();
    if (!/^[A-Za-z0-9_.-]{1,60}$/.test(clean)) return { ok: false, error: 'Ungültiger Snapshot-Name.' };
    if (!['save', 'load', 'delete', 'list'].includes(action)) return { ok: false, error: 'Unbekannte Snapshot-Aktion.' };
    const args = action === 'list' ? ['emu', 'avd', 'snapshot', 'list'] : ['emu', 'avd', 'snapshot', action, clean];
    return this.adb(s, args, 60000).then((res) => ({ ok: res.ok, output: ((res.stdout || '') + (res.stderr || '')).trim().slice(0, 2000) }));
  }
}

module.exports = { SessionManager, parseResolution, qmpCommand, captureBuffer };
