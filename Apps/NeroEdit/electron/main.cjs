'use strict';
// Gemeinsame Electron-Fabrik (aus Shared/electron/nero-main.cjs kopiert).
require('./nero-main.cjs').createNeroApp({
  appId: 'neroedit',
  productName: 'NeroEdit',
  title: 'NeroEdit',
  windowOptions: { width: 1440, height: 920, minWidth: 1060, minHeight: 700 },
  extensions: ['neroedit', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'],
});
