(async () => {
  const t0 = Date.now();
  const res = await window.neroDesktop.invoke('nero:launcher:operate', { appId: 'nerotext', action: 'repair' });
  return { res, ms: Date.now() - t0 };
})()
