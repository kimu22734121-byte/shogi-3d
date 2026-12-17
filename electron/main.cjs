// shogi-3d Windows 版（Electron）: Web 版と同じ docs/ をそのまま読み込む
const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

let win = null;
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 800, minHeight: 480,
    backgroundColor: '#15110e',
    title: 'shogi-3d 将棋',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, '..', 'docs', 'index.html'));
  // 外部リンクは既定のブラウザで開く
  win.webContents.setWindowOpenHandler(({ url }) => {
    require('electron').shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
}

const filters = [{ name: '棋譜ファイル (KIF)', extensions: ['kifu', 'kif'] }, { name: 'すべてのファイル', extensions: ['*'] }];

ipcMain.handle('save-file', async (e, name, text) => {
  const r = await dialog.showSaveDialog(win, { title: '棋譜を書き出す', defaultPath: path.join(app.getPath('documents'), name), filters });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, '\ufeff' + text, 'utf8');
  return true;
});

ipcMain.handle('open-file', async () => {
  const r = await dialog.showOpenDialog(win, { title: '棋譜を読み込む', properties: ['openFile'], filters });
  if (r.canceled || !r.filePaths.length) return null;
  const buf = fs.readFileSync(r.filePaths[0]);
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('\ufffd')) {
    try { text = new TextDecoder('shift_jis').decode(buf); } catch (err) { /* そのまま */ }
  }
  return text.replace(/^\ufeff/, '');
});

ipcMain.on('quit', () => app.quit());

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
