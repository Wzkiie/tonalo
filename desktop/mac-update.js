// macOS: the app is not notarized, so it can't replace itself. It asks GitHub for the newest release and opens the download in the browser.
const API = 'https://api.github.com/repos/Wzkiie/tonalo/releases/latest';
const FILES = 'https://github.com/Wzkiie/tonalo/releases/download/';

function newer(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

// The release as an update for this Mac, or null: not newer, or (a TV release, or still building) without an image for it
function pick(release, current, arch) {
  const m = /^v(\d+\.\d+\.\d+)$/.exec(String(release && release.tag_name));
  if (!m || !newer(m[1], current)) return null;
  const asset = (release.assets || []).find((a) => String(a.name).endsWith(`-mac-${arch}.dmg`));
  const url = String(asset && asset.browser_download_url);
  return url.startsWith(FILES) ? { version: m[1], url } : null;
}

async function find(app, net) {
  const res = await net.fetch(API, { headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit', signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error('GitHub: HTTP ' + res.status);
  return pick(await res.json(), app.getVersion(), app.runningUnderARM64Translation ? 'arm64' : process.arch);
}

module.exports = { find, pick };
