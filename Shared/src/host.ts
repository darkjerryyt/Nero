import { getPlatform, desktopInvoke, androidAsync, initAndroidBridge } from './native';
import type { HostInfo, LaunchArgs, OpenedFile, SavedFile } from './types';
import {
  base64ToBytes,
  bytesToBase64,
  bytesToText,
  extensionOf,
  textToBytes,
} from './util';

/* ------------------------------------------------------------------ */
/* Schlüssel-Wert-Speicher (KV)                                        */
/* ------------------------------------------------------------------ */

function lsKey(key: string): string {
  return `nerokv:${key}`;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB nicht verfügbar'));
      return;
    }
    const req = indexedDB.open('nero-kv', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB-Fehler'));
  });
}

async function idbGet(key: string): Promise<string | null> {
  const db = await openIdb();
  try {
    return await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction('kv', 'readonly');
      const req = tx.objectStore('kv').get(key);
      req.onsuccess = () => resolve((req.result as string | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB-Lesefehler'));
    });
  } finally {
    db.close();
  }
}

async function idbSet(key: string, value: string): Promise<void> {
  const db = await openIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB-Schreibfehler'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB-Abbruch'));
    });
  } finally {
    db.close();
  }
}

async function idbDel(key: string): Promise<void> {
  const db = await openIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB-Löschfehler'));
    });
  } finally {
    db.close();
  }
}

async function idbKeys(prefix: string): Promise<string[]> {
  const db = await openIdb();
  try {
    return await new Promise<string[]>((resolve, reject) => {
      const tx = db.transaction('kv', 'readonly');
      const store = tx.objectStore('kv');
      const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
      const req = store.getAllKeys(range);
      req.onsuccess = () => resolve((req.result as string[]).map(String));
      req.onerror = () => reject(req.error ?? new Error('IndexedDB-Schlüsselliste fehlgeschlagen'));
    });
  } finally {
    db.close();
  }
}

const webKv = {
  async get(key: string): Promise<string | null> {
    try {
      return await idbGet(key);
    } catch {
      try {
        return localStorage.getItem(lsKey(key));
      } catch {
        return null;
      }
    }
  },
  async set(key: string, value: string): Promise<void> {
    try {
      await idbSet(key, value);
    } catch {
      localStorage.setItem(lsKey(key), value);
    }
  },
  async del(key: string): Promise<void> {
    try {
      await idbDel(key);
    } catch {
      localStorage.removeItem(lsKey(key));
    }
  },
  async keys(prefix: string): Promise<string[]> {
    try {
      return await idbKeys(prefix);
    } catch {
      const out: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('nerokv:' + prefix)) out.push(k.slice('nerokv:'.length));
      }
      return out;
    }
  },
};

export const kv = {
  async get(key: string): Promise<string | null> {
    if (getPlatform() === 'windows') {
      const res = await desktopInvoke<{ value: string | null }>('nero:kv-get', { key });
      return res?.value ?? null;
    }
    return webKv.get(key);
  },
  async set(key: string, value: string): Promise<void> {
    if (getPlatform() === 'windows') {
      await desktopInvoke('nero:kv-set', { key, value });
      return;
    }
    await webKv.set(key, value);
  },
  async del(key: string): Promise<void> {
    if (getPlatform() === 'windows') {
      await desktopInvoke('nero:kv-del', { key });
      return;
    }
    await webKv.del(key);
  },
  async keys(prefix: string): Promise<string[]> {
    if (getPlatform() === 'windows') {
      const res = await desktopInvoke<{ keys: string[] }>('nero:kv-keys', { prefix });
      return res?.keys ?? [];
    }
    return webKv.keys(prefix);
  },
};

/* ------------------------------------------------------------------ */
/* Datei- und Systemzugriff                                            */
/* ------------------------------------------------------------------ */

function triggerDownload(name: string, mime: string, data: Uint8Array): void {
  const blob = new Blob([data.slice().buffer as ArrayBuffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function pickFileBrowser(extensions: string[], mime?: string): Promise<OpenedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    const exts = extensions.filter(Boolean).map((e) => `.${e.toLowerCase()}`);
    input.accept = mime && !exts.length ? mime : [...exts, ...(mime ? [mime] : [])].join(',');
    let settled = false;
    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      if (!file) {
        resolve(null);
        return;
      }
      file
        .arrayBuffer()
        .then((buf) => resolve({ name: file.name, data: new Uint8Array(buf) }))
        .catch(() => resolve(null));
    };
    input.addEventListener('change', () => finish(input.files && input.files[0] ? input.files[0] : null));
    input.addEventListener('cancel', () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}

export const host = {
  get platform() {
    return getPlatform();
  },
  get isDesktop(): boolean {
    return getPlatform() === 'windows';
  },
  get isAndroid(): boolean {
    return getPlatform() === 'android';
  },

  async info(): Promise<HostInfo> {
    const p = getPlatform();
    if (p === 'windows') {
      return desktopInvoke<HostInfo>('nero:info');
    }
    if (p === 'android') {
      initAndroidBridge();
      let version = '';
      try {
        const api = typeof window !== 'undefined' ? window.NeroAndroid : undefined;
        if (api && typeof api.appVersion === 'function') version = String(api.appVersion());
      } catch {
        version = '';
      }
      return { platform: 'android', appId: '', version, dataDir: 'App-interner Speicher', docsDir: 'Downloads' };
    }
    return { platform: 'web', appId: '', version: '', dataDir: 'Browser-Speicher', docsDir: 'Downloads' };
  },

  async openFile(options: { extensions?: string[]; mime?: string } = {}): Promise<OpenedFile | null> {
    const extensions = options.extensions ?? [];
    const p = getPlatform();
    if (p === 'windows') {
      const res = await desktopInvoke<{ name: string; path: string; dataBase64: string } | null>('nero:open-file', {
        extensions,
      });
      if (!res) return null;
      return { name: res.name, path: res.path, data: base64ToBytes(res.dataBase64) };
    }
    if (p === 'android') {
      const res = await androidAsync('openFile', options.mime || '*/*');
      if (!res || res.cancelled || !res.ok || !res.data) return null;
      return { name: res.name || 'Datei', data: base64ToBytes(res.data) };
    }
    return pickFileBrowser(extensions, options.mime);
  },

  async saveFile(options: {
    name: string;
    extensions?: string[];
    data: Uint8Array;
    mime?: string;
    subdir?: string;
  }): Promise<SavedFile> {
    const extensions = options.extensions ?? [];
    const name = options.name;
    const mime = options.mime ?? 'application/octet-stream';
    const p = getPlatform();
    if (p === 'windows') {
      const res = await desktopInvoke<{ name: string; path?: string; cancelled?: boolean }>('nero:save-file', {
        suggestedName: name,
        extensions,
        dataBase64: bytesToBase64(options.data),
        subdir: options.subdir ?? '',
      });
      return res ?? { name, cancelled: true };
    }
    if (p === 'android') {
      const res = await androidAsync(
        'saveFile',
        name,
        mime,
        bytesToBase64(options.data),
        options.subdir ?? '',
      );
      if (res.cancelled) return { name, cancelled: true };
      if (!res.ok) throw new Error(res.error || 'Speichern auf Android fehlgeschlagen');
      return { name: res.name || name, path: res.path };
    }
    triggerDownload(name, mime, options.data);
    return { name };
  },

  async savePdf(options: { html: string; name: string }): Promise<SavedFile> {
    const p = getPlatform();
    if (p === 'windows') {
      const res = await desktopInvoke<{ name: string; path?: string; cancelled?: boolean }>('nero:save-pdf', {
        html: options.html,
        suggestedName: options.name,
      });
      return res ?? { name: options.name, cancelled: true };
    }
    if (p === 'android') {
      const res = await androidAsync('printHtml', bytesToBase64(textToBytes(options.html)), options.name);
      if (res.cancelled) return { name: options.name, cancelled: true };
      if (!res.ok) throw new Error(res.error || 'PDF-Druck auf Android fehlgeschlagen');
      return { name: options.name };
    }
    const win = window.open('', '_blank');
    if (!win) throw new Error('Popup blockiert');
    win.document.open();
    win.document.write(options.html);
    win.document.close();
    setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch {
        /* ignore */
      }
    }, 400);
    return { name: options.name };
  },

  async readPath(path: string): Promise<OpenedFile | null> {
    if (getPlatform() !== 'windows') return null;
    try {
      const res = await desktopInvoke<{ name: string; path: string; dataBase64: string } | null>('nero:read-path', {
        path,
      });
      if (!res) return null;
      return { name: res.name, path: res.path, data: base64ToBytes(res.dataBase64) };
    } catch {
      return null;
    }
  },

  async shareFile(options: { name: string; mime?: string; data: Uint8Array }): Promise<boolean> {
    const mime = options.mime ?? 'application/octet-stream';
    const p = getPlatform();
    if (p === 'android') {
      const res = await androidAsync('shareFile', options.name, mime, bytesToBase64(options.data));
      return !!res.ok;
    }
    if (p === 'web' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const file = new File([options.data.slice().buffer as ArrayBuffer], options.name, { type: mime });
        const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
        if (!nav.canShare || nav.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: options.name });
          return true;
        }
      } catch {
        return false;
      }
    }
    return false;
  },

  notify(title: string, body?: string): void {
    const p = getPlatform();
    try {
      if (p === 'windows') {
        void desktopInvoke('nero:notify', { title, body: body ?? '' }).catch(() => undefined);
        return;
      }
      if (p === 'android') {
        const api = typeof window !== 'undefined' ? window.NeroAndroid : undefined;
        if (api && typeof api.toast === 'function') {
          api.toast(body ? `${title}: ${body}` : title);
          return;
        }
      }
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(title, { body });
      } else if (typeof document !== 'undefined') {
        console.info(`[Nero] ${title}${body ? `: ${body}` : ''}`);
      }
    } catch {
      /* Benachrichtigungen dürfen die App nie stören */
    }
  },

  openExternal(url: string): void {
    const p = getPlatform();
    try {
      if (p === 'windows') {
        void desktopInvoke('nero:open-external', { url }).catch(() => undefined);
      } else if (p === 'android') {
        const api = typeof window !== 'undefined' ? window.NeroAndroid : undefined;
        if (api && typeof api.openUrl === 'function') api.openUrl(url);
      } else if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener');
      }
    } catch {
      /* ignore */
    }
  },

  async launchArgs(): Promise<LaunchArgs> {
    const p = getPlatform();
    if (p === 'windows') {
      try {
        return await desktopInvoke<LaunchArgs>('nero:launch-args');
      } catch {
        return {};
      }
    }
    if (p === 'web' && typeof location !== 'undefined') {
      const params = new URLSearchParams(location.search);
      return {
        recent: params.get('recent') ?? undefined,
        open: params.get('open') ?? undefined,
      };
    }
    return {};
  },

  /* Launcher-spezifische Desktop-Aufrufe. Auf Android/Web nicht verfügbar. */
  admin(channel: string, payload?: unknown): Promise<unknown> {
    if (getPlatform() !== 'windows') {
      return Promise.reject(new Error('Nur unter Windows verfügbar'));
    }
    return desktopInvoke(channel, payload);
  },
};

/** Öffnet eine Datei und bestimmt die Endung. Hilfsfunktion für Apps. */
export function fileExtension(file: OpenedFile): string {
  return extensionOf(file.name);
}

/** Kleine Textdatei lesen (Browser-Fallback für CORS-freie relative Dateien). */
export async function fetchText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

export { bytesToText, textToBytes };
