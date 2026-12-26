(async () => {
  const out = {};
  const invoke = (channel, payload) => window.neroDesktop.invoke(channel, payload);
  const list = () => invoke('nero:launcher:list');

  const initial = await list();
  out.releaseDir = initial.releaseDir;
  out.releaseDirExists = initial.releaseDirExists;
  const before = initial.apps.find((a) => a.id === 'nerotext');
  out.before = { installed: before.installed, runnable: before.runnable, exePath: before.exePath };

  out.install = await invoke('nero:launcher:operate', { appId: 'nerotext', action: 'install' });
  await new Promise((r) => setTimeout(r, 3000));
  const afterInstall = (await list()).apps.find((a) => a.id === 'nerotext');
  out.afterInstall = {
    installed: afterInstall.installed,
    exePath: afterInstall.exePath,
    version: afterInstall.installedVersion,
    size: afterInstall.sizeBytes,
    source: afterInstall.source,
  };

  out.launch = await invoke('nero:launcher:launch', { appId: 'nerotext' });
  await new Promise((r) => setTimeout(r, 4000));
  const afterLaunch = (await list()).apps.find((a) => a.id === 'nerotext');
  out.runningAfterLaunch = afterLaunch.running;

  out.close = await invoke('nero:launcher:close', { appId: 'nerotext' });
  await new Promise((r) => setTimeout(r, 1800));
  const afterClose = (await list()).apps.find((a) => a.id === 'nerotext');
  out.runningAfterClose = afterClose.running;

  out.repair = await invoke('nero:launcher:operate', { appId: 'nerotext', action: 'repair' });

  out.uninstall = await invoke('nero:launcher:operate', { appId: 'nerotext', action: 'uninstall' });
  await new Promise((r) => setTimeout(r, 3500));
  const afterUninstall = (await list()).apps.find((a) => a.id === 'nerotext');
  out.afterUninstall = {
    installed: afterUninstall.installed,
    runnable: afterUninstall.runnable,
    exePath: afterUninstall.exePath,
    source: afterUninstall.source,
  };
  return out;
})()
