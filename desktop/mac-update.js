// macOS: updates from GitHub, installed by the app itself. Squirrel (electron-updater) needs a signing identity that stays the same
// from version to version, the ad-hoc signed app has none. So: download the .dmg of the release, check it, put the new app in place
// of the old one and start it. Where that is not possible (no write access, started from the .dmg) the download opens in the browser.
const path = require('path'), crypto = require('crypto'), os = require('os');
const { execFile, execFileSync, spawn } = require('child_process');
const fs = require('original-fs'); // Electron's own fs takes app.asar for a folder

const API = 'https://api.github.com/repos/Wzkiie/tonalo/releases/latest';
const FILES = 'https://github.com/Wzkiie/tonalo/releases/download/';
const MAX = 600 * 1024 * 1024, STALL = 60000, TMP = 'tonalo-update-';

function newer(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

// The release as an update for this Mac, or null: not newer, or (a TV release, or still building) without an image for it
function pick(release, current, arch) {
  const m = /^v(\d+\.\d+\.\d+)$/.exec(String(release && release.tag_name));
  if (!m || !newer(m[1], current)) return null;
  const asset = (release.assets || []).find((a) => String(a.name).endsWith(`-mac-${arch}.dmg`) && (!a.state || a.state === 'uploaded'));
  const url = String(asset && asset.browser_download_url);
  if (!url.startsWith(FILES)) return null;
  const sum = /^sha256:([0-9a-f]{64})$/.exec(String(asset.digest));
  return { version: m[1], url, size: Number(asset.size) || 0, sha256: sum ? sum[1] : '' };
}

async function find(app, net) {
  const res = await net.fetch(API, { headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit', signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error('GitHub: HTTP ' + res.status);
  return pick(await res.json(), app.getVersion(), app.runningUnderARM64Translation ? 'arm64' : process.arch);
}

// ---------------- The app on the disk
function places(exe) {
  const m = /^(.+\.app)\/Contents\/MacOS\/[^/]+$/.exec(exe);
  if (!m) return null;
  const dir = path.dirname(m[1]), name = path.basename(m[1]);
  return { dir, app: m[1], fresh: path.join(dir, '.' + name + '.new'), old: path.join(dir, '.' + name + '.old') };
}

// Can this app be replaced where it is? Not on a mounted .dmg, not from the random place macOS starts downloaded apps in
function replaceable(exe) {
  const p = places(exe);
  if (!p || p.app.startsWith('/Volumes/') || p.app.includes('/AppTranslocation/')) return false;
  try { fs.accessSync(p.dir, fs.constants.W_OK); return true; } catch (e) { return false; }
}

const run = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, { timeout: 180000, maxBuffer: 1 << 20 }, (err, out, errOut) => {
  if (err) reject(new Error(path.basename(cmd) + ': ' + (String(errOut || err.message).trim().split('\n').pop() || 'failed'))); else resolve(String(out).trim());
}));
const info = (bundle, key) => run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', path.join(bundle, 'Contents', 'Info.plist')]);
const remove = (p) => fs.promises.rm(p, { recursive: true, force: true });

async function download(net, found, file, progress) {
  const stop = new AbortController();
  let timer = setTimeout(() => stop.abort(), STALL);
  const out = await fs.promises.open(file, 'wx', 0o600), hash = crypto.createHash('sha256');
  try {
    const res = await net.fetch(found.url, { credentials: 'omit', signal: stop.signal });
    if (!res.ok || !res.body) throw new Error('GitHub: HTTP ' + res.status);
    let got = 0, told = 0;
    for await (const part of res.body) {
      clearTimeout(timer); timer = setTimeout(() => stop.abort(), STALL);
      got += part.length;
      if (got > found.size) throw new Error('Download: wrong size');
      hash.update(part);
      await out.writeFile(part);
      if (Date.now() - told > 250) { told = Date.now(); progress(got / found.size * 100); }
    }
    if (got !== found.size) throw new Error('Download: incomplete');
    if (hash.digest('hex') !== found.sha256) throw new Error('Download: wrong checksum');
  } catch (e) { throw stop.signal.aborted ? new Error('Download: no answer from GitHub') : e; }
  finally { clearTimeout(timer); await out.close(); }
}

// Is it really this app in the new version, whole, and does it run on this macOS?
async function check(bundle, own, version) {
  if (await info(bundle, 'CFBundleIdentifier') !== await info(own, 'CFBundleIdentifier')) throw new Error('Update: not this app');
  if (await info(bundle, 'CFBundleShortVersionString') !== version) throw new Error('Update: wrong version');
  const min = await info(bundle, 'LSMinimumSystemVersion').catch(() => '0');
  if (newer(min, process.getSystemVersion())) throw new Error('Update: needs macOS ' + min);
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
}

// Loads the update and lays the checked new app next to the old one. After that only two renames are left
async function prepare(app, net, found, progress) {
  if (!found.sha256 || !found.size || found.size > MAX) throw new Error('Update: no checksum');
  const p = places(app.getPath('exe')), tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), TMP));
  const dmg = path.join(tmp, 'Tonalo.dmg'), mount = path.join(tmp, 'image');
  let mounted = false;
  try {
    await download(net, found, dmg, progress);
    await fs.promises.mkdir(mount);
    await run('/usr/bin/hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mount]);
    mounted = true;
    const name = (await fs.promises.readdir(mount)).find((n) => n.endsWith('.app'));
    if (!name) throw new Error('Update: no app in it');
    await remove(p.fresh);
    await run('/usr/bin/ditto', [path.join(mount, name), p.fresh]);
    await check(p.fresh, p.app, found.version);
  } catch (e) { await remove(p.fresh).catch(() => {}); throw e; }
  finally {
    // Only delete the folder once nothing is mounted in it any more
    if (mounted) mounted = await run('/usr/bin/hdiutil', ['detach', mount, '-force']).then(() => false, () => true);
    if (!mounted) await remove(tmp).catch(() => {});
  }
}

// Swaps old and new. If the second step fails the old app is back where it was
function swap(app) {
  const p = places(app.getPath('exe'));
  // Replaced by hand since the download, maybe with something newer: then that one stays
  const there = execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', path.join(p.app, 'Contents', 'Info.plist')], { stdio: ['ignore', 'pipe', 'ignore'] });
  if (String(there).trim() !== app.getVersion()) throw new Error('Update: the app was replaced in the meantime');
  let old = p.old;
  // What is left of an app that belonged to another user of this Mac can be moved, but not deleted
  try { fs.rmSync(old, { recursive: true, force: true }); } catch (e) { old += '-' + Date.now(); }
  fs.renameSync(p.app, old);
  try { fs.renameSync(p.fresh, p.app); } catch (e) { fs.renameSync(old, p.app); throw e; }
}

// Starts the app again as soon as this one is gone
function startAfterQuit(app) {
  const p = places(app.getPath('exe'));
  spawn('/bin/sh', ['-c', 'n=0; while kill -0 "$1" 2>/dev/null && [ $n -lt 150 ]; do sleep 0.2; n=$((n+1)); done; exec /usr/bin/open "$2"', 'sh', String(process.pid), p.app],
    { detached: true, stdio: 'ignore' }).unref();
}

// The replaced app stays until the new one has started: this is where it goes. And what an update left that was cut off by quitting
async function tidy(app) {
  const p = places(app.getPath('exe'));
  if (p && replaceable(app.getPath('exe'))) {
    const old = path.basename(p.old), names = await fs.promises.readdir(p.dir).catch(() => []);
    for (const n of names) if (n === old || n.startsWith(old + '-') || n === path.basename(p.fresh)) await remove(path.join(p.dir, n)).catch(() => {});
  }
  const tmp = os.tmpdir();
  for (const n of await fs.promises.readdir(tmp).catch(() => [])) {
    if (!n.startsWith(TMP)) continue;
    const dir = path.join(tmp, n), mount = path.join(dir, 'image');
    const mounted = () => { try { return fs.statSync(mount).dev !== fs.statSync(dir).dev; } catch (e) { return false; } };
    if (mounted()) await run('/usr/bin/hdiutil', ['detach', mount, '-force']).catch(() => {});
    if (!mounted()) await remove(dir).catch(() => {});
  }
}

module.exports = { find, pick, places, replaceable, prepare, swap, startAfterQuit, tidy };
