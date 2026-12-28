'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Nur Kanäle mit dem Präfix "nero:" sind erlaubt.
contextBridge.exposeInMainWorld('neroDesktop', {
  invoke: (channel, payload) => {
    if (typeof channel !== 'string' || !channel.startsWith('nero:')) {
      return Promise.reject(new Error('Kanal nicht erlaubt: ' + String(channel)));
    }
    return ipcRenderer.invoke(channel, payload);
  },
  on: (channel, callback) => {
    if (typeof channel !== 'string' || !channel.startsWith('nero:') || typeof callback !== 'function') {
      return () => undefined;
    }
    const listener = (_event, data) => callback(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
});
