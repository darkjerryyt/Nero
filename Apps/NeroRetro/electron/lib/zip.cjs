'use strict';
/**
 * Minimaler ZIP-Leser/Entpacker (nur lokal, ohne externe Abhängigkeit).
 * Unterstützt gespeicherte und deflate-komprimierte Einträge, prüft Pfade
 * gegen Zip-Slip und verweigert verschlüsselte oder ZIP64-Archive.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const MAX_ENTRIES = 100000;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024 * 1024;

function findEocd(buf) {
  const min = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  return -1;
}

function parseZipBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('Keine ZIP-Datei (zu kurz).');
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('ZIP-Endverzeichnis nicht gefunden.');
  const disk = buf.readUInt16LE(eocd + 4);
  const cdDisk = buf.readUInt16LE(eocd + 6);
  let count = buf.readUInt16LE(eocd + 10);
  let cdSize = buf.readUInt32LE(eocd + 12);
  let cdOffset = buf.readUInt32LE(eocd + 16);
  if (disk !== 0 || cdDisk !== 0) throw new Error('Mehrteilige ZIP-Archive werden nicht unterstützt.');
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new Error('ZIP64-Archive werden nicht unterstützt.');
  if (count > MAX_ENTRIES) throw new Error('ZIP-Archiv hat zu viele Einträge.');
  if (cdOffset + cdSize > buf.length) throw new Error('ZIP-Verzeichnis liegt außerhalb der Datei.');
  const entries = [];
  let off = cdOffset;
  for (let i = 0; i < count; i++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== CENTRAL_SIG) throw new Error('ZIP-Verzeichniseintrag beschädigt.');
    const flags = buf.readUInt16LE(off + 8);
    const method = buf.readUInt16LE(off + 10);
    const crc = buf.readUInt32LE(off + 16);
    const compressedSize = buf.readUInt32LE(off + 20);
    const size = buf.readUInt32LE(off + 24);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOffset = buf.readUInt32LE(off + 42);
    if (off + 46 + nameLen > buf.length) throw new Error('ZIP-Dateiname abgeschnitten.');
    const name = buf.subarray(off + 46, off + 46 + nameLen).toString('utf8').replace(/\\/g, '/');
    entries.push({
      name,
      flags,
      encrypted: (flags & 1) !== 0,
      method,
      crc,
      compressedSize,
      size,
      localOffset,
      isDir: name.endsWith('/'),
    });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function readZipEntry(buf, entry) {
  if (entry.encrypted) throw new Error('Verschlüsselte ZIP-Einträge werden nicht unterstützt.');
  const lo = entry.localOffset;
  if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== LOCAL_SIG) throw new Error('Lokaler ZIP-Kopf beschädigt: ' + entry.name);
  const nameLen = buf.readUInt16LE(lo + 26);
  const extraLen = buf.readUInt16LE(lo + 28);
  const start = lo + 30 + nameLen + extraLen;
  const end = start + entry.compressedSize;
  if (end > buf.length) throw new Error('ZIP-Eintrag abgeschnitten: ' + entry.name);
  const raw = buf.subarray(start, end);
  let data;
  if (entry.method === 0) data = Buffer.from(raw);
  else if (entry.method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(entry.size + 1024, 1024 * 1024) });
  else throw new Error(`ZIP-Komprimierung ${entry.method} wird nicht unterstützt: ${entry.name}`);
  if (entry.size > 0 && data.length !== entry.size) throw new Error('ZIP-Eintragsgröße weicht ab: ' + entry.name);
  return data;
}

function safeJoin(destDir, entryName) {
  const root = path.resolve(destDir);
  const clean = String(entryName || '')
    .replace(/\\/g, '/')
    .replace(/^[a-zA-Z]:/, '')
    .replace(/^\/+/, '');
  const parts = clean.split('/').filter((p) => p && p !== '.');
  if (parts.some((p) => p === '..')) throw new Error('Unzulässiger Pfad im Archiv: ' + entryName);
  const target = path.resolve(root, ...parts);
  if (target !== root && !target.startsWith(root + path.sep)) throw new Error('Pfad verlässt Zielordner: ' + entryName);
  return target;
}

function extractZipBuffer(buf, destDir, opts = {}) {
  const entries = parseZipBuffer(buf);
  const root = path.resolve(destDir);
  fs.mkdirSync(root, { recursive: true });
  const files = [];
  let total = 0;
  const maxTotal = Number(opts.maxTotalBytes) || MAX_TOTAL_BYTES;
  for (const entry of entries) {
    if (entry.isDir) continue;
    const target = safeJoin(root, entry.name);
    if (entry.size > 0) {
      total += entry.size;
      if (total > maxTotal) throw new Error('Archiv ist entpackt zu groß.');
    }
    const data = readZipEntry(buf, entry);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    files.push(path.relative(root, target).replace(/\\/g, '/'));
  }
  return { files, entries: entries.length };
}

function extractZipFile(filePath, destDir, opts = {}) {
  const buf = fs.readFileSync(filePath);
  return extractZipBuffer(buf, destDir, opts);
}

module.exports = { parseZipBuffer, readZipEntry, extractZipBuffer, extractZipFile, safeJoin };
