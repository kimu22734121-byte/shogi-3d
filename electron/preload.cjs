// Web 版のコードから使う最小限のネイティブ機能
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('shogiNative', {
  isApp: true,
  saveFile: (name, text) => ipcRenderer.invoke('save-file', name, text),
  openFile: () => ipcRenderer.invoke('open-file'),
  quit: () => ipcRenderer.send('quit'),
});
