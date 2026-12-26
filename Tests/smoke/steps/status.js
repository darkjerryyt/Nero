(async () => {
  const s = await window.neroDesktop.invoke('nero:launcher:list');
  const a = s.apps.find((x) => x.id === 'nerotext');
  return { installed: a.installed, runnable: a.runnable, running: a.running, exePath: a.exePath, installedVersion: a.installedVersion, installerAvailable: a.installerAvailable };
})()
