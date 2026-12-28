'use strict';
// Gemeinsame Electron-Fabrik (aus Shared/electron kopiert) + Gaming-Core.
require('./nero-main.cjs').createNeroApp({
  appId: 'nerogamehub',
  productName: 'NeroGameHub',
  title: 'NeroGameHub – NERO GAMING',
  docsFolder: 'NeroGameHub',
  windowOptions: { width: 1380, height: 900, minWidth: 1024, minHeight: 680 },
  extensions: [],
  setup: (ctx) => {
    require('./gaming-core.cjs').registerGamingCore(ctx, { appId: 'nerogamehub', productName: 'NeroGameHub' });
    const ipc = require('./ipc.cjs');
    if (typeof ipc.register === 'function') ipc.register(ctx, { appId: 'nerogamehub', productName: 'NeroGameHub' });
  },
});
