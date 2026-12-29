'use strict';
const { createNeroApp } = require('./nero-main.cjs');
const { registerLightIpc } = require('./ipc.cjs');

createNeroApp({
  appId: 'light',
  productName: 'NeroLight',
  docsFolder: 'NeroLight',
  title: 'NeroLight – Lichtsteuerung',
  windowOptions: { width: 1320, height: 880, minWidth: 960, minHeight: 640 },
  setup(ctx) {
    registerLightIpc(ctx);
  },
});
