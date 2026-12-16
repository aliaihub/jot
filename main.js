// Jot: a note taker that is always one keystroke away.
const {
  app, BrowserWindow, globalShortcut, Tray, Menu, ipcMain, clipboard,
  nativeImage, Notification, screen, shell, nativeTheme,
} = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const QRCode = require('qrcode');
const store = require('./store');
const createSelection = require('./selection');

const SNAPSHOT = process.env.JOT_SNAPSHOT; // dev only: render both windows to PNGs and quit
const preload = path.join(__dirname, 'preload.js');
const pretty = (acc) => String(acc || '').replace('CommandOrControl', 'Ctrl');

let cfg, tray, captureWin, mainWin, phoneServer, appIcon, trayIcon, selection;
let quitting = false;

// Keep Electron's own cache next to the notes instead of in AppData.
app.setPath('userData', path.join(store.ROOT, '.electron'));

if (!app.requestSingleInstanceLock()) {
  // Already running: our argv (e.g. --capture) is forwarded to the first instance.
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => handleArgs(argv, true));
  app.whenReady().then(start);
  app.on('window-all-closed', () => { /* live in the tray */ });
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); if (selection) selection.stop(); });
}

// ---------- icon (drawn in code, no image files needed) ----------
function drawIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const m = Math.max(1, Math.round(size / 16));
  const r = size * 0.24;
  const lineH = Math.max(1, Math.round(size / 14));
  const lines = [0.36, 0.53, 0.70].map((f) => Math.round(size * f));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.max(m + r - x, 0, x - (size - 1 - m - r));
      const dy = Math.max(m + r - y, 0, y - (size - 1 - m - r));
      const i = (y * size + x) * 4;
      if (dx * dx + dy * dy > r * r) continue; // transparent outside the rounded square
      const onLine = lines.some((ly, k) => y >= ly && y < ly + lineH
        && x >= size * 0.26 && x <= size * (k === 2 ? 0.56 : 0.74));
      const [R, G, B] = onLine ? [0x2a, 0x24, 0x10] : [0xff, 0xc8, 0x3d];
      buf[i] = B; buf[i + 1] = G; buf[i + 2] = R; buf[i + 3] = 0xff; // BGRA
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

// ---------- startup ----------
async function start() {
  app.setAppUserModelId(app.isPackaged ? 'app.jot' : process.execPath);
  cfg = store.loadConfig();
  appIcon = drawIcon(64);
  trayIcon = drawIcon(32).resize({ width: 16, height: 16, quality: 'best' });

  selection = createSelection({ store, notify, preload, getCfg: () => cfg, prefillCapture });
  registerIpc();
  createCapture();   // pre-created so the popup appears instantly
  createTray();
  registerHotkeys();
  watchNotes();
  watchConfig();
  if (cfg.phone.enabled) await startPhone().catch(() => {});
  if (!SNAPSHOT) selection.sync();

  if (SNAPSHOT) return snapshot();

  const firstRun = store.list().length === 0;
  if (!handleArgs(process.argv, false) && firstRun) openMain();
  notify('Jot is ready', `${pretty(cfg.hotkeys.capture)} to jot from anywhere.`);
}

function handleArgs(argv, fromSecond) {
  if (argv.includes('--capture')) { showCapture(); return true; }
  if (argv.includes('--clipboard')) { saveClipboard(); return true; }
  if (argv.includes('--open') || fromSecond) { openMain(); return true; }
  return false;
}

function notify(title, body) {
  if (SNAPSHOT || !Notification.isSupported()) return;
  new Notification({ title, body, silent: true, icon: appIcon }).show();
}

// ---------- hotkeys ----------
function registerHotkeys() {
  globalShortcut.unregisterAll();
  const actions = { capture: showCapture, clipboard: saveClipboard, open: toggleMain, selection: () => selection.saveFromHotkey() };
  const failed = [];
  for (const [name, fn] of Object.entries(actions)) {
    const acc = cfg.hotkeys[name];
    if (!acc) continue;
    let ok = false;
    try { ok = globalShortcut.register(acc, fn); } catch { ok = false; }
    if (!ok) failed.push(pretty(acc));
  }
  if (failed.length) {
    console.warn('[jot] hotkeys unavailable:', failed.join(', '));
    notify('Some Jot hotkeys are taken', `${failed.join(', ')}: pick others in config.json (tray > Edit hotkeys).`);
  }
}

// ---------- quick capture popup ----------
function createCapture() {
  captureWin = new BrowserWindow({
    width: 640, height: 250, show: false, frame: false, transparent: true,
    resizable: false, movable: true, alwaysOnTop: true, skipTaskbar: true,
    minimizable: false, maximizable: false, fullscreenable: false,
    title: 'Jot quick note', icon: appIcon,
    webPreferences: { preload, sandbox: true, contextIsolation: true },
  });
  captureWin.setAlwaysOnTop(true, 'screen-saver');
  captureWin.loadFile('capture.html');
  captureWin.on('blur', () => { if (!SNAPSHOT) captureWin.hide(); }); // click away = dismiss, draft is kept
  captureWin.on('close', (e) => { if (!quitting) { e.preventDefault(); captureWin.hide(); } });
}

function showCapture() {
  if (captureWin.isVisible() && captureWin.isFocused()) { captureWin.hide(); return; }
  const { workArea: wa } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const [w] = captureWin.getSize();
  captureWin.setPosition(Math.round(wa.x + (wa.width - w) / 2), Math.round(wa.y + wa.height * 0.2));
  captureWin.show();
  captureWin.focus();
  captureWin.webContents.focus();
  captureWin.webContents.send('capture:focus');
}

function prefillCapture(text) {
  if (!(captureWin.isVisible() && captureWin.isFocused())) showCapture();
  captureWin.webContents.send('capture:prefill', text);
}

function setSelection(on) {
  cfg.selection.enabled = !!on;
  store.saveConfig(cfg);
  selection.sync();
  refreshTray();
}

// ---------- clipboard capture ----------
function saveClipboard() {
  try {
    const text = clipboard.readText().trim();
    let note;
    if (text) note = store.create(text);
    else {
      const img = clipboard.readImage();
      if (img.isEmpty()) return notify('Clipboard is empty', 'Copy some text or an image first.');
      note = store.createImage(img.toPNG());
    }
    notify('Saved to Jot', note.title);
  } catch (e) {
    notify('Jot could not save the clipboard', e.message);
  }
}

// ---------- main window ----------
function createMain() {
  mainWin = new BrowserWindow({
    width: 1000, height: 680, minWidth: 560, minHeight: 380, show: false,
    title: 'Jot', icon: appIcon, autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1a1916' : '#faf8f2',
    webPreferences: { preload, sandbox: true, contextIsolation: true },
  });
  mainWin.removeMenu();
  mainWin.loadFile('app.html');
  mainWin.on('close', (e) => { if (!quitting) { e.preventDefault(); mainWin.hide(); } });
}

function openMain(view) {
  if (!mainWin) createMain();
  const reveal = () => {
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.show();
    mainWin.focus();
    mainWin.webContents.send('app:view', view || 'search');
  };
  if (mainWin.webContents.isLoading()) mainWin.webContents.once('did-finish-load', reveal);
  else reveal();
}

function toggleMain() {
  if (mainWin && mainWin.isVisible() && mainWin.isFocused()) mainWin.hide();
  else openMain();
}

// ---------- tray ----------
function loginItem() {
  return { path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] };
}

function buildMenu() {
  const k = cfg.hotkeys;
  return Menu.buildFromTemplate([
    { label: 'Quick note', accelerator: k.capture, registerAccelerator: false, click: showCapture },
    { label: 'Save clipboard as note', accelerator: k.clipboard, registerAccelerator: false, click: saveClipboard },
    { label: 'Open Jot', accelerator: k.open, registerAccelerator: false, click: () => openMain() },
    { label: 'Open notes folder', click: () => shell.openPath(store.NOTES) },
    { type: 'separator' },
    ...(selection.available ? [{
      label: 'Selection button (select text, click Jot)', type: 'checkbox',
      checked: !!cfg.selection.enabled, click: (m) => setSelection(m.checked),
    }] : []),
    { label: 'Phone capture (same Wi-Fi)', type: 'checkbox', checked: !!phoneServer, click: (m) => setPhone(m.checked) },
    { label: 'Show phone QR code', enabled: !!phoneServer, click: () => openMain('phone') },
    {
      label: 'Start with Windows', type: 'checkbox',
      checked: app.getLoginItemSettings(loginItem()).openAtLogin,
      click: (m) => app.setLoginItemSettings({ ...loginItem(), openAtLogin: m.checked }),
    },
    { label: 'Edit hotkeys (config.json)', click: () => shell.openPath(store.CONFIG) },
    { type: 'separator' },
    { label: 'Quit Jot', click: () => { quitting = true; app.quit(); } },
  ]);
}

function createTray() {
  tray = new Tray(trayIcon);
  tray.setToolTip(`Jot: ${pretty(cfg.hotkeys.capture)} to jot`);
  tray.setContextMenu(buildMenu());
  tray.on('click', toggleMain);
}

const refreshTray = () => { if (tray) { tray.setContextMenu(buildMenu()); tray.setToolTip(`Jot: ${pretty(cfg.hotkeys.capture)} to jot`); } };

// ---------- live updates ----------
function watchNotes() {
  let t;
  try {
    fs.watch(store.NOTES, () => {
      clearTimeout(t);
      t = setTimeout(() => mainWin && mainWin.webContents.send('notes:changed'), 120);
    });
  } catch (e) { console.warn('[jot] cannot watch notes folder:', e.message); }
}

function watchConfig() {
  fs.watchFile(store.CONFIG, { interval: 1000 }, async () => {
    try { cfg = store.loadConfig(); } catch { return; }
    registerHotkeys();
    selection.sync();
    if (cfg.phone.enabled && !phoneServer) await startPhone().catch(() => {});
    if (!cfg.phone.enabled && phoneServer) stopPhone();
    refreshTray();
  });
}

// ---------- phone capture (LAN, token-protected, off by default) ----------
function lanAddress() {
  const score = (name, ip) => {
    if (/vethernet|wsl|virtual|vmware|hyper-v|docker|loopback/i.test(name)) return -1;
    if (ip.startsWith('192.168.')) return 3;
    if (ip.startsWith('10.')) return 2;
    return 1;
  };
  let best = { s: -2, ip: 'localhost' };
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const s = score(name, a.address);
      if (s > best.s) best = { s, ip: a.address };
    }
  }
  return best.ip;
}

const phoneUrl = () => `http://${lanAddress()}:${cfg.phone.port}/?t=${cfg.phone.token}`;

function tokenOk(t) {
  const a = Buffer.from(String(t || ''));
  const b = Buffer.from(cfg.phone.token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function handlePhone(req, res) {
  const url = new URL(req.url, 'http://jot');
  const json = (code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
  };
  if (!tokenOk(url.searchParams.get('t'))) { res.writeHead(403); return res.end('Forbidden'); }

  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return fs.createReadStream(path.join(__dirname, 'phone.html')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/api/recent') {
    return json(200, store.list().slice(0, 8).map((n) => ({ title: n.title, modified: n.modified })));
  }
  if (req.method === 'POST' && url.pathname === '/api/note') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try {
        const note = store.create(JSON.parse(body).text);
        notify('Note from your phone', note.title);
        json(200, { ok: true, title: note.title });
      } catch (e) { json(400, { ok: false, error: e.message }); }
    });
    return;
  }
  json(404, { ok: false });
}

function startPhone() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer(handlePhone);
    srv.on('error', (e) => {
      notify('Phone capture could not start', e.message);
      phoneServer = null; refreshTray(); reject(e);
    });
    srv.listen(cfg.phone.port, '0.0.0.0', () => { phoneServer = srv; refreshTray(); resolve(); });
  });
}

function stopPhone() {
  if (phoneServer) phoneServer.close();
  phoneServer = null;
  refreshTray();
}

async function setPhone(on) {
  cfg.phone.enabled = !!on;
  store.saveConfig(cfg);
  if (on && !phoneServer) await startPhone().catch(() => {});
  if (!on) stopPhone();
  refreshTray();
  return phoneInfo();
}

async function phoneInfo() {
  if (!phoneServer) return { enabled: false };
  const url = phoneUrl();
  return { enabled: true, url, qr: await QRCode.toDataURL(url, { margin: 1, width: 240 }) };
}

// ---------- IPC ----------
function registerIpc() {
  ipcMain.handle('notes:list', (_e, q) => store.search(q || ''));
  ipcMain.handle('notes:create', (_e, text) => store.create(text));
  ipcMain.handle('notes:update', (_e, id, text) => store.update(id, text));
  ipcMain.handle('notes:delete', (_e, id) => store.remove(id));
  ipcMain.handle('app:info', async () => ({
    hotkeys: Object.fromEntries(Object.entries(cfg.hotkeys).map(([k, v]) => [k, pretty(v)])),
    notesDir: store.NOTES,
    phone: await phoneInfo(),
  }));
  ipcMain.handle('phone:set', (_e, on) => setPhone(on));
  ipcMain.on('capture:hide', () => captureWin && captureWin.hide());
  ipcMain.on('app:open', (_e, view) => openMain(view));
  ipcMain.on('app:folder', () => shell.openPath(store.NOTES));
  ipcMain.on('sel:save', () => selection.save());
  ipcMain.on('sel:edit', () => selection.edit());
  ipcMain.on('sel:hover', (_e, on) => selection.hover(on));
  ipcMain.on('sel:size', (_e, w, h) => selection.resize(Number(w), Number(h)));
}

// ---------- dev: screenshot both windows ----------
async function snapshot() {
  fs.mkdirSync(SNAPSHOT, { recursive: true });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (win, name) => {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(SNAPSHOT, name), img.toPNG());
  };
  await setPhone(true);
  openMain();
  await wait(1500);
  // Open the second note so the editor isn't empty in the screenshot.
  await mainWin.webContents.executeJavaScript(`(() => {
    const q = document.getElementById('q');
    for (const key of ['ArrowDown', 'Enter']) q.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  })()`);
  await wait(700);
  await shot(mainWin, 'main.png');
  mainWin.webContents.send('app:view', 'phone');
  await wait(800);
  await shot(mainWin, 'phone-dialog.png');
  showCapture();
  captureWin.webContents.executeJavaScript(`document.getElementById('t').value = 'Call the dentist Thursday #todo'`);
  await wait(800);
  await shot(captureWin, 'capture.png');
  console.log('[jot] snapshot url', phoneUrl());
  console.log('[jot] snapshots written to', SNAPSHOT);
  quitting = true;
  app.quit();
}
