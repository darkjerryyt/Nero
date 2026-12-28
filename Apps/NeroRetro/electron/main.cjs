'use strict';
// Gemeinsame Electron-Fabrik (aus Shared/electron kopiert) + Gaming-Core + NeroRetro.
require('./nero-main.cjs').createNeroApp({
  appId: 'neroretro',
  productName: 'NeroRetro',
  title: 'NeroRetro – NERO GAMING',
  docsFolder: 'NeroRetro',
  windowOptions: { width: 1440, height: 920, minWidth: 1060, minHeight: 700 },
  extensions: [],
  setup: (ctx) => {
    require('./gaming-core.cjs').registerGamingCore(ctx, { appId: 'neroretro', productName: 'NeroRetro' });
    const ipc = require('./ipc.cjs');
    if (typeof ipc.register === 'function') ipc.register(ctx, { appId: 'neroretro', productName: 'NeroRetro' });
  },
});
