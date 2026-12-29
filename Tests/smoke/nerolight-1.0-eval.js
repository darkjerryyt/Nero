// Smoke-Test für NeroLight 1.0.0 – läuft im Renderer der verpackten App.
// Prüft Oberfläche, Navigation und echte IPC (nur lesend: kein config-set, kein voller Scan,
// keine Schreibzugriffe auf echte Nutzerdaten, keine Verbindung zu echten Geräten).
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
    /* ------------------------------ Oberfläche ------------------------------ */
    chk('ui: NeroLight-Oberfläche gerendert', !!document.querySelector('.n-app.nl-app'));
    chk('ui: Marke NeroLight sichtbar', /NeroLight/.test((document.querySelector('.n-brand') || {}).textContent || ''));
    chk('ui: Titel der Seite', /NeroLight/.test(document.title), document.title);
    chk('ui: Tab „Geräte" vorhanden', !!document.querySelector('[data-testid="nl-tab-devices"]'));
    chk('ui: Tab „Bildschirm-Sync" vorhanden', !!document.querySelector('[data-testid="nl-tab-screen"]'));
    chk('ui: Tab „Quellen" vorhanden', !!document.querySelector('[data-testid="nl-tab-sources"]'));
    chk('ui: Tab „Info" vorhanden', !!document.querySelector('[data-testid="nl-tab-info"]'));
    chk('ui: Suchbutton vorhanden', !!document.querySelector('[data-testid="nl-scan-btn"]'));
    chk('ui: Leerzustand vor der Suche sichtbar', !!document.querySelector('[data-testid="nl-empty"]') && /Noch keine Geräte gefunden/.test(document.body.innerText || ''));
    chk('ui: Steuerungsleiste gerendert', !!document.querySelector('.nl-deck') && !!document.querySelector('[data-testid="nl-power-on"]') && !!document.querySelector('[data-testid="nl-brightness"]'));
    const scenes = Array.from(document.querySelectorAll('.nl-scene')).map((b) => (b.textContent || '').trim());
    out.scenes = scenes;
    chk('ui: Szenen vorhanden (mind. 10)', scenes.length >= 10, scenes.length);
    for (const want of ['Warmweiß', 'Sonnenuntergang', 'Ozean']) {
      chk(`ui: Szene ${want} vorhanden`, scenes.includes(want), scenes);
    }

    /* --------------------------- Navigation (Tabs) --------------------------- */
    const clickTab = async (id) => {
      const btn = document.querySelector(`[data-testid="nl-tab-${id}"]`);
      if (!btn) return false;
      btn.click();
      await sleep(220);
      return true;
    };

    chk('ui: Wechsel zu Quellen', await clickTab('sources'));
    chk('ui: Quellen-Ansicht gerendert', !!document.querySelector('[data-testid="nl-sources"]'));
    const srcText = document.body.innerText || '';
    for (const provider of ['Govee LAN', 'Govee Cloud', 'WLED', 'Philips Hue', 'Home Assistant']) {
      chk(`ui: Quelle ${provider} erklärt`, srcText.includes(provider), provider);
    }
    chk('ui: Eingabefeld Govee-API-Schlüssel', !!document.querySelector('[data-testid="nl-govee-key"]'));
    chk('ui: Eingabefeld Govee-LAN-Hosts', !!document.querySelector('[data-testid="nl-govee-lan-hosts"]'));
    chk('ui: Eingabefeld WLED-Hosts', !!document.querySelector('[data-testid="nl-wled-hosts"]'));
    chk('ui: Eingabefeld Hue-Bridge', !!document.querySelector('[data-testid="nl-hue-host"]'));
    chk('ui: Hue-Kopplungsbutton vorhanden', !!document.querySelector('[data-testid="nl-hue-pair"]'));
    chk('ui: Eingabefeld Home-Assistant-URL', !!document.querySelector('[data-testid="nl-ha-url"]'));
    chk('ui: Eingabefeld Home-Assistant-Token', !!document.querySelector('[data-testid="nl-ha-token"]'));
    chk('ui: Speichern-Button vorhanden', !!document.querySelector('[data-testid="nl-save-settings"]'));
    chk('ui: Hinweis „kein Govee Desktop nötig"', /nicht mehr nötig/.test(srcText));

    chk('ui: Wechsel zu Bildschirm-Sync', await clickTab('screen'));
    const screenText = document.body.innerText || '';
    chk('ui: Bildschirm-Sync-Ansicht gerendert', /Bildschirm-Farbsync/.test(screenText) && !!document.querySelector('[data-testid="nl-screen-toggle"]'));
    chk('ui: Sync-Start ohne Auswahl deaktiviert', !!document.querySelector('[data-testid="nl-screen-toggle"]') && document.querySelector('[data-testid="nl-screen-toggle"]').disabled === true);
    chk('ui: Modi Durchschnitt/Dominante Farbe vorhanden', /Durchschnitt/.test(screenText) && /Dominante Farbe/.test(screenText));
    chk('ui: Datenschutzhinweis zur lokalen Analyse', /lokal/.test(screenText));
    chk('ui: Zielgeräte-Anzeige vorhanden', !!document.querySelector('[data-testid="nl-screen-targets"]'));

    chk('ui: Wechsel zu Info', await clickTab('info'));
    const infoText = document.body.innerText || '';
    chk('ui: Info-Ansicht gerendert', /Über NeroLight/.test(infoText) && /Tipps/.test(infoText));
    chk('ui: Version 1.0.0 sichtbar', /v1\.0\.0/.test(infoText), out.infoText);
    chk('ui: Anbieterliste in Info vollständig', /LIFX/.test(infoText) && /Nanoleaf/.test(infoText) && /Matter/.test(infoText));
    out.infoText = infoText.replace(/\s+/g, ' ').slice(0, 260);

    chk('ui: Zurück zu Geräte', await clickTab('devices'));
    chk('ui: Geräte-Ansicht wieder aktiv', !!document.querySelector('[data-testid="nl-panel-devices"]'));

    /* --------------------------------- IPC --------------------------------- */
    const info = await invoke('nero:light:info');
    chk('ipc: info liefert App-ID', info && info.appId === 'app.nero.light', info);
    chk('ipc: info liefert Version 1.0.0', info && info.version === '1.0.0', info && info.version);
    chk('ipc: info liefert Produktname NeroLight', info && info.productName === 'NeroLight', info && info.productName);
    out.info = info ? { appId: info.appId, version: info.version, platform: info.platform } : null;

    const cfg = await invoke('nero:light:config-get');
    chk('ipc: config-get ok', !!(cfg && cfg.ok && cfg.config), cfg && cfg.error);
    const c = (cfg && cfg.config) || {};
    chk(
      'ipc: Konfigurationsstruktur vollständig',
      Array.isArray(c.goveeLanHosts) && Array.isArray(c.wledHosts) && Array.isArray(c.hueBridges) && Array.isArray(c.selectedDevices) &&
        !!c.homeAssistant && typeof c.homeAssistant.url === 'string' && typeof c.homeAssistant.token === 'string' &&
        !!c.screen && typeof c.screen.mode === 'string' && typeof c.screen.intervalMs === 'number',
      Object.keys(c),
    );
    out.configKeys = Object.keys(c);

    const emptyScan = await invoke('nero:light:scan', { providers: [] });
    chk('ipc: leerer Scan (providers: []) ohne Netzwerkzugriff', !!(emptyScan && emptyScan.ok && Array.isArray(emptyScan.devices) && emptyScan.devices.length === 0 && Array.isArray(emptyScan.providers) && emptyScan.providers.length === 0), emptyScan && emptyScan.error);

    const unknown = await invoke('nero:light:control', { ids: ['gibt-es-nicht'], action: 'power', value: true });
    chk('ipc: Steuerung unbekannter Geräte wird abgelehnt', !!(unknown && unknown.ok === false && Array.isArray(unknown.results) && unknown.results[0] && unknown.results[0].ok === false), unknown);

    const badAction = await invoke('nero:light:control', { ids: ['x'], action: 'explode', value: 1 });
    chk('ipc: unbekannte Aktion wird abgelehnt', !!(badAction && badAction.ok === false && badAction.error), badAction && badAction.error);

    const badValue = await invoke('nero:light:control', { ids: ['x'], action: 'brightness', value: 999 });
    chk('ipc: ungültige Helligkeit wird abgelehnt', !!(badValue && badValue.ok === false), badValue);

    const sources = await invoke('nero:light:screen-sources');
    out.displays = (sources && sources.displays ? sources.displays : []).map((d) => ({ label: d.label, width: d.width, height: d.height, primary: !!d.primary }));
    chk('ipc: Bildschirmquellen abfragbar', !!(sources && sources.ok && Array.isArray(sources.displays)), sources && sources.error);
    chk('ipc: mindestens ein Bildschirm gemeldet', !!(sources && sources.ok && sources.displays && sources.displays.length >= 1), out.displays);

    const firstDisplay = sources && sources.ok && sources.displays && sources.displays[0];
    const sample = firstDisplay ? await invoke('nero:light:screen-sample', { displayId: firstDisplay.id, mode: 'average' }) : null;
    chk(
      'ipc: echte Bildschirmprobe liefert Hex-Farbe',
      !!(sample && sample.ok && typeof sample.hex === 'string' && /^#[0-9A-F]{6}$/i.test(sample.hex)),
      sample ? { error: sample.error, hex: sample.hex } : 'keine Bildschirmquelle',
    );
    out.sample = sample && sample.ok ? { hex: sample.hex, mode: sample.mode } : sample ? { error: sample.error } : null;

    const multi = !!(sources && sources.ok && sources.displays && sources.displays.length > 1);
    const badSource = await invoke('nero:light:screen-sample', { displayId: 'gibt-es-nicht', mode: 'average' });
    chk(
      multi
        ? 'ipc: Bildschirmprobe mit unbekannter ID wird abgelehnt'
        : 'ipc: Bildschirmprobe mit unbekannter ID wird abgelehnt oder nutzt einzige Quelle',
      multi ? !!(badSource && badSource.ok === false && badSource.error) : !!(badSource && (badSource.ok === true || badSource.error)),
      badSource && { ok: badSource.ok, error: badSource.error },
    );

    const badHue = await invoke('nero:light:hue-pair', { host: 'ftp://ungueltig' });
    chk('ipc: Hue-Kopplung mit ungültiger Adresse wird abgelehnt', !!(badHue && badHue.ok === false && badHue.error), badHue);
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
