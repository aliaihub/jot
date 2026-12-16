const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['notes:changed', 'capture:focus', 'capture:prefill', 'app:view', 'sel:state'];

contextBridge.exposeInMainWorld('jot', {
  list: (q) => ipcRenderer.invoke('notes:list', q),
  create: (text) => ipcRenderer.invoke('notes:create', text),
  update: (id, text) => ipcRenderer.invoke('notes:update', id, text),
  remove: (id) => ipcRenderer.invoke('notes:delete', id),
  info: () => ipcRenderer.invoke('app:info'),
  setPhone: (on) => ipcRenderer.invoke('phone:set', on),
  hideCapture: () => ipcRenderer.send('capture:hide'),
  openApp: (view) => ipcRenderer.send('app:open', view),
  openFolder: () => ipcRenderer.send('app:folder'),
  sel: {
    save: () => ipcRenderer.send('sel:save'),
    edit: () => ipcRenderer.send('sel:edit'),
    hover: (on) => ipcRenderer.send('sel:hover', !!on),
    size: (w, h) => ipcRenderer.send('sel:size', w, h),
  },
  on: (channel, fn) => {
    if (EVENTS.includes(channel)) ipcRenderer.on(channel, (_e, ...args) => fn(...args));
  },
});
