// Smoke-Test für NeroRetro 1.0.0 – läuft im Renderer der verpackten App.
// Prüft Oberfläche, Navigation und echte IPC (nur lesend; startet keine Emulatoren,
// importiert keine Spiele und verändert keine Bibliotheksdaten).
(async () => {
  const invoke = (channel, payload) => window.neroDesktop.invoke(channel, payload);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const checks = [];
  const chk = (name, ok, detail) => {
    checks.push({ name, ok: !!ok, ...(ok ? {} : { detail: detail === undefined ? undefined : detail }) });
    return !!ok;
  };
  const out = {};
  try {
    chk('ui: Gaming-Shell gerendert', !!document.querySelector('.n-app.g-app'));
    chk('ui: Sidebar vorhanden', !!document.querySelector('.g-sidebar .g-nav'));
    chk('ui: App-Titel NeroRetro', (document.querySelector('.g-app-title') || {}).textContent?.includes('NeroRetro'));
    chk('ui: Version 1.0.0 sichtbar', (document.body.innerText || '').includes('NeroRetro v1.0.0'));
    const navButtons = Array.from(document.querySelectorAll('.g-nav-btn'));
    const navLabels = navButtons.map((b) => (b.textContent || '').trim());
    out.navLabels = navLabels;
    for (const want of ['Übersicht', 'Bibliothek', 'Import', 'Emulatoren', 'Kompatibilität', 'Einstellungen']) {
      chk(`ui: Navigation enthält ${want}`, navLabels.some((l) => l.startsWith(want)), navLabels);
    }
    chk('ui: Übersicht mit Kennzahlen gerendert', document.querySelectorAll('.retro-metric-grid .g-metric, .retro-metric-grid > *').length >= 4, document.querySelectorAll('.retro-metric-grid > *').length);
    out.overviewText = (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 240);
    chk('ui: Ehrlichkeitshinweis zu externem Fenster vorhanden', /nicht in das NeroRetro-Hauptfenster eingebettet/.test(document.body.innerText || ''));

    const clickNav = async (label) => {
      const btn = Array.from(document.querySelectorAll('.g-nav-btn')).find((b) => (b.textContent || '').trim().startsWith(label));
      if (!btn) return false;
      btn.click();
      await sleep(550);
      return true;
    };

    // Import
    chk('ui: Import-Navigation', await clickNav('Import'));
    chk('ui: Import zeigt Dropzone', !!document.querySelector('.retro-dropzone'));
    chk('ui: Import zeigt alle Auswahlwege', Array.from(document.querySelectorAll('.retro-dropzone-actions button')).length >= 5, document.querySelectorAll('.retro-dropzone-actions button').length);

    // Emulatoren
    chk('ui: Emulatoren-Navigation', await clickNav('Emulatoren'));
    chk('ui: Emulatoren-Seite gerendert', /emulatorverwaltung/i.test(document.body.innerText || '') && !!document.querySelector('.retro-emu-cards'));
    await sleep(600);
    const emuText = document.body.innerText || '';
    chk('ui: Emulatorliste zeigt DOSBox Staging', emuText.includes('DOSBox Staging'));
    chk('ui: Emulatorliste zeigt 86Box', emuText.includes('86Box'));
    chk('ui: Emulatorliste zeigt QEMU', emuText.includes('QEMU'));
    chk('ui: Android-Emulator erkannt', emuText.includes('Android-Emulator') && /erkannt/.test(emuText));

    // Kompatibilität
    chk('ui: Kompatibilitäts-Navigation', await clickNav('Kompatibilität'));
    chk('ui: Kompatibilitätsseite gerendert', /kompatibilität & fehlerberichte/i.test(document.body.innerText || ''));
    chk('ui: Startdefinition erklärt', /pidof/.test(document.body.innerText || ''));

    // Einstellungen
    chk('ui: Einstellungen-Navigation', await clickNav('Einstellungen'));
    chk('ui: Einstellungsseite gerendert', /nero retro einrichten|neroretro einrichten/i.test(document.body.innerText || ''));
    const setText = document.body.innerText || '';
    chk('ui: Sicherheitsmodell sichtbar', setText.includes('Sicherheitsmodell') && setText.includes('Originale schreibgeschützt'));
    chk('ui: ehrliche Statusübersicht (kein eingebettetes Fenster)', /nicht verfügbar/.test(setText) && setText.includes('FPS-Anzeige'));
    chk('ui: Testhinweis vorhanden', setText.includes('Testhinweis'));

    // Bibliothek
    chk('ui: Bibliothek-Navigation', await clickNav('Bibliothek'));
    chk('ui: Bibliotheksseite gerendert', /spielebibliothek|bibliothek/i.test(document.body.innerText || '') && !!document.querySelector('.g-page-head h1'));

    /* ---------- IPC (nur lesend) ---------- */
    const info = await invoke('nero:retro:info');
    chk('ipc: info appId neroretro', info && info.appId === 'neroretro', info);
    chk('ipc: info version 1.0.0', info && info.version === '1.0.0', info && info.version);
    chk('ipc: info liefert Emulator-Katalog', info && Array.isArray(info.emulatorCatalog) && info.emulatorCatalog.length >= 6, info && info.emulatorCatalog && info.emulatorCatalog.length);
    const lib = await invoke('nero:retro:library-get');
    chk('ipc: library-get ok', !!(lib && lib.ok && lib.library && Array.isArray(lib.library.games)), lib && lib.error);
    chk('ipc: Bibliothek hat erwartetes Schema', lib && lib.library && lib.library.schema === 'nero-retro-library-1', lib && lib.library && lib.library.schema);
    chk('ipc: library-get liefert Datenwurzel', !!(lib && lib.root && /NeroRetro/.test(lib.root)), lib && lib.root);
    const emu = await invoke('nero:retro:emulators-list');
    chk('ipc: emulators-list ok', !!(emu && emu.ok && Array.isArray(emu.emulators)), emu && emu.error);
    chk('ipc: Emulatorliste enthält 5 installierbare Emulatoren', emu && emu.emulators && emu.emulators.length === 5, emu && emu.emulators && emu.emulators.length);
    const byId = {};
    for (const e of (emu && emu.emulators) || []) byId[e.id] = e;
    chk('ipc: native ist keine Installation (nur Host-Kompatibilität)', !byId.native, Object.keys(byId));
    const nativeInfo = (info.emulatorCatalog || []).find((e) => e.id === 'native');
    chk('ipc: native im Katalog als Kompatibilitätsschicht geführt', !!nativeInfo && nativeInfo.kind === 'compatibility-layer', nativeInfo);
    chk('ipc: winget-IDs hinterlegt', byId['dosbox-staging'] && byId['dosbox-staging'].wingetId === 'DOSBoxStaging.DOSBoxStaging' && byId['86box'] && byId['86box'].wingetId === '86Box.86Box' && byId.qemu && byId.qemu.wingetId === 'SoftwareFreedomConservancy.QEMU', Object.fromEntries(Object.values(byId).map((e) => [e.id, e.wingetId])));
    chk('ipc: Android-Emulator auf diesem PC erkannt', byId['android-emulator'] && byId['android-emulator'].detected === true && !!byId['android-emulator'].version, byId['android-emulator'] && { detected: byId['android-emulator'].detected, version: byId['android-emulator'].version });
    out.android = { detected: !!(byId['android-emulator'] && byId['android-emulator'].detected), version: byId['android-emulator'] && byId['android-emulator'].version, avds: (emu && emu.android && emu.android.avds || []).map((a) => a.name), images: (emu && emu.android && emu.android.systemImages || []).map((i) => i.id) };
    chk('ipc: Android-AVD neroprint_api30 gefunden (unverändert)', out.android.avds.includes('neroprint_api30'), out.android.avds);
    chk('ipc: Android-Systemabbild android-30 gefunden', out.android.images.some((i) => /android-30/.test(i)), out.android.images);
    const ses = await invoke('nero:retro:session-get');
    chk('ipc: keine aktive Sitzung beim Smoke-Test', ses && ses.ok && ses.active === false, ses);
    const diag = await invoke('nero:retro:diagnostics');
    chk('ipc: diagnostics ok', !!(diag && diag.ok && diag.diagnostics && diag.diagnostics.schema === 'nero-retro-diagnostics-1'), diag && diag.error);
    const compat = await invoke('nero:retro:compat-list', {});
    chk('ipc: compat-list ok', !!(compat && compat.ok && Array.isArray(compat.items)), compat && compat.error);
    const kw = await invoke('nero:kv-get', { key: 'gaming:prefs' });
    chk('ipc: gemeinsame Gaming-Einstellungen erreichbar', !!(kw && typeof kw === 'object'), typeof kw);

    // zurück zur Übersicht
    await clickNav('Übersicht');
  } catch (e) {
    chk('Ablauf ohne Ausnahme', false, String((e && e.stack) || e));
  }
  const failed = checks.filter((c) => !c.ok);
  return {
    ok: failed.length === 0,
    passed: checks.length - failed.length,
    failed: failed.length,
    failures: failed.map((f) => f.name + (f.detail !== undefined ? ' [' + JSON.stringify(f.detail) + ']' : '')),
    checks,
    details: out,
    errors: Array.isArray(window.__neroErrors) ? window.__neroErrors.slice(0, 5) : [],
  };
})();
