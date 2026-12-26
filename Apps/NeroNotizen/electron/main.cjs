'use strict';
// Gemeinsame Electron-Fabrik (aus Shared/electron/nero-main.cjs kopiert).
require('./nero-main.cjs').createNeroApp({
  appId: 'neronotizen',
  productName: 'NeroNotizen',
  title: 'NeroNotizen',
  windowOptions: { width: 1360, height: 880, minWidth: 1024, minHeight: 680 },
  extensions: ['neronotizen'],
});
