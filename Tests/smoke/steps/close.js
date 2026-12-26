(async () => {
  const res = await window.neroDesktop.invoke('nero:launcher:close', { appId: 'nerotext' });
  const s = await window.neroDesktop.invoke('nero:launcher:list');
  const a = s.apps.find((x) => x.id === 'nerotext');
  return { res, running: a.running };
})()
