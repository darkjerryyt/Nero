'use strict';
// Gemeinsame Electron-Fabrik (aus Shared/electron/nero-main.cjs kopiert).
require('./nero-main.cjs').createNeroApp({
  appId: 'neroslides',
  productName: 'NeroSlides',
  title: 'NeroSlides',
  windowOptions: { width: 1400, height: 900, minWidth: 1024, minHeight: 680 },
  extensions: ['neroslides', 'pptx'],
});
