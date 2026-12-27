/**
 * Lokaler Schreibschutz-Helfer für NeroText.
 * Die eigentliche Verschlüsselung beim Speichern läuft über encryptBytes/decryptBytes
 * aus @nero/platform (AES-256-GCM + PBKDF2). Hier liegt nur der SHA-256-Hash für
 * den optionalen Entsperr-Schutz (Lese-Modus).
 */

function subtle(): SubtleCrypto | null {
  try {
    return typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle ? globalThis.crypto.subtle : null;
  } catch {
    return null;
  }
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Bildet einen SHA-256-Hash (Hex) über das Passwort. */
export async function hashPassword(password: string): Promise<string> {
  const s = subtle();
  if (!s) throw new Error('Passwortschutz wird auf diesem Gerät nicht unterstützt.');
  const data = new TextEncoder().encode(`nerotext-unlock:${password}`);
  const digest = await s.digest('SHA-256', data);
  return toHex(digest);
}

export async function verifyPassword(password: string, hash: string | undefined): Promise<boolean> {
  if (!hash) return true;
  try {
    const actual = await hashPassword(password);
    return actual === hash.toLowerCase();
  } catch {
    return false;
  }
}

export function isReadOnly(doc: { protection?: { readOnly?: boolean } }): boolean {
  return !!doc.protection?.readOnly;
}
