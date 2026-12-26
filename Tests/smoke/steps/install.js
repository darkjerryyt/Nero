(async () => {
  const res = await window.neroDesktop.invoke('nero:launcher:operate', { appId: 'nerotext', action: 'install' });
  return { res };
})()
