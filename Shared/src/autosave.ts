import { kv } from './host';
import type { NeroAppId } from './types';
import { base64ToBytes, bytesToBase64 } from './util';

const PREFIX = 'autosave:';

export interface AutosaveInfo {
  docId: string;
  name: string;
  updatedAt: number;
  size: number;
}

interface AutosaveEnvelope {
  version: 1;
  name: string;
  updatedAt: number;
  data: string;
}

export async function writeAutosave(
  app: NeroAppId,
  docId: string,
  name: string,
  data: Uint8Array,
): Promise<number> {
  const envelope: AutosaveEnvelope = {
    version: 1,
    name,
    updatedAt: Date.now(),
    data: bytesToBase64(data),
  };
  const raw = JSON.stringify(envelope);
  await kv.set(`${PREFIX}${app}:${docId}`, raw);
  return data.length;
}

export async function readAutosave(
  app: NeroAppId,
  docId: string,
): Promise<{ name: string; updatedAt: number; data: Uint8Array } | null> {
  const raw = await kv.get(`${PREFIX}${app}:${docId}`);
  if (!raw) return null;
  try {
    const env = JSON.parse(raw) as AutosaveEnvelope;
    return { name: env.name, updatedAt: env.updatedAt, data: base64ToBytes(env.data) };
  } catch {
    return null;
  }
}

export async function listAutosaves(app: NeroAppId): Promise<AutosaveInfo[]> {
  const prefix = `${PREFIX}${app}:`;
  const keys = await kv.keys(prefix);
  const out: AutosaveInfo[] = [];
  for (const key of keys) {
    const raw = await kv.get(key);
    if (!raw) continue;
    try {
      const env = JSON.parse(raw) as AutosaveEnvelope;
      out.push({
        docId: key.slice(prefix.length),
        name: env.name,
        updatedAt: env.updatedAt,
        size: Math.floor((env.data?.length ?? 0) * 0.75),
      });
    } catch {
      /* kaputten Eintrag überspringen */
    }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function clearAutosave(app: NeroAppId, docId: string): Promise<void> {
  await kv.del(`${PREFIX}${app}:${docId}`);
}
