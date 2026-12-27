// Plays the iPhone against a running Tonalo (Windows, Mac or the TV page in Electron): pairs, sends music, steers, restarts.
// The app must run with --remote-debugging-port, signed in to tv/tools/mock_server.js, and with its own profile and TONALO_PORT.
//   node desktop/tools/phone_test.js pair  <link port> <debug port> <mock url> <file>   pairs as own iPhone and as Jukebox guest, then checks all
//   node desktop/tools/phone_test.js check <link port> <debug port> <mock url> <file>   the same with the pairing from <file>, e.g. after an update
const crypto = require('crypto'), fs = require('fs'), http = require('http');
const [mode, port, debug, mock, file] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
function ok(name, good, more) { if (!good) bad++; console.log((good ? 'ok    ' : 'FAIL  ') + name + (good || more === undefined ? '' : '  -> ' + JSON.stringify(more))); }

function call(method, path, body, auth) {
  return new Promise((resolve) => {
    const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const r = http.request({ host: '127.0.0.1', port, method, path, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text), ...(auth ? { Authorization: typeof auth === 'string' ? auth : sign(auth, method, path, text) } : {}) } }, (res) => {
      let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => { let j = null; try { j = JSON.parse(s); } catch (e) { /* not JSON */ } resolve({ code: res.statusCode, j }); });
    });
    r.on('error', (e) => resolve({ code: 0, j: { error: e.message } }));
    r.setTimeout(9000, () => r.destroy(new Error('timeout')));
    r.end(text);
  });
}
function sign(who, method, path, text, at) {
  const t = Math.floor(at || Date.now() / 1000), nonce = crypto.randomBytes(12).toString('hex');
  return `Tonalo ${who.id}:${t}:${nonce}:` + crypto.createHmac('sha256', Buffer.from(who.key, 'hex')).update([method, path, t, nonce, text].join('\n')).digest('hex');
}

// ---------- the page of the app, to read the pairing code from the screen
async function page() {
  const t = (await (await fetch(`http://127.0.0.1:${debug}/json`)).json()).find((x) => x.type === 'page');
  const ws = new WebSocket(t.webSocketDebuggerUrl), wait = {}; let n = 0;
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (wait[d.id]) wait[d.id](d); };
  return { close: () => ws.close(), ev: async (expression) => {
    const d = await new Promise((r) => { wait[++n] = r; ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })); });
    return d.result.exceptionDetails ? 'ERR ' + d.result.exceptionDetails.exception.description : d.result.result.value;
  } };
}

async function pair(p, device, guest, tryWrong) {
  let r;
  for (let i = 0; i < 3; i++) { r = await call('POST', '/pair/start', { device, user: 'demo', guest }); if (r.code !== 429) break; await sleep(3200); }
  ok(device + ': pairing starts', r.code === 200, r);
  let code = '';
  for (let i = 0; i < 40 && !code; i++) { await sleep(100); code = await p.ev("(function(){var m=document.querySelector('.modal.pair-code');var x=m&&/(\\d[\\s\\d]{4,}\\d)/.exec(m.innerText);return x?x[1].replace(/\\s/g,''):''})()"); }
  ok(device + ': the app shows a six-digit code', /^\d{6}$/.test(code), code);
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const pub = ecdh.getPublicKey(), finish = (c) => call('POST', '/pair/finish', { device, pub: pub.toString('hex'), proof: crypto.createHmac('sha256', c).update(pub).digest('hex') });
  if (tryWrong) ok(device + ': a wrong code is refused', (r = await finish(code === '111111' ? '222222' : '111111')).code === 403, r);
  r = await finish(code);
  ok(device + ': the right code pairs', r.code === 200 && !!r.j.id, r);
  const key = crypto.createHmac('sha256', ecdh.computeSecret(Buffer.from(r.j.pub, 'hex'))).update('tonalo-pair\n' + code).digest('hex');
  await sleep(400);
  ok(device + ': the code is gone from the screen', !(await p.ev("!!document.querySelector('.modal.pair-code')")));
  return { id: r.j.id, key };
}

// ---------- /events: the state the phone shows
function listen(who) {
  const l = { state: null, n: 0, code: 0 };
  const r = http.get({ host: '127.0.0.1', port, path: '/events', headers: { Authorization: sign(who, 'GET', '/events', '') } }, (res) => {
    l.code = res.statusCode; let buf = '';
    res.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const s = buf.slice(0, i); buf = buf.slice(i + 2); if (s.startsWith('data: ')) { l.state = JSON.parse(s.slice(6)); l.n++; } } });
    res.on('error', () => {});
  });
  r.on('error', () => {}); l.close = () => r.destroy();
  l.until = async (f, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (l.state && f(l.state)) return true; } catch (e) { /* not there yet */ } await sleep(40); } return false; };
  return l;
}
function seal(who, use, v, format, aad) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', crypto.createHmac('sha256', Buffer.from(who.key, 'hex')).update(use).digest(), iv);
  c.setAAD(Buffer.from(aad || who.id)); return Buffer.concat([iv, c.update(JSON.stringify(v)), c.final(), c.getAuthTag()]).toString(format);
}
function open(who, box) {
  const raw = Buffer.from(box, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', crypto.createHmac('sha256', Buffer.from(who.key, 'hex')).update('tonalo-year').digest(), raw.subarray(0, 12));
  d.setAAD(Buffer.from(who.id + ':answer')); d.setAuthTag(raw.subarray(-16)); return JSON.parse(Buffer.concat([d.update(raw.subarray(12, -16)), d.final()]));
}

(async () => {
  const p = await page(), api = async (m, q) => (await (await fetch(`${mock}/rest/${m}.view?u=demo&p=demo&v=1.16.1&c=test&f=json${q || ''}`)).json())['subsonic-response'];
  const albums = (await api('getAlbumList2', '&type=newest&size=3')).albumList2.album, songs = [];
  for (const a of albums) songs.push(...(await api('getAlbum', '&id=' + a.id)).album.song);
  let r = await call('GET', '/info');
  ok('the device answers', r.code === 200 && r.j.app === 'tonalo', r);

  let own, guest;
  if (mode === 'pair') {
    ok('another account can not pair as own iPhone', (r = await call('POST', '/pair/start', { device: 'Test phone', user: 'somebody else' })).code === 409, r);
    own = await pair(p, 'Test phone', false, true); await sleep(3000);
    guest = await pair(p, 'Test guest', true, false);
    fs.writeFileSync(file, JSON.stringify({ own, guest }), { mode: 0o600 });
  } else ({ own, guest } = JSON.parse(fs.readFileSync(file, 'utf8')));
  const cmd = (c, who = own) => call('POST', '/command', c, who);

  // ---------- who may talk to it
  ok('nothing without a signature', (r = await call('POST', '/command', { cmd: 'toggle' })).code === 401, r);
  ok('nothing with a wrong key', (r = await cmd({ cmd: 'toggle' }, { id: own.id, key: '00'.repeat(32) })).code === 401, r);
  const text = '{"cmd":"nothing"}', once = sign(own, 'POST', '/command', text);
  const first = await call('POST', '/command', text, once), second = await call('POST', '/command', text, once);
  ok('a signed command works once, not twice', first.code === 200 && second.code === 401, [first, second]);
  r = await call('POST', '/command', text, sign(own, 'POST', '/command', text, Date.now() / 1000 - 900));
  ok('a wrong clock is told the time', r.code === 401 && r.j.error === 'clock' && r.j.now > 0, r);

  // ---------- music from the phone
  const ev = listen(own);
  ok('the phone gets the state', await ev.until((s) => s.user === 'demo'), ev.state || ev.code);
  await cmd({ cmd: 'play', songs: songs.slice(0, 6), index: 2, position: 30, context: { kind: 'album', name: albums[0].name, id: albums[0].id } });
  ok('the queue moves over with song and position', await ev.until((s) => s.active && s.playing && s.queue.length >= 6 && s.queue[s.index].id === songs[2].id && s.position >= 29 && s.position < 45), ev.state && [ev.state.index, ev.state.position, ev.state.playing]);
  ok('it really plays on', await (async () => { const a = await p.ev('Player.position()'); await sleep(1500); const b = await p.ev('Player.position()'); return b > a + 0.8; })());
  await cmd({ cmd: 'play-pause', playing: false }); ok('pause', await ev.until((s) => s.active && !s.playing), ev.state);
  await cmd({ cmd: 'toggle' }); ok('play', await ev.until((s) => s.playing));
  await cmd({ cmd: 'seek', position: 90 }); ok('seek', await ev.until((s) => s.position >= 89 && s.position < 100), ev.state.position);
  await cmd({ cmd: 'next' }); ok('next', await ev.until((s) => s.queue[s.index].id === songs[3].id));
  await cmd({ cmd: 'prev' }); ok('previous', await ev.until((s) => s.queue[s.index].id === songs[2].id), ev.state.index);
  await cmd({ cmd: 'jump', index: 5 }); ok('jump in the queue', await ev.until((s) => s.queue[s.index].id === songs[5].id));
  await cmd({ cmd: 'jump', index: 0 }); await ev.until((s) => s.queue[s.index].id === songs[0].id);
  await cmd({ cmd: 'playNext', songs: [songs[9]] }); ok('play next', await ev.until((s) => s.queue[s.index + 1].id === songs[9].id));
  await cmd({ cmd: 'enqueue', songs: [songs[10], songs[11]] }); ok('add to the queue', await ev.until((s) => s.queue.some((x) => x.id === songs[11].id)));
  await cmd({ cmd: 'upNext', songs: songs.slice(12, 15) }); ok('replace what comes next, "play next" stays', await ev.until((s) => s.queue[s.index].id === songs[0].id && s.queue[s.index + 1].id === songs[9].id && s.queue[s.index + 2].id === songs[12].id), ev.state.queue.map((x) => x.id));
  for (const m of ['all', 'one', 'off']) { await cmd({ cmd: 'repeat', mode: m }); ok('repeat ' + m, await ev.until((s) => s.repeat === m), ev.state.repeat); }
  await cmd({ cmd: 'shuffle', on: true }); ok('shuffle on', await ev.until((s) => !!s.shuffle)); await cmd({ cmd: 'shuffle', on: false }); ok('shuffle off', await ev.until((s) => !s.shuffle));
  const now = ev.state.queue[ev.state.index].id;
  await cmd({ cmd: 'star', id: now, on: true }); ok('heart from the phone', await ev.until((s) => !!s.queue[s.index].starred));
  await p.ev('Player.pause()'); ok('what is pressed in the app reaches the phone', await ev.until((s) => !s.playing)); await p.ev('Player.play()'); await ev.until((s) => s.playing);
  ok('odd commands do no harm', (await cmd({ cmd: 'play', songs: 'x' })).code === 200 && (await cmd({ cmd: 'jump', index: 'x' })).code === 200 && (await cmd({})).code === 200 && await (async () => { await sleep(400); return p.ev('!!Player.current()'); })());

  // ---------- Jukebox guest
  const gv = listen(guest);
  ok('a guest sees the state, but no user name', await gv.until((s) => s.jukebox && s.active) && !('user' in gv.state) && !('dj' in gv.state), gv.state && Object.keys(gv.state));
  for (const c of ['play', 'toggle', 'seek', 'jump', 'star', 'bookStop']) ok('a guest may not: ' + c, (r = await cmd({ cmd: c, songs: songs.slice(0, 1) }, guest)).code === 403, r);
  await cmd({ cmd: 'enqueue', songs: [songs[20]] }, guest); ok('a guest adds a song', await ev.until((s) => s.queue.some((x) => x.id === songs[20].id)));
  const before = ev.state.queue[ev.state.index].id; await cmd({ cmd: 'next' }, guest); ok('a guest skips', await ev.until((s) => s.queue[s.index].id !== before));
  ok('no DJ and no year for guests', (await call('POST', '/dj', { box: 'x' }, guest)).code === 403 && (await call('POST', '/year', { box: 'x' }, guest)).code === 403);
  gv.close();

  // ---------- DJ setup and year in music, both sealed
  r = await call('POST', '/dj', { box: seal(own, 'tonalo-dj', { provider: 'ollama', model: 'test', address: 'http://127.0.0.1:11435' }, 'hex') }, own);
  ok('the DJ setup arrives', r.code === 200 && r.j.dj === true, r);
  ok('a DJ setup with a foreign seal is refused', (r = await call('POST', '/dj', { box: seal({ id: own.id, key: '11'.repeat(32) }, 'tonalo-dj', { off: true }, 'hex') }, own)).code === 400, r);
  r = await call('POST', '/dj', { box: seal(own, 'tonalo-dj', { off: true }, 'hex') }, own); ok('the DJ setup goes away again', r.code === 200 && r.j.dj === false, r);
  r = await call('POST', '/year', { box: seal(own, 'tonalo-year', { op: 'days', from: 0 }, 'base64') }, own);
  let days = null; try { days = open(own, r.j.box); } catch (e) { days = String(e); }
  ok('the year in music answers', r.code === 200 && days && typeof days.days === 'object', [r.code, days]);

  // ---------- back to the phone, and on again after the connection was gone
  const at = ev.state; await cmd({ cmd: 'play-pause', playing: false });
  ok('song and position can go back to the phone', await ev.until((s) => !s.playing && s.queue.length > 0 && s.position >= 0) && !!at.queue[at.index].id);
  ev.close(); await sleep(300);
  const again = listen(own); ok('the phone connects again', await again.until((s) => s.active)); again.close();
  ok('the app lists both phones', /Test phone/.test(await p.ev('JSON.stringify(Link.phones())')) && /Test guest/.test(await p.ev('JSON.stringify(Link.phones())')));
  await p.ev('Player.pause()');
  p.close(); console.log(bad ? bad + ' failed' : 'all fine'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL  test stopped: ' + e.stack); process.exit(1); });
