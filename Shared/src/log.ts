import { kv } from './host';
import { getPlatform } from './native';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogEntry {
  ts: number;
  level: LogLevel;
  scope: string;
  message: string;
}

const LOG_KEY = 'logs:ring';
const MAX_ENTRIES = 200;
let buffer: LogEntry[] = [];
let writeScheduled = false;

function schedulePersist(): void {
  if (writeScheduled) return;
  writeScheduled = true;
  setTimeout(() => {
    writeScheduled = false;
    kv.set(LOG_KEY, JSON.stringify(buffer.slice(-MAX_ENTRIES))).catch(() => undefined);
  }, 1500);
}

export function createLogger(scope: string) {
  const push = (level: LogLevel, message: string, extra?: unknown) => {
    const text = extra === undefined ? message : `${message} ${extra instanceof Error ? extra.message : String(extra)}`;
    const entry: LogEntry = { ts: Date.now(), level, scope, message: text };
    buffer.push(entry);
    if (buffer.length > MAX_ENTRIES) buffer = buffer.slice(-MAX_ENTRIES);
    const line = `[${scope}] ${message}`;
    if (level === 'error') console.error(line, extra ?? '');
    else if (level === 'warn') console.warn(line, extra ?? '');
    else if (level === 'debug') console.debug(line, extra ?? '');
    else console.info(line, extra ?? '');
    if (getPlatform() !== 'web') schedulePersist();
  };
  return {
    debug: (m: string, e?: unknown) => push('debug', m, e),
    info: (m: string, e?: unknown) => push('info', m, e),
    warn: (m: string, e?: unknown) => push('warn', m, e),
    error: (m: string, e?: unknown) => push('error', m, e),
  };
}

export async function readLogs(): Promise<LogEntry[]> {
  try {
    const raw = await kv.get(LOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LogEntry[];
      if (Array.isArray(parsed) && parsed.length) {
        const byTs = new Map<number, LogEntry>();
        for (const e of [...parsed, ...buffer]) byTs.set(e.ts + e.message.length, e);
        return Array.from(byTs.values()).sort((a, b) => a.ts - b.ts).slice(-MAX_ENTRIES);
      }
    }
  } catch {
    /* ignore */
  }
  return buffer.slice(-MAX_ENTRIES);
}

export async function clearLogs(): Promise<void> {
  buffer = [];
  await kv.del(LOG_KEY).catch(() => undefined);
}
