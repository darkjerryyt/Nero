'use strict';
/* NeroPing – Netzwerkdiagnose (Hauptprozess).
 * Nur lesende Abfragen; Hosts werden streng validiert und nie über eine Shell ausgeführt.
 */
const dns = require('dns').promises;
const net = require('net');
const { performance } = require('perf_hooks');
const { runCommand, runPowerShellJson } = require('./gaming-core.cjs');

function isValidHost(raw) {
  const h = String(raw || '').trim();
  if (!h || h.length > 253) return false;
  if (/[\s;&|<>`"'()$\\/]/.test(h)) return false;
  if (/^\[?[0-9a-fA-F:]+\]?$/.test(h)) return true;
  if (/^[0-9a-fA-F:.]+$/.test(h)) return true;
  return /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(h);
}

function cleanHost(raw) {
  return String(raw || '').trim().replace(/^\[|\]$/g, '');
}

function parsePingOutput(text) {
  const raw = String(text || '');
  const m = /(?:time|zeit)\s*([=<])\s*(\d+(?:[.,]\d+)?)\s*ms/i.exec(raw);
  const ttlM = /(?:ttl|lebensdauer)\s*[=:]\s*(\d+)/i.exec(raw);
  if (m) {
    const value = Number(m[2].replace(',', '.'));
    return {
      ok: true,
      rttMs: m[1] === '<' ? Math.max(0.1, value / 2) : value,
      ttl: ttlM ? Number(ttlM[1]) : null,
      error: null,
    };
  }
  let error = 'Keine Antwort (Zeitüberschreitung oder Paketverlust).';
  if (/could not find host|konnte host|nicht gefunden|unknown host|name or service not known/i.test(raw)) {
    error = 'Hostname konnte nicht aufgelöst werden.';
  } else if (/unreachable|nicht erreichbar|destination host/i.test(raw)) {
    error = 'Ziel nicht erreichbar.';
  } else if (/general failure|allgemeiner fehler/i.test(raw)) {
    error = 'Allgemeiner Netzwerkfehler.';
  } else if (/timed out|zeitüberschreitung/i.test(raw)) {
    error = 'Zeitüberschreitung der Anforderung.';
  }
  return { ok: false, rttMs: null, ttl: null, error };
}

async function pingOnce(payload) {
  const host = cleanHost(payload && payload.host);
  const at = Date.now();
  if (!isValidHost(host)) return { ok: false, host, at, rttMs: null, ttl: null, error: 'Ungültiges Ziel.' };
  const timeoutMs = Math.max(250, Math.min(10000, Number(payload && payload.timeoutMs) || 1500));
  if (process.platform !== 'win32') {
    return { ok: false, host, at, rttMs: null, ttl: null, error: 'ICMP-Ping ist in dieser Version nur unter Windows verfügbar.' };
  }
  const res = await runCommand('ping.exe', ['-n', '1', '-w', String(Math.round(timeoutMs)), host], {
    timeoutMs: timeoutMs + 3000,
  });
  if (res.code === -2) {
    return { ok: false, host, at, rttMs: null, ttl: null, error: 'Ping-Zeitüberschreitung.' };
  }
  if (res.code === -1) {
    return { ok: false, host, at, rttMs: null, ttl: null, error: 'ping.exe konnte nicht gestartet werden.' };
  }
  const parsed = parsePingOutput(`${res.stdout || ''}\n${res.stderr || ''}`);
  return { ok: parsed.ok, host, at, rttMs: parsed.rttMs, ttl: parsed.ttl, error: parsed.error };
}

async function dnsLookup(payload) {
  const host = cleanHost(payload && payload.host);
  if (!isValidHost(host)) return { ok: false, host, durationMs: null, addresses: [], ipv4: [], ipv6: [], reverse: [], error: 'Ungültiger Hostname.' };
  const started = performance.now();
  const addresses = [];
  let error = null;
  try {
    const res = await dns.lookup(host, { all: true, verbatim: true });
    for (const r of res) addresses.push({ address: r.address, family: r.family });
  } catch (e) {
    error = String((e && e.code) || (e && e.message) || e);
  }
  const [r4, r6] = await Promise.allSettled([dns.resolve4(host), dns.resolve6(host)]);
  const ipv4 = r4.status === 'fulfilled' ? r4.value : [];
  const ipv6 = r6.status === 'fulfilled' ? r6.value : [];
  if (!addresses.length) {
    for (const a of ipv4) addresses.push({ address: a, family: 4 });
    for (const a of ipv6) addresses.push({ address: a, family: 6 });
  }
  const reverse = [];
  const first = addresses[0];
  if (first) {
    try {
      reverse.push(...(await dns.reverse(first.address)));
    } catch {
      /* Reverse-DNS ist optional */
    }
  }
  const durationMs = performance.now() - started;
  const ok = addresses.length > 0;
  return {
    ok,
    host,
    durationMs,
    addresses,
    ipv4,
    ipv6,
    reverse,
    error: ok ? null : error || 'Keine Adresse aufgelöst.',
  };
}

function tcpTest(payload) {
  const host = cleanHost(payload && payload.host);
  const port = Number(payload && payload.port);
  if (!isValidHost(host)) return Promise.resolve({ ok: false, host, port, connectMs: null, error: 'Ungültiger Host.' });
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.resolve({ ok: false, host, port, connectMs: null, error: 'Ungültiger Port (1–65535).' });
  }
  const timeoutMs = Math.max(250, Math.min(15000, Number(payload && payload.timeoutMs) || 3000));
  return new Promise((resolve) => {
    const started = performance.now();
    let settled = false;
    const socket = new net.Socket();
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.destroy();
      } catch {
        /* ignore */
      }
      resolve(result);
    };
    const timer = setTimeout(() => {
      finish({ ok: false, host, port, connectMs: null, error: `Zeitüberschreitung nach ${timeoutMs} ms.` });
    }, timeoutMs);
    socket.once('connect', () => {
      finish({
        ok: true,
        host,
        port,
        connectMs: performance.now() - started,
        localPort: socket.localPort ?? null,
        remoteAddress: socket.remoteAddress ?? null,
        error: null,
      });
    });
    socket.once('error', (e) => {
      finish({
        ok: false,
        host,
        port,
        connectMs: null,
        error: e && e.code ? `${e.code}${e.message ? ` – ${e.message}` : ''}` : String((e && e.message) || e),
      });
    });
    try {
      socket.connect({ host, port });
    } catch (e) {
      finish({ ok: false, host, port, connectMs: null, error: String((e && e.message) || e) });
    }
  });
}

function parseNetshWlan(text) {
  const out = [];
  let cur = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf(':');
    if (idx < 0) continue;
    const key = trimmed.slice(0, idx).trim().toLowerCase();
    const value = trimmed.slice(idx + 1).trim();
    if (key === 'name' || key === 'schnittstelle name' || key === 'interface name') {
      cur = { name: value, ssid: null, state: null, signalPct: null, radioType: null, receiveRate: null, transmitRate: null };
      out.push(cur);
      continue;
    }
    if (key === 'beschreibung' || key === 'description') continue;
    if (!cur) continue;
    if (key === 'ssid') cur.ssid = value || null;
    else if (key === 'status' || key === 'state') cur.state = value || null;
    else if (key === 'signal' || key === 'signalstärke') {
      const m = /(\d+)\s*%/.exec(value);
      if (m) cur.signalPct = Number(m[1]);
    } else if (key === 'radio type' || key === 'funktyp' || key === 'physischer funktyp') cur.radioType = value || null;
    else if (/receive rate|empfangsrate/i.test(key)) cur.receiveRate = value || null;
    else if (/transmit rate|übertragungsrate|sendedatenrate/i.test(key)) cur.transmitRate = value || null;
  }
  return out.filter((w) => w.name);
}

async function networkAdapters() {
  if (process.platform !== 'win32') {
    return { ok: false, adapters: [], wifi: [], connectionType: null, error: 'Nur unter Windows verfügbar.' };
  }
  const script = `
$adapterList = @(Get-NetAdapter | ForEach-Object {
  $a = $_
  $ip = Get-NetIPConfiguration -InterfaceIndex $a.ifIndex
  $v4 = @(); $gw = @(); $dns = @()
  if ($ip) {
    $v4 = @($ip.IPv4Address | ForEach-Object { [string]$_.IPAddress })
    $gw = @($ip.IPv4DefaultGateway | ForEach-Object { [string]$_.NextHop })
    $dns = @($ip.DNSServer | Where-Object { $_.AddressFamily -eq 2 } | ForEach-Object { @($_.ServerAddresses) | ForEach-Object { [string]$_ } })
  }
  [pscustomobject]@{
    name = [string]$a.Name; description = [string]$a.InterfaceDescription; status = [string]$a.Status
    linkSpeed = [string]$a.LinkSpeed; mac = [string]$a.MacAddress; ifIndex = [int]$a.ifIndex
    ipv4 = $v4; gateway = $gw; dns = $dns
  }
})
[pscustomobject]@{ adapters = $adapterList } | ConvertTo-Json -Depth 6 -Compress`;
  const [ps, wlan] = await Promise.all([
    runPowerShellJson(script, { timeoutMs: 9000 }),
    runCommand('netsh.exe', ['wlan', 'show', 'interfaces'], { timeoutMs: 5000 }),
  ]);
  let adapters = [];
  if (ps.ok && ps.value && Array.isArray(ps.value.adapters)) {
    adapters = ps.value.adapters.map((a) => ({
      name: String(a.name || ''),
      description: String(a.description || ''),
      status: String(a.status || ''),
      linkSpeed: String(a.linkSpeed || ''),
      mac: String(a.mac || ''),
      ifIndex: Number(a.ifIndex) || null,
      ipv4: Array.isArray(a.ipv4) ? a.ipv4.map(String) : a.ipv4 ? [String(a.ipv4)] : [],
      gateway: Array.isArray(a.gateway) ? a.gateway.map(String) : a.gateway ? [String(a.gateway)] : [],
      dns: Array.isArray(a.dns) ? a.dns.map(String) : a.dns ? [String(a.dns)] : [],
    }));
  }
  const wifi = wlan.ok ? parseNetshWlan(wlan.stdout) : [];
  const up = adapters.filter((a) => /^(up|connected|verbunden)$/i.test(a.status));
  const wifiUp = wifi.some((w) => w.ssid || (w.state && !/getrennt|disconnected/i.test(w.state)));
  let connectionType = null;
  if (up.length) {
    const activeWifi = up.some((a) => /wlan|wi-?fi|wireless|drahtlos/i.test(`${a.name} ${a.description}`));
    connectionType = activeWifi || wifiUp ? 'WLAN' : 'Ethernet';
  }
  const error = ps.ok ? null : ps.error || 'Netzwerkadapter konnten nicht gelesen werden.';
  return { ok: adapters.length > 0 || wifi.length > 0, adapters, wifi, connectionType, error };
}

async function networkThroughput() {
  if (process.platform !== 'win32') return { ok: false, rxBps: 0, txBps: 0, interfaces: [], error: 'Nur unter Windows verfügbar.' };
  const script = `
$items = @(Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface | Where-Object { $_.Name -notmatch 'isatap|Teredo|Loopback|Pseudo' })
$rx = [double](($items | Measure-Object BytesReceivedPersec -Sum).Sum)
$tx = [double](($items | Measure-Object BytesSentPersec -Sum).Sum)
$list = @($items | ForEach-Object { @{ name = [string]$_.Name; rxBps = [double]$_.BytesReceivedPersec; txBps = [double]$_.BytesSentPersec } })
[pscustomobject]@{ rxBps = $rx; txBps = $tx; interfaces = $list } | ConvertTo-Json -Depth 4 -Compress`;
  const res = await runPowerShellJson(script, { timeoutMs: 5000 });
  if (!res.ok || !res.value) return { ok: false, rxBps: 0, txBps: 0, interfaces: [], error: res.error || 'Durchsatz nicht verfügbar.' };
  const v = res.value;
  return {
    ok: true,
    rxBps: Number(v.rxBps) || 0,
    txBps: Number(v.txBps) || 0,
    interfaces: Array.isArray(v.interfaces) ? v.interfaces : v.interfaces ? [v.interfaces] : [],
    at: Date.now(),
    error: null,
  };
}

exports.register = function register(ctx) {
  const { ipcMain } = ctx;
  let lastThroughput = null;
  ipcMain.handle('nero:gaming:ping-once', (_ev, payload) => pingOnce(payload || {}));
  ipcMain.handle('nero:gaming:dns-lookup', (_ev, payload) => dnsLookup(payload || {}));
  ipcMain.handle('nero:gaming:tcp-test', (_ev, payload) => tcpTest(payload || {}));
  ipcMain.handle('nero:gaming:network-adapters', () => networkAdapters());
  ipcMain.handle('nero:gaming:network-throughput', async () => {
    if (lastThroughput && Date.now() - lastThroughput.at < 700) return lastThroughput.value;
    const value = await networkThroughput();
    lastThroughput = { at: Date.now(), value };
    return value;
  });
};

exports.isValidHost = isValidHost;
exports.parsePingOutput = parsePingOutput;
exports.parseNetshWlan = parseNetshWlan;
exports.pingOnce = pingOnce;
exports.dnsLookup = dnsLookup;
exports.tcpTest = tcpTest;
