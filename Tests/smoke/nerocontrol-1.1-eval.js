(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const results = [];
  const check = (name, ok, detail) => {
    results.push({ name, ok: !!ok, detail: typeof detail === 'string' ? detail.slice(0, 200) : detail === undefined ? null : detail });
  };
  const navButtons = () => Array.from(document.querySelectorAll('.g-nav-btn'));
  const clickNav = async (label) => {
    const b = navButtons().find((x) => (x.textContent || '').includes(label));
    if (!b) return false;
    b.click();
    await sleep(280);
    return true;
  };
  const inv = (ch, p) => window.neroDesktop.invoke(ch, p);

  check('App gerendert', !!document.querySelector('.n-app'));
  const labels = navButtons().map((b) => (b.textContent || '').trim());
  const required = ['Übersicht', 'Drift-Diagnose', 'Kalibrierung', 'Virtueller Controller', 'Profile', 'Gerätetest', 'Einstellungen'];
  const missing = required.filter((r) => !labels.some((l) => l.includes(r)));
  check('7 Bereiche in der Navigation', missing.length === 0, missing.length ? missing.join(', ') : labels.join(' | '));

  const drv = await inv('nero:control:driver-info', { force: true });
  check(
    'Treiberstatus ViGEmBus',
    drv && drv.vigem && drv.vigem.installed && drv.vigem.running && drv.helper && drv.helper.available && drv.canCreate,
    drv ? { version: drv.vigem.version, service: drv.vigem.serviceStatus, canCreate: drv.canCreate, helper: drv.helper.available, hidhide: drv.hidhide.installed } : null,
  );

  const pages = [
    ['Übersicht', 'NeroControl'],
    ['Drift-Diagnose', 'Drift-Diagnose'],
    ['Kalibrierung', 'Ruhe-Kalibrierung'],
    ['Virtueller Controller', 'ViGEmBus'],
    ['Profile', 'Profile'],
    ['Gerätetest', 'Gerätetest'],
    ['Einstellungen', 'Einstellungen'],
  ];
  for (const [label, needle] of pages) {
    const ok = await clickNav(label);
    const txt = document.body.innerText || '';
    check('Bereich ' + label, ok && txt.includes(needle), ok ? (txt.includes(needle) ? '' : 'Text fehlt') : 'Navigation nicht gefunden');
  }

  await clickNav('Virtueller Controller');
  const vtxt = document.body.innerText || '';
  check(
    'Virtueller Bereich: Sicherheit und Doku',
    vtxt.includes('Xbox 360') && vtxt.includes('Not-Aus') && vtxt.includes('HidHide') && vtxt.includes('Deinstallation') && vtxt.includes('Keine automatische Treiberinstallation'),
    null,
  );

  const start = await inv('nero:control:virtual-start');
  check('Virtuellen Controller über IPC starten', start && start.ok === true, start);
  let st = null;
  for (let i = 0; i < 25; i++) {
    st = await inv('nero:control:virtual-status');
    if (st && st.active) break;
    await sleep(150);
  }
  check('Status aktiv mit XInput-Slot', st && st.active && Number.isInteger(st.userIndex), st ? { active: st.active, userIndex: st.userIndex, shortcutRegistered: st.shortcutRegistered } : null);
  const upd = await inv('nero:control:virtual-update', { buttons: 0x1000, lt: 0, rt: 0, lx: 16384, ly: 0, rx: 0, ry: 0 });
  await sleep(350);
  st = await inv('nero:control:virtual-status');
  check('Eingabebericht über IPC gesendet', upd && upd.ok && st && st.updates >= 1, st ? { updates: st.updates } : null);
  const stop = await inv('nero:control:virtual-stop');
  await sleep(600);
  st = await inv('nero:control:virtual-status');
  check('Virtuellen Controller stoppen', stop && stop.ok && st && st.active === false, st ? { active: st.active } : null);

  await clickNav('Übersicht');
  const simBtn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('Simulationsmodus'));
  if (simBtn) {
    simBtn.click();
    await sleep(600);
  }
  check('Simulation aktiv', (document.body.innerText || '').includes('Simulationsmodus aktiv') || (document.body.innerText || '').includes('SIMULATION'), null);

  await clickNav('Drift-Diagnose');
  const dtxt = document.body.innerText || '';
  const diagrams = document.querySelectorAll('.nc-live-compare .nc-diagram').length;
  check(
    'Drift-Visualisierung: zwei große Diagramme',
    dtxt.includes('LINKS: Originalcontroller') && dtxt.includes('RECHTS: Korrigierte Ausgabe') && diagrams === 2,
    { diagrams },
  );

  await clickNav('Kalibrierung');
  const select = Array.from(document.querySelectorAll('select')).find((s) => Array.from(s.options).some((o) => (o.textContent || '').includes('2 × 2 s')));
  if (select) {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(select, '2');
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(300);
  }
  const startBtn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('Ruhe-Kalibrierung starten'));
  check('Ruhe-Kalibrierung Start-Button aktiv', !!startBtn && !startBtn.disabled, startBtn ? { disabled: startBtn.disabled } : null);
  if (startBtn && !startBtn.disabled) {
    startBtn.click();
    for (let i = 0; i < 30; i++) {
      await sleep(400);
      if ((document.body.innerText || '').includes('Ergebnis linker Stick')) break;
    }
  }
  const ctxt = document.body.innerText || '';
  const calFlags = {
    ergebnis: ctxt.includes('Ergebnis linker Stick'),
    drift: ctxt.includes('Konstante Drift'),
    vorher: (document.body.textContent || '').includes('Vorher/Nachher'),
    profil: ctxt.includes('Als Profil speichern'),
  };
  check(
    'Kalibrierung: Ergebnis, Drift-Erkennung und Vorher/Nachher',
    calFlags.ergebnis && calFlags.drift && calFlags.vorher && calFlags.profil,
    calFlags.ergebnis ? calFlags : ctxt.slice(0, 160),
  );
  check('Dynamische Deadzone Option sichtbar', ctxt.includes('Dynamische Deadzone'), null);

  return { ok: results.every((r) => r.ok), results };
})()
