'use strict';
/**
 * Kleiner HTTP-Helfer für lokale Licht-APIs (WLED, Hue, Home Assistant) und Govee Cloud.
 * Nur http/https, kein Zugriff über Datei- oder andere Protokolle, begrenzte Antwortgröße,
 * Zeitüberschreitung und höchstens drei Weiterleitungen.
 */
const http = require('http');
const https = require('https');

function parseHttpUrl(raw) {
  try {
    const u = new URL(String(raw));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    return u;
  } catch {
    return null;
  }
}

function friendlyNetworkError(error) {
  const code = String((error && error.code) || '');
  const message = String((error && error.message) || error || 'Unbekannter Netzwerkfehler');
  if (code === 'ECONNREFUSED') return 'Verbindung abgelehnt (Gerät oder Dienst nicht erreichbar).';
  if (code === 'ENOTFOUND') return 'Host nicht gefunden.';
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return 'Host nicht erreichbar.';
  if (code === 'ECONNRESET') return 'Verbindung wurde unterbrochen.';
  if (code === 'ETIMEDOUT') return 'Zeitüberschreitung.';
  if (code === 'EAI_AGAIN') return 'Namensauflösung fehlgeschlagen.';
  return message;
}

function parseJson(text) {
  try {
    return { ok: true, value: JSON.parse(String(text || '')) };
  } catch {
    return { ok: false, value: null };
  }
}

// Zugangsdaten-Header dürfen bei einer Weiterleitung an einen anderen Ursprung (Schema/Host/Port)
// niemals mitgesendet werden.
const SENSITIVE_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie', 'govee-api-key', 'x-api-key']);

function stripSensitiveHeaders(headers) {
  const out = {};
  for (const [key, value] of Object.entries(headers || {})) {
    if (SENSITIVE_HEADERS.has(String(key).toLowerCase())) continue;
    out[key] = value;
  }
  return out;
}

/**
 * @param {string|URL} rawUrl
 * @param {{method?:string, headers?:Record<string,string>, body?:unknown, timeoutMs?:number, maxBytes?:number}} options
 * @param {number} redirects
 * @returns {Promise<{ok:boolean,status:number,text:string,headers:Record<string,unknown>,error?:string}>}
 */
function request(rawUrl, options = {}, redirects = 0) {
  return new Promise((resolve) => {
    const u = typeof rawUrl === 'string' ? parseHttpUrl(rawUrl) : rawUrl;
    if (!u) {
      resolve({ ok: false, status: 0, text: '', headers: {}, error: 'Ungültige Adresse (nur http/https ohne Zugangsdaten erlaubt).' });
      return;
    }
    const timeoutMs = Math.max(500, Number(options.timeoutMs) || 6000);
    const maxBytes = Math.max(1024, Number(options.maxBytes) || 2_000_000);
    const method = String(options.method || 'GET').toUpperCase();
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    let bodyBuf = null;
    if (options.body !== undefined && options.body !== null && method !== 'GET' && method !== 'HEAD') {
      const rawBody = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
      bodyBuf = Buffer.from(rawBody, 'utf8');
      if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = bodyBuf.length;
    }

    const transport = u.protocol === 'https:' ? https : http;
    let settled = false;
    let timer = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };

    let req;
    try {
      req = transport.request(
        {
          protocol: u.protocol,
          hostname: u.hostname,
          port: u.port || undefined,
          path: u.pathname + u.search,
          method,
          headers,
        },
        (res) => {
          const status = Number(res.statusCode) || 0;
          const location = res.headers && res.headers.location;
          if ([301, 302, 303, 307, 308].includes(status) && location && redirects < 3) {
            res.resume();
            let next;
            try {
              next = new URL(location, u);
            } catch {
              finish({ ok: false, status, text: '', headers: res.headers, error: 'Ungültige Weiterleitung.' });
              return;
            }
            if (next.protocol !== 'http:' && next.protocol !== 'https:') {
              finish({ ok: false, status, text: '', headers: res.headers, error: 'Ungültige Weiterleitung (nur http/https erlaubt).' });
              return;
            }
            const nextMethod = status === 303 || ((status === 301 || status === 302) && method !== 'GET' && method !== 'HEAD') ? 'GET' : method;
            const nextOptions = { ...options, method: nextMethod, body: nextMethod === 'GET' ? undefined : options.body };
            if (next.origin !== u.origin) {
              // Anderer Ursprung: Zugangsdaten-Header entfernen, damit keine Geheimnisse an Dritte gelangen.
              nextOptions.headers = stripSensitiveHeaders(options.headers);
            }
            request(next.toString(), nextOptions, redirects + 1).then(finish);
            return;
          }
          const chunks = [];
          let size = 0;
          res.on('data', (chunk) => {
            size += chunk.length;
            if (size > maxBytes) {
              res.destroy();
              finish({ ok: false, status, text: '', headers: res.headers || {}, error: 'Antwort ist zu groß.' });
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () => {
            finish({
              ok: status >= 200 && status < 300,
              status,
              text: Buffer.concat(chunks).toString('utf8'),
              headers: res.headers || {},
            });
          });
          res.on('error', (e) => {
            finish({ ok: false, status, text: '', headers: res.headers || {}, error: friendlyNetworkError(e) });
          });
        },
      );
    } catch (e) {
      finish({ ok: false, status: 0, text: '', headers: {}, error: friendlyNetworkError(e) });
      return;
    }

    timer = setTimeout(() => {
      try {
        req.destroy();
      } catch {
        /* ignore */
      }
      finish({ ok: false, status: 0, text: '', headers: {}, error: `Zeitüberschreitung nach ${Math.round(timeoutMs / 1000)} s.` });
    }, timeoutMs);
    req.on('error', (e) => finish({ ok: false, status: 0, text: '', headers: {}, error: friendlyNetworkError(e) }));
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

module.exports = { request, parseHttpUrl, parseJson, friendlyNetworkError };
