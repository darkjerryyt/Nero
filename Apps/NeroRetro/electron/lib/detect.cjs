'use strict';
/**
 * NeroRetro – echte Dateianalyse und Plattform-Erkennung.
 * Liest nur (keine Änderungen an Originaldateien): PE/NE/DOS-Köpfe, ZIP/APK,
 * ISO9660-Datenträger und Rohabbilder. Ergebnisse sind Heuristiken mit
 * Konfidenz; bei Unsicherheit bleibt die Plattform offen (needsConfirmation).
 */
const fs = require('fs');
const path = require('path');
const { parseZipBuffer, readZipEntry } = require('./zip.cjs');

// Bekannte Plattformen außerhalb von DOS/Windows/Android: ehrlich als nicht unterstützt markieren.
const UNSUPPORTED_EXTENSIONS = {
  '.nes': 'Nintendo Entertainment System (Konsole)', '.fds': 'Famicom Disk System (Konsole)', '.unf': 'Nintendo Entertainment System (Konsole)', '.unif': 'Nintendo Entertainment System (Konsole)',
  '.sfc': 'Super Nintendo (Konsole)', '.smc': 'Super Nintendo (Konsole)',
  '.n64': 'Nintendo 64 (Konsole)', '.z64': 'Nintendo 64 (Konsole)', '.v64': 'Nintendo 64 (Konsole)',
  '.gb': 'Game Boy (Konsole)', '.gbc': 'Game Boy Color (Konsole)', '.gba': 'Game Boy Advance (Konsole)',
  '.nds': 'Nintendo DS (Konsole)', '.3ds': 'Nintendo 3DS (Konsole)', '.cia': 'Nintendo 3DS (Konsole)',
  '.md': 'Sega Mega Drive (Konsole)', '.gen': 'Sega Mega Drive (Konsole)', '.smd': 'Sega Mega Drive (Konsole)',
  '.sms': 'Sega Master System (Konsole)', '.gg': 'Sega Game Gear (Konsole)', '.pce': 'PC Engine (Konsole)',
  '.vb': 'Virtual Boy (Konsole)', '.ws': 'WonderSwan (Konsole)', '.wsc': 'WonderSwan (Konsole)',
  '.ngp': 'Neo Geo Pocket (Konsole)', '.ngc': 'Neo Geo Pocket Color (Konsole)',
  '.a26': 'Atari 2600 (Konsole)', '.a52': 'Atari 5200 (Konsole)', '.a78': 'Atari 7800 (Konsole)', '.lnx': 'Atari Lynx (Konsole)', '.jag': 'Atari Jaguar (Konsole)',
  '.adf': 'Amiga (Heimcomputer)', '.adz': 'Amiga (Heimcomputer)', '.dms': 'Amiga (Heimcomputer)', '.ipf': 'Amiga (Heimcomputer)',
  '.d64': 'Commodore 64 (Heimcomputer)', '.t64': 'Commodore 64 (Heimcomputer)', '.prg': 'Commodore 64 (Heimcomputer)', '.tap': 'Commodore 64 (Heimcomputer)',
  '.st': 'Atari ST (Heimcomputer)', '.msa': 'Atari ST (Heimcomputer)', '.cas': 'MSX (Heimcomputer)',
  '.xci': 'Nintendo Switch (Konsole)', '.nsp': 'Nintendo Switch (Konsole)', '.wbfs': 'Nintendo Wii (Konsole)',
  '.pbp': 'PlayStation Portable (Konsole)', '.vpk': 'PlayStation Vita (Konsole)', '.cso': 'PlayStation Portable (Konsole)',
  '.rom': 'Konsolen-ROM (nicht unterstützt)',
};

const PLATFORM_LABELS = {
  dos: 'MS-DOS',
  win31: 'Windows 3.x',
  win95: 'Windows 95',
  win98: 'Windows 98',
  winme: 'Windows ME',
  winxp: 'Windows XP',
  winvista: 'Windows Vista',
  win7: 'Windows 7',
  win8: 'Windows 8 / 8.1',
  win10: 'Windows 10 / 11',
  android: 'Android',
  unknown: 'Unbekannt',
};

const ARCH_LABELS = {
  x86: 'x86 (32 Bit)',
  x64: 'x64 (64 Bit)',
  arm: 'ARM (32 Bit)',
  arm64: 'ARM64',
  x86_16: 'x86 (16 Bit)',
  unknown: 'Unbekannt',
};

const PLATFORM_ORDER = ['dos', 'win31', 'win95', 'win98', 'winme', 'winxp', 'winvista', 'win7', 'win8', 'win10', 'android'];

const SETUP_RE = /^(setup|install|instalar|uninstall|unins\d*|uninst|register|registration|config|configure|dxsetup|directx|vcredist|dotnet|redist|readme|readme|license|autorun|launcher ?setup|repair|crash|werfault|touchup|updater|update|patch)/i;
const GAME_EXE_RE = /\.(exe|com|bat|cmd)$/i;

/* ------------------------------------------------------------------ */
/* PE-/DOS-Kopf                                                        */
/* ------------------------------------------------------------------ */

function parsePe(buf) {
  const out = { isMz: false, kind: 'unknown', arch: 'unknown', machine: 0, subsystem: 0, osMajor: 0, osMinor: 0, dlls: [], pe: false, linkMajor: 0, imageBase: 0 };
  if (!Buffer.isBuffer(buf) || buf.length < 64) return out;
  if (buf[0] !== 0x4d || buf[1] !== 0x5a) return out;
  out.isMz = true;
  const peOff = buf.readUInt32LE(0x3c);
  if (peOff <= 0 || peOff + 24 > buf.length) return { ...out, kind: 'dos' };
  const sig4 = buf.subarray(peOff, peOff + 4).toString('latin1');
  const sig2 = sig4.slice(0, 2);
  if (sig2 === 'NE' || sig2 === 'LE' || sig2 === 'LX') {
    return { ...out, kind: sig2.toLowerCase(), arch: 'x86_16', dlls: [] };
  }
  if (sig4 !== 'PE\0\0') return { ...out, kind: 'dos' };
  const machine = buf.readUInt16LE(peOff + 4);
  const numSections = buf.readUInt16LE(peOff + 6);
  const optSize = buf.readUInt16LE(peOff + 20);
  const optOff = peOff + 24;
  const magic = optOff + 2 <= buf.length ? buf.readUInt16LE(optOff) : 0;
  const is64 = magic === 0x20b;
  const arch = machine === 0x8664 ? 'x64' : machine === 0xaa64 ? 'arm64' : machine === 0x1c4 || machine === 0x1c0 || machine === 0x1c2 ? 'arm' : 'x86';
  let subsystem = 0;
  let osMajor = 0;
  let osMinor = 0;
  let linkMajor = 0;
  if (optOff + 72 <= buf.length) {
    linkMajor = buf[optOff + 2];
    osMajor = buf.readUInt16LE(optOff + 40);
    osMinor = buf.readUInt16LE(optOff + 42);
    subsystem = buf.readUInt16LE(optOff + 68);
  }
  // Import-Tabelle (DLL-Namen) lesen
  const dlls = [];
  try {
    const ddBase = optOff + (is64 ? 112 : 96);
    const importRva = ddBase + 8 <= buf.length ? buf.readUInt32LE(ddBase + 8) : 0;
    const importSize = ddBase + 12 <= buf.length ? buf.readUInt32LE(ddBase + 12) : 0;
    const secOff = optOff + optSize;
    const sections = [];
    for (let i = 0; i < Math.min(numSections, 64) && secOff + i * 40 + 40 <= buf.length; i++) {
      const s = secOff + i * 40;
      const vsize = buf.readUInt32LE(s + 8);
      const vaddr = buf.readUInt32LE(s + 12);
      const rawSize = buf.readUInt32LE(s + 16);
      const rawPtr = buf.readUInt32LE(s + 20);
      sections.push({ vaddr, vsize, rawSize, rawPtr });
    }
    const rvaToOff = (rva) => {
      for (const s of sections) {
        if (rva >= s.vaddr && rva < s.vaddr + Math.max(s.vsize, s.rawSize)) return s.rawPtr + (rva - s.vaddr);
      }
      return -1;
    };
    if (importRva > 0 && importSize > 0 && sections.length) {
      let descOff = rvaToOff(importRva);
      for (let i = 0; descOff >= 0 && descOff + 20 <= buf.length && i < 128; i++, descOff += 20) {
        const nameRva = buf.readUInt32LE(descOff + 12);
        if (!nameRva) break;
        const nOff = rvaToOff(nameRva);
        if (nOff < 0 || nOff >= buf.length) break;
        let end = nOff;
        while (end < buf.length && end - nOff < 120 && buf[end] !== 0) end++;
        const name = buf.subarray(nOff, end).toString('latin1').trim();
        if (name && /^[\w.\-]+$/i.test(name)) dlls.push(name.toLowerCase());
      }
    }
  } catch {
    /* Import-Tabelle optional */
  }
  return { isMz: true, kind: 'pe', pe: true, machine, arch, subsystem, osMajor, osMinor, linkMajor, dlls: Array.from(new Set(dlls)), is64 };
}

/* ------------------------------------------------------------------ */
/* Text- und Hinweisanalyse                                            */
/* ------------------------------------------------------------------ */

function extractStrings(buf, maxBytes = 3 * 1024 * 1024) {
  const n = Math.min(buf.length, maxBytes);
  const ascii = [];
  const utf16 = [];
  let cur = '';
  let start = 0;
  for (let i = 0; i < n; i++) {
    const c = buf[i];
    if (c >= 0x20 && c < 0x7f) {
      if (!cur) start = i;
      cur += String.fromCharCode(c);
    } else {
      if (cur.length >= 4) ascii.push(cur);
      cur = '';
    }
  }
  if (cur.length >= 4) ascii.push(cur);
  let u = '';
  for (let i = 0; i + 1 < n; i += 2) {
    const lo = buf[i];
    const hi = buf[i + 1];
    if (hi === 0 && lo >= 0x20 && lo < 0x7f) u += String.fromCharCode(lo);
    else {
      if (u.length >= 4) utf16.push(u);
      u = '';
    }
  }
  if (u.length >= 4) utf16.push(u);
  // Begrenzen und Duplikate entfernen
  const all = ascii.concat(utf16);
  const seen = new Set();
  const out = [];
  for (const s of all) {
    const t = s.trim().slice(0, 240);
    if (t.length < 4 || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= 6000) break;
  }
  return out;
}

function hintsFrom(input) {
  const { text, dlls = [], names = [], pe = null } = input || {};
  const t = String(text || '').toLowerCase();
  const nameText = names.join('\n').toLowerCase();
  const dllSet = new Set(dlls.map((d) => d.toLowerCase()));
  const hasDll = (re) => Array.from(dllSet).some((d) => re.test(d));
  const has = (re) => re.test(t) || re.test(nameText);

  const directX = [];
  if (hasDll(/^ddraw\.dll$/) || /directdraw/.test(t)) directX.push('DirectDraw');
  if (hasDll(/^d3d8\.dll$/) || /directx 8|direct3d 8/.test(t)) directX.push('Direct3D 8');
  if (hasDll(/^d3d9\.dll$/) || /directx 9|direct3d 9/.test(t)) directX.push('Direct3D 9');
  if (hasDll(/^d3d10/)) directX.push('Direct3D 10');
  if (hasDll(/^d3d11\.dll$/) || /directx 11/.test(t)) directX.push('Direct3D 11');
  if (hasDll(/^d3d12\.dll$/) || /directx 12/.test(t)) directX.push('Direct3D 12');
  if (hasDll(/^dinput8?\.dll$/)) directX.push('DirectInput');
  if (hasDll(/^dplayx?\.dll$|^dpnet\.dll$/)) directX.push('DirectPlay');
  if (hasDll(/^dxgi\.dll$/)) directX.push('DXGI');
  if (hasDll(/^xinput\d.*\.dll$/)) directX.push('XInput');

  const runtime = [];
  if (hasDll(/^mscoree\.dll$/) || /\.net framework|dotnet/.test(t)) runtime.push('.NET Framework');
  if (hasDll(/^msvbvm\d+\.dll$/)) runtime.push('Visual Basic Runtime');
  if (hasDll(/^mfc\d+.*\.dll$/) || /mfc\d+/.test(t)) runtime.push('MFC-Runtime (Visual C++)');
  if (hasDll(/^msvcr\d+.*\.dll$|^msvcp\d+.*\.dll$|^vcruntime.*\.dll$/)) runtime.push('Visual C++ Runtime');
  if (hasDll(/^opengl32\.dll$/) || /opengl/.test(t)) runtime.push('OpenGL');
  if (hasDll(/^sdl2.*\.dll$/) || /sdl2/.test(t)) runtime.push('SDL2');
  if (hasDll(/^d3d8\.dll$|^d3d9\.dll$|^ddraw\.dll$/) && runtime.length === 0) runtime.push('DirectX-Laufzeit');

  const dependencies = [];
  const allDlls = Array.from(dllSet).filter((d) => !/^(kernel32|user32|gdi32|advapi32|shell32|ole32|oleaut32|comctl32|comdlg32|winmm|ws2_32|wsock32|version|shlwapi|rpcrt4|msvcrt|ntdll|imm32|ddraw|dsound|dinput|d3d\d*|dxgi|uxtheme|winspool|comdlg32|oleacc|setupapi|cfgmgr32|msimg32|psapi|dbghelp|iphlpapi|secur32|crypt32)\.dll$/);
  for (const d of allDlls.slice(0, 24)) dependencies.push(d);

  const copyProtection = [];
  if (/safedisc|secdrv|\bicd\b|\.c95|\.dpm/.test(t + '\n' + nameText)) copyProtection.push('Hinweis auf SafeDisc');
  if (/securom|securerom/.test(t + '\n' + nameText)) copyProtection.push('Hinweis auf SecuROM');
  if (/starforce/.test(t + '\n' + nameText)) copyProtection.push('Hinweis auf StarForce');
  if (/laserlock/.test(t + '\n' + nameText)) copyProtection.push('Hinweis auf LaserLock');
  if (/please insert (the )?(cd|disc|disk)|insert (the )?(game )?(cd|disc|disk)|cd-?rom required|lege (die )?cd ein/.test(t)) copyProtection.push('CD-Abfrage im Programmtext');

  const cdRequired = copyProtection.length > 0 || /cd-?rom|compact disc|disc 2|disk 2|cd 2/.test(t + '\n' + nameText);
  const additionalMedia = [];
  if (/disc 2|disk 2|cd 2|insert disc 2/.test(t + '\n' + nameText)) additionalMedia.push('Hinweis auf weitere Datenträger (Disc/CD 2)');

  const hints = [];
  const addHint = (re, label) => {
    if (has(re)) hints.push(label);
  };
  addHint(/windows 95|win95/, 'Windows 95');
  addHint(/windows 98|win98/, 'Windows 98');
  addHint(/windows me\b|windows millennium|winme/, 'Windows ME');
  addHint(/windows xp|winxp|windows nt 5\.1/, 'Windows XP');
  addHint(/windows vista/, 'Windows Vista');
  addHint(/windows 7\b/, 'Windows 7');
  addHint(/windows 8(\.1)?\b/, 'Windows 8');
  addHint(/windows 10|windows 11/, 'Windows 10/11');
  addHint(/windows 3\.(1|11)|win16|windows 3\.x/, 'Windows 3.x');
  addHint(/ms-?dos|dos4gw|himem\.sys|emm386|dosbox/, 'MS-DOS');
  addHint(/sound blaster|soundblaster/, 'Sound Blaster');
  addHint(/directx\s*\d*/, 'DirectX');
  addHint(/\bunity\b|unityplayer/, 'Unity-Engine');
  addHint(/unreal engine|unreal tournament|ue\d/, 'Unreal-Engine');
  addHint(/scummvm/, 'ScummVM');
  addHint(/ren'?py/, 'Ren\'Py');

  let dosExtender = false;
  if (/dos4gw|dos32a|pmode|\.le\b|\ble\b/.test(t)) dosExtender = true;

  return {
    directX: Array.from(new Set(directX)),
    runtime: Array.from(new Set(runtime)),
    dependencies: Array.from(new Set(dependencies)),
    copyProtection: Array.from(new Set(copyProtection)),
    cdRequired,
    additionalMedia,
    hints: Array.from(new Set(hints)),
    dosExtender,
    engines: hints.filter((h) => /Engine|ScummVM|Ren/.test(h)),
  };
}

/* ------------------------------------------------------------------ */
/* ISO9660 / Rohabbild / CUE                                           */
/* ------------------------------------------------------------------ */

function decodeIsoName(rec) {
  let name = rec.toString('latin1');
  const semi = name.indexOf(';');
  if (semi >= 0) name = name.slice(0, semi);
  name = name.replace(/\.$/, '');
  return name;
}

function readIsoSectors(fd, lba, size) {
  const len = Math.min(size, 256 * 1024);
  const buf = Buffer.alloc(len);
  const pos = lba * 2048;
  const { bytesRead } = fs.readSync(fd, buf, 0, len, pos);
  return buf.subarray(0, bytesRead);
}

function parseIsoDir(buf, maxEntries = 400) {
  const out = [];
  let off = 0;
  while (off + 34 <= buf.length && out.length < maxEntries) {
    const len = buf[off];
    if (len === 0) {
      // Sektorgrenze: nächster Sektor
      const next = (Math.floor(off / 2048) + 1) * 2048;
      if (next <= off) break;
      off = next;
      continue;
    }
    if (off + len > buf.length || len < 34) break;
    const extent = buf.readUInt32LE(off + 2);
    const size = buf.readUInt32LE(off + 10);
    const flags = buf[off + 25];
    const idLen = buf[off + 32];
    const raw = buf.subarray(off + 33, off + 33 + idLen);
    if (idLen === 1 && (raw[0] === 0 || raw[0] === 1)) {
      off += len;
      continue;
    }
    out.push({ name: decodeIsoName(raw), lba: extent, size, isDir: (flags & 2) !== 0 });
    off += len;
  }
  return out;
}

function analyzeIso(filePath) {
  const info = { format: 'iso9660', volumeId: '', label: '', bootable: false, files: [], entries: 0 };
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const pvd = Buffer.alloc(2048);
    const pos = 16 * 2048;
    const r = fs.readSync(fd, pvd, 0, 2048, pos);
    if (r >= 2048 && pvd.subarray(1, 6).toString('latin1') === 'CD001') {
      info.volumeId = pvd.subarray(40, 72).toString('latin1').replace(/\0+$/g, '').trim();
      const rootRec = pvd.subarray(156, 156 + 34);
      const rootLen = rootRec[0];
      if (rootLen >= 34) {
        const rootLba = rootRec.readUInt32LE(2);
        const rootSize = rootRec.readUInt32LE(10);
        const rootBuf = readIsoSectors(fd, rootLba, rootSize);
        const rootEntries = parseIsoDir(rootBuf);
        info.entries = rootEntries.length;
        for (const e of rootEntries) {
          info.files.push(e.isDir ? e.name + '/' : e.name);
          if (info.files.length >= 300) break;
          if (e.isDir && !/^(DOS|WIN|WINDOWS|GAMES?|INSTALL|SETUP|SYSTEM|CABS?|SUPPORT|TOOLS|DATA|ANDROID|IMAGES?)$/i.test(e.name) && info.files.length < 200) {
            try {
              const sub = parseIsoDir(readIsoSectors(fd, e.lba, Math.min(e.size, 64 * 1024)), 60);
              for (const s of sub) {
                info.files.push(`${e.name}/${s.isDir ? s.name + '/' : s.name}`);
                if (info.files.length >= 300) break;
              }
            } catch {
              /* Unterordner optional */
            }
          }
        }
      }
    }
    // El Torito Boot Record (Sektor 17)
    const br = Buffer.alloc(2048);
    fs.readSync(fd, br, 0, 2048, 17 * 2048);
    info.bootable = br.subarray(1, 6).toString('latin1') === 'CD001' && br[0] === 0 && /EL TORITO/.test(br.subarray(7, 39).toString('latin1'));
    if (!info.volumeId && br.subarray(1, 6).toString('latin1') !== 'CD001') info.format = 'unbekannt';
  } catch (e) {
    info.error = String((e && e.message) || e);
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
  return info;
}

function analyzeRawImage(filePath) {
  const info = { format: 'raw', bootSignature: false, files: [], strings: [] };
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(64 * 1024);
    const r = fs.readSync(fd, buf, 0, buf.length, 0);
    const head = buf.subarray(0, r);
    if (head.length >= 510 && head[510] === 0x55 && head[511] === 0xaa) info.bootSignature = true;
    if (head.subarray(0, 8).toString('latin1').startsWith('DOS')) info.format = 'dos-img';
    info.strings = extractStrings(head, 64 * 1024).filter((s) => /windows|ms-?dos|fat|ntfs|android|linux|boot/i.test(s)).slice(0, 20);
  } catch (e) {
    info.error = String((e && e.message) || e);
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
  return info;
}

function parseCue(filePath) {
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    const files = [];
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*FILE\s+"([^"]+)"|^\s*FILE\s+(\S+)/i.exec(line);
      if (m) files.push((m[1] || m[2] || '').trim());
    }
    return { files: files.slice(0, 8), text: text.slice(0, 8192) };
  } catch {
    return { files: [], text: '' };
  }
}

/* ------------------------------------------------------------------ */
/* Android APK (AXML + DEX-Hinweise)                                   */
/* ------------------------------------------------------------------ */

function parseAxmlStrings(buf, poolOff) {
  const chunkSize = buf.readUInt32LE(poolOff + 4);
  const stringCount = buf.readUInt32LE(poolOff + 8);
  const flags = buf.readUInt32LE(poolOff + 16);
  const stringsStart = buf.readUInt32LE(poolOff + 20);
  const isUtf8 = (flags & 0x100) !== 0;
  const offsets = [];
  for (let i = 0; i < stringCount && poolOff + 28 + i * 4 + 4 <= buf.length; i++) offsets.push(buf.readUInt32LE(poolOff + 28 + i * 4));
  const base = poolOff + stringsStart;
  const strings = [];
  for (const rel of offsets) {
    const at = base + rel;
    if (at < 0 || at >= buf.length) {
      strings.push('');
      continue;
    }
    try {
      if (isUtf8) {
        let p = at;
        const b0 = buf[p++];
        if (b0 & 0x80) p++;
        const len = buf[p++];
        p += len >= 0x80 ? 1 : 0;
        const len2 = buf[p++];
        const n = len2 & 0x80 ? ((len2 & 0x7f) << 8) | buf[p++] : len2;
        strings.push(buf.subarray(p, p + n).toString('utf8'));
      } else {
        let p = at;
        let len = buf.readUInt16LE(p);
        p += 2;
        if (len & 0x8000) {
          len = ((len & 0x7fff) << 16) | buf.readUInt16LE(p);
          p += 2;
        }
        strings.push(buf.subarray(p, p + len * 2).toString('utf16le'));
      }
    } catch {
      strings.push('');
    }
  }
  return { strings, chunkSize };
}

function parseAxml(buf) {
  const out = { packageName: '', versionName: '', versionCode: null, minSdk: null, targetSdk: null, label: '', permissions: [], rawAttrs: {} };
  if (!Buffer.isBuffer(buf) || buf.length < 8 || buf.readUInt16LE(0) !== 0x0003) return out;
  let off = buf.readUInt16LE(2);
  let pool = [];
  const end = Math.min(buf.length, buf.readUInt32LE(4));
  while (off + 8 <= end) {
    const type = buf.readUInt16LE(off);
    const hsize = buf.readUInt16LE(off + 2);
    const csize = buf.readUInt32LE(off + 4);
    if (csize < 8 || off + csize > end) break;
    if (type === 0x0001) {
      pool = parseAxmlStrings(buf, off).strings;
    } else if (type === 0x0102) {
      const extOff = off + hsize;
      if (extOff + 20 <= off + csize) {
        const nameIdx = buf.readInt32LE(extOff + 4);
        const attrStart = buf.readUInt16LE(extOff + 8);
        const attrSize = buf.readUInt16LE(extOff + 10);
        const attrCount = buf.readUInt16LE(extOff + 12);
        const tag = (pool[nameIdx] || '').toLowerCase();
        const attrs = {};
        for (let i = 0; i < attrCount; i++) {
          const a = extOff + attrStart + i * attrSize;
          if (a + 20 > off + csize) break;
          const an = pool[buf.readInt32LE(a + 4)] || '';
          const rawVal = buf.readInt32LE(a + 8);
          const dataType = buf[a + 15];
          const data = buf.readInt32LE(a + 16);
          let value = null;
          if (rawVal >= 0 && rawVal < pool.length) value = pool[rawVal];
          else if (dataType === 0x03) value = rawVal >= 0 && rawVal < pool.length ? pool[rawVal] : null;
          else if (dataType >= 0x10 && dataType <= 0x1f) value = data;
          attrs[an] = value !== null && value !== undefined ? value : data;
        }
        if (tag === 'manifest') {
          if (attrs.package) out.packageName = String(attrs.package);
          if (attrs.versionName) out.versionName = String(attrs.versionName);
          if (attrs.versionCode !== undefined) out.versionCode = Number(attrs.versionCode);
        } else if (tag === 'uses-sdk') {
          if (attrs.minSdkVersion !== undefined) out.minSdk = Number(attrs.minSdkVersion);
          if (attrs.targetSdkVersion !== undefined) out.targetSdk = Number(attrs.targetSdkVersion);
        } else if (tag === 'application') {
          if (attrs.label && typeof attrs.label === 'string') out.label = String(attrs.label);
        } else if (tag === 'uses-permission' && attrs.name) {
          out.permissions.push(String(attrs.name));
        }
      }
    }
    off += csize;
  }
  return out;
}

function analyzeApkBuffer(buf) {
  const result = { isApk: false, packageName: '', versionName: '', versionCode: null, minSdk: null, targetSdk: null, abis: [], googleServices: false, hasNativeLibs: false, hasAssets: false, entries: 0, manifestParsed: false, error: null };
  try {
    const entries = parseZipBuffer(buf);
    result.entries = entries.length;
    const manifestEntry = entries.find((e) => e.name === 'AndroidManifest.xml');
    if (!manifestEntry) return result;
    result.isApk = true;
    try {
      const manifest = readZipEntry(buf, manifestEntry);
      const axml = parseAxml(manifest);
      result.manifestParsed = true;
      result.packageName = axml.packageName;
      result.versionName = axml.versionName;
      result.versionCode = axml.versionCode;
      result.minSdk = axml.minSdk;
      result.targetSdk = axml.targetSdk;
      result.permissions = axml.permissions.slice(0, 20);
    } catch (e) {
      result.error = String((e && e.message) || e);
    }
    const abis = new Set();
    for (const e of entries) {
      const m = /^lib\/([^/]+)\//.exec(e.name);
      if (m) {
        abis.add(m[1]);
        result.hasNativeLibs = true;
      }
      if (e.name.startsWith('assets/')) result.hasAssets = true;
    }
    result.abis = Array.from(abis);
    for (const e of entries) {
      if (!/^classes\d*\.dex$/.test(e.name)) continue;
      try {
        const dex = readZipEntry(buf, e);
        const text = dex.toString('latin1');
        if (text.includes('Lcom/google/android/gms') || text.includes('com.google.android.gms')) result.googleServices = true;
        if (text.includes('com.google.android.vending')) result.googleServices = true;
      } catch {
        /* einzelne DEX-Datei optional */
      }
    }
  } catch (e) {
    result.error = String((e && e.message) || e);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Ordner- und Einzeldateianalyse                                      */
/* ------------------------------------------------------------------ */

function scanFiles(root, opts = {}) {
  const maxFiles = opts.maxFiles || 4000;
  const maxDepth = opts.maxDepth || 4;
  const out = [];
  const skippedDirs = new Set(['windows', 'system32', 'syswow64', 'node_modules', '__macosx', 'redist', 'directx', 'vcredist']);
  function walk(dir, depth) {
    if (out.length >= maxFiles || depth > maxDepth) return;
    let ents;
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    ents.sort((a, b) => Number(b.isFile()) - Number(a.isFile()) || a.name.localeCompare(b.name));
    for (const ent of ents) {
      if (out.length >= maxFiles) return;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (depth === 0 || !skippedDirs.has(ent.name.toLowerCase())) walk(full, depth + 1);
      } else if (ent.isFile()) {
        let st;
        try { st = fs.statSync(full); } catch { continue; }
        out.push({ path: full, rel: path.relative(root, full).replace(/\\/g, '/'), name: ent.name, size: st.size, depth });
      }
    }
  }
  walk(root, 0);
  return out;
}

function pickExecutable(files) {
  const cands = files
    .filter((f) => GAME_EXE_RE.test(f.name))
    .map((f) => {
      let score = 0;
      const base = f.name.replace(/\.[^.]+$/, '').toLowerCase();
      if (f.depth === 0) score += 40;
      if (f.depth === 1) score += 15;
      if (SETUP_RE.test(base)) score -= 100;
      if (/^[a-z]{1,8}\d*$/i.test(base)) score += 8;
      if (/game|start|play|run|main/i.test(base)) score += 12;
      if (/\.com$|\.bat$/i.test(f.name)) score += 5;
      if (f.size > 20000 && f.size < 30 * 1024 * 1024) score += 10;
      if (f.size < 4096) score -= 15;
      return { ...f, score, base };
    })
    .sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));
  return cands;
}

function analyzeFileBuffer(fileName, buf) {
  const pe = parsePe(buf);
  const strings = extractStrings(buf);
  const hints = hintsFrom({ text: strings.join('\n'), dlls: pe.dlls, names: [fileName], pe });
  return { pe, hints, fileType: pe.pe ? (pe.arch === 'x64' ? 'PE32+ (64 Bit)' : 'PE32 (32 Bit)') : pe.kind === 'dos' && pe.isMz ? 'DOS-MZ' : pe.kind !== 'unknown' ? pe.kind.toUpperCase() : path.extname(fileName).slice(1).toUpperCase() || 'Datei' };
}

function analyzeTextFiles(files) {
  // Readme-/Setup-Textdateien (klein) auf OS-Hinweise prüfen
  const texts = [];
  for (const f of files) {
    if (texts.length >= 8) break;
    if (f.size > 512 * 1024) continue;
    if (!/\.(txt|nfo|ini|cfg|inf|md|lst|doc)$/i.test(f.name) && !/readme|install|setup/i.test(f.name)) continue;
    try {
      texts.push(fs.readFileSync(f.path, 'utf8').slice(0, 60000));
    } catch {
      /* ignore */
    }
  }
  return texts.join('\n');
}

function recommendationFor(platform, context = {}) {
  const cp = Array.isArray(context.copyProtection) && context.copyProtection.length > 0;
  switch (platform) {
    case 'dos':
      return { primary: 'dosbox-staging', alternatives: ['dosbox-x', '86box'], kind: 'hardware-emulation', reason: 'DOSBox Staging ist für DOS-Spiele am einfachsten und schnellsten; DOSBox-X oder 86Box sind Alternativen bei Sonderfällen.' };
    case 'win31':
    case 'win95':
    case 'win98':
    case 'winme':
      return { primary: '86box', alternatives: ['qemu', 'dosbox-x'], kind: 'hardware-emulation', reason: 'Alte Windows-Generationen brauchen echte Hardware-Emulation oder eine vollständige VM mit eigenem Windows-Installationsmedium.' };
    case 'winxp':
    case 'winvista':
    case 'win7':
      if (cp) {
        return { primary: 'qemu', alternatives: ['native'], kind: 'os-virtualization', reason: 'Kopierschutz-Hinweis erkannt: eine vollständige VM isoliert das Spiel; die Host-Kompatibilität ist nur als Alternative gedacht.' };
      }
      return { primary: 'native', alternatives: ['qemu'], kind: 'compatibility-layer', reason: '32-/64-Bit-Windows-Programm läuft meist am schnellsten direkt über die Windows-Kompatibilitätsschicht; bei Problemen hilft eine QEMU-VM mit eigenem Windows-Medium.' };
    case 'win8':
    case 'win10':
      return { primary: 'native', alternatives: ['qemu'], kind: 'compatibility-layer', reason: 'Windows-8/10-Programme laufen nativ über die Host-Kompatibilität; QEMU dient als Alternative zur Isolation.' };
    case 'android':
      return { primary: 'android-emulator', alternatives: [], kind: 'android-emulator', reason: 'APK in einem Android-Emulator mit passender API-Stufe und ABI installieren; alte Android-Versionen brauchen ein passendes Systemabbild.' };
    default:
      return null;
  }
}

function buildCandidate(platform, score, reason) {
  return { platform, label: PLATFORM_LABELS[platform] || platform, score: Math.round(score * 100) / 100, reason };
}

function classify(input) {
  // input: {pe, hints, strings, names, apk, iso, rawImage, fileType, sizeBytes}
  const { pe = null, hints = {}, apk = null, iso = null, rawImage = null } = input || {};
  const text = String(input.text || '').toLowerCase();
  const candidates = [];
  const warnings = [];
  let architecture = 'unknown';
  let executable = input.executable || '';
  let fileType = input.fileType || 'Datei';
  let confidence = 'low';

  if (apk && apk.isApk) {
    architecture = apk.abis.includes('x86_64') ? 'x64' : apk.abis.includes('x86') ? 'x86' : apk.abis.includes('arm64-v8a') ? 'arm64' : apk.abis.includes('armeabi-v7a') ? 'arm' : 'unknown';
    candidates.push(buildCandidate('android', 0.95, 'AndroidManifest.xml gelesen'));
    confidence = apk.manifestParsed && apk.packageName ? 'high' : 'medium';
    if (apk.minSdk && apk.minSdk < 21) warnings.push(`APK verlangt mindestens Android API ${apk.minSdk} (Android ${apk.minSdk <= 19 ? '4.x' : '5.x'}): Das aktuelle Android-Emulator-Paket liefert dafür meist kein Systemabbild; ein passendes/älteres Systemabbild oder ein eigener AVD ist nötig.`);
    else if (apk.minSdk) warnings.push(`APK verlangt mindestens Android API ${apk.minSdk}.`);
    if (apk.googleServices) warnings.push('Google-Dienste (GMS) im APK erkannt: Ein AVD mit Google-APIs/Play Store kann nötig sein.');
    if (apk.abis.length && !apk.abis.some((a) => /x86/.test(a))) warnings.push(`APK enthält native Bibliotheken nur für: ${apk.abis.join(', ')} (kein x86/x86_64). Auf x86_64-Emulatoren ist die ARM-Übersetzung langsamer oder nicht verfügbar.`);
    if (!apk.packageName) {
      warnings.push('Paketname konnte nicht gelesen werden (binäres Manifest unleserlich).');
      if (confidence === 'high') confidence = 'medium';
    }
    return {
      platform: 'android',
      candidates,
      architecture,
      fileType: 'Android-APK',
      executable: '',
      entryCandidates: [],
      confidence,
      needsConfirmation: confidence === 'low',
      warnings,
      runtime: [],
      directX: [],
      dependencies: [],
      copyProtection: [],
      cdRequired: false,
      additionalMedia: [],
      hints: [],
      recommendation: recommendationFor('android', {}),
    };
  }

  // Hinweise zusammensetzen
  const hintText = [text, ...(hints.hints || []).map((h) => h.toLowerCase())].join('\n');
  const has = (name) => (hints.hints || []).includes(name);
  const scores = new Map();
  const reasons = new Map();
  const add = (platform, score, reason) => {
    scores.set(platform, (scores.get(platform) || 0) + score);
    if (!reasons.has(platform)) reasons.set(platform, []);
    if (reason && !reasons.get(platform).includes(reason)) reasons.get(platform).push(reason);
  };

  const isNe = pe && (pe.kind === 'ne');
  const isLe = pe && pe.kind === 'le';
  const isDosMZ = pe && pe.kind === 'dos';
  const isPe = pe && pe.pe;
  const ext = path.extname(executable || '').toLowerCase();

  if (isPe) {
    architecture = pe.arch;
    fileType = pe.arch === 'x64' ? 'PE32+ (64 Bit, Windows)' : 'PE32 (32 Bit, Windows)';
    if (pe.osMajor >= 10) {
      add('win10', 3.2, `PE-Kopf: Windows-Version ${pe.osMajor}.${pe.osMinor}`);
      add('win7', 0.9, '32-/64-Bit-Windows-Programm');
    } else if (pe.osMajor === 6 && pe.osMinor === 1) {
      add('win7', 3, 'PE-Kopf: Windows 7 (6.1)');
      add('win10', 0.8, 'Windows-Programm');
    } else if (pe.osMajor === 6 && (pe.osMinor === 2 || pe.osMinor === 3)) {
      add('win8', 3, `PE-Kopf: Windows ${pe.osMajor}.${pe.osMinor}`);
    } else if (pe.osMajor === 6) {
      add('winvista', 3, 'PE-Kopf: Windows Vista (6.0)');
    } else if (pe.osMajor === 5) {
      add('winxp', 2.8, `PE-Kopf: Windows NT ${pe.osMajor}.${pe.osMinor} (XP/2003)`);
      add('win7', 0.7, '32-Bit-Windows-Programm');
    } else if (pe.osMajor === 4) {
      add('win98', 2.4, `PE-Kopf: Windows ${pe.osMajor}.${pe.osMinor} (9x/NT4)Ära`);
      add('winxp', 1.1, '32-Bit-Windows-Programm');
    } else {
      add('win10', 1.3, 'PE-Programm ohne klare Windows-Version');
      add('winxp', 1.0, '32-Bit-Windows-Programm');
    }
    if (pe.arch === 'x64') {
      add('win7', 0.5, '64-Bit-Programm');
      add('win10', 0.5, '64-Bit-Programm');
    }
    if (has('Windows 95')) add('win95', 3.2, 'Text „Windows 95“');
    if (has('Windows 98')) add('win98', 3.2, 'Text „Windows 98“');
    if (has('Windows ME')) add('winme', 3.4, 'Text „Windows ME/Millennium“');
    if (has('Windows XP')) add('winxp', 3.6, 'Text „Windows XP“');
    if (has('Windows Vista')) add('winvista', 3.6, 'Text „Windows Vista“');
    if (has('Windows 7')) {
      add('win7', 3.4, 'Text „Windows 7“');
      if (pe.arch !== 'x64') add('win10', 0.4, '32-Bit-Programm');
    }
    if (has('Windows 8')) add('win8', 3.4, 'Text „Windows 8“');
    if (has('Windows 10/11')) add('win10', 3.6, 'Text „Windows 10/11“');
    if ((hints.directX || []).some((d) => /Direct3D 1[12]|DXGI/.test(d))) add('win10', 1.4, 'DirectX-11/12-Import');
    if ((hints.directX || []).includes('Direct3D 9') || (hints.directX || []).includes('Direct3D 8') || (hints.directX || []).includes('DirectDraw')) {
      add('winxp', 1.1, 'DirectX 8/9/DirectDraw');
      add('win7', 0.7, 'DirectX-9-Ära');
    }
    if ((pe.dlls || []).some((d) => /^mfc(42|70|71)/.test(d)) && pe.osMajor < 6 && pe.osMajor !== 0) add('winxp', 0.3, 'MFC-Import');
    if (hints.copyProtection && hints.copyProtection.length) {
      add('winxp', 0.4, 'Kopierschutz-Hinweis');
    }
    confidence = (pe.dlls || []).length || pe.osMajor > 0 ? 'medium' : 'low';
  } else if (isNe) {
    architecture = 'x86_16';
    fileType = 'NE (16-Bit-Windows)';
    add('win31', 4, 'NE-Executable (Windows 3.x, 16 Bit)');
    add('win95', 0.8, '16-Bit-Windows-Programm');
    confidence = 'high';
  } else if (isLe) {
    architecture = 'x86_16';
    fileType = 'LE/LX (DOS-Extender/OS2)';
    add('dos', 2.6, 'LE/LX-Executable (DOS-Extender)');
    add('win95', 1.2, 'Linear-Executable');
    confidence = 'medium';
  } else if (isDosMZ || ext === '.com' || ext === '.bat' || ext === '.cmd') {
    architecture = 'x86_16';
    fileType = ext === '.com' ? 'COM (DOS)' : ext === '.bat' || ext === '.cmd' ? 'Stapeldatei (DOS)' : 'MZ (DOS)';
    add('dos', 4.2, 'DOS-Programm (MZ/COM/BAT)');
    add('win31', 0.3, '16-Bit-Programm');
    confidence = ext === '.exe' || ext === '.com' ? 'high' : 'medium';
  } else if (ext === '.apk') {
    architecture = 'unknown';
    fileType = 'Android-APK';
    add('android', 2, 'Dateiendung .apk');
    confidence = 'low';
  } else if (iso) {
    fileType = 'ISO9660-Datenträgerabbild';
    const isoText = [iso.volumeId, ...(iso.files || [])].join('\n');
    const it = isoText.toLowerCase();
    if (/win(95|98|me|xp|vista|7|8|10|11)/.test(it)) {
      if (/win95|win95/.test(it)) add('win95', 3, 'Windows-95-Setupdateien im Abbild');
      if (/win98/.test(it)) add('win98', 3, 'Windows-98-Setupdateien im Abbild');
      if (/winxp|winnt/.test(it)) add('winxp', 2.4, 'Windows-XP-/NT-Setupdateien im Abbild');
      if (/win7/.test(it)) add('win7', 2.4, 'Windows-7-Dateien im Abbild');
      if (/win10|win11/.test(it)) add('win10', 2.4, 'Windows-10/11-Dateien im Abbild');
    }
    if (/dos|msdos/.test(it)) add('dos', 2.4, 'DOS-Dateien im Abbild');
    if (/android|system\.img|ramdisk/.test(it)) add('android', 2.2, 'Android-Systemdateien im Abbild');
    if ((iso.files || []).some((f) => /\.(exe|com|bat)$/i.test(f)) && scores.size === 0) {
      add('dos', 1, 'Startdateien im Abbild, Plattform unklar');
    }
    confidence = scores.size ? 'medium' : 'low';
    warnings.push('Datenträgerabbild wird nur lesend eingebunden; Originaldateien werden nicht geändert.');
  } else if (rawImage) {
    fileType = input.fileType || 'Rohabbild (IMG)';
    const rawText = (rawImage.strings || []).join('\n').toLowerCase();
    if (/dos/.test(rawText)) add('dos', 2.2, 'DOS-Text im Abbild');
    if (/windows/.test(rawText)) add('win98', 1.7, 'Windows-Text im Abbild');
    confidence = scores.size ? 'low' : 'low';
    warnings.push('Rohabbild: Plattform nur aus Textfragmenten abgeleitet; bitte vor dem Start bestätigen.');
  } else {
    fileType = input.fileType || 'Datei';
  }

  if (!apk && !isPe && !isNe && !isLe && !isDosMZ && ext !== '.apk' && !iso && !rawImage) {
    if (has('MS-DOS')) add('dos', 1.2, 'DOS-Hinweis');
    if (has('Windows XP')) add('winxp', 1.2, 'Text „Windows XP“');
    if (has('Windows 98')) add('win98', 1.2, 'Text „Windows 98“');
  }

  // Auswahl und Unsicherheit
  const sorted = Array.from(scores.entries()).sort((a, b) => b[1] - a[1]);
  let platform = 'unknown';
  let needsConfirmation = true;
  if (sorted.length) {
    platform = sorted[0][0];
    const top = sorted[0][1];
    const second = sorted[1] ? sorted[1][1] : 0;
    if (top >= 2.5) confidence = 'high';
    else if (top >= 1.8) confidence = confidence === 'low' ? 'medium' : confidence;
    else confidence = 'low';
    needsConfirmation = confidence === 'low' || (second > 0 && top - second < 0.75);
    if (needsConfirmation) warnings.push('Plattform nicht eindeutig erkannt: Bitte im Import bestätigen oder ändern.');
  } else {
    warnings.push('Plattform konnte nicht erkannt werden: Bitte im Import auswählen.');
  }
  if (platform === 'winxp' && sorted[0] && sorted[0][1] - (sorted[1] ? sorted[1][1] : 0) < 0.75) needsConfirmation = true;

  // Architektur aus APK-ähnlichen Hinweisen /
  if (architecture === 'unknown' && /win32|win95|win98|windows xp|windows 7/.test(hintText) && !iso && !rawImage) architecture = 'x86';

  // Direkte Empfehlung
  const hintsObj = {
    ...hints,
    directX: hints.directX || [],
    runtime: hints.runtime || [],
    dependencies: hints.dependencies || [],
    copyProtection: hints.copyProtection || [],
    cdRequired: !!hints.cdRequired,
    additionalMedia: hints.additionalMedia || [],
    hints: hints.hints || [],
  };

  return {
    platform,
    candidates: sorted.slice(0, 5).map(([p, s]) => buildCandidate(p, Math.min(1, s / 4), (reasons.get(p) || []).join('; '))),
    architecture,
    fileType,
    executable,
    entryCandidates: input.entryCandidates || (executable ? [executable] : []),
    confidence,
    needsConfirmation: needsConfirmation || platform === 'unknown',
    warnings,
    runtime: hintsObj.runtime,
    directX: hintsObj.directX,
    dependencies: hintsObj.dependencies,
    copyProtection: hintsObj.copyProtection,
    cdRequired: hintsObj.cdRequired,
    additionalMedia: hintsObj.additionalMedia,
    hints: hintsObj.hints,
    recommendation: platform !== 'unknown' ? recommendationFor(platform, hintsObj) : null,
  };
}

/* ------------------------------------------------------------------ */
/* Gesamtanalyse (Datei, Ordner, ZIP, ISO, APK)                        */
/* ------------------------------------------------------------------ */

function cleanName(base) {
  return String(base || 'Spiel')
    .replace(/\.(zip|7z|rar|iso|img|cue|bin|apk)$/i, '')
    .replace(/[_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100) || 'Spiel';
}

function analyzeFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const base = path.basename(filePath);
  const sizeBytes = (() => { try { return fs.statSync(filePath).size; } catch { return 0; } })();
  const draft = { sourcePath: filePath, sourceType: 'file', suggestedName: cleanName(path.parse(base).name), sizeBytes, detection: null };

  if (UNSUPPORTED_EXTENSIONS[ext]) {
    const label = UNSUPPORTED_EXTENSIONS[ext];
    const detection = emptyDetection(`Nicht unterstützte Plattform: ${label}. NeroRetro unterstützt DOS-, Windows- und Android-Spiele; für diese Plattform ist kein Emulator integriert.`);
    detection.unsupported = true;
    detection.unsupportedLabel = label;
    detection.needsConfirmation = false;
    draft.detection = detection;
    return draft;
  }

  if (ext === '.apk' || ((ext === '.zip' || ext === '.apk') && false)) {
    const buf = fs.readFileSync(filePath);
    const apk = analyzeApkBuffer(buf);
    const detection = classify({ apk, fileType: 'Android-APK' });
    detection.apk = apk;
    detection.iso = null;
    detection.archive = { format: 'apk' };
    draft.sourceType = 'apk';
    draft.detection = detection;
    draft.suggestedName = cleanName(apk.packageName ? apk.packageName.split('.').pop() : path.parse(base).name);
    return draft;
  }

  if (ext === '.zip') {
    try {
      const buf = fs.readFileSync(filePath);
      const entries = parseZipBuffer(buf);
      const names = entries.map((e) => e.name);
      if (names.includes('AndroidManifest.xml')) {
        const apk = analyzeApkBuffer(buf);
        const detection = classify({ apk, fileType: 'Android-APK' });
        detection.apk = apk;
        detection.archive = { format: 'apk' };
        draft.sourceType = 'apk';
        draft.detection = detection;
        return draft;
      }
      draft.sourceType = 'archive';
      const files = entries.filter((e) => !e.isDir).map((e) => ({ name: e.name, size: e.size, compressedSize: e.compressedSize, entry: e, depth: e.name.split('/').length - 1 }));
      const cands = pickExecutable(files.map((f) => ({ ...f, rel: f.name })));
      draft.detection = analyzeEntryList({ filePath, fileName: base, files, zipBuffer: buf, isZip: true });
      draft.detection.archive = { format: 'zip', entries: entries.length };
      draft.detection.recommendation = draft.detection.recommendation || recommendationFor(draft.detection.platform, draft.detection);
      draft.detection.warnings = [...(draft.detection.warnings || []), 'ZIP-Archiv wird beim Import in den NeroRetro-Spieleordner entpackt; das Original bleibt unverändert.'];
      return draft;
    } catch (e) {
      draft.sourceType = 'archive';
      draft.detection = emptyDetection('ZIP-Archiv konnte nicht gelesen werden: ' + String((e && e.message) || e));
      draft.detection.archive = { format: 'zip', error: String((e && e.message) || e) };
      return draft;
    }
  }

  if (ext === '.7z' || ext === '.rar') {
    draft.sourceType = 'archive';
    draft.detection = emptyDetection(`Archivformat ${ext}: Analyse einzelner Dateien erst nach dem Entpacken mit installiertem 7-Zip möglich; bitte Plattform bestätigen.`);
    draft.detection.archive = { format: ext.slice(1), needsExternalTool: true };
    return draft;
  }

  if (ext === '.iso') {
    const iso = analyzeIso(filePath);
    const detection = classify({ iso, fileType: 'ISO9660-Datenträgerabbild', text: iso.volumeId + '\n' + (iso.files || []).join('\n') });
    detection.iso = iso;
    (detection.warnings = detection.warnings || []).push('Datenträgerabbild wird nur lesend eingebunden; Originaldateien werden nicht geändert.');
    draft.sourceType = 'image';
    draft.detection = detection;
    return draft;
  }

  if (ext === '.cue') {
    const cue = parseCue(filePath);
    const ref = cue.files.map((f) => path.resolve(path.dirname(filePath), f)).find((f) => fs.existsSync(f));
    let raw = null;
    if (ref) raw = analyzeRawImage(ref);
    const detection = classify({ rawImage: raw || { strings: [], files: [] }, text: cue.text, fileType: 'CUE/BIN-Datenträgerabbild', sizeBytes });
    detection.cue = { files: cue.files, resolved: ref || '' };
    (detection.warnings = detection.warnings || []).push('CUE/BIN wird nur lesend eingebunden.');
    draft.sourceType = 'image';
    draft.detection = detection;
    const cands = detection.candidates;
    if (cands.length === 1) detection.needsConfirmation = false;
    return draft;
  }

  if (ext === '.img' || ext === '.ima' || ext === '.bin') {
    if (sizeBytes > 512 * 1024 * 1024) {
      const iso = analyzeIso(filePath);
      if (iso.format === 'iso9660') {
        const detection = classify({ iso, fileType: 'ISO9660-Datenträgerabbild', text: iso.volumeId + '\n' + (iso.files || []).join('\n') });
        detection.iso = iso;
        draft.sourceType = 'image';
        draft.detection = detection;
        return draft;
      }
    }
    const raw = analyzeRawImage(filePath);
    const detection = classify({ rawImage: raw, fileType: 'Rohabbild (IMG/BIN)', sizeBytes });
    detection.rawImage = raw;
    draft.sourceType = 'image';
    draft.detection = detection;
    return draft;
  }

  if (GAME_EXE_RE.test(base)) {
    const buf = fs.readFileSync(filePath);
    const parsed = analyzeFileBuffer(base, buf);
    const detection = classify({
      pe: parsed.pe,
      hints: parsed.hints,
      text: extractStrings(buf).join('\n'),
      names: [base],
      fileType: parsed.fileType,
      executable: base,
      entryCandidates: [base],
      sizeBytes,
    });
    draft.detection = detection;
    draft.sourceType = 'file';
    if (detection.platform === 'unknown') draft.detection.needsConfirmation = true;
    return draft;
  }

  draft.detection = emptyDetection(`Dateityp ${ext || '(ohne Endung)'} wird nicht automatisch als Spiel erkannt.`);
  return draft;
}

function emptyDetection(warning) {
  return {
    platform: 'unknown',
    candidates: [],
    architecture: 'unknown',
    fileType: 'Datei',
    executable: '',
    entryCandidates: [],
    confidence: 'low',
    needsConfirmation: true,
    warnings: warning ? [warning] : ['Plattform nicht erkannt.'],
    runtime: [],
    directX: [],
    dependencies: [],
    copyProtection: [],
    cdRequired: false,
    additionalMedia: [],
    hints: [],
    recommendation: null,
  };
}

function analyzeEntryList({ filePath, fileName, files, zipBuffer, isZip }) {
  const entryNames = files.map((f) => (f.rel || f.name).replace(/\\/g, '/'));
  const exeCands = pickExecutable(files.map((f) => ({ name: f.name, rel: f.rel || f.name, size: f.size, depth: f.depth ?? 0, entry: f.entry })));
  // Textdateien im Archiv (klein) für Hinweise lesen
  const texts = [];
  if (isZip && zipBuffer) {
    let readBytes = 0;
    for (const e of files) {
      if (texts.length >= 6 || readBytes > 600 * 1024) break;
      if (!/\.(txt|nfo|ini|cfg|inf|md|lst)$/i.test(e.name) || (e.size || 0) > 300 * 1024) continue;
      try {
        texts.push(readZipEntry(zipBuffer, e.entry).toString('utf8').slice(0, 50000));
        readBytes += e.size || 0;
      } catch {
        /* ignore */
      }
    }
  }
  const hintText = [entryNames.join('\n'), texts.join('\n')].join('\n');
  const topExe = exeCands[0];
  let parsed = null;
  if (topExe && isZip && zipBuffer) {
    try {
      const data = readZipEntry(zipBuffer, topExe.entry);
      parsed = analyzeFileBuffer(path.basename(topExe.rel), data.slice(0, 8 * 1024 * 1024));
    } catch {
      parsed = null;
    }
  }
  const hints = hintsFrom({
    text: hintText,
    dlls: parsed ? parsed.pe.dlls : [],
    names: entryNames,
    pe: parsed ? parsed.pe : null,
  });
  if (parsed && parsed.pe && parsed.pe.kind && parsed.pe.kind !== 'unknown') {
    // PE-Hinweise mit Text-Hinweisen mischen
    hints.hints = Array.from(new Set([...(hints.hints || []), ...(parsed.hints.hints || [])]));
    hints.directX = Array.from(new Set([...(hints.directX || []), ...(parsed.hints.directX || [])]));
    hints.runtime = Array.from(new Set([...(hints.runtime || []), ...(parsed.hints.runtime || [])]));
    hints.copyProtection = Array.from(new Set([...(hints.copyProtection || []), ...(parsed.hints.copyProtection || [])]));
    hints.dependencies = Array.from(new Set([...(hints.dependencies || []), ...(parsed.hints.dependencies || [])]));
    hints.cdRequired = hints.cdRequired || parsed.hints.cdRequired;
  }
  const detection = classify({
    pe: parsed ? parsed.pe : null,
    hints,
    text: hintText,
    names: entryNames,
    fileType: `Archiv (${zipBuffer ? 'ZIP' : path.extname(fileName)})`,
    executable: topExe ? topExe.rel : '',
    entryCandidates: exeCands.slice(0, 6).map((c) => c.rel),
  });
  // Medien im Archiv
  const media = entryNames.filter((n) => /\.(iso|img|cue|bin)$/i.test(n)).slice(0, 6);
  detection.mediaInArchive = media;
  if (parsed && parsed.pe && parsed.pe.pe && detection.architecture === 'unknown') detection.architecture = parsed.pe.arch;
  if (!detection.recommendation && detection.platform !== 'unknown') detection.recommendation = recommendationFor(detection.platform, detection);
  return detection;
}

function analyzeFolder(folderPath) {
  const base = path.basename(folderPath);
  const files = scanFiles(folderPath, { maxFiles: 5000, maxDepth: 4 });
  const exeCands = pickExecutable(files);
  const topExe = exeCands[0];
  let parsed = null;
  let text = '';
  if (topExe) {
    try {
      const fd = fs.openSync(topExe.path, 'r');
      const buf = Buffer.alloc(Math.min(topExe.size, 4 * 1024 * 1024));
      const r = fs.readSync(fd, buf, 0, buf.length, 0);
      fs.closeSync(fd);
      parsed = analyzeFileBuffer(topExe.name, buf.subarray(0, r));
      text = extractStrings(buf.subarray(0, r)).join('\n');
    } catch {
      parsed = null;
    }
  }
  const readmeText = analyzeTextFiles(files);
  const names = files.slice(0, 800).map((f) => f.rel);
  const hints = hintsFrom({ text: text + '\n' + readmeText + '\n' + names.join('\n'), dlls: parsed ? parsed.pe.dlls : [], names, pe: parsed ? parsed.pe : null });
  if (parsed) {
    hints.hints = Array.from(new Set([...(hints.hints || []), ...(parsed.hints.hints || [])]));
    hints.directX = Array.from(new Set([...(hints.directX || []), ...(parsed.hints.directX || [])]));
    hints.runtime = Array.from(new Set([...(hints.runtime || []), ...(parsed.hints.runtime || [])]));
    hints.copyProtection = Array.from(new Set([...(hints.copyProtection || []), ...(parsed.hints.copyProtection || [])]));
    hints.dependencies = Array.from(new Set([...(hints.dependencies || []), ...(parsed.hints.dependencies || [])]));
    hints.cdRequired = hints.cdRequired || parsed.hints.cdRequired;
  }
  const media = files.filter((f) => /\.(iso|img|cue|bin)$/i.test(f.name) && f.size > 100 * 1024).slice(0, 8).map((f) => ({ path: f.path, rel: f.rel, size: f.size, name: f.name }));
  const detection = classify({
    pe: parsed ? parsed.pe : null,
    hints,
    text: text + '\n' + readmeText,
    names,
    fileType: topExe ? (parsed && parsed.pe ? (parsed.pe.arch === 'x64' ? 'PE32+ (64 Bit)' : parsed.pe.pe ? 'PE32 (32 Bit)' : 'DOS/Win16-Programm') : 'Spielordner') : 'Spielordner',
    executable: topExe ? topExe.rel : '',
    entryCandidates: exeCands.slice(0, 6).map((c) => c.rel),
    sizeBytes: files.reduce((a, f) => a + f.size, 0),
  });
  detection.mediaFiles = media;
  detection.filesScanned = files.length;
  detection.topLevel = fs.existsSync(folderPath) ? fs.readdirSync(folderPath).slice(0, 100) : [];
  if (!topExe) {
    detection.warnings = [...(detection.warnings || []), 'Keine Startdatei (.exe/.com/.bat) im Ordner gefunden.'];
  }
  if (exeCands.length > 1 && !detection.needsConfirmation) {
    detection.warnings = [...(detection.warnings || []), `Mehrere Startdateien gefunden; vorgeschlagen: ${topExe ? topExe.rel : ''}.`];
  }
  if (!topExe) {
    const romLabel = files.map((f) => UNSUPPORTED_EXTENSIONS[path.extname(f.name || '').toLowerCase()]).find(Boolean);
    if (romLabel) {
      detection.unsupported = true;
      detection.unsupportedLabel = romLabel;
      detection.needsConfirmation = false;
      detection.recommendation = null;
      detection.warnings = [...(detection.warnings || []), `Nicht unterstützte Plattform: ${romLabel}. NeroRetro unterstützt DOS-, Windows- und Android-Spiele; für diese Plattform ist kein Emulator integriert.`];
    }
  }
  return detection;
}

function analyzePath(targetPath, opts = {}) {
  let st;
  try {
    st = fs.statSync(targetPath);
  } catch {
    return { sourcePath: targetPath, sourceType: 'file', suggestedName: cleanName(path.parse(String(targetPath)).name), sizeBytes: 0, detection: emptyDetection('Pfad nicht gefunden.') };
  }
  if (st.isDirectory()) {
    const detection = analyzeFolder(targetPath);
    return { sourcePath: targetPath, sourceType: 'folder', suggestedName: cleanName(path.basename(targetPath)), sizeBytes: st.size || detection.mediaFiles?.reduce?.(() => 0, 0) || 0, detection };
  }
  return analyzeFile(targetPath);
}

module.exports = {
  PLATFORM_LABELS,
  ARCH_LABELS,
  PLATFORM_ORDER,
  parsePe,
  extractStrings,
  hintsFrom,
  parseAxml,
  analyzeApkBuffer,
  analyzeIso,
  analyzeRawImage,
  parseCue,
  scanFiles,
  analyzePath,
  analyzeFolder,
  analyzeFile,
  analyzeEntryList,
  classify,
  recommendationFor,
  parseZipBuffer,
  readZipEntry,
};
