'use strict';
/** Adress-Normalisierung für Geräte-Hosts (nur http/https, keine Zugangsdaten, keine Pfade). */

function normalizeBaseUrl(raw) {
  let text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return '';
  if (text.length > 300) return '';
  text = text.replace(/\s+/g, '');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `http://${text}`;
  let u;
  try {
    u = new URL(text);
  } catch {
    return '';
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
  if (u.username || u.password) return '';
  if (!u.hostname) return '';
  return `${u.protocol}//${u.host}`.toLowerCase();
}

/** Nur Hostname/IP für Govee-LAN (UDP), ohne Protokoll, Port oder Pfad. */
function normalizeLanHost(raw) {
  const text = typeof raw === 'string' ? raw.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '') : '';
  if (!text || text.length > 100) return '';
  if (!/^[a-zA-Z0-9.:_-]+$/.test(text)) return '';
  if (text.startsWith('.') || text.endsWith('.')) return '';
  return text;
}

module.exports = { normalizeBaseUrl, normalizeLanHost };
