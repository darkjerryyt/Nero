'use strict';
// Gemeinsame Electron-Fabrik (aus Shared/electron/nero-main.cjs kopiert).
require('./nero-main.cjs').createNeroApp({
  appId: 'nerotabelle',
  productName: 'NeroTabelle',
  title: 'NeroTabelle',
  windowOptions: { width: 1360, height: 860, minWidth: 1024, minHeight: 680 },
  extensions: ['nerotabelle', 'xlsx', 'ods', 'csv', 'tsv', 'txt', 'json', 'xml'],
});
