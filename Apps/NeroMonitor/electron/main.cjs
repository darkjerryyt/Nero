'use strict';
// Gemeinsame Electron-Fabrik (aus Shared/electron kopiert) + Gaming-Core.
require('./nero-main.cjs').createNeroApp({
  appId: 'neromonitor',
  productName: 'NeroMonitor',
  title: 'NeroMonitor – NERO GAMING',
  docsFolder: 'NeroMonitor',
  windowOptions: { width: 1380, height: 900, minWidth: 1024, minHeight: 680 },
  extensions: [],
  setup: (ctx) => {
    require('./gaming-core.cjs').registerGamingCore(ctx, { appId: 'neromonitor', productName: 'NeroMonitor' });
    const ipc = require('./ipc.cjs');
    if (typeof ipc.register === 'function') ipc.register(ctx, { appId: 'neromonitor', productName: 'NeroMonitor' });
  },
});
