import type { HostPlatform } from './types';

export interface NativeResult {
  ok?: boolean;
  cancelled?: boolean;
  error?: string;
  path?: string;
  name?: string;
  data?: string;
}

interface DesktopBridge {
  invoke(channel: string, payload?: unknown): Promise<unknown>;
}

declare global {
  interface Window {
    neroDesktop?: DesktopBridge;
    NeroAndroid?: Record<string, (...args: unknown[]) => unknown>;
    __neroNativeResolve?: (id: string, json: string) => void;
    __NERO_PLATFORM?: string;
  }
}

let platformCache: HostPlatform | null = null;

export function getPlatform(): HostPlatform {
  if (platformCache) return platformCache;
  if (typeof window === 'undefined') {
    platformCache = 'web';
  } else if (window.neroDesktop) {
    platformCache = 'windows';
  } else if (window.NeroAndroid) {
    platformCache = 'android';
  } else {
    platformCache = 'web';
  }
  return platformCache;
}

export function getDesktopBridge(): DesktopBridge | null {
  return typeof window !== 'undefined' && window.neroDesktop ? window.neroDesktop : null;
}

export function desktopInvoke<T = unknown>(channel: string, payload?: unknown): Promise<T> {
  const bridge = getDesktopBridge();
  if (!bridge) return Promise.reject(new Error('Desktop-Schnittstelle nicht verfügbar'));
  return bridge.invoke(channel, payload) as Promise<T>;
}

const nativePending = new Map<string, (v: NativeResult) => void>();
let bridgeInstalled = false;

/** Verbindet die JavaScript-Seite mit der Android-Bridge (window.NeroAndroid). */
export function initAndroidBridge(): void {
  if (bridgeInstalled) return;
  if (typeof window === 'undefined' || !window.NeroAndroid) return;
  bridgeInstalled = true;
  window.__neroNativeResolve = (id: string, json: string) => {
    const cb = nativePending.get(id);
    if (!cb) return;
    nativePending.delete(id);
    let parsed: NativeResult = {};
    try {
      parsed = JSON.parse(json) as NativeResult;
    } catch {
      parsed = { ok: false, error: 'Ungültige Antwort der Android-Bridge' };
    }
    cb(parsed);
  };
}

export function androidAsync(
  method: 'saveFile' | 'openFile' | 'shareFile' | 'printHtml',
  ...args: string[]
): Promise<NativeResult> {
  initAndroidBridge();
  return new Promise((resolve) => {
    const api = typeof window !== 'undefined' ? window.NeroAndroid : undefined;
    if (!api || typeof api[method] !== 'function') {
      resolve({ ok: false, error: 'Android-Schnittstelle nicht verfügbar' });
      return;
    }
    const id = `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    nativePending.set(id, resolve);
    try {
      (api[method] as (...a: unknown[]) => void)(id, ...args);
    } catch (e) {
      nativePending.delete(id);
      resolve({ ok: false, error: String(e) });
    }
  });
}
