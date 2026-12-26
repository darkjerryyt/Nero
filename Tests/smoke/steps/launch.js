(async () => {
  const res = await window.neroDesktop.invoke('nero:launcher:launch', { appId: 'nerotext' });
  await new Promise((r) => setTimeout(r, 4000));
  const s = await window.neroDesktop.invoke('nero:launcher:list');
  const a = s.apps.find((x) => x.id === 'nerotext');
  return { res, running: a.running, installed: a.installed };
})()
