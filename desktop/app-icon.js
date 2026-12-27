// The app icon in the chosen accent colour, for as long as Tonalo runs: Dock, Windows taskbar and tray. Drawn here, no image files.
const { app, nativeImage } = require('electron');

const MAC = process.platform === 'darwin';
const BLUE = '#5b9dff', DARK = [18, 18, 18];
// The shapes of assets/icon-512.png: [centre x, top, bottom] of the bars
const BARS = [[138, 202, 310], [197, 160, 352], [256, 117, 394], [315, 170, 342], [374, 207, 304]];
const HEX = /^#[0-9a-f]{6}$/;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// Distance to a rounded box, negative inside
function box(x, y, cx, cy, hw, hh, r) {
  const dx = Math.abs(x - cx) - hw + r, dy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

// half: half the width of the tile on a 512 canvas
function bitmap(hex, size, half) {
  const buf = Buffer.alloc(size * size * 4), c = rgb(hex), u = 512 / size, k = 236 / half;
  const cover = (d) => Math.max(0, Math.min(1, 0.5 - d / u / k));
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const x = 256 + ((px + 0.5) * u - 256) * k, y = 256 + ((py + 0.5) * u - 256) * k;
    const a = cover(box(x, y, 256, 256, 236, 236, 105));
    if (!a) continue;
    let bar = 0;
    for (const [cx, top, end] of BARS) bar = Math.max(bar, cover(box(x, y, cx, (top + end) / 2, 18, (end - top) / 2, 18)));
    const i = (py * size + px) * 4;
    for (let n = 0; n < 3; n++) buf[i + n] = Math.round((c[2 - n] + (DARK[2 - n] - c[2 - n]) * bar) * a); // BGRA, premultiplied
    buf[i + 3] = Math.round(a * 255);
  }
  return buf;
}
const draw = (hex, size, half) => nativeImage.createFromBitmap(bitmap(hex, size, half), { width: size, height: size });

// load/save keep the colour, so the icon is right from the start and not only after the login
function setupIcon(getWin, fromUs, ipcMain, load, save) {
  let now = HEX.test(load()) ? load() : BLUE, painted = false;

  function paint() {
    // Never changed: the icon of the installed app is already right
    if (now === BLUE && !painted) return;
    painted = true;
    const w = getWin();
    try {
      // macOS leaves a margin around every icon, Windows does not
      if (MAC) { if (app.dock) app.dock.setIcon(draw(now, 512, 206)); return; }
      if (!w || w.isDestroyed()) return;
      w.setIcon(draw(now, 256, 250));
      // The window buttons lie on the frame, which has the same tint in accent.css (--black)
      w.setTitleBarOverlay({ color: frame(now), symbolColor: '#ffffff', height: 34 });
    } catch (_) { /* only an extra */ }
  }

  ipcMain.on('accent', (e, hex) => {
    if (!fromUs(e) || !HEX.test(hex) || hex === now) return;
    now = hex; save(hex); paint(); api.changed();
  });
  const api = { paint, tray: () => draw(now, 32, 250).resize({ width: 16, height: 16 }), frame: () => frame(now), changed() {} };
  return api;
}
function frame(hex) { return '#' + rgb(hex).map((n) => Math.round(n * 0.16).toString(16).padStart(2, '0')).join(''); }

module.exports = { setupIcon };
