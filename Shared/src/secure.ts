/**
 * Lokaler Dokumentenschutz für alle Nero-Anwendungen.
 *
 * Verschlüsselt beliebige Dateiinhalte mit AES-256-GCM. Der Schlüssel wird mit PBKDF2-SHA-256
 * aus dem Passwort abgeleitet. Es verlassen keine Daten das Gerät; WebCrypto ist in Electron,
 * Android-WebView und modernen Browsern verfügbar.
 *
 * Format der Hülle:
 *   "NEROSEC1" (8 Byte) | salt (16 Byte) | iv (12 Byte) | iterations (uint32, big endian) | ciphertext+tag
 */

const MAGIC = new TextEncoder().encode('NEROSEC1');
const MAGIC_LEN = MAGIC.length;
const SALT_LEN = 16;
const IV_LEN = 12;
const HEADER_LEN = MAGIC_LEN + SALT_LEN + IV_LEN + 4;
const DEFAULT_ITERATIONS = 150_000;
const MIN_ITERATIONS = 10_000;
const MAX_ITERATIONS = 5_000_000;

function subtle(): SubtleCrypto {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (!c || !c.subtle) throw new Error('Verschlüsselung wird auf diesem Gerät nicht unterstützt.');
  return c.subtle;
}

function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (!c || typeof c.getRandomValues !== 'function') {
    throw new Error('Sicherer Zufallsgenerator wird auf diesem Gerät nicht unterstützt.');
  }
  c.getRandomValues(out);
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/** Prüft, ob die Daten in einer Nero-Schutzhülle vorliegen. */
export function isEncryptedBytes(data: Uint8Array): boolean {
  if (!data || data.length < MAGIC_LEN) return false;
  for (let i = 0; i < MAGIC_LEN; i++) if (data[i] !== MAGIC[i]) return false;
  return true;
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number, usage: KeyUsage[]): Promise<CryptoKey> {
  const s = subtle();
  const material = await s.importKey('raw', toArrayBuffer(new TextEncoder().encode(password)), 'PBKDF2', false, ['deriveKey']);
  return s.deriveKey(
    { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

/** Verschlüsselt Bytes mit einem Passwort. Leere Passwörter sind nicht erlaubt. */
export async function encryptBytes(data: Uint8Array, password: string, iterations = DEFAULT_ITERATIONS): Promise<Uint8Array> {
  if (!password) throw new Error('Bitte ein Passwort eingeben.');
  const iter = Math.min(MAX_ITERATIONS, Math.max(MIN_ITERATIONS, Math.trunc(iterations) || DEFAULT_ITERATIONS));
  const salt = randomBytes(SALT_LEN);
  const iv = randomBytes(IV_LEN);
  const key = await deriveKey(password, salt, iter, ['encrypt']);
  const cipher = new Uint8Array(
    await subtle().encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(data)),
  );
  const out = new Uint8Array(HEADER_LEN + cipher.length);
  out.set(MAGIC, 0);
  out.set(salt, MAGIC_LEN);
  out.set(iv, MAGIC_LEN + SALT_LEN);
  const view = new DataView(out.buffer);
  view.setUint32(MAGIC_LEN + SALT_LEN + IV_LEN, iter, false);
  out.set(cipher, HEADER_LEN);
  return out;
}

/** Entschlüsselt eine Nero-Schutzhülle. Wirft bei falschem Passwort oder beschädigten Daten. */
export async function decryptBytes(data: Uint8Array, password: string): Promise<Uint8Array> {
  if (!isEncryptedBytes(data) || data.length <= HEADER_LEN) {
    throw new Error('Keine gültige geschützte Datei.');
  }
  if (!password) throw new Error('Bitte das Passwort eingeben.');
  const salt = data.slice(MAGIC_LEN, MAGIC_LEN + SALT_LEN);
  const iv = data.slice(MAGIC_LEN + SALT_LEN, MAGIC_LEN + SALT_LEN + IV_LEN);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const iterations = view.getUint32(MAGIC_LEN + SALT_LEN + IV_LEN, false);
  if (iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    throw new Error('Die geschützte Datei ist beschädigt (ungültige Parameter).');
  }
  const cipher = data.slice(HEADER_LEN);
  try {
    const key = await deriveKey(password, salt, iterations, ['decrypt']);
    const plain = await subtle().decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(cipher));
    return new Uint8Array(plain);
  } catch {
    throw new Error('Falsches Passwort oder beschädigte Datei.');
  }
}

export interface PasswordStrength {
  /** 0 = sehr schwach bis 4 = sehr stark. */
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  issues: string[];
}

/** Einfache, offline arbeitende Passwortbewertung für Hinweise in Dialogen. */
export function passwordStrength(password: string): PasswordStrength {
  const pw = password || '';
  const issues: string[] = [];
  let points = 0;
  if (pw.length >= 8) points++;
  else issues.push('Mindestens 8 Zeichen verwenden.');
  if (pw.length >= 12) points++;
  if (/[a-zäöüß]/.test(pw) && /[A-ZÄÖÜ]/.test(pw)) points++;
  else issues.push('Groß- und Kleinbuchstaben mischen.');
  if (/\d/.test(pw)) points++;
  else issues.push('Mindestens eine Zahl verwenden.');
  if (/[^A-Za-z0-9ÄÖÜäöüß]/.test(pw)) points++;
  else issues.push('Mindestens ein Sonderzeichen verwenden.');
  if (/^(.)\1+$/.test(pw) || /^(123456|passwort|password|qwertz|abc123)/i.test(pw)) {
    points = Math.min(points, 1);
    issues.unshift('Sehr verbreitetes oder einfaches Muster.');
  }
  const score = Math.max(0, Math.min(4, points - 1)) as PasswordStrength['score'];
  const label = ['Sehr schwach', 'Schwach', 'Mittel', 'Stark', 'Sehr stark'][score];
  return { score, label, issues };
}
