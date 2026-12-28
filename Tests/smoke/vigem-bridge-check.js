'use strict';
/*
 * Prüft den NeroViGEmBridge-Helfer real gegen den installierten ViGEmBus-Treiber:
 *   - virtuellen Xbox-360-Controller erstellen
 *   - Eingabebericht senden und über XInput (Windows) auslesen
 *   - Not-Aus/stop: Gerät wird entfernt
 *   - Absturzsimulation (Prozess töten): Gerät wird entfernt
 * Aufruf: node Tests/smoke/vigem-bridge-check.js
 */
const { spawn, spawnSync } = require('child_process');
const path = require('path');

const helper = path.join(__dirname, '..', '..', 'Apps', 'NeroControl', 'native', 'NeroViGEmBridge.exe');
const psScript = path.join(__dirname, 'vigem-xinput-read.ps1');

function readXInput(slot = 0) {
  const res = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psScript, '-Slot', String(slot)], {
    encoding: 'utf8',
    timeout: 20000,
  });
  const line = String(res.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '{}';
  try {
    return JSON.parse(line);
  } catch {
    return { connected: false, raw: res.stdout, err: res.stderr };
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitFor(pred, timeoutMs = 8000, stepMs = 150) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const v = await pred();
    if (v) return v;
    await sleep(stepMs);
  }
  return null;
}

async function main() {
  const results = [];
  const check = (name, ok, detail) => {
    results.push({ name, ok: !!ok, detail });
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' – ' + JSON.stringify(detail) : ''}`);
  };

  const child = spawn(helper, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const events = [];
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      try {
        events.push(JSON.parse(line));
      } catch {
        events.push({ raw: line });
      }
    }
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString('utf8')));
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  const send = (obj) => child.stdin.write(JSON.stringify(obj) + '\n');

  const ready = await waitFor(() => events.find((e) => e.event === 'ready'));
  check('Helfer startet und findet ViGEmBus', ready && ready.ok === true, ready || { stderr });
  if (!ready || !ready.ok) {
    child.kill();
    process.exitCode = 1;
    return;
  }

  const before = readXInput(0);
  check('Vor dem Start: XInput-Slot 0 frei oder belegt (Ausgangszustand erfasst)', true, before);

  send({ cmd: 'create' });
  const created = await waitFor(() => events.find((e) => e.event === 'created'));
  check('Virtueller Controller erstellt', created && created.ok === true, created);
  if (!created || !created.ok) {
    child.kill();
    process.exitCode = 1;
    return;
  }

  const slot = Number.isInteger(created.userIndex) ? created.userIndex : 0;
  const visible = await waitFor(() => {
    const s = readXInput(slot);
    return s.connected ? s : null;
  }, 8000, 400);
  check(`Virtuelles Gerät erscheint in XInput (Slot ${slot})`, !!visible, visible || readXInput(slot));

  send({ cmd: 'update', buttons: 0x1000, lt: 0, rt: 0, lx: 16384, ly: 0, rx: 0, ry: 0 });
  const pressed = await waitFor(() => {
    const s = readXInput(slot);
    return s.connected && (s.buttons & 0x1000) === 0x1000 && Math.abs(s.lx - 16384) <= 64 ? s : null;
  }, 6000, 300);
  check('Eingabebericht kommt in XInput an (A + linker Stick)', !!pressed, pressed || readXInput(slot));

  send({ cmd: 'update', buttons: 0x2000, lt: 128, rt: 255, lx: -32768, ly: 32767, rx: 12000, ry: -12000 });
  const second = await waitFor(() => {
    const s = readXInput(slot);
    return s.connected && s.buttons === 0x2000 && s.lt === 128 && s.rt === 255 && Math.abs(s.lx + 32768) <= 64 && Math.abs(s.ly - 32767) <= 64
      ? s
      : null;
  }, 6000, 300);
  check('Buttons, Trigger und Y-Achse werden korrekt übertragen', !!second, second || readXInput(slot));

  send({ cmd: 'stop' });
  const exit1 = await Promise.race([exited, sleep(5000).then(() => null)]);
  check('stop beendet den Helfer', !!exit1, exit1 || 'kein Exit');
  const gone = await waitFor(() => {
    const s = readXInput(slot);
    return s.connected === false ? s : null;
  }, 6000, 400);
  check('Controller nach stop aus XInput entfernt', !!gone, gone || readXInput(slot));

  // Absturzsimulation: Prozess ohne stop beenden.
  const crashChild = spawn(helper, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const crashEvents = [];
  let crashBuf = '';
  crashChild.stdout.on('data', (d) => {
    crashBuf += d.toString('utf8');
    let idx;
    while ((idx = crashBuf.indexOf('\n')) >= 0) {
      const line = crashBuf.slice(0, idx).trim();
      crashBuf = crashBuf.slice(idx + 1);
      if (!line) continue;
      try {
        crashEvents.push(JSON.parse(line));
      } catch {
        /* ignore */
      }
    }
  });
  await waitFor(() => crashEvents.find((e) => e.event === 'ready' && e.ok));
  crashChild.stdin.write(JSON.stringify({ cmd: 'create' }) + '\n');
  const crashCreated = await waitFor(() => crashEvents.find((e) => e.event === 'created' && e.ok));
  check('Zweiter virtueller Controller für Absturztest erstellt', !!crashCreated, crashCreated);
  const crashSlot = crashCreated && Number.isInteger(crashCreated.userIndex) ? crashCreated.userIndex : 0;
  if (crashCreated) {
    crashChild.kill('SIGKILL');
    const crashGone = await waitFor(() => {
      const s = readXInput(crashSlot);
      return s.connected === false ? s : null;
    }, 8000, 500);
    check('Nach Absturz des Helfers wird das Gerät entfernt', !!crashGone, crashGone || readXInput(crashSlot));
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} Prüfungen bestanden`);
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
