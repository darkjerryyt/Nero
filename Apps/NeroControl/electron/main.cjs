'use strict';
// Gemeinsame Electron-Fabrik (aus Shared/electron kopiert) + Gaming-Core.
require('./nero-main.cjs').createNeroApp({
  appId: 'nerocontrol',
  productName: 'NeroControl',
  title: 'NeroControl – NERO GAMING',
  docsFolder: 'NeroControl',
  windowOptions: { width: 1380, height: 900, minWidth: 1024, minHeight: 680 },
  extensions: [],
  setup: (ctx) => {
    require('./gaming-core.cjs').registerGamingCore(ctx, { appId: 'nerocontrol', productName: 'NeroControl' });
    const ipc = require('./ipc.cjs');
    if (typeof ipc.register === 'function') ipc.register(ctx, { appId: 'nerocontrol', productName: 'NeroControl' });
  },
});
