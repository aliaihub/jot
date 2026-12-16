// Jot's icon (a yellow rounded square with three lines), drawn in code so no image files are needed.
// Used by the app for the tray/window icon and by scripts/make-icon.js for the installer icon.
function iconPixels(size, order = 'bgra') {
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
      if (order === 'rgba') { buf[i] = R; buf[i + 2] = B; } else { buf[i] = B; buf[i + 2] = R; }
      buf[i + 1] = G; buf[i + 3] = 0xff;
    }
  }
  return buf;
}

module.exports = { iconPixels };
