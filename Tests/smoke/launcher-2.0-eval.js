// Smoke-Test für NERO Launcher 2.0 – läuft im Renderer der verpackten App.
// Prüft Einstellungen, Geräteinfo, PC-Erkennung, Update-Center und Prüfsummen über die echte IPC.
// Ändert keine Dateien, installiert nichts und öffnet keine Installer.
(async () => {
  const invoke = (channel, payload) => window.neroDesktop.invoke(channel, payload);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const checks = [];
  const failures = [];
  const chk = (name, ok, detail) => {
    checks.push({ name, ok: !!ok, detail: ok ? undefined : detail === undefined ? undefined : detail });
    if (!ok) failures.push(name + (detail !== undefined ? ` [${typeof detail === 'string' ? detail : JSON.stringify(detail)}]` : ''));
    return !!ok;
  };
  const out = {};

  try {
    /* ---------- Oberfläche ---------- */
    chk('ui: shell und sidebar gerendert', !!document.querySelector('.launcher-shell .sidebar'));
    chk('ui: Dashboard sichtbar', !!document.querySelector('.dashboard-page .hero-dash'));
    chk('ui: Markenname NERO', (document.body.innerText || '').includes('NERO'));
    chk('ui: Kommandosuche vorhanden', !!document.querySelector('.topbar-search'));
    out.title = document.title;

    /* ---------- Gaming-Suite (Launcher 2.2.0) ---------- */
    const gamingNav = Array.from(document.querySelectorAll('.sidebar button')).find((b) => /Gaming Suite/i.test(b.textContent || ''));
    chk('ui: GAMING-Kategorie in Sidebar', !!gamingNav);
    if (gamingNav) {
      gamingNav.click();
      await sleep(900);
      chk('gaming: Seite gerendert', !!document.querySelector('.gaming-page'));
      chk('gaming: 8 Programmkarten', document.querySelectorAll('.gp-program-card').length === 8, document.querySelectorAll('.gp-program-card').length);
      chk('gaming: Systemstatus zeigt RAM aus Geräteinfo', /RAM\s+\d+([.,]\d+)?\s*(B|KB|MB|GB|TB)/.test(document.body.innerText || ''), (document.body.innerText || '').slice(0, 200));
      const stateRes = await invoke('nero:gaming:states');
      chk('gaming: States IPC liefert Objekt', !!(stateRes && typeof stateRes === 'object' && stateRes.states && typeof stateRes.states === 'object'), stateRes && Object.keys(stateRes));
      const devRes = await invoke('nero:gaming:devices', { classes: ['HIDClass'] });
      chk('gaming: Geräte IPC liefert Liste', Array.isArray(devRes), devRes && typeof devRes);
      const infoRes = await invoke('nero:gaming:info');
      chk('gaming: Info IPC (Launcher)', !!(infoRes && infoRes.appId === 'nerolauncher' && infoRes.version === '2.7.0'), infoRes);
      out.gaming = { programCards: document.querySelectorAll('.gp-program-card').length, deviceCount: Array.isArray(devRes) ? devRes.length : null };
      const homeBtn = Array.from(document.querySelectorAll('.sidebar button')).find((b) => /Dashboard/i.test(b.textContent || ''));
      if (homeBtn) homeBtn.click();
      await sleep(500);
    }

    /* ---------- Einstellungen ---------- */
    const s0 = await invoke('nero:launcher:settings-get');
    const initial = s0 && s0.settings;
    chk('settings-get liefert Einstellungen', !!(s0 && s0.ok && initial && typeof initial === 'object'));
    out.initialSettings = initial;
    if (initial) {
      const toggledPage = initial.startPage === 'projects' ? 'backup' : 'projects';
      const setRes = await invoke('nero:launcher:settings-set', {
        notifications: !initial.notifications,
        splash: !initial.splash,
        startPage: toggledPage,
        updateCheck: 'weekly',
        autoBackup: !initial.autoBackup,
        backupDays: 9,
        scanExtended: !initial.scanExtended,
      });
      chk('settings-set ok', !!(setRes && setRes.ok));
      const got = (await invoke('nero:launcher:settings-get')).settings;
      chk('settings: notifications übernommen', got.notifications === !initial.notifications, got.notifications);
      chk('settings: splash übernommen', got.splash === !initial.splash, got.splash);
      chk('settings: startPage übernommen', got.startPage === toggledPage, got.startPage);
      chk('settings: updateCheck übernommen', got.updateCheck === 'weekly', got.updateCheck);
      chk('settings: autoBackup übernommen', got.autoBackup === !initial.autoBackup, got.autoBackup);
      chk('settings: backupDays übernommen', got.backupDays === 9, got.backupDays);
      chk('settings: scanExtended übernommen', got.scanExtended === !initial.scanExtended, got.scanExtended);
      chk('settings: autoInstall bleibt ohne tägliche Prüfung wirkungslos', got.autoInstall === !!initial.autoInstall, got.autoInstall);
      // Ungültige Startseite wird ignoriert
      await invoke('nero:launcher:settings-set', { startPage: 'unbekannt' });
      const got2 = (await invoke('nero:launcher:settings-get')).settings;
      chk('settings: ungültige startPage wird ignoriert', got2.startPage === toggledPage, got2.startPage);
      // Ausgangszustand wiederherstellen
      const restore = await invoke('nero:launcher:settings-set', {
        notifications: initial.notifications,
        splash: initial.splash,
        startPage: initial.startPage,
        updateCheck: initial.updateCheck,
        autoInstall: initial.autoInstall,
        autoBackup: initial.autoBackup,
        backupDays: initial.backupDays,
        scanExtended: initial.scanExtended,
      });
      const after = (await invoke('nero:launcher:settings-get')).settings;
      chk(
        'settings: Ausgangszustand wiederhergestellt',
        !!(restore && restore.ok) &&
          after.notifications === initial.notifications &&
          after.splash === initial.splash &&
          after.startPage === initial.startPage &&
          after.updateCheck === initial.updateCheck &&
          after.autoInstall === initial.autoInstall &&
          after.autoBackup === initial.autoBackup &&
          after.backupDays === initial.backupDays &&
          after.scanExtended === initial.scanExtended,
        after,
      );
    }

    /* ---------- Gerät & Autostart ---------- */
    const dev = await invoke('nero:launcher:device-info');
    chk('device-info ok', !!(dev && dev.ok));
    chk('device-info: Hostname', !!(dev && typeof dev.hostname === 'string' && dev.hostname.length > 0));
    chk('device-info: CPU-Kerne', !!(dev && dev.cpuCount > 0));
    chk('device-info: Arbeitsspeicher', !!(dev && dev.totalMem > 0 && dev.freeMem > 0));
    chk('device-info: Pfade', !!(dev && dev.dataDir && dev.docsDir));
    chk('device-info: Laufwerk', !!(dev && dev.disk && dev.disk.total > 0 && dev.disk.free >= 0));
    out.device = dev ? { hostname: dev.hostname, platformLabel: dev.platformLabel, cpuCount: dev.cpuCount, disk: dev.disk } : null;

    const auto = await invoke('nero:launcher:autostart-get');
    chk('autostart-get liefert Status', !!(auto && typeof auto.supported === 'boolean' && typeof auto.enabled === 'boolean'));

    /* ---------- PC-Erkennung ---------- */
    const d0 = await invoke('nero:launcher:discovery-status');
    chk('discovery-status ok', !!(d0 && d0.ok && d0.running === false && Array.isArray(d0.folders)));
    const start = await invoke('nero:launcher:discovery-start', { extended: false, includeExternal: false });
    chk('discovery-start ok', !!(start && start.ok), start);
    let last = null;
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      last = await invoke('nero:launcher:discovery-status');
      if (!last.running) break;
      await sleep(400);
    }
    chk('discovery: Scan abgeschlossen', !!(last && last.running === false && last.result), last && { running: last.running, phase: last.phase, error: last.error });
    const res = last && last.result;
    if (res) {
      out.discovery = {
        durationMs: res.durationMs,
        scanned: res.scanned,
        summary: res.summary,
        apps: res.apps.map((a) => ({ appId: a.appId, found: a.found, installed: a.installed, version: a.version, sources: a.sources })),
        packages: res.packages.length,
        unconfirmed: res.unconfirmed.length,
      };
      const ids = res.apps.map((a) => a.appId);
      for (const id of ['nerolauncher', 'nerotext', 'nerotabelle', 'neronotizen', 'neroslides', 'neroedit', 'nerocut', 'neroprint', 'nerocontrol', 'neromonitor', 'neroping', 'neroinput', 'nerogamehub', 'nerostorage', 'neroreplay', 'neroretro', 'nerolight']) {
        chk(`discovery: Eintrag ${id}`, ids.includes(id), ids);
      }
      chk('discovery: Summary konsistent', res.summary && res.summary.projects === res.projects.count, res.summary);
      chk('discovery: launcher-Projektordner', typeof res.projects.root === 'string' && res.projects.root.length > 0);
      chk('discovery: Konfiguration erfasst', !!(res.config && typeof res.config.exists === 'boolean'));
      chk('discovery: Backups erfasst', !!(res.backups && typeof res.backups.count === 'number'));
      chk('discovery: kein Fehler', !last.error, last.error);
      chk('discovery: nicht bestätigte Funde getrennt', Array.isArray(res.unconfirmed) && Array.isArray(res.unknown));
      const launchPkg = res.packages.filter((p) => p.appId === 'nerolauncher');
      chk('discovery: Launcher-Installer im Release-Ordner gefunden', launchPkg.some((p) => /2\.1\.0/.test(String(p.version))), launchPkg);
      const textPkg = res.packages.filter((p) => p.appId === 'nerotext');
      chk('discovery: NeroText-Installer im Release-Ordner gefunden', textPkg.some((p) => String(p.version) === '2.1.0'), textPkg);
      const textEntry = res.apps.find((a) => a.appId === 'nerotext');
      chk(
        'discovery: NeroText-Eintrag konsistent (installiert oder Paket vorhanden)',
        !!(textEntry && textEntry.found && (textEntry.installed ? textEntry.exePaths.length > 0 : textPkg.length > 0)),
        textEntry && { installed: textEntry.installed, exePaths: textEntry.exePaths },
      );

      const regSelf = await invoke('nero:launcher:discovery-register', { appId: 'nerolauncher' });
      chk('discovery: Launcher bereits integriert', !!(regSelf && regSelf.ok && regSelf.alreadyIntegrated === true), regSelf);
      const regBad = await invoke('nero:launcher:discovery-register', { appId: 'gibtsnicht' });
      chk('discovery: unbekannte App wird abgelehnt', !!(regBad && regBad.ok === false), regBad);
    }

    /* ---------- Update-Center ---------- */
    const uc = await invoke('nero:launcher:update-center');
    chk('update-center ok', !!(uc && uc.ok), uc && uc.error);
    out.updateCenter = uc
      ? {
          releaseDir: uc.releaseDir,
          releaseDirExists: uc.releaseDirExists,
          checksumsAvailable: uc.checksumsAvailable,
          pendingUpdates: uc.pendingUpdates,
          installableCount: uc.installableCount,
          schedule: uc.schedule,
          apps: uc.apps.map((a) => ({
            appId: a.appId,
            state: a.state,
            installedVersion: a.installedVersion,
            latestVersion: a.latestVersion,
            installerFile: a.installerFile,
            checksumAvailable: a.checksumAvailable,
            rollback: a.rollback.length,
          })),
        }
      : null;
    if (uc && uc.ok) {
      chk('update-center: Release-Ordner gefunden', uc.releaseDirExists === true, uc.releaseDir);
      chk('update-center: Prüfsummen verfügbar', uc.checksumsAvailable === true);
      chk('update-center: 17 Einträge (Launcher + 7 Office/Bestand + 8 Gaming + NeroLight)', uc.apps.length === 17, uc.apps.length);
      const self = uc.apps.find((a) => a.appId === 'nerolauncher');
      chk('update-center: Launcher-Eintrag mit Selbstupdate', !!(self && self.selfUpdate === true && self.latestVersion === '2.7.0'), self);
      chk('update-center: Cloud-Quelle voreingestellt', !!(uc.cloud && uc.cloud.configured === true && String(uc.cloud.url).includes('github.com/darkjerryyt/Nero/releases/download/updates/updates.json')), uc.cloud);
      const expectedGamingVersions = { nerocontrol: '1.2.0', neromonitor: '1.2.0', neroping: '1.1.0', neroinput: '1.1.0', nerogamehub: '1.1.0', nerostorage: '1.1.0', neroreplay: '1.1.0', neroretro: '1.0.0' };
      for (const [id, expectedVersion] of Object.entries(expectedGamingVersions)) {
        const a = uc.apps.find((x) => x.appId === id);
        chk(
          `update-center: ${id} ${expectedVersion} + Installer + Prüfsumme`,
          !!(a && a.latestVersion === expectedVersion && a.installerFile && a.installerFile.includes(`-${expectedVersion}.exe`) && a.checksumAvailable === true),
          a && { latest: a.latestVersion, file: a.installerFile, checksum: a.checksumAvailable },
        );
      }
      const lightApp = uc.apps.find((x) => x.appId === 'nerolight');
      chk(
        'update-center: nerolight 1.0.0 + Installer + Prüfsumme',
        !!(lightApp && lightApp.latestVersion === '1.0.0' && lightApp.installerFile === 'NeroLight-Setup-1.0.0.exe' && lightApp.checksumAvailable === true),
        lightApp && { latest: lightApp.latestVersion, file: lightApp.installerFile, checksum: lightApp.checksumAvailable },
      );
      const expectedOfficeVersions = { nerotext: '2.1.0', nerotabelle: '2.1.0', neronotizen: '2.1.0', neroslides: '2.1.0' };
      for (const [id, expectedVersion] of Object.entries(expectedOfficeVersions)) {
        const a = uc.apps.find((x) => x.appId === id);
        chk(
          `update-center: ${id} ${expectedVersion} + Prüfsumme + Rollback`,
          !!(
            a &&
            a.latestVersion === expectedVersion &&
            a.installerFile &&
            a.installerFile.includes(`-${expectedVersion}.exe`) &&
            a.checksumAvailable === true &&
            a.rollback.length >= 1 &&
            a.history.length >= 1
          ),
          a && { latest: a.latestVersion, file: a.installerFile, checksum: a.checksumAvailable, rollback: a.rollback, history: a.history.length },
        );
      }

      const ver = await invoke('nero:launcher:verify-package', { appId: 'nerotext', kind: 'installer' });
      out.verifyNeroText = ver ? { ok: ver.ok, verified: ver.verified, file: ver.file, message: ver.message } : null;
      chk('verify-package NeroText: Prüfsumme korrekt', !!(ver && ver.ok && ver.verified && ver.file === 'NeroText-Setup-2.1.0.exe'), ver);
      const verMissing = await invoke('nero:launcher:verify-package', { appId: 'gibtsnicht', kind: 'installer' });
      chk('verify-package: unbekannte App abgelehnt', !!(verMissing && verMissing.ok === false && verMissing.error), verMissing);

      if (uc.pendingUpdates > 0) {
        // Keine echten Updates auslösen: Der Test darf installierte Programme nicht verändern.
        out.updateAll = { skipped: true, reason: `${uc.pendingUpdates} Update(s) ausstehend` };
      } else {
        const all = await invoke('nero:launcher:update-all');
        chk('update-all: kein Fehler', !!(all && typeof all.ok === 'boolean' && Array.isArray(all.results)), all);
        chk('update-all: alle Ergebnisse ok', !!(all && all.results.every((r) => r.ok)), all && all.results);
        chk('update-all: nichts zu tun, keine Installation ausgelöst', !!(all && all.results.length === 0), all && all.results);
      }

      const check = await invoke('nero:launcher:update-check', { force: true, auto: false });
      chk('update-check: fällig und ok', !!(check && check.ok && check.due === true && typeof check.pendingUpdates === 'number' && Array.isArray(check.updated)), check);
      chk('update-check: keine Auto-Installation bei force', !!(check && check.updated.length === 0), check && check.updated);

      const selfUp = await invoke('nero:launcher:run-self-update');
      chk('run-self-update: 2.7.0 ist aktuell (kein Installer geöffnet)', !!(selfUp && selfUp.ok && selfUp.upToDate === true), selfUp);

      const textApp = uc.apps.find((a) => a.appId === 'nerotext');
      if (textApp && !textApp.installed) {
        const rb = await invoke('nero:launcher:rollback', { appId: 'nerotext' });
        chk('rollback: nicht installiertes Programm wird abgelehnt', !!(rb && rb.ok === false && rb.error), rb);
      }
      chk('update-center: Update-Verlauf lesbar', Array.isArray(uc.history));
    }
  } catch (e) {
    failures.push('Exception: ' + String((e && e.stack) || e));
    checks.push({ name: 'exception', ok: false });
  }

  return { ok: failures.length === 0, total: checks.length, passed: checks.filter((c) => c.ok).length, failures, checks, out };
})();
