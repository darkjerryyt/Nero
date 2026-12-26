'use strict';
// Gemeinsame Electron-Fabrik (aus Shared/electron/nero-main.cjs kopiert).
require('./nero-main.cjs').createNeroApp({
  appId: 'neroapp',
  productName: 'NeroApp',
  title: 'NeroApp',
  windowOptions: { width: 1280, height: 840, minWidth: 960, minHeight: 640 },
  extensions: ['dat'],
});
