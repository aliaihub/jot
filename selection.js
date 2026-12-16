// Selection button: select text in any app and a small "Jot" pill appears next to it.
// One click saves the selection as a note; the pencil opens it in the quick-note popup to add a thought.
//
// Windows only. The work of watching the mouse and reading the selection is done by
// helper/JotSelect.cs, compiled on first run with the C# compiler that ships with Windows.
const { app, BrowserWindow, screen } = require('electron');
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const readline = require('readline');

const SRC = path.join(__dirname, 'helper', 'JotSelect.cs');
const FW = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const SHOW_MS = 4000; // how long the pill waits for a click

module.exports = function createSelection({ store, notify, preload, getCfg, prefillCapture }) {
  let helper = null;
  let bar = null;
  let hideTimer = null;
  let hovering = false;
  let busy = false;
  let wanted = false;
  let restarts = 0;
  let nextId = 1;
  const pending = new Map();

  const exePath = () => path.join(app.getPath('userData'), 'JotSelect.exe');

  // ---------- helper process ----------
  function compile() {
    const exe = exePath();
    try {
      if (fs.statSync(exe).mtimeMs >= fs.statSync(SRC).mtimeMs) return Promise.resolve(exe);
    } catch { /* not built yet */ }
    const args = ['/nologo', '/optimize', '/target:exe', `/out:${exe}`,
      '/r:System.Windows.Forms.dll',
      `/r:${path.join(FW, 'WPF', 'UIAutomationClient.dll')}`,
      `/r:${path.join(FW, 'WPF', 'UIAutomationTypes.dll')}`,
      `/r:${path.join(FW, 'WPF', 'WindowsBase.dll')}`,
      SRC];
    return new Promise((resolve, reject) => {
      execFile(path.join(FW, 'csc.exe'), args, { windowsHide: true }, (err, stdout) => {
        if (err) reject(new Error(String(stdout || err.message).trim().split('\n').slice(-3).join(' ')));
        else resolve(exe);
      });
    });
  }

  async function startHelper() {
    if (helper || process.platform !== 'win32') return;
    let exe;
    try { exe = await compile(); } catch (e) {
      console.warn('[jot] selection helper failed to build:', e.message);
      notify('Selection button unavailable', 'Jot could not build its Windows helper. Quick note and hotkeys still work.');
      return;
    }
    if (!wanted || helper) return;
    helper = spawn(exe, [String(process.pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    readline.createInterface({ input: helper.stdout }).on('line', onLine);
    helper.on('exit', () => {
      helper = null;
      for (const resolve of pending.values()) resolve({ text: '' });
      pending.clear();
      hide();
      if (wanted && restarts++ < 5) setTimeout(startHelper, 1500);
    });
  }

  function stopHelper() {
    if (!helper) return;
    try { helper.stdin.write('quit\n'); } catch { /* already gone */ }
    const h = helper;
    setTimeout(() => { try { h.kill(); } catch { /* gone */ } }, 500);
    helper = null;
  }

  function onLine(line) {
    let m;
    try { m = JSON.parse(line); } catch { return; }
    if (process.env.JOT_DEBUG) console.log('[jot] helper:', line.slice(0, 200));
    try {
      if (m.t === 'ready') restarts = 0;
      else if (m.t === 'down') onDown(m);
      else if (m.t === 'sel') onSelect(m);
      else if (m.t === 'text') {
        const resolve = pending.get(m.id);
        pending.delete(m.id);
        if (resolve) resolve(m);
      }
    } catch (e) { console.warn('[jot] selection:', e.stack || e.message); }
  }

  // Ask the helper for the selected text in the foreground app.
  function readSelection() {
    if (!helper) return Promise.resolve({ text: '' });
    const id = String(nextId++);
    return new Promise((resolve) => {
      pending.set(id, resolve);
      helper.stdin.write(`get ${id}\n`);
      setTimeout(() => { if (pending.delete(id)) resolve({ text: '' }); }, 4000);
    });
  }

  // ---------- the floating pill ----------
  function createBar() {
    bar = new BrowserWindow({
      width: 120, height: 46, show: false, frame: false, transparent: true, resizable: false,
      movable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
      minimizable: false, maximizable: false, fullscreenable: false, title: 'Jot selection',
      webPreferences: { preload, sandbox: true, contextIsolation: true },
    });
    bar.setAlwaysOnTop(true, 'pop-up-menu');
    bar.loadFile('selectbar.html');
  }

  const dip = (m) => screen.screenToDipPoint({ x: m.x, y: m.y });

  function inside(p) {
    if (!bar || !bar.isVisible()) return false;
    const b = bar.getBounds();
    return p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
  }

  function onDown(m) {
    if (!bar || !bar.isVisible() || busy) return;
    if (!inside(dip(m))) hide();
  }

  function onSelect(m) {
    const cfg = getCfg().selection;
    if (!cfg.enabled || busy) return;
    const ignore = (cfg.ignoreApps || []).map((a) => String(a).toLowerCase().replace(/\.exe$/, ''));
    if (ignore.includes(String(m.app || '').toLowerCase())) return;
    if (!bar) createBar();

    const p = dip(m);
    const { workArea: wa } = screen.getDisplayNearestPoint(p);
    const [w, h] = bar.getSize();
    // Just above the end of the selection, nudged inside the screen.
    let x = Math.round(p.x - 14);
    let y = Math.round(p.y - h - 10);
    if (y < wa.y) y = Math.round(p.y + 18);
    x = Math.max(wa.x, Math.min(x, wa.x + wa.width - w));
    y = Math.max(wa.y, Math.min(y, wa.y + wa.height - h));
    bar.setPosition(x, y);
    bar.webContents.send('sel:state', 'ready');
    bar.setAlwaysOnTop(true, 'pop-up-menu');
    bar.showInactive(); // never take focus away from the app holding the selection
    bar.moveTop();      // above other always-on-top windows too (sticky notes, video popouts)
    armHide(SHOW_MS);
    if (process.env.JOT_DEBUG) console.log('[jot] pill at', JSON.stringify(bar.getBounds()), 'visible', bar.isVisible(), 'from', JSON.stringify(p));
  }

  function armHide(ms) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (!hovering && !busy) hide(); }, ms);
  }

  function hide() {
    clearTimeout(hideTimer);
    if (bar && bar.isVisible()) bar.hide();
  }

  function sourceLine(m) {
    if (!getCfg().selection.addSource) return '';
    const title = String(m.title || '').trim() || String(m.app || '').trim();
    return title ? `\n\n— from ${title}` : '';
  }

  // action: 'save' (save right away) or 'edit' (open the quick-note popup with it)
  async function act(action) {
    if (busy) return;
    busy = true;
    if (bar) bar.webContents.send('sel:state', 'busy');
    try {
      const m = await readSelection();
      const text = String(m.text || '').replace(/\r\n/g, '\n').trim();
      if (!text) {
        // blocked: a terminal whose selection can't be read without sending Ctrl+C (which could stop a program).
        const state = m.blocked ? 'blocked' : 'empty';
        if (bar && bar.isVisible()) { bar.webContents.send('sel:state', state); busy = false; armHide(m.blocked ? 2600 : 1400); }
        else if (m.blocked) notify("Jot can't read this app's selection", 'Copy it with Ctrl+C, then press ' + 'Ctrl+Alt+V to save the clipboard.');
        else notify('Nothing selected', 'Select some text first, then try again.');
        return;
      }
      if (action === 'edit') {
        hide();
        prefillCapture(`${text}${sourceLine(m)}\n\n`);
      } else {
        const note = store.create(`${text}${sourceLine(m)}`);
        if (bar && bar.isVisible()) { bar.webContents.send('sel:state', 'saved'); busy = false; armHide(900); }
        else notify('Saved to Jot', note.title);
      }
    } catch (e) {
      notify('Jot could not save the selection', e.message);
      hide();
    } finally {
      busy = false;
    }
  }

  return {
    // Turn the feature on or off to match config.
    sync() {
      wanted = process.platform === 'win32' && !!getCfg().selection.enabled;
      if (wanted) startHelper();
      else { stopHelper(); hide(); }
    },
    available: process.platform === 'win32',
    running: () => !!helper,
    save: () => act('save'),
    edit: () => act('edit'),
    hover(on) { hovering = !!on; if (!on) armHide(1800); },
    resize(w, h) {
      if (!bar) return;
      const [cw, ch] = bar.getContentSize();
      w = Math.ceil(w); h = Math.ceil(h);
      if (w > 0 && h > 0 && (w !== cw || h !== ch)) bar.setContentSize(w, h);
    },
    // Save the selection of whatever app is in front: used by the hotkey (works for keyboard selections too).
    saveFromHotkey() {
      if (!helper) return notify('Selection saving is off', 'Turn on "Selection button" in the Jot tray menu.');
      hide();
      act('save');
    },
    stop() { wanted = false; stopHelper(); },
  };
};
