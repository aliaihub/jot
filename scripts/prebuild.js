// Prepares files the installer needs: the app icon and the precompiled selection helper.
// Run automatically by `npm run dist`.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { iconPixels } = require('../icon');
const { compileHelper } = require('../helper/build');

const BUILD = path.join(__dirname, '..', 'build');
fs.mkdirSync(BUILD, { recursive: true });

// --- icon.png (256x256), which electron-builder turns into the .ico ---
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size) {
  const px = iconPixels(size, 'rgba');
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
fs.writeFileSync(path.join(BUILD, 'icon.png'), png(256));
console.log('built build/icon.png');

// --- the `note` / `jot` commands for installed copies (they run on Jot's built-in Node runtime) ---
// Staged as copies: electron-builder leaves a file out of the app bundle if it's also an extra resource.
const ROOT = path.join(__dirname, '..');
const CLI = path.join(BUILD, 'cli');
fs.rmSync(CLI, { recursive: true, force: true });
fs.mkdirSync(path.join(CLI, 'bin'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'store.js'), path.join(CLI, 'store.js'));
fs.copyFileSync(path.join(ROOT, 'bin', 'note.js'), path.join(CLI, 'bin', 'note.js'));
for (const f of ['note.cmd', 'jot.cmd', 'path.ps1']) fs.copyFileSync(path.join(ROOT, 'installer', f), path.join(CLI, 'bin', f));
console.log('staged build/cli');

// --- JotSelect.exe, shipped precompiled so installed copies don't need to build it ---
compileHelper(path.join(BUILD, 'JotSelect.exe'))
  .then(() => console.log('built build/JotSelect.exe'))
  .catch((e) => { console.error('helper build failed:', e.message); process.exit(1); });
