// The check for the links between the devices, in one go and without anybody's data:
//   node desktop/tools/link_check.js
//   node desktop/tools/link_check.js --keep   only starts the copy, to pair the iPhone app from the simulator with it by hand:
//                                             "restart" + Enter restarts it with its pairings, "quit" ends it and cleans up
// 1. tv/tools/logic_test.js: queue, accounts, link service. 2. The app as it is in the folder now, started from a copy in the
// temp folder with its own profile, port and name, plays against a made-up iPhone and a Jukebox guest (phone_test.js).
// It has no sound, touches neither the installed Tonalo nor desktop/web, and removes everything it made.
const { spawn, spawnSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const ROOT = path.join(__dirname, '..', '..'), DESK = path.join(ROOT, 'desktop');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tonalo-link-')), started = [];
function run(cmd, args, opts) { const c = spawn(cmd, args, { stdio: 'ignore', ...opts }); started.push(c); return c; }

async function evaluate(port, expression) {
  const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page');
  if (!t) return undefined;
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const d = await new Promise((r) => { ws.onmessage = (m) => r(JSON.parse(m.data)); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })); });
  ws.close();
  return d.result.result.value;
}
async function until(what, f) {
  const end = Date.now() + 25000;
  while (Date.now() < end) { try { if (await f()) return; } catch (e) { /* not up yet */ } await sleep(200); }
  throw new Error('gave up waiting: ' + what);
}

// The first two places are the same on all platforms, the third one may differ (a fix for one device). Only a warning: releasing is not this script's business
function versions() {
  const read = (...f) => fs.readFileSync(path.join(ROOT, ...f), 'utf8'), found = {
    'LG TV': [JSON.parse(read('tv', 'app', 'appinfo.json')).version],
    'Windows and Mac': [JSON.parse(read('desktop', 'package.json')).version],
    'iPhone and Watch': [...new Set([...read('ios', 'Tonalo.xcodeproj', 'project.pbxproj').matchAll(/MARKETING_VERSION = "?([\d.]+)/g)].map((m) => m[1]))],
  };
  const same = new Set(Object.values(found).flat().map((v) => v.split('.').slice(0, 2).join('.'))).size === 1;
  console.log((same ? 'VERSIONS: belong together' : 'VERSIONS: WARNING, the first two places differ') + ' (' + Object.entries(found).map(([k, v]) => k + ' ' + v.join('/')).join(', ') + ')');
}

(async () => {
  const keep = process.argv.includes('--keep');
  let bad = !keep && spawnSync(process.execPath, [path.join(ROOT, 'tv', 'tools', 'logic_test.js')], { stdio: 'inherit' }).status !== 0;
  // A copy, so that the version and desktop/web of whoever works there stay as they are
  const desk = path.join(tmp, 'desktop'), skip = new Set(['node_modules', 'dist', 'web', 'service', 'build']);
  fs.cpSync(DESK, desk, { recursive: true, filter: (f) => !(path.dirname(f) === DESK && skip.has(path.basename(f))) });
  for (const d of ['tv', 'assets', 'streamdeck']) fs.symlinkSync(path.join(ROOT, d), path.join(tmp, d), 'junction');
  fs.symlinkSync(path.join(DESK, 'node_modules'), path.join(desk, 'node_modules'), 'junction');
  if (spawnSync(process.execPath, [path.join(desk, 'tools', 'sync.js')], { stdio: ['ignore', 'ignore', 'inherit'] }).status !== 0) throw new Error('sync.js failed');
  // Its own name: a phone in the same Wi-Fi must not take it for the real one
  const main = path.join(desk, 'main.js');
  fs.writeFileSync(main, "require('os').hostname = () => 'Tonalo link check';\n" + fs.readFileSync(main, 'utf8'));

  const [mock, link, debug] = [await freePort(), await freePort(), await freePort()], url = `http://localhost:${mock}`;
  run(process.execPath, [path.join(ROOT, 'tv', 'tools', 'mock_server.js'), String(mock)]);
  const env = { ...process.env, TONALO_PORT: String(link) }; delete env.ELECTRON_RUN_AS_NODE;
  const start = () => run(require(path.join(DESK, 'node_modules', 'electron')), [desk, '--user-data-dir=' + path.join(tmp, 'profile'), '--remote-debugging-port=' + debug, '--mute-audio'], { env });
  let app = start();
  await until('login page', () => evaluate(debug, "!!document.querySelector('#login:not(.hidden)')"));
  await evaluate(debug, `document.querySelector('#in-url').value='${url}';document.querySelector('#in-user').value='demo';document.querySelector('#in-pass').value='demo';document.querySelector('#btn-login').click()`);
  await until('signed in', () => evaluate(debug, "!!document.querySelector('#login.hidden') && !!localStorage.getItem('nd.accounts')"));
  await until('link service', async () => (await (await fetch(`http://127.0.0.1:${link}/info`)).json()).app === 'tonalo');
  await sleep(1500);
  if (keep) {
    console.log(`READY: server ${url} (demo/demo), link port ${link}, debug port ${debug}. Type restart or quit`);
    for await (const line of require('readline').createInterface({ input: process.stdin })) {
      if (line.trim() === 'quit') break;
      if (line.trim() !== 'restart') continue;
      const gone = new Promise((r) => app.on('exit', r)); app.kill(); await gone; app = start();
      await until('link service', async () => (await (await fetch(`http://127.0.0.1:${link}/info`)).json()).app === 'tonalo');
      console.log('RESTARTED');
    }
    return false;
  }
  const test = run(process.execPath, [path.join(__dirname, 'phone_test.js'), 'pair', String(link), String(debug), url, path.join(tmp, 'pairing.json')], { stdio: 'inherit' });
  const timer = setTimeout(() => { console.log('FAIL  phone test took longer than two minutes'); test.kill(); }, 120000);
  if (await new Promise((r) => test.on('exit', r)) !== 0) bad = true;
  clearTimeout(timer);
  return bad;
})().catch((e) => { console.log('FAIL  ' + e.message); return true; }).then(async (bad) => {
  for (const c of started) if (c.exitCode === null) c.kill();
  await sleep(1200);
  for (const l of ['tv', 'assets', 'streamdeck']) { try { fs.unlinkSync(path.join(tmp, l)); } catch (e) { /* not made */ } }
  try { fs.unlinkSync(path.join(tmp, 'desktop', 'node_modules')); } catch (e) { /* not made */ }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  versions();
  console.log(bad ? 'LINKS: something is broken, see FAIL above' : 'LINKS: all fine');
  process.exit(bad ? 1 : 0);
});
