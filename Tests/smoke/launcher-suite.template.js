// Vollständiger Launcher-Integrationstest (läuft im Renderer der verpackten Launcher-App).
// Der Orchestrator run-launcher-suite.mjs ersetzt den Konfigurationsplatzhalter in der nächsten Zeile.
(async () => {
  const CFG = __NERO_TEST_CONFIG__;
  const invoke = (channel, payload) => window.neroDesktop.invoke(channel, payload);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const list = () => invoke('nero:launcher:list');
  const findApp = async (id) => (await list()).apps.find((a) => a.id === id);

  const failures = [];
  const checks = [];
  const gcheck = (name, ok, detail) => {
    checks.push({ name, ok: !!ok });
    if (!ok) failures.push(name + (detail !== undefined && detail !== null ? ` [${typeof detail === 'string' ? detail : JSON.stringify(detail)}]` : ''));
    return !!ok;
  };

  const result = { apps: {}, path: {}, backup: {}, search: {}, extras: {}, checks, failures };

  const initial = await list();
  result.releaseDir = initial.releaseDir;
  result.releaseDirExists = initial.releaseDirExists;
  result.initialBackups = (initial.backups || []).map((b) => b.name);
  result.docsDir = initial.docsDir;
  result.backupDir = initial.backupDir;
  result.dataDir = initial.dataDir;
  result.initialExtras = (initial.extras || []).map((e) => e.id);

  const waitRunning = async (id, want, timeoutMs) => {
    const deadline = Date.now() + (timeoutMs || 20000);
    let last = null;
    while (Date.now() < deadline) {
      last = await findApp(id);
      if (!!last.running === want) return last;
      await sleep(500);
    }
    return last;
  };

  // Wartet, bis das Programm zusätzlich ein sichtbares Hauptfenster hat (bei portablen Apps
  // dauert das Entpacken vor dem ersten Fenster deutlich länger als der reine Prozessstart).
  const waitWindow = async (id, timeoutMs) => {
    const deadline = Date.now() + (timeoutMs || 20000);
    let last = null;
    while (Date.now() < deadline) {
      last = await findApp(id);
      if (last && last.running && last.windowOpen) return last;
      await sleep(400);
    }
    return last;
  };

  /* ============ 1) Installation, Start, Schließen, Deinstallation je Programm ============ */
  for (const id of CFG.apps) {
    const rec = { checks: [] };
    const before = await findApp(id);
    rec.before = { installed: before.installed, runnable: before.runnable, source: before.source, exePath: before.exePath };
    const push = (name, ok, detail) => {
      rec.checks.push({ name, ok: !!ok, detail: detail === undefined ? undefined : detail });
      if (!ok) {
        failures.push(
          `${id}: ${name}` +
            (detail !== undefined && detail !== null ? ` [${typeof detail === 'string' ? detail : JSON.stringify(detail)}]` : ''),
        );
      }
      return !!ok;
    };

    // Installieren
    const t0 = Date.now();
    const install = await invoke('nero:launcher:operate', { appId: id, action: 'install' });
    rec.install = { res: install, ms: Date.now() - t0 };
    let st = await findApp(id);
    rec.afterInstall = {
      installed: st.installed,
      runnable: st.runnable,
      exePath: st.exePath,
      installDir: st.installDir,
      installedVersion: st.installedVersion,
      sizeBytes: st.sizeBytes,
      source: st.source,
    };
    push('install', install.ok, install.error || install.message);
    push('status-installed', st.installed && st.runnable && !!st.exePath, rec.afterInstall);
    if (id === 'nerocut') {
      // Portable Programm: Installationskopie unter %LOCALAPPDATA%\Programs\NeroCut + Desktop-Verknüpfung
      const expectDir = String(CFG.expectInstallDir[id] || '').toLowerCase();
      push(
        'portable-copy-in-programs',
        !!st.exePath && st.exePath.toLowerCase().startsWith(expectDir),
        st.exePath,
      );
      const lnk = await invoke('nero:read-path', { path: CFG.desktopNeroCutLnk });
      rec.shortcutAfterInstall = !!lnk;
      push('portable-desktop-shortcut', !!lnk, lnk ? 'vorhanden' : 'fehlt');
    } else {
      const expectDir = String(CFG.expectInstallDir[id] || '').toLowerCase();
      push('install-dir-localappdata', !!st.exePath && st.exePath.toLowerCase().startsWith(expectDir), st.exePath);
    }

    // Starten
    const launch = await invoke('nero:launcher:launch', { appId: id });
    rec.launch = launch;
    push('launch', launch.ok, launch.error);
    const running = await waitRunning(id, true, CFG.launchWaitMs || 30000);
    rec.runningAfterLaunch = !!(running && running.running);
    push('running-after-launch', running && running.running, null);

    // Sichtbares Hauptfenster abwarten (echter Start, nicht nur Entpack-Stub)
    const windowed = await waitWindow(id, id === 'nerocut' ? CFG.windowWaitMs || 120000 : CFG.launchWaitMs || 30000);
    rec.windowAfterLaunch = !!(windowed && windowed.windowOpen);
    push(
      'window-after-launch',
      !!(windowed && windowed.windowOpen),
      windowed && { running: windowed.running, windowOpen: windowed.windowOpen },
    );

    // Schließen
    const close = await invoke('nero:launcher:close', { appId: id });
    rec.close = close;
    const closed = await waitRunning(id, false, 15000);
    rec.runningAfterClose = !!(closed && closed.running);
    push('close', close.ok && !(closed && closed.running), close.message || close.error);

    // Deinstallieren
    const t1 = Date.now();
    const uninstall = await invoke('nero:launcher:operate', { appId: id, action: 'uninstall' });
    rec.uninstall = { res: uninstall, ms: Date.now() - t1 };
    st = await findApp(id);
    rec.afterUninstall = { installed: st.installed, runnable: st.runnable, source: st.source, exePath: st.exePath };
    push('uninstall', uninstall.ok, uninstall.error || uninstall.message);
    if (id === 'nerocut') {
      push('gone-after-uninstall', !st.installed && st.source === 'portable-release', rec.afterUninstall);
      const lnk = await invoke('nero:read-path', { path: CFG.desktopNeroCutLnk });
      rec.shortcutAfterUninstall = !!lnk;
      push('portable-shortcut-removed', !lnk, lnk ? 'noch vorhanden' : 'entfernt');
    } else {
      push('gone-after-uninstall', !st.installed, rec.afterUninstall);
    }
    result.apps[id] = rec;
  }

  /* ============ 2) Pfad wählen (select-exe / select-release-dir) ============ */
  {
    const pt = {};
    const badExe = await invoke('nero:launcher:select-exe', { appId: 'nerotext', path: CFG.missingPath });
    pt.badExe = badExe;
    gcheck('path: ungültige Programmdatei abgelehnt', !badExe.ok, badExe.error);
    const nonExe = await invoke('nero:launcher:select-exe', { appId: 'nerotext', path: CFG.nonExePath });
    pt.nonExe = nonExe;
    gcheck('path: Datei ohne .exe-Endung abgelehnt', !nonExe.ok, nonExe.error);
    const badDir = await invoke('nero:launcher:select-release-dir', { current: '', path: CFG.missingPath });
    pt.badDir = badDir;
    gcheck('path: ungültiger Release-Ordner abgelehnt', !badDir.ok, badDir.error);

    // Eigener Programm-Pfad für NeroCut (portable Release-Datei)
    const custom = await invoke('nero:launcher:select-exe', { appId: 'nerocut', path: CFG.nerocutReleaseExe });
    pt.setCustom = custom;
    let st = await findApp('nerocut');
    pt.statusCustom = { installed: st.installed, runnable: st.runnable, source: st.source, exePath: st.exePath };
    gcheck('path: eigener Pfad gesetzt', custom.ok && st.source === 'custom' && st.runnable && st.exePath === CFG.nerocutReleaseExe, pt.statusCustom);

    const launch = await invoke('nero:launcher:launch', { appId: 'nerocut' });
    const running = await waitWindow('nerocut', CFG.windowWaitMs || 120000);
    const close = await invoke('nero:launcher:close', { appId: 'nerocut' });
    const closed = await waitRunning('nerocut', false, 15000);
    pt.launchCustom = launch;
    pt.closeCustom = close;
    pt.windowCustom = !!(running && running.windowOpen);
    gcheck('path: Start über eigenen Pfad', launch.ok && !!(running && running.running), launch.error || null);
    gcheck('path: Fenster über eigenen Pfad offen', !!(running && running.windowOpen), running && { running: running.running, windowOpen: running.windowOpen });
    gcheck('path: Schließen über eigenen Pfad', close.ok && !(closed && closed.running), close.message || close.error);

    const cleared = await invoke('nero:launcher:select-exe', { appId: 'nerocut', path: '' });
    st = await findApp('nerocut');
    pt.statusCleared = { installed: st.installed, runnable: st.runnable, source: st.source, exePath: st.exePath };
    gcheck('path: eigener Pfad zurückgesetzt', cleared.ok && st.source === 'portable-release' && !st.installed && st.runnable, pt.statusCleared);

    // Release-Ordner programmatisch setzen
    const setDir = await invoke('nero:launcher:select-release-dir', { current: '', path: CFG.releaseDir });
    const lst = await list();
    pt.setReleaseDir = setDir;
    gcheck('path: Release-Ordner gesetzt', setDir.ok && lst.releaseDir === CFG.releaseDir && lst.releaseDirExists, { returned: setDir.releaseDir, active: lst.releaseDir, exists: lst.releaseDirExists });
    result.path = pt;
  }

  /* ============ 3) Backup erstellen und wiederherstellen ============ */
  {
    const markerKey = 'integration-test-marker';
    await invoke('nero:kv-set', { key: markerKey, value: 'vor-backup' });
    const b = await invoke('nero:launcher:backup');
    result.backup.create = b;
    gcheck('backup: erstellt', b.ok && !!b.name, b.error || b.name);
    const afterCreate = await list();
    gcheck('backup: in Liste sichtbar', afterCreate.backups.some((x) => x.name === b.name), afterCreate.backups.map((x) => x.name));
    if (b.ok && b.name) {
      await invoke('nero:kv-set', { key: markerKey, value: 'nach-backup-geaendert' });
      const changed = await invoke('nero:kv-get', { key: markerKey });
      gcheck('backup: Testwert geändert', changed && changed.value === 'nach-backup-geaendert', changed && changed.value);
      // Eintrag, den es beim Backup noch nicht gab: muss beim Wiederherstellen wieder verschwinden.
      const extraKey = 'integration-test-neu';
      await invoke('nero:kv-set', { key: extraKey, value: 'nach-backup' });
      const extraBefore = await invoke('nero:kv-get', { key: extraKey });
      gcheck('backup: neuer Testwert gesetzt', extraBefore && extraBefore.value === 'nach-backup', extraBefore && extraBefore.value);
      const bad = await invoke('nero:launcher:restore-backup', { name: CFG.traversalName });
      gcheck('backup: Pfad-Ausbruch abgelehnt', !bad.ok, bad.error);
      const missing = await invoke('nero:launcher:restore-backup', { name: 'Nero-Backup-gibt-es-nicht.zip' });
      gcheck('backup: unbekanntes Backup abgelehnt', !missing.ok, missing.error);
      const r = await invoke('nero:launcher:restore-backup', { name: b.name });
      result.backup.restore = r;
      gcheck('backup: wiederhergestellt', r.ok, r.error);
      const restored = await invoke('nero:kv-get', { key: markerKey });
      result.backup.markerAfterRestore = restored && restored.value;
      gcheck('backup: Inhalt zurückgesetzt', restored && restored.value === 'vor-backup', restored && restored.value);
      const rolledBack = await invoke('nero:kv-get', { key: extraKey });
      result.backup.newEntryAfterRestore = rolledBack && rolledBack.value;
      gcheck('backup: nach Backup erstellter Eintrag entfernt', !rolledBack || rolledBack.value === null, rolledBack && rolledBack.value);
    }
    await invoke('nero:kv-del', { key: markerKey });
  }

  /* ============ 4) Dateisuche ============ */
  {
    const res = await invoke('nero:launcher:search-files', { query: CFG.searchToken });
    const rows = res.results || [];
    result.search.count = rows.length;
    result.search.names = rows.map((r) => r.name).sort();
    for (const f of CFG.searchFiles) {
      const found = rows.find((r) => r.name === f.name);
      gcheck(`suche: findet ${f.name}`, !!found && found.app === f.app, found ? { app: found.app, expected: f.app } : 'nicht gefunden');
    }
    const none = await invoke('nero:launcher:search-files', { query: CFG.searchToken + '-gibtesnicht' });
    gcheck('suche: keine Treffer bei unbekanntem Begriff', (none.results || []).length === 0, (none.results || []).length);
    const excluded = await invoke('nero:launcher:search-files', { query: CFG.backupSearchToken });
    result.search.excludedCount = (excluded.results || []).length;
    gcheck('suche: Backups-Ordner übersprungen', (excluded.results || []).length === 0, (excluded.results || []).length);
  }

  /* ============ 5) Spiele & Programme ============ */
  {
    const ex = {};
    const badAdd = await invoke('nero:launcher:extras-add', { path: CFG.missingPath, name: 'Fehlt' });
    gcheck('extras: fehlende Datei abgelehnt', !badAdd.ok, badAdd.error);
    const add = await invoke('nero:launcher:extras-add', {
      path: CFG.extraExe,
      name: 'Testspiel',
      kind: 'game',
      args: '"Zwei Worte" --demo',
    });
    ex.add = add;
    gcheck('extras: hinzugefügt', add.ok && add.item && !!add.item.id, add.error);
    const id = add.item && add.item.id;
    if (id) {
      let lst = await invoke('nero:launcher:extras-list');
      let it = lst.items.find((x) => x.id === id);
      ex.afterAdd = it && { name: it.name, kind: it.kind, args: it.args, runnable: it.runnable, running: it.running, exists: it.exists };
      gcheck('extras: gelistet', !!it && it.kind === 'game' && it.args === '"Zwei Worte" --demo' && it.runnable && !it.running, ex.afterAdd);

      const upd = await invoke('nero:launcher:extras-update', { id, favorite: true, name: 'Testspiel Deluxe', kind: 'program', args: '' });
      gcheck('extras: bearbeitet', upd.ok, upd.error);
      lst = await invoke('nero:launcher:extras-list');
      it = lst.items.find((x) => x.id === id);
      ex.afterUpdate = it && { name: it.name, kind: it.kind, favorite: it.favorite, args: it.args };
      gcheck('extras: Änderungen gespeichert', it && it.name === 'Testspiel Deluxe' && it.kind === 'program' && it.favorite === true && it.args === '', ex.afterUpdate);
      gcheck('extras: Favorit steht vorn', lst.items.length > 0 && lst.items[0].id === id, lst.items.map((x) => x.name));

      const launch = await invoke('nero:launcher:extras-launch', { id });
      ex.launch = launch;
      gcheck('extras: gestartet', launch.ok, launch.error);
      let running = false;
      const deadline = Date.now() + (CFG.extraWaitMs || 20000);
      while (Date.now() < deadline) {
        await sleep(500);
        lst = await invoke('nero:launcher:extras-list');
        it = lst.items.find((x) => x.id === id);
        if (it && it.running) {
          running = true;
          break;
        }
      }
      ex.runningAfterLaunch = running;
      gcheck('extras: läuft nach Start', running, it && { running: it.running, exists: it.exists });
      gcheck('extras: Start gezählt', it && it.launchCount === 1 && !!it.lastLaunchedAt, it && { count: it.launchCount, last: it.lastLaunchedAt });

      const close = await invoke('nero:launcher:extras-close', { id });
      ex.close = close;
      gcheck('extras: geschlossen', close.ok && !close.stillRunning, close.error || close.message);
      lst = await invoke('nero:launcher:extras-list');
      it = lst.items.find((x) => x.id === id);
      gcheck('extras: läuft nicht mehr', it && !it.running, it && it.running);

      const rm = await invoke('nero:launcher:extras-remove', { id });
      gcheck('extras: entfernt', rm.ok, rm.error);
      lst = await invoke('nero:launcher:extras-list');
      gcheck('extras: nicht mehr gelistet', !lst.items.some((x) => x.id === id), lst.items.length);
      const rmAgain = await invoke('nero:launcher:extras-remove', { id });
      gcheck('extras: unbekannte ID abgelehnt', !rmAgain.ok, rmAgain.error);
    }
    result.extras = ex;
  }

  result.ok = failures.length === 0;
  return result;
})()
