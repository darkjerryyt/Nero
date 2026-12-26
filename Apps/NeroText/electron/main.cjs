'use strict';
// Gemeinsame Electron-Fabrik (aus Shared/electron/nero-main.cjs kopiert).
require('./nero-main.cjs').createNeroApp({
  appId: 'nerotext',
  productName: 'NeroText',
  title: 'NeroText',
  windowOptions: { width: 1360, height: 880, minWidth: 1024, minHeight: 680 },
  extensions: ['nerotext', 'docx'],
  docsFolder: 'NeroText',
  spellcheck: true,
});
