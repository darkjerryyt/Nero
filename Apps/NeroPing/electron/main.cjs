'use strict';
// Gemeinsame Electron-Fabrik (aus Shared/electron kopiert) + Gaming-Core.
require('./nero-main.cjs').createNeroApp({
  appId: 'neroping',
  productName: 'NeroPing',
  title: 'NeroPing – NERO GAMING',
  docsFolder: 'NeroPing',
  windowOptions: { width: 1380, height: 900, minWidth: 1024, minHeight: 680 },
  extensions: [],
  setup: (ctx) => {
    require('./gaming-core.cjs').registerGamingCore(ctx, { appId: 'neroping', productName: 'NeroPing' });
    const ipc = require('./ipc.cjs');
    if (typeof ipc.register === 'function') ipc.register(ctx, { appId: 'neroping', productName: 'NeroPing' });
  },
});
