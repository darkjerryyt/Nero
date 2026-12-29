'use strict';
/** Lokale Konfiguration von NeroLight (Zugangsdaten bleiben auf dem Gerät). */
const fs = require('fs');
const path = require('path');

const DEFAULT_CONFIG = Object.freeze({
  version: 1,
  goveeApiKey: '',
  goveeLanHosts: [],
  wledHosts: [],
  hueBridges: [],
  homeAssistant: { url: '', token: '' },
  selectedDevices: [],
  screen: { displayId: '', mode: 'average', intervalMs: 250 },
});

function cleanText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function cleanList(value, maxItems, maxLen) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    const text = cleanText(item, maxLen);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= maxItems) break;
  }
  return out;
}

function normalizeConfig(raw, normalizers = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const normHost = typeof normalizers.host === 'function' ? normalizers.host : (v) => cleanText(v, 300);

  let wledHosts = [];
  if (Array.isArray(r.wledHosts)) {
    for (const item of r.wledHosts) {
      const n = normHost(item);
      if (n) wledHosts.push(n);
    }
  } else if (typeof r.wledHosts === 'string') {
    for (const line of r.wledHosts.split(/\r?\n/)) {
      const n = normHost(line);
      if (n) wledHosts.push(n);
    }
  }
  wledHosts = cleanList(wledHosts, 32, 300);

  let hueBridges = [];
  if (Array.isArray(r.hueBridges)) {
    const seen = new Set();
    for (const item of r.hueBridges) {
      const rawHost = item && typeof item === 'object' ? item.host : item;
      const host = normHost(rawHost);
      if (!host) continue;
      const key = host.toLowerCase();
      const username = item && typeof item === 'object' ? cleanText(item.username, 200) : '';
      if (seen.has(key)) {
        const existing = hueBridges.find((b) => b.host.toLowerCase() === key);
        if (existing && !existing.username && username) existing.username = username;
        continue;
      }
      seen.add(key);
      hueBridges.push({ host, username });
      if (hueBridges.length >= 16) break;
    }
  }

  const ha = r.homeAssistant && typeof r.homeAssistant === 'object' ? r.homeAssistant : {};
  const haUrl = cleanText(ha.url, 500);
  const haToken = cleanText(ha.token, 4096);

  const screenRaw = r.screen && typeof r.screen === 'object' ? r.screen : {};
  const interval = Number(screenRaw.intervalMs);
  const screen = {
    displayId: cleanText(screenRaw.displayId, 100),
    mode: screenRaw.mode === 'dominant' ? 'dominant' : 'average',
    intervalMs: Number.isFinite(interval) ? Math.min(5000, Math.max(100, Math.round(interval))) : 250,
  };

  let goveeLanHosts = [];
  if (Array.isArray(r.goveeLanHosts)) {
    for (const item of r.goveeLanHosts) {
      const n = cleanText(item, 100);
      if (n) goveeLanHosts.push(n);
    }
  } else if (typeof r.goveeLanHosts === 'string') {
    goveeLanHosts = r.goveeLanHosts
      .split(/\r?\n|,|;/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  goveeLanHosts = cleanList(goveeLanHosts, 32, 100);

  return {
    version: 1,
    goveeApiKey: cleanText(r.goveeApiKey, 512),
    goveeLanHosts,
    wledHosts,
    hueBridges,
    homeAssistant: { url: haUrl, token: haToken },
    selectedDevices: cleanList(r.selectedDevices, 256, 200),
    screen,
  };
}

function loadConfig(file, normalizers = {}) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return normalizeConfig(parsed, normalizers);
  } catch {
    return normalizeConfig({}, normalizers);
  }
}

function saveConfig(file, config, normalizers = {}) {
  const clean = normalizeConfig(config, normalizers);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
  return clean;
}

function cloneConfig(config) {
  return JSON.parse(JSON.stringify(config));
}

module.exports = { DEFAULT_CONFIG, normalizeConfig, loadConfig, saveConfig, cloneConfig };
