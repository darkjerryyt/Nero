/* Reine Logik für NeroPing: Statistik, Parsing, Export und Validierung. */

export interface PingSample {
  seq: number;
  at: number;
  ok: boolean;
  rttMs: number | null;
  ttl?: number | null;
  error?: string | null;
}

export interface PingStats {
  sent: number;
  received: number;
  lost: number;
  lossPct: number;
  min: number;
  max: number;
  avg: number;
  jitter: number;
  current: number | null;
  drops: number;
  lastError: string | null;
}

export interface ParsedPing {
  ok: boolean;
  rttMs: number | null;
  ttl: number | null;
  error: string | null;
}

export interface PingSession {
  id: string;
  name: string;
  host: string;
  startedAt: number;
  endedAt: number;
  intervalMs: number;
  timeoutMs: number;
  stats: PingStats;
  samples: PingSample[];
}

export function computePingStats(samples: PingSample[]): PingStats {
  const list = Array.isArray(samples) ? samples.filter((s) => s && typeof s === 'object') : [];
  const sent = list.length;
  const good = list.filter((s) => s.ok && typeof s.rttMs === 'number' && Number.isFinite(s.rttMs));
  const rtts = good.map((s) => Number(s.rttMs));
  const received = rtts.length;
  const lost = Math.max(0, sent - received);
  const lossPct = sent > 0 ? (lost / sent) * 100 : 0;
  const min = received ? Math.min(...rtts) : 0;
  const max = received ? Math.max(...rtts) : 0;
  const avg = received ? rtts.reduce((a, b) => a + b, 0) / received : 0;
  // Jitter: mittlere absolute Differenz aufeinanderfolgender erfolgreicher Messungen.
  let jitter = 0;
  if (rtts.length > 1) {
    let sum = 0;
    for (let i = 1; i < rtts.length; i++) sum += Math.abs(rtts[i] - rtts[i - 1]);
    jitter = sum / (rtts.length - 1);
  }
  // Verbindungsabbrüche: zusammenhängende Folgen fehlgeschlagener Messungen.
  let drops = 0;
  let inFailure = false;
  for (const s of list) {
    if (!s.ok) {
      if (!inFailure) drops++;
      inFailure = true;
    } else {
      inFailure = false;
    }
  }
  const last = list.length ? list[list.length - 1] : null;
  const lastError = last && !last.ok ? last.error || 'Keine Antwort' : null;
  const current = last && last.ok && typeof last.rttMs === 'number' ? last.rttMs : null;
  return { sent, received, lost, lossPct, min, max, avg, jitter, current, drops, lastError };
}

/**
 * Parst die Ausgabe von Windows ping.exe (deutsch/englisch).
 * "<1 ms" wird als 0,5 ms geführt und in der Oberfläche entsprechend markiert.
 */
export function parsePingOutput(text: string): ParsedPing {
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

export function isValidTarget(raw: string): boolean {
  const h = String(raw || '').trim();
  if (!h || h.length > 253) return false;
  if (/[\s;&|<>`"'()$\\/]/.test(h)) return false;
  if (/^\[?[0-9a-fA-F:]+\]?$/.test(h)) return true;
  if (/^[0-9a-fA-F:.]+$/.test(h)) return true;
  return /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(h);
}

function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function samplesToCsv(samples: PingSample[]): string {
  const lines = ['seq,timestamp,iso_time,ok,rtt_ms,ttl,error'];
  for (const s of samples) {
    lines.push(
      [
        s.seq,
        s.at,
        new Date(s.at).toISOString(),
        s.ok ? 1 : 0,
        s.ok && s.rttMs !== null ? s.rttMs : '',
        s.ttl ?? '',
        s.error ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\r\n') + '\r\n';
}

export function sessionToCsv(session: PingSession): string {
  const lines = [
    `# NeroPing Session;host=${csvCell(session.host)};name=${csvCell(session.name)};started=${new Date(session.startedAt).toISOString()};ended=${new Date(session.endedAt).toISOString()};interval_ms=${session.intervalMs};timeout_ms=${session.timeoutMs}`,
    samplesToCsv(session.samples).trimEnd(),
  ];
  return lines.join('\r\n') + '\r\n';
}

export function validateSession(raw: unknown): PingSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<PingSession>;
  if (typeof r.id !== 'string' || !r.id) return null;
  if (typeof r.host !== 'string' || !isValidTarget(r.host)) return null;
  if (!Array.isArray(r.samples)) return null;
  const samples = r.samples
    .filter((s): s is PingSample => !!s && typeof s === 'object' && typeof (s as PingSample).at === 'number')
    .map((s, i) => ({
      seq: Number.isFinite(Number(s.seq)) ? Number(s.seq) : i + 1,
      at: Number(s.at),
      ok: !!s.ok,
      rttMs: typeof s.rttMs === 'number' && Number.isFinite(s.rttMs) ? s.rttMs : null,
      ttl: typeof s.ttl === 'number' && Number.isFinite(s.ttl) ? s.ttl : null,
      error: typeof s.error === 'string' ? s.error : null,
    }));
  if (!samples.length) return null;
  return {
    id: r.id,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 120) : `${r.host} – ${new Date(samples[0].at).toLocaleString('de-DE')}`,
    host: r.host,
    startedAt: Number.isFinite(Number(r.startedAt)) ? Number(r.startedAt) : samples[0].at,
    endedAt: Number.isFinite(Number(r.endedAt)) ? Number(r.endedAt) : samples[samples.length - 1].at,
    intervalMs: Number.isFinite(Number(r.intervalMs)) ? Number(r.intervalMs) : 1000,
    timeoutMs: Number.isFinite(Number(r.timeoutMs)) ? Number(r.timeoutMs) : 1500,
    stats: computePingStats(samples),
    samples,
  };
}

export function validateProfile(raw: unknown): GameProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<GameProfile>;
  if (typeof r.name !== 'string' || !r.name.trim()) return null;
  const servers = Array.isArray(r.servers)
    ? Array.from(new Set(r.servers.map((s) => String(s || '').trim()).filter(isValidTarget))).slice(0, 12)
    : [];
  if (!servers.length) return null;
  return {
    id: typeof r.id === 'string' && r.id ? r.id : `profile-${Date.now().toString(36)}`,
    name: r.name.trim().slice(0, 80),
    game: typeof r.game === 'string' ? r.game.trim().slice(0, 80) : '',
    servers,
    notes: typeof r.notes === 'string' ? r.notes.slice(0, 1000) : '',
    createdAt: Number.isFinite(Number(r.createdAt)) ? Number(r.createdAt) : Date.now(),
    updatedAt: Date.now(),
  };
}

export interface GameProfile {
  id: string;
  name: string;
  game: string;
  servers: string[];
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface PingSettings {
  intervalMs: number;
  timeoutMs: number;
  historyLimit: number;
  durationSec: number;
  compareRounds: number;
  warnPingMs: number;
  warnJitterMs: number;
  warnLossPct: number;
}

export const DEFAULT_PING_SETTINGS: PingSettings = {
  intervalMs: 1000,
  timeoutMs: 1500,
  historyLimit: 180,
  durationSec: 30,
  compareRounds: 10,
  warnPingMs: 80,
  warnJitterMs: 15,
  warnLossPct: 1,
};

export function normalizePingSettings(raw: unknown): PingSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<PingSettings>;
  const num = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };
  return {
    intervalMs: num(r.intervalMs, 250, 10000, DEFAULT_PING_SETTINGS.intervalMs),
    timeoutMs: num(r.timeoutMs, 250, 10000, DEFAULT_PING_SETTINGS.timeoutMs),
    historyLimit: num(r.historyLimit, 30, 600, DEFAULT_PING_SETTINGS.historyLimit),
    durationSec: num(r.durationSec, 5, 1800, DEFAULT_PING_SETTINGS.durationSec),
    compareRounds: num(r.compareRounds, 2, 100, DEFAULT_PING_SETTINGS.compareRounds),
    warnPingMs: num(r.warnPingMs, 10, 2000, DEFAULT_PING_SETTINGS.warnPingMs),
    warnJitterMs: num(r.warnJitterMs, 1, 1000, DEFAULT_PING_SETTINGS.warnJitterMs),
    warnLossPct: num(r.warnLossPct, 0, 100, DEFAULT_PING_SETTINGS.warnLossPct),
  };
}

export function buildTips(stats: PingStats, settings: Pick<PingSettings, 'warnPingMs' | 'warnJitterMs' | 'warnLossPct'>, wifiSignalPct: number | null, lang: 'de' | 'en'): string[] {
  const tips: string[] = [];
  if (!stats.sent) {
    tips.push(lang === 'de' ? 'Noch keine Messung – Starte den Live-Test, um Befunde zu erhalten.' : 'No measurements yet – start the live test to get findings.');
    return tips;
  }
  if (stats.lossPct > settings.warnLossPct || stats.drops > 0) {
    tips.push(
      lang === 'de'
        ? `Paketverlust ${stats.lossPct.toFixed(1)} % mit ${stats.drops} Abbruchfolge(n): prüfe WLAN-Stabilität, Kabel und Router-Ports; ICMP kann auch von Servern blockiert werden (TCP-Test nutzen).`
        : `Packet loss ${stats.lossPct.toFixed(1)} % with ${stats.drops} outage sequence(s): check Wi-Fi stability, cabling and router ports; servers may also block ICMP (use TCP test).`,
    );
  }
  if (stats.avg > settings.warnPingMs) {
    tips.push(
      lang === 'de'
        ? `Durchschnitt ${stats.avg.toFixed(1)} ms über Richtwert ${settings.warnPingMs} ms: wähle einen näheren Spielserver oder prüfe die Route deines Anbieters. NeroPing verändert keine Route.`
        : `Average ${stats.avg.toFixed(1)} ms above ${settings.warnPingMs} ms: choose a closer game server or check your provider's route. NeroPing does not change routing.`,
    );
  }
  if (stats.jitter > settings.warnJitterMs) {
    tips.push(
      lang === 'de'
        ? `Jitter ${stats.jitter.toFixed(1)} ms: schwankende Laufzeiten belasten Echtzeit-Traffic stärker als ein konstant hoher Ping. Vergleiche WLAN und LAN über mehrere Minuten.`
        : `Jitter ${stats.jitter.toFixed(1)} ms: fluctuating latency hurts real-time traffic more than a constant high ping. Compare Wi-Fi and Ethernet over several minutes.`,
    );
  }
  if (wifiSignalPct !== null && wifiSignalPct < 60) {
    tips.push(
      lang === 'de'
        ? `WLAN-Signal ${wifiSignalPct} %: näher am Router testen oder Kabel verwenden; Funkstörungen zeigen sich oft als Jitter.`
        : `Wi-Fi signal ${wifiSignalPct} %: test closer to the router or use Ethernet; interference often appears as jitter.`,
    );
  }
  if (!tips.length) {
    tips.push(
      lang === 'de'
        ? 'Messwerte liegen innerhalb der eingestellten Richtwerte. Wiederhole den Test bei Problemen über einen längeren Zeitraum.'
        : 'Measurements are within your configured thresholds. Repeat the test over a longer period if problems occur.',
    );
  }
  return tips;
}
