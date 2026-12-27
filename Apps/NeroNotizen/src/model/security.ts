import {
  base64ToBytes,
  bytesToBase64,
  bytesToText,
  decryptBytes,
  encryptBytes,
  isEncryptedBytes,
  textToBytes,
} from '@nero/platform';

/* ------------------------------------------------------------------ */
/* Passwortschutz für Notizbücher                                      */
/* ------------------------------------------------------------------ */

const LOCK_TOKEN = 'NERO-NOTIZBUCH-SPERRE-V1';

/**
 * Verschlüsselt exportierte Notizbuchbytes mit dem Passwort (AES-GCM).
 * Das Ergebnis beginnt mit der Nero-Schutzhülle (NEROSEC1).
 */
export async function encryptNotebookBytes(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  if (!password) throw new Error('Bitte ein Passwort eingeben.');
  return encryptBytes(bytes, password);
}

export async function decryptNotebookBytes(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  return decryptBytes(bytes, password);
}

export function isEncryptedNotebook(bytes: Uint8Array): boolean {
  return isEncryptedBytes(bytes);
}

/** Erzeugt ein verschlüsseltes Prüfzeichen für die Sitzungssperre (enthält kein Passwort). */
export async function createLockVerifier(password: string): Promise<string> {
  if (!password) throw new Error('Bitte ein Passwort eingeben.');
  const encrypted = await encryptBytes(textToBytes(LOCK_TOKEN), password, 120_000);
  return bytesToBase64(encrypted);
}

/** Prüft ein Passwort gegen das gespeicherte Prüfzeichen. */
export async function verifyLockPassword(verifier: string, password: string): Promise<boolean> {
  if (!verifier || !password) return false;
  try {
    const plain = await decryptBytes(base64ToBytes(verifier), password);
    return bytesToText(plain) === LOCK_TOKEN;
  } catch {
    return false;
  }
}
