// Shared note storage. Used by the Electron app, the `note` CLI and the phone server.
// Notes are plain Markdown files, one per note, so any editor, sync tool or script can read them.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const ROOT = process.env.JOT_HOME || path.join(os.homedir(), 'Jot');
const NOTES = path.join(ROOT, 'notes');
const ATTACH = path.join(NOTES, 'attachments');
const TRASH = path.join(ROOT, 'trash');
const CONFIG = path.join(ROOT, 'config.json');

const DEFAULTS = {
  hotkeys: {
    capture: 'CommandOrControl+Alt+N',   // quick-capture popup from anywhere
    clipboard: 'CommandOrControl+Alt+V', // save whatever is on the clipboard as a note
    open: 'CommandOrControl+Alt+J',      // show / hide the full notes window
    selection: 'CommandOrControl+Alt+S', // save the text selected in the app in front (Windows)
  },
  // Select text anywhere and a small "Jot" button appears next to it (Windows).
  selection: { enabled: true, addSource: true, ignoreApps: [] },
  phone: { enabled: false, port: 47474, token: null },
};

function ensure() {
  fs.mkdirSync(NOTES, { recursive: true });
  fs.mkdirSync(TRASH, { recursive: true });
}

function saveConfig(cfg) {
  ensure();
  fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + '\n');
}

function loadConfig() {
  ensure();
  let raw = {};
  let existed = fs.existsSync(CONFIG);
  try { raw = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { existed = false; }
  const cfg = {
    ...DEFAULTS, ...raw,
    hotkeys: { ...DEFAULTS.hotkeys, ...(raw.hotkeys || {}) },
    phone: { ...DEFAULTS.phone, ...(raw.phone || {}) },
    selection: { ...DEFAULTS.selection, ...(raw.selection || {}) },
  };
  if (!cfg.phone.token) cfg.phone.token = crypto.randomBytes(12).toString('base64url');
  if (!existed || !raw.phone || !raw.phone.token || !raw.selection || !('selection' in (raw.hotkeys || {}))) saveConfig(cfg);
  return cfg;
}

const pad = (n) => String(n).padStart(2, '0');
function stamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function titleOf(text) {
  const line = String(text).split(/\r?\n/).find((l) => l.trim()) || '';
  return line.replace(/^#+\s*/, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '[image]').trim().slice(0, 120) || 'Untitled';
}

function slug(text) {
  return titleOf(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'note';
}

function safeId(id) {
  const base = path.basename(String(id));
  if (base !== id || !base.endsWith('.md')) throw new Error('bad note id');
  return base;
}

function read(id) {
  id = safeId(id);
  const file = path.join(NOTES, id);
  const text = fs.readFileSync(file, 'utf8');
  const st = fs.statSync(file);
  return { id, text, title: titleOf(text), modified: st.mtimeMs, created: st.birthtimeMs };
}

function list() {
  ensure();
  return fs.readdirSync(NOTES)
    .filter((f) => f.endsWith('.md'))
    .map((f) => { try { return read(f); } catch { return null; } })
    .filter(Boolean)
    .sort((a, b) => b.modified - a.modified);
}

// Every word must appear somewhere in the note (case-insensitive). Works for #tags too.
function search(q) {
  const terms = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  const all = list();
  if (!terms.length) return all;
  return all.filter((n) => {
    const t = n.text.toLowerCase();
    return terms.every((w) => t.includes(w));
  });
}

function uniqueName(dir, base, ext) {
  let name = base + ext;
  for (let i = 2; fs.existsSync(path.join(dir, name)); i++) name = `${base}-${i}${ext}`;
  return name;
}

function create(text) {
  ensure();
  text = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) throw new Error('empty note');
  const id = uniqueName(NOTES, `${stamp()}-${slug(text)}`, '.md');
  fs.writeFileSync(path.join(NOTES, id), text + '\n');
  return read(id);
}

function createImage(pngBuffer, caption = 'Clipboard image') {
  fs.mkdirSync(ATTACH, { recursive: true });
  const name = uniqueName(ATTACH, `${stamp()}-clipboard`, '.png');
  fs.writeFileSync(path.join(ATTACH, name), pngBuffer);
  return create(`${caption}\n\n![](attachments/${name})`);
}

function update(id, text) {
  id = safeId(id);
  fs.writeFileSync(path.join(NOTES, id), String(text ?? ''));
  return read(id);
}

// Deleting moves the file to the trash folder; nothing is ever destroyed.
function remove(id) {
  id = safeId(id);
  fs.renameSync(path.join(NOTES, id), path.join(TRASH, uniqueName(TRASH, id.slice(0, -3), '.md')));
}

module.exports = {
  ROOT, NOTES, TRASH, CONFIG,
  loadConfig, saveConfig, list, search, read, create, createImage, update, remove, titleOf,
};
