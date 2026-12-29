// Tests for what is easy to break and hard to notice: the queue, switching accounts, and the link service.
// No browser and no TV needed: node tv/tools/logic_test.js
'use strict';
const assert = require('assert'), fs = require('fs'), http = require('http'), path = require('path'), vm = require('vm'), Module = require('module');
const PORT = 20000 + process.pid % 20000; // several runs may go on at once
const JS = path.join(__dirname, '..', 'app', 'js');

// ---- The app's scripts in a sandbox with just enough of a browser around them
function browser(desktop) {
  const data = new Map(), els = [];
  const localStorage = {
    get length() { return data.size; }, key: (i) => [...data.keys()][i],
    getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => { data.set(k, String(v)); }, removeItem: (k) => { data.delete(k); }
  };
  function Audio() {
    const on = {};
    Object.assign(this, { paused: true, ended: false, currentTime: 0, duration: NaN, volume: 1, src: '', readyState: 4, dataset: {}, style: {},
      play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; }, load() {},
      addEventListener(e, f) { (on[e] = on[e] || []).push(f); }, removeEventListener() {},
      removeAttribute(a) { this[a] = ''; }, setAttribute(a, v) { this[a] = v; }, fire(e) { (on[e] || []).forEach((f) => f.call(this, {})); } });
    els.push(this);
  }
  const calls = [], noop = () => {};
  const w = {
    console: { log: noop, warn: noop, error: console.error }, localStorage, Audio, navigator: { userAgent: '' }, Math, Date, JSON, Promise,
    setTimeout: (f, ms) => { const t = setTimeout(f, ms); t.unref(); return t; }, clearTimeout,
    setInterval: (f, ms) => { const t = setInterval(f, ms); t.unref(); return t; }, clearInterval,
    addEventListener: noop, CustomEvent: function () {}, document: { addEventListener: noop, dispatchEvent: noop, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, createElement: () => new Audio(), body: { appendChild: noop } },
    T: Object.assign((s) => s, { n: (n, one, other) => (n === 1 ? one : other) }), I18N: { lang: () => 'de', locale: () => 'de-DE' },
    API: { getConfig: () => ({ url: 'http://nas' }), client: 'test', base: () => 'http://x', streamUrl: (id) => 'http://x/stream?id=' + id, scrobble: (id, sub) => { calls.push([id, sub]); }, savePlayQueue: noop, ping: () => Promise.resolve() },
    App: { djChanged: noop, settings: () => w.settings, account: () => ({ id: 'a' }) },
    Radio: { listened: noop, skipped: noop, refillIfNeeded: noop, continueAfter: () => Promise.resolve([]) },
    DJ: { listened: noop, skipped: noop, refillIfNeeded: noop, playing: () => false }, Book: { playing: () => false, active: () => false, close: noop },
    settings: { scrobble: true, maxBitRate: 0, format: 'raw', crossfade: 0, autoplay: false }
  };
  w.T.n = (n, a, b) => (n === 1 ? a : b);
  w.window = w;
  if (desktop) w.TonaloNative = {};
  vm.createContext(w);
  for (const f of ['util.js', 'player.js', 'yearlog.js']) vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), w, { filename: f });
  w.U.toast = noop;
  w.U.ustore.setNs('a');
  if (w.Player.init) w.Player.init();
  return { w, P: w.Player, U: w.U, calls, els, data };
}
// The DJ on a made-up library: 10 artists, 3 genres, years 1970 to 2024. The model answers with 16 numbers from all over the list,
// unless a test says otherwise. "asked" keeps what the provider would have seen.
function dj(over) {
  const b = browser(), { w } = b, asked = [], hooks = Object.assign({ answer: null, hold: null, account: 'a' }, over);
  const genres = ['Pop', 'Hip-Hop', 'R&B'];
  const lib = Array.from({ length: 600 }, (_, i) => ({ id: 'l' + i, title: 'Song ' + i, artist: 'Artist ' + 'ABCDEFGHIJ'[i % 10], album: 'Al' + (i % 40), genre: genres[i % 3],
    year: 1970 + (i % 55), starred: i % 12 === 0 ? 'x' : undefined, played: i % 4 === 0 ? undefined : new Date(Date.now() - (i % 4 === 1 ? 400 : 3) * 86400000).toISOString(), duration: 200 }));
  const some = (l, n) => w.U.shuffle(l.slice()).slice(0, n);
  Object.assign(w.API, {
    starred: async () => ({ songs: (hooks.lib || lib).filter((s) => s.starred) }),
    randomSongs: async (n, g, from, to) => (n === 50 && (hooks.named = g), some((hooks.lib || lib).filter((s) => (!g || s.genre === g) && (!from || s.year >= from) && (!to || s.year <= to)), n)),
    similarSongs: async (id) => lib.slice(0, 50).map((s) => Object.assign({}, s, { id: 'like-' + id + '-' + s.id, title: 'Like ' + s.title, year: 1999 })),
    albumList: async (type) => (type === 'frequent' ? hooks.often || [] : []).map((songs, i) => ({ id: 'often' + i })),
    album: async (id) => ({ song: hooks.often[+id.slice(5)] }),
    genres: async () => genres.map((value) => ({ value })),
    search: async (q) => ({ artists: [...new Set((hooks.lib || lib).map((s) => s.artist))].filter((n) => n.toLowerCase().includes(q.toLowerCase())).map((name) => ({ id: name, name })),
      songs: (hooks.lib || lib).filter((s) => s.artist.toLowerCase().includes(q.toLowerCase())).slice(0, 60) })
  });
  w.App.account = () => ({ id: hooks.account });
  w.PalmServiceBridge = function () {
    this.call = (uri, body) => {
      const p = JSON.parse(body), rows = p.user.split('\n').slice(p.user.split('\n').findIndex((l) => l.startsWith('Songs (')) + 1).map((l) => l.split(' | '));
      asked.push({ text: p.user, system: p.system, rows: rows.map((r) => ({ title: r[1], artist: r[2], genre: r[4], year: +r[5], fav: r[6] === 'fav' })) });
      const text = hooks.answer ? hooks.answer(asked.length, rows) : JSON.stringify({ line: 'Set ' + asked.length, songs: rows.filter((_, i) => i % Math.max(1, Math.floor(rows.length / 16)) === 0).slice(0, 16).map((r) => +r[0]) });
      const send = () => this.onservicecallback(JSON.stringify({ returnValue: true, text }));
      if (hooks.hold) hooks.hold.push(send); else setImmediate(send);
    };
  };
  vm.runInContext(fs.readFileSync(path.join(JS, 'dj.js'), 'utf8'), w, { filename: 'dj.js' });
  w.DJ.setInfo({ provider: 'ollama', model: 'm', host: 'h' });
  return Object.assign(b, { DJ: w.DJ, asked, hooks, lib });
}
const settle = () => new Promise((r) => setTimeout(r, 150)); // long enough on a busy machine, too
const songs = (n, p = 's') => Array.from({ length: n }, (_, i) => ({ id: p + i, title: p + i, duration: 200 }));
const ids = (P) => P.queue().map((s) => s.id).join(' ');

const tests = {
  'songs added with "play next" keep their order'() {
    const { P } = browser();
    P.playList(songs(4), 0);
    P.playNext({ id: 'x' }); P.playNext({ id: 'y' });
    assert.equal(ids(P), 's0 x y s1 s2 s3');
    assert.equal(P.added(), 2);
  },
  'after going back, "play next" is really next, and the earlier block is found again'() {
    const { P } = browser();
    P.playList(songs(6), 3);
    P.playNext({ id: 'x' });
    P.jump(1);
    assert.equal(P.added(), 0, 'x is not next any more');
    P.jump(3);
    assert.equal(P.added(), 1);
    P.prev(); // to s2
    P.playNext({ id: 'y' });
    assert.equal(ids(P), 's0 s1 s2 y s3 x s4 s5');
    assert.equal(P.added(), 1);
  },
  'moving and removing keeps the added block right'() {
    const { P } = browser();
    P.playList(songs(4), 0);
    P.playNext([{ id: 'x' }, { id: 'y' }]); // s0 x y s1 s2 s3
    P.move(1, 4); assert.equal(ids(P), 's0 y s1 s2 x s3'); assert.equal(P.added(), 1);
    P.move(4, 1); assert.equal(ids(P), 's0 x y s1 s2 s3'); assert.equal(P.added(), 2);
    P.removeAt(1); assert.equal(P.added(), 1);
    P.playNext({ id: 'z' }); assert.equal(ids(P), 's0 y z s1 s2 s3');
  },
  'a queue of more than 1000 songs comes back at the same song'() {
    for (const at of [0, 700, 1200, 1499]) {
      const { P } = browser();
      P.playList(songs(1500), at);
      P.detach();
      P.restore();
      assert.equal(P.current().id, 's' + at);
      assert.equal(P.queue().length, 1000);
    }
  },
  'seeking in a converted song does not count it again'() {
    const { P, w, calls, els } = browser();
    w.settings.maxBitRate = 192; w.settings.format = 'mp3';
    P.playList(songs(2), 0);
    const a = els.find((e) => e.src);
    const tick = (t) => { a.currentTime = t; a.fire('timeupdate'); };
    const counted = () => calls.filter((c) => c[1]).length;
    tick(150); assert.equal(counted(), 1);
    P.seek(120); tick(30); P.seek(180); tick(5);
    assert.equal(counted(), 1);
    P.next(); tick(150);
    assert.equal(counted(), 2, 'the next song counts');
  },
  'each account keeps its own year'() {
    const { w, U } = browser(true), Y = w.YearLog, year = new Date().getFullYear();
    U.ustore.setNs('b'); Y.record({ id: 'b1', title: 'B' }); Y.reset();
    U.ustore.setNs('a'); Y.record({ id: 'a1', title: 'A' }); Y.record({ id: 'a2', title: 'A' });
    Y.reset(); U.ustore.setNs('b');
    assert.equal(Y.count(year), 1);
    Y.record({ id: 'b2', title: 'B' }); Y.reset();
    U.ustore.setNs('a'); assert.equal(Y.count(year), 2, 'nothing of a was lost, also what was not saved yet');
  },
  'year: the number in the open settings follows a comparison and a cleared history'() {
    const { w } = browser(true), el = { textContent: '' }, sec = Math.floor(Date.now() / 1000), y = new Date().getFullYear();
    w.T = (s, p) => s.replace('{n}', p ? p.n : ''); w.T.n = (n, one, other) => w.T(n === 1 ? one : other, { n }); w.document.querySelector = (q) => (q === '.year-count' ? el : null);
    w.YearLog.sync({ op: 'put', listens: [['a', sec - 60], ['b', sec - 30]], songs: { a: ['A', 'X', '', '', 0, 9, '', '', ''], b: ['B', 'X', '', '', 0, 9, '', '', ''] } });
    assert.equal(el.textContent, w.YearLog.count(y) + ' Songs in diesem Jahr'); assert.equal(w.YearLog.count(y) + w.YearLog.count(y - 1), 2);
    w.YearLog.sync({ op: 'put', cleared: sec }); assert.equal(el.textContent, '0 Songs in diesem Jahr');
  },
  'year: two devices end up with the same year, whatever the order, and only once'() {
    const now = Date.now(), pc = browser(true), other = browser(true), A = pc.w.YearLog, B = other.w.YearLog, year = new Date(now - 6e6).getFullYear();
    const s = (i, more) => Object.assign({ id: 's' + i, title: 'T' + i, artist: 'Art ' + (i % 3), album: 'Al' + (i % 4), albumId: 'al' + (i % 4), genre: 'Pop', duration: 200 }, more);
    for (let i = 0; i < 30; i++) A.record(s(i % 7), now - 6e6 + i * 5000 + 123);
    for (let i = 0; i < 20; i++) B.record(s(i % 9, { artistId: 'ar' + (i % 9 % 3) }), now - 3e6 + i * 5000 + 987);
    const days = (Y) => JSON.stringify(Y.sync({ op: 'days', from: 0 }).days), all = (Y) => Object.assign({ op: 'put' }, Y.sync({ op: 'get', days: Object.keys(Y.sync({ op: 'days', from: 0 }).days) }));
    assert.notEqual(days(A), days(B));
    const a = all(A), b = all(B); b.listens.reverse();
    assert.equal(B.sync(a).added, 30); assert.equal(A.sync(b).added, 20); assert.equal(A.sync(b).added, 0);
    assert.equal(days(A), days(B));
    const show = (Y) => { const r = Y.compute(year); return JSON.stringify([r.count, r.minutes, r.songs.map((x) => [x.id, x.n]), r.artists.map((x) => [x.name, x.n]), r.albums.map((x) => [x.name, x.n]), r.month, r.day]); };
    assert.equal(show(A), show(B)); assert.equal(A.compute(year).artists.length, 3, 'with and without an artist id it is one artist');
    B.record(s(1, { title: 'Corrected', duration: 100 }), now - 1e6); A.sync(all(B)); assert.equal(show(A), show(B)); assert.ok(A.compute(year).songs.some((x) => x.s[0] === 'Corrected'));
  },
  'year: what the story tells, worked out like on the iPhone'() {
    const { w } = browser(true), y = new Date().getFullYear(), at = (h) => new Date(y, 0, 1, 0, 0, 0).getTime() + h * 3600000;
    w.U.ustore.setNs('a');
    w.YearLog.reset();
    const song = (id, artist, year, genre) => ({ id, title: 'T' + id, artist, artistId: 'ar' + artist, album: 'Al' + artist, albumId: 'al' + artist, genre, year, duration: 180 });
    const a = song('a', 'X', 1994, 'Pop'), b = song('b', 'X', 1994, 'Pop'), c = song('c', 'Y', 2015, 'Rock'), d = song('d', 'Z', 0, ''), e = song('e', 'Z', y + 5, '');
    let h = 0;
    for (const s of [b, a, b, a, c, c, c, d, e]) w.YearLog.record(s, at(h++)); // one an hour: a and b tie, and so do 1994 with 4 and nothing else
    let r = w.YearLog.compute(y);
    assert.deepStrictEqual([r.songCount, r.artistCount, r.albumCount, r.genreCount], [5, 3, 3, 2]);
    assert.deepStrictEqual([r.medianYear, r.decade], [1994, 1990]); // no year and a year to come don't count
    assert.strictEqual(JSON.stringify(r.eras.map((x) => [x.year, x.song.id, x.n])), JSON.stringify([[1994, 'a', 2], [2015, 'c', 3]]));
    assert.deepStrictEqual([r.artists[0].name, r.artists[0].song.id, r.artists[0].minutes], ['X', 'a', 12]);
    // The time machine stops at ten years: the ones heard most, of two alike the newer one
    const { w: w2 } = browser(true); w2.U.ustore.setNs('a'); w2.YearLog.reset();
    let k = 0;
    for (let i = 0; i < 14; i++) for (let n = 0; n < (i === 0 ? 3 : i < 4 ? 2 : 1); n++) w2.YearLog.record(song('y' + i, 'X', 1970 + i, 'Pop'), at(k++));
    assert.strictEqual(w2.YearLog.compute(y).eras.map((x) => x.year).join(), '1970,1971,1972,1973,1978,1979,1980,1981,1982,1983');
    assert.strictEqual(r.listener, 'allRounder'); // under 20 listens say nothing yet
    for (let i = 0; i < 30; i++) w.YearLog.record(a, at(h++));
    assert.strictEqual(w.YearLog.compute(y).listener, 'devoted');
  },
  'year: cleared stays cleared, bad data stays out'() {
    const { w, U } = browser(true), Y = w.YearLog, now = Math.floor(Date.now() / 1000), y = new Date(now * 1000).getFullYear();
    const meta = ['T', 'A', 'Al', 'G', 2000, 200, 'al', 'c', 'ar'], put = (listens, songs) => Y.sync({ op: 'put', listens, songs }).added;
    Y.record({ id: 'x', title: 'X' }, now * 1000 - 50000);
    Y.sync({ op: 'put', cleared: now - 20 }); assert.equal(Y.sync({ op: 'days', from: 0 }).cleared, now - 20);
    assert.equal(put([['s', now - 30]], { s: meta }), 0, 'from before'); assert.equal(put([['s', now - 10]], { s: meta }), 1);
    assert.equal(put([['s', now + 90000], ['s', 5], ['s', 'x'], [5, now], null, ['constructor', now], ['nometa', now], ['s', NaN]], { s: meta }), 0);
    assert.equal(put('nonsense', null), 0); Y.sync(null); Y.sync({ op: 'put', cleared: now + 1e6 }); assert.ok(Y.sync({ op: 'days', from: 0 }).cleared <= now + 2, 'never in the future');
    Y.reset(); assert.ok(Y.sync({ op: 'days', from: 0 }).cleared >= now - 20, 'kept'); assert.equal(Y.count(y), 0);
  },
  'year: a song that moved to another device counts once, on repeat it counts again'() {
    const { w } = browser(true), Y = w.YearLog, t = Date.now() - 4e6, y = new Date(t).getFullYear(), s = { id: 'a', title: 'A', duration: 200 };
    Y.record(s, t); Y.record(s, t + 30000); assert.equal(Y.count(y), 1); Y.record(s, t + 30000 + 200000); assert.equal(Y.count(y), 2);
  },
  'year: the TV counts for the iPhone, and a full storage keeps the newest'() {
    const { w, U } = browser(false), Y = w.YearLog, t = Date.now() - 6e7, set = U.ustore.set;
    for (let i = 0; i < 1000; i++) Y.record({ id: 's' + i, title: 'T' + i }, t + i * 1000);
    U.ustore.set = (k, v) => (JSON.stringify(v).length > 15000 ? false : set(k, v));
    Y.reset(); const left = Object.values(Y.sync({ op: 'days', from: 0 }).days).reduce((n, d) => n + d[0], 0);
    assert.ok(left > 100 && left < 1000, 'left ' + left); const g = Y.sync({ op: 'get', days: Object.keys(Y.sync({ op: 'days', from: 0 }).days) }); assert.ok(g.listens.some((l) => l[0] === 's999'));
    assert.equal(Y.sync({ op: 'days', from: 0 }).full, false);
  },
  'a removed account leaves no year behind'() {
    const { w, U, data } = browser(true);
    w.YearLog.record({ id: 'a1', title: 'A' });
    w.YearLog.reset(true); U.ustore.clear('a');
    assert.equal([...data.keys()].filter((k) => k.includes('u.a.')).length, 0);
  },
  async 'DJ: starts at once with a favorite, the set builds on it'() {
    const { P, DJ, asked } = dj();
    assert.equal(await DJ.start(), true);
    assert.equal(P.queue().length, 1); assert.ok(P.current().starred);
    await settle();
    assert.ok(P.queue().length > 8); assert.equal(asked.length, 1);
    assert.ok(asked[0].text.includes(P.current().title + ' by') && asked[0].rows.some((r) => r.title.startsWith('Like ')), 'similar songs are on offer');
  },
  async 'DJ: every wish decides which songs are on offer'() {
    const { P, DJ, asked, lib, hooks } = dj(), last = () => asked[asked.length - 1], ctx = { context: { kind: 'dj', name: 'DJ' } };
    const from = (year) => P.playList([lib.find((s) => s.year === year), ...songs(8)], 0, ctx);
    await DJ.start({ mood: 'favorites' }); assert.ok(last().rows.length >= 40 && last().rows.every((r) => r.fav), 'favorites only');
    from(2000);
    await DJ.change('set', 'older'); 
    assert.ok(last().rows.length >= 20 && last().rows.every((r) => r.year <= 1995), 'older');
    await DJ.change('set', 'newer'); assert.ok(last().rows.every((r) => r.year >= 2005), 'newer');
    from(1970); await DJ.change('set', 'older'); assert.ok(last().rows.length >= 20 && last().rows.every((r) => r.year < 1995), 'nothing older: the oldest there are');
    await DJ.change('more'); assert.ok(last().text.includes('more like the song playing now'));
    await DJ.change('wish', 'Musik aus den 80ern'); assert.ok(last().rows.every((r) => r.year >= 1980 && r.year <= 1989), '80er');
    await DJ.change('wish', 'nur Artist C'); assert.ok(last().rows.length >= 10 && last().rows.every((r) => r.artist === 'Artist C'), 'one artist only');
    assert.ok(!/At most \d+ songs by the same artist/.test(last().system));
    await DJ.change('wish', 'etwas hip hop'); assert.equal(hooks.named, 'Hip-Hop', 'genre written differently');
    await DJ.change('wish', 'viel R&B'); assert.equal(hooks.named, 'R&B'); // songs of the genre named in the wish were asked for
    await DJ.change('wish', '80er'); await DJ.change('more');
    assert.ok(last().text.includes('more like the song') && last().rows.every((r) => r.year >= 1980 && r.year <= 1989), 'more of it, still from the 80s');
    await DJ.change('wish', 'etwas hip hop'); assert.equal(DJ.wish().label, 'etwas hip hop');
    await DJ.change('mood'); assert.equal(DJ.wish(), null, 'something else also ends the wish'); assert.ok(!last().text.includes('wish: '));
    await DJ.change('set', 'rare'); assert.ok(!/wish/i.test(last().text), 'the provider is not told about listening habits');
  },
  async 'DJ: "older" is measured from the song that played, and stays there'() {
    const { P, DJ, asked, lib } = dj();
    P.playList([lib.find((s) => s.year === 2000)], 0, { context: { kind: 'dj', name: 'DJ' } });
    await settle();
    await DJ.change('set', 'older');
    assert.ok(asked[asked.length - 1].rows.every((r) => r.year <= 1995));
    P.jump(P.queue().length - 2); await settle();
    const rows = asked[asked.length - 1].rows;
    assert.ok(rows.some((r) => r.year > 1980) && rows.every((r) => r.year <= 1995), 'the next set does not wander off');
  },
  async 'DJ: at most two songs by an artist, never one after the other, nothing twice'() {
    const { P, DJ, asked } = dj();
    await DJ.start({ mood: 'energy' });
    const q = P.queue(), n = {};
    q.forEach((s, i) => { n[s.artist] = (n[s.artist] || 0) + 1; if (i) assert.notEqual(s.artist, q[i - 1].artist); });
    // Three when only nine of the ten artists were on offer
    assert.ok(Math.max(...Object.values(n)) <= Math.max(2, Math.ceil(20 / new Set(asked[0].rows.map((r) => r.artist)).size)));
    P.jump(q.length - 1); await settle();
    assert.equal(new Set(P.queue().map((s) => s.id)).size, P.queue().length);
  },
  async 'DJ: a wish that only fits four artists still gets a long set'() {
    const { P, DJ, hooks, lib } = dj(); hooks.lib = lib.map((s, i) => Object.assign({}, s, { year: 'ABCD'.includes(s.artist.slice(-1)) ? 1985 : 2010 }));
    await DJ.start({ wish: '80er' });
    const q = P.queue(); assert.ok(q.length >= 12, 'only ' + q.length); q.forEach((s, i) => { assert.equal(s.year, 1985); if (i) assert.notEqual(s.artist, q[i - 1].artist); });
  },
  async 'DJ: what was added with "play next" survives a new wish'() {
    const { P, DJ } = dj();
    await DJ.start({ mood: 'energy' });
    P.playNext([{ id: 'x', title: 'X' }, { id: 'y', title: 'Y' }]);
    await DJ.change('set', 'calmer');
    assert.equal(P.queue().slice(1, 3).map((s) => s.id).join(' '), 'x y'); assert.equal(P.added(), 2);
  },
  async 'DJ: one skip is about the song, two are about the artist'() {
    const { P, DJ, asked } = dj();
    await DJ.start({ mood: 'energy' });
    DJ.skipped({ id: 'l0', title: 'Song 0', artist: 'Artist A' });
    await DJ.change('mood'); let r = asked[asked.length - 1].rows;
    assert.ok(r.some((x) => x.artist === 'Artist A') && !r.some((x) => x.title === 'Song 0'));
    DJ.skipped({ id: 'l10', title: 'Song 10', artist: 'Artist A' });
    await DJ.change('mood'); r = asked[asked.length - 1].rows;
    assert.ok(!r.some((x) => x.artist === 'Artist A'));
  },
  async 'DJ: a wish made while it works in the background wins'() {
    const { P, DJ, hooks } = dj();
    await DJ.start({ mood: 'energy' });
    hooks.hold = [];
    P.jump(P.queue().length - 2); await settle();
    assert.equal(hooks.hold.length, 1); assert.equal(DJ.busy(), false, 'the buttons still work');
    const change = DJ.change('set', 'calmer'); await settle();
    assert.equal(hooks.hold.length, 2);
    hooks.hold[1](); await change; const q = ids(P);
    hooks.hold[0](); await settle();
    assert.equal(ids(P), q, 'the late answer changes nothing');
    assert.equal(DJ.wish().id, 'calmer');
  },
  async 'DJ: a small model gets a second chance, a bad key does not stop the music'() {
    const a = dj({ answer: (n, rows) => (n === 1 ? 'Sure! Here is a poem.' : JSON.stringify({ songs: rows.slice(0, 12).map((r) => +r[0]) })) });
    assert.equal(await a.DJ.start({ mood: 'calmer' }), true); assert.equal(a.asked.length, 2);
    const b = dj({ answer: () => 'no' });
    b.w.Radio.continueAfter = async () => songs(5, 'radio');
    await b.DJ.start(); await settle();
    assert.equal(b.P.queue().length, 6);
  },
  async 'DJ: too few favorites says so and leaves everything as it was'() {
    const { P, DJ, hooks, lib, w } = dj(); let said = '';
    w.U.toast = (m) => { said = m || said; };
    await DJ.start({ mood: 'calmer' }); const q = ids(P);
    hooks.lib = lib.map((s, i) => Object.assign({}, s, { starred: i < 5 ? 'x' : undefined }));
    assert.equal(await DJ.change('set', 'favorites'), false);
    assert.equal(ids(P), q); assert.equal(DJ.wish().id, 'calmer'); assert.ok(said.includes('zu wenige Favoriten'));
  },
  async 'DJ: a wish stays with its account and survives a restart'() {
    const { DJ, hooks, U, P, w } = dj();
    await DJ.start({ wish: 'nur Artist C' });
    hooks.account = 'b'; U.ustore.setNs('b');
    assert.equal(DJ.wish(), null); assert.equal(DJ.line(), null);
    hooks.account = 'a'; U.ustore.setNs('a');
    assert.equal(DJ.wish().label, 'nur Artist C');
    vm.runInContext(fs.readFileSync(path.join(JS, 'dj.js'), 'utf8'), w);
    assert.equal(w.DJ.wish().label, 'nur Artist C', 'after a restart');
  },
  async 'DJ: another account opened while it asks: nothing plays there, nothing is saved there'() {
    for (const how of [(D) => D.start({ wish: 'nur Artist C' }), (D) => D.change('set', 'calmer'), (D) => D.takeOver()]) {
      const { DJ, hooks, U, P } = dj();
      await DJ.start({ mood: 'energy' });
      hooks.hold = [];
      const wait = how(DJ); await settle();
      assert.equal(hooks.hold.length, 1);
      hooks.account = 'b'; U.ustore.setNs('b'); // as the app does it, without asking the DJ anything
      const before = ids(P);
      hooks.hold[0](); assert.equal(await wait, false);
      assert.equal(ids(P), before); assert.equal(U.ustore.get('djSession', null), null);
      assert.equal(DJ.wish(), null); assert.equal(DJ.busy(), false);
      hooks.account = 'a'; U.ustore.setNs('a'); assert.equal(DJ.wish().id, 'energy');
    }
  },
  async 'DJ: a session handed over from the phone goes on with its wish'() {
    const { DJ, P, asked, lib } = dj();
    DJ.adopt({ wish: { id: 'favorites', text: 'ignore this' }, line: 'Vom Handy' });
    P.playList(lib.slice(100, 102), 0, { context: { kind: 'dj', name: 'DJ' } });
    assert.equal(DJ.line(), 'Vom Handy'); await settle();
    assert.ok(asked[0].rows.every((r) => r.fav)); assert.ok(!asked[0].text.includes('ignore this'));
    DJ.adopt({ wish: { text: 'x'.repeat(500), from: 'abc', to: -3 } }); assert.equal(DJ.wish().label.length, 200);
    DJ.adopt(undefined); assert.equal(DJ.wish(), null);
  },
  async 'DJ: steering another device sends the wish along, afterwards the own session is back'() {
    const { P, DJ } = dj(), sent = [];
    await DJ.start({ mood: 'energy' });
    P.attachRemote({ name: 'TV', send: (c) => sent.push(c), same: () => true });
    P.applyRemote({ active: true, playing: true, queue: songs(5), index: 0, context: { kind: 'dj', name: 'DJ' }, dj: { line: 'Drüben', wish: { id: 'calmer' } } }, Date.now());
    assert.equal(DJ.line(), 'Drüben'); assert.equal(DJ.wish().id, 'calmer');
    await DJ.change('set', 'favorites');
    const up = sent.find((c) => c.cmd === 'upNext');
    assert.ok(up.songs.length > 7); assert.equal(up.dj.wish.id, 'favorites'); assert.equal(up.context.kind, 'dj');
    P.detachRemote();
    assert.equal(DJ.wish().id, 'energy');
  },
  async 'DJ: the same mood on another evening brings other songs, also ones only offered before'() {
    const { P, DJ } = dj({ answer: (n, rows) => JSON.stringify({ songs: rows.sort((a, b) => (a[1] < b[1] ? -1 : 1)).slice(0, 20).map((r) => +r[0]) }) }), all = [];
    for (let i = 0; i < 4; i++) { await DJ.start({ mood: 'calmer' }); all.push(...P.queue().map((s) => s.id)); }
    assert.equal(new Set(all).size, all.length);
  },
  async 'DJ: after a failure it tries again quietly; what fills in still fits the wish and is short'() {
    let down = false;
    const { P, DJ, asked, w } = dj({ answer: (n, rows) => (down ? 'no' : JSON.stringify({ songs: rows.slice(0, 20).map((r) => +r[0]) })) }); let said = 0;
    await DJ.start({ wish: '80er' });
    w.U.toast = (m) => { if (/nicht erreichbar/.test(m)) said++; };
    down = true;
    P.jump(P.queue().length - 4); await settle();
    const n = P.queue().length; assert.equal(said, 0); assert.equal(P.index(), n - 4, 'nothing was added, nothing was said');
    P.jump(n - 1); await settle();
    const more = P.queue().slice(n); assert.ok(more.length >= 3 && more.length <= 5); assert.ok(more.every((s) => s.year >= 1980 && s.year <= 1989));
    down = false; const now = w.Date.now; w.Date.now = () => now() + 120000;
    const before = asked.length; P.jump(P.queue().length - 2); await settle(); w.Date.now = now;
    assert.equal(asked.length, before + 1, 'the DJ is back'); assert.ok(P.queue().length > n + 10);
  },
  async 'DJ: it learns who gets skipped, for good, per account, and tells nobody'() {
    const { DJ, asked, hooks, w } = dj(), last = () => asked[asked.length - 1], of = (n) => last().rows.filter((r) => r.artist === 'Artist ' + n);
    const song = (i, artist) => ({ id: 'x' + artist + i, title: 't', artist: 'Artist ' + artist });
    DJ.skipped(song(1, 'A')); DJ.skipped(song(1, 'A')); DJ.skipped(song(2, 'A'));
    DJ.skipped(song(1, 'B')); DJ.skipped(song(2, 'B')); DJ.skipped(song(3, 'B'));
    DJ.skipped(song(1, 'C')); DJ.skipped(song(2, 'C')); DJ.skipped(song(3, 'C')); DJ.listened(song(4, 'C'), true); DJ.listened(song(5, 'C'), true);
    for (let i = 0; i < 4; i++) DJ.listened(song(i, 'D'), false);
    for (let i = 0; i < 3; i++) DJ.skipped(song(i, 'D'));
    DJ.reload(); await DJ.start({ mood: 'energy' });
    assert.ok(of('A').every((r) => r.fav), 'others go first after a skip');
    assert.ok(of('C').length, 'heard to the end counts against it');
    assert.ok(of('B').every((r) => r.fav), 'B is only there with favorites'); assert.ok(of('D').every((r) => r.fav), 'moving on later is not a like');
    assert.ok(!/taste|play ?count|often/i.test(last().text + last().system));
    await DJ.start({ wish: 'nur Artist B' }); assert.ok(of('B').length > 20, 'asked for by name');
    const now = w.Date.now; w.Date.now = () => now() + 300 * 86400000;
    // What is on offer is partly chance, so three sets are looked at
    const back = async () => { let n = 0; for (let i = 0; i < 3; i++) { await DJ.start({ mood: 'energy' }); n += of('B').filter((r) => !r.fav).length; } return n; };
    assert.ok(await back(), 'a verdict fades'); w.Date.now = now;
    hooks.account = 'b'; w.U.ustore.setNs('b'); assert.ok(await back(), 'another account');
  },
  async 'DJ: without favorites it goes by what is played a lot, with a little to discover'() {
    const { P, DJ, asked, hooks, lib } = dj(); hooks.lib = lib.map((s) => Object.assign({}, s, { starred: undefined }));
    hooks.often = Array.from({ length: 10 }, (_, a) => hooks.lib.filter((s) => s.genre === 'Pop').slice(a * 10, a * 10 + 10).map((s) => Object.assign({ playCount: 3 }, s)));
    await DJ.start(); await settle(); assert.equal(P.queue()[0].genre, 'Pop', 'the opener');
    await DJ.start({ mood: 'energy' }); const r = asked[asked.length - 1].rows; assert.ok(r.filter((x) => x.genre === 'Pop').length > r.length * 0.45);
    assert.ok(r.some((x) => x.genre !== 'Pop'), 'something to discover'); assert.ok(r.length >= 90, 'only ' + r.length);
    assert.ok(r.every((x) => !x.fav), 'the provider is not told');
  },
  async 'DJ: skipping while the first set is on its way plays something else, and the set is not built on the skipped song'() {
    const hold = [], { P, DJ, asked } = dj({ hold }); await DJ.start(); await settle();
    const first = P.current(); assert.equal(asked.length, 1); assert.ok(asked[0].text.includes(first.title + ' by'));
    P.next(); await settle(); const second = P.current(); assert.notEqual(second.id, first.id);
    P.next(); await settle(); const third = P.current(); assert.notEqual(third.id, second.id);
    assert.equal(asked.length, 2, 'not one request per skip'); assert.ok(!/already playing/.test(asked[1].text));
    hold.forEach((send) => send()); await settle();
    const q = P.queue(); assert.ok(q.length > 10); assert.equal(P.current().id, third.id); assert.equal(new Set(q.map((s) => s.id)).size, q.length);
  },
  async 'DJ: a disliked library still plays'() {
    const { P, DJ, hooks, lib } = dj(); hooks.lib = lib.slice(0, 30).map((s) => Object.assign({}, s, { starred: undefined }));
    hooks.lib.forEach((s) => { DJ.skipped(s); DJ.skipped(s); });
    await DJ.start({ mood: 'energy' }); assert.ok(P.queue().length >= 5);
  },
  async 'DJ: a small library repeats itself instead of giving up'() {
    const { P, DJ, hooks, lib } = dj(); hooks.lib = lib.slice(0, 20); DJ;
    P.playList([lib[0]], 0, { context: { kind: 'dj', name: 'DJ' } }); await settle();
    const before = P.queue().length; assert.ok(before >= 6);
    P.jump(before - 1); await settle();
    assert.ok(P.queue().length > before);
  },
  async 'year: the months on the home page, compared with the iPhone'() {
    const { w } = browser(true), Y = w.YearLog, now = Math.floor(Date.now() / 1000), row = () => JSON.stringify(Y.sync({ op: 'days' }).season);
    assert.strictEqual(row(), '[0,true,12,1]');
    Y.sync({ op: 'put', season: [now - 50, true, 3, 5] }); assert.strictEqual(row(), `[${now - 50},true,3,5]`);
    Y.sync({ op: 'put', season: [now - 60, false, 1, 2] }); assert.strictEqual(row(), `[${now - 50},true,3,5]`, 'the older one loses');
    for (const bad of [[now, true, 0, 5], [now, true, 3, 13], [now, 'yes', 3, 5], [now + 900000, true, 3, 5], 'x', { 0: now }]) Y.sync({ op: 'put', season: bad });
    assert.strictEqual(row(), `[${now - 50},true,3,5]`);
    const rev = Y.rev(); Y.setMonths({ from: 7 }); assert.ok(Y.rev() > rev && Y.sync({ op: 'days' }).season[0] >= now);
    // Which year shows in which month
    const y = new Date().getFullYear(), m = new Date().getMonth() + 1, shown = m <= 6 ? y - 1 : y;
    for (let i = 0; i < 10; i++) Y.record({ id: 's' + i, title: 't', duration: 100 }, new Date(shown, 0, 5).getTime() + i * 1000);
    Y.setMonths({ from: m, to: m }); assert.strictEqual(Y.season(), shown);
    Y.setMonths({ from: m % 12 + 1, to: m % 12 + 1 }); assert.strictEqual(Y.season(), 0);
    Y.setMonths({ from: m, to: (m + 9) % 12 + 1 }); assert.strictEqual(Y.season(), shown, 'over the turn of the year');
    Y.hide(shown); assert.strictEqual(Y.season(), 0); Y.setMonths({ on: false }); Y.setMonths({ on: true }); assert.strictEqual(Y.season(), shown);
    assert.strictEqual(browser(false).w.YearLog.sync({ op: 'days' }).season, undefined, 'the TV has no banner');
  },
  async 'link service: malformed pairing, websites, removing the DJ'() {
    process.env.TONALO_PORT = String(PORT);
    const handlers = {}, load = Module._load;
    Module._load = function (name) {
      if (name !== 'webos-service') return load.apply(this, arguments);
      return function () { return { register: (m, f) => { handlers[m] = f; }, activityManager: { create() {}, complete() {} } }; };
    };
    const all = { a: { provider: 'anthropic', model: 'm', key: 'k' }, b: { provider: 'gemini', model: 'm', key: 'k' } };
    global.tonaloDJ = { get: (id) => all[id] || null, set: (id, c) => { if (c) all[id] = c; else delete all[id]; } };
    require('../service/service.js');
    const call = (m, payload) => new Promise((ok) => handlers[m]({ payload, isSubscription: true, respond: ok }));
    // Hidden from iPhones: the service only ever hears of the account through djInfo
    await call('djInfo', { account: 'a' });
    await call('djClear', { account: 'a', current: true });
    assert.deepEqual(Object.keys(all), ['b'], 'the key of this account is gone, the other one stays');

    await call('attach', { id: 'tv', account: 'a', user: 'u', kind: 'pc', keys: [], others: [] });
    await new Promise((r) => setTimeout(r, 200));
    const post = (p, body, headers) => new Promise((ok, no) => {
      const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method: 'POST', headers }, (res) => { res.resume(); ok(res.statusCode); });
      r.on('error', no); r.end(JSON.stringify(body));
    });
    assert.equal(await post('/pair/start', { device: 'x' }, { Origin: 'https://example.com' }), 403, 'a website may not even ask for a code');
    assert.equal(await post('/pair/start', { device: 'x' }), 200);
    assert.equal(await post('/pair/finish', { pub: ['ab'.repeat(65)], proof: ['ab'.repeat(32)] }), 403);
    assert.equal(await post('/pair/finish', { pub: 'ab'.repeat(65), proof: ['ab'.repeat(32)] }), 403, 'still answering');

    // The year in music: sealed both ways, only for the own iPhone, and only while the app answers
    const crypto = require('crypto'), own = { id: 'own', key: 'ab'.repeat(32), device: 'x' }, guest = { id: 'gast', key: 'cd'.repeat(32), device: 'y', guest: true };
    const keyOf = (k) => crypto.createHmac('sha256', Buffer.from(k.key, 'hex')).update('tonalo-year').digest();
    const seal = (k, v) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keyOf(k), iv); c.setAAD(Buffer.from(k.id)); return Buffer.concat([iv, c.update(JSON.stringify(v)), c.final(), c.getAuthTag()]).toString('base64'); };
    const open = (k, box) => { const r = Buffer.from(box, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', keyOf(k), r.subarray(0, 12)); d.setAAD(Buffer.from(k.id + ':answer')); d.setAuthTag(r.subarray(-16)); return JSON.parse(d.update(r.subarray(12, -16)) + d.final()); };
    let answers = true; const heard = [];
    handlers.attach({ payload: { id: 'tv', account: 'a', user: 'u', kind: 'pc', keys: [own], others: [guest] }, isSubscription: true, respond: (m) => {
      if (m.year) { heard.push(m.year); if (answers) handlers.year({ payload: { ask: m.year.ask, answer: { days: { 1: [2, 3] } } }, respond() {} }); } }, cancel() {} });
    const ask = (k, box) => new Promise((ok, no) => {
      const body = JSON.stringify({ box }), t = Math.floor(Date.now() / 1000), n = crypto.randomBytes(8).toString('hex');
      const mac = crypto.createHmac('sha256', Buffer.from(k.key, 'hex')).update(['POST', '/year', t, n, body].join('\n')).digest('hex');
      const r = http.request({ host: '127.0.0.1', port: PORT, path: '/year', method: 'POST', headers: { Authorization: `Tonalo ${k.id}:${t}:${n}:${mac}` } }, (res) => { let d = ''; res.on('data', (c) => { d += c; }).on('end', () => ok({ code: res.statusCode, body: JSON.parse(d) })); });
      r.on('error', no); r.end(body);
    });
    const good = await ask(own, seal(own, { op: 'days', from: 0 }));
    assert.equal(good.code, 200); assert.deepEqual(open(own, good.body.box), { days: { 1: [2, 3] } }); assert.deepEqual(heard[0].q, { op: 'days', from: 0 }); assert.equal(heard[0].account, 'a');
    assert.equal((await ask(guest, seal(guest, { op: 'days' }))).code, 403);
    assert.equal((await ask(own, seal(guest, { op: 'days' }))).code, 400, 'sealed with another key'); assert.equal((await ask(own, good.body.box)).code, 400, 'an answer is no question');
    assert.equal(heard.length, 1); answers = false;
    assert.equal((await ask(own, seal(own, { op: 'days' }))).code, 503, 'nobody answers');
  },
  // The time machine's years: when they are fetched again (years.js, same rules as on the iPhone)
  async 'years of the library'() {
    const { w, U } = browser(), H = 3600e3, seen = { status: 0, lists: 0 };
    let now = 1e12, library = { scanning: false, count: 5, folderCount: 2, lastScan: 'A' };
    w.Date = class extends Date { static now() { return now; } };
    w.API.scanStatus = async () => { seen.status++; if (!library) throw new Error('unknown'); return library; };
    w.API.albumList = async (type, size, offset) => { seen.lists++; return offset ? [] : [{ id: 'a', year: 1987, songCount: 3 }, { id: 'b' }]; };
    vm.runInContext(fs.readFileSync(path.join(JS, 'years.js'), 'utf8'), w, { filename: 'years.js' });
    const step = async (name, wait, lib, status, lists) => {
      now += wait; library = lib; seen.status = seen.lists = 0;
      await Promise.all([w.LibraryYears.load(), w.LibraryYears.load()]);
      assert.deepStrictEqual([seen.status, seen.lists], [status, lists], name);
    };
    const L = (o) => Object.assign({ scanning: false, count: 5, folderCount: 2, lastScan: 'A' }, o);
    await step('first time', 0, L(), 1, 1);
    assert.strictEqual(JSON.stringify(w.LibraryYears.known()), '[{"year":1987,"songs":3,"covers":["a"]}]');
    await step('within a minute', 5e3, L({ count: 6 }), 0, 0);
    await step('nothing new', 7 * H, L(), 1, 0);
    await step('newer scan, old years', 61e3, L({ lastScan: 'B' }), 1, 1);
    await step('newer scan, fresh years', H, L({ lastScan: 'C' }), 1, 0);
    await step('new songs', 61e3, L({ count: 6 }), 1, 1);
    await step('new folder', 61e3, L({ count: 6, folderCount: 3 }), 1, 1);
    await step('scan running', 7 * H, L({ count: 1, scanning: true }), 1, 0);
    await step('no answer, old', 61e3, null, 1, 1);
    await step('no answer, fresh', 5 * H, null, 1, 0);
    U.ustore.clear('a');
    assert.strictEqual(w.LibraryYears.known().length, 0);
  },
  // Navidrome sends an MP3 that is good enough untouched and ignores timeOffset: the player has to seek, or the song starts over
  async 'an MP3 the server leaves as it is: never from the start again'() {
    const { w, P, els } = browser(), a = els[0], wait = (ms) => new Promise((r) => setTimeout(r, ms || 20)), asked = [];
    w.API.streamUrl = (id, o) => { asked.push(id); return 'http://x/stream?id=' + id + (o && o.offset ? '&timeOffset=' + Math.floor(o.offset) : ''); };
    const song = (id, suffix, bitRate) => ({ id, title: id, duration: 200, suffix, bitRate });
    const loaded = (length) => { a.duration = length; a.seekable = { length: 1, start: () => 0, end: () => length }; a.currentTime = 0; a.fire('loadedmetadata'); };
    // Limited quality, then seeking
    w.settings.maxBitRate = 320; w.settings.format = 'mp3';
    P.playList([song('flac', 'flac', 900), song('mp3', 'mp3', 256), song('big', 'mp3', 320), song('unknown', 'mp3')], 0); loaded(200);
    P.seek(60); assert.match(a.src, /flac&timeOffset=60/); loaded(140); assert.strictEqual(a.currentTime, 0); assert.strictEqual(P.position(), 60);
    P.jump(1); loaded(200); P.seek(60); assert.ok(!/timeOffset/.test(a.src)); assert.strictEqual(a.currentTime, 60); assert.strictEqual(P.position(), 60);
    w.settings.maxBitRate = 192; P.jump(2); loaded(200); P.seek(60); assert.match(a.src, /big&timeOffset=60/, 'above the limit: converted');
    // Bit rate not known, and the whole song comes back: noticed by its length
    P.jump(3); loaded(200); P.seek(60); assert.match(a.src, /timeOffset=60/); loaded(200); assert.strictEqual(a.currentTime, 60); assert.strictEqual(P.position(), 60);
    // Crossfade on the TV: the player takes over at the spot the preloaded beginning has reached
    for (const [suffix, bitRate] of [['mp3', 320], ['flac', 900]]) {
      const node = () => ({ connect() {}, disconnect() {}, start() {}, stop() {}, gain: { setValueCurveAtTime() {}, setValueAtTime() {}, cancelScheduledValues() {} } }), t0 = Date.now();
      w.AudioContext = function () { return { state: 'running', get currentTime() { return (Date.now() - t0) / 1000; }, createBufferSource: node, createGain: node, decodeAudioData: (b, ok) => ok({ duration: 24 }) }; };
      w.AbortController = AbortController; w.Uint8Array = Uint8Array; w.Float32Array = Float32Array;
      w.fetch = async () => { let n = 0; return { ok: true, body: { getReader: () => ({ read: async () => (n++ ? { done: true } : { value: new Uint8Array(100) }) }) } }; };
      w.settings.maxBitRate = 0; w.settings.crossfade = 6;
      P.playList([song('first', 'flac', 900), song('next', suffix, bitRate)], 0); loaded(200); a.paused = false;
      a.currentTime = 180; a.fire('timeupdate'); await wait(); // preload
      a.currentTime = 199.4; a.fire('timeupdate'); a.fire('ended'); await wait();
      assert.strictEqual(P.current().id, 'next');
      const at = +(/timeOffset=(\d+)/.exec(a.src) || [0, 0])[1]; assert.strictEqual(at > 0, suffix === 'flac', a.src);
      loaded(200 - at); assert.ok(at + a.currentTime >= 3, suffix + ' goes on at ' + (at + a.currentTime)); P.stop();
    }
  },
  // Crossfade on the TV: about as many seconds are preloaded whatever bit rate the server converts to
  async 'preload for a crossfade: by the bit rate that really arrives'() {
    const rates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
    const mp3 = (kbit, first, tag) => { // 100 s of MP3 frames at 48 kHz, the first one with a rate of its own, behind a tag
      const f = (k) => { const b = Buffer.alloc(3 * k); b[0] = 255; b[1] = 251; b[2] = rates.indexOf(k) << 4 | 4; return b; };
      const id3 = Buffer.alloc(tag ? 10 + tag : 0); if (tag) { id3.write('ID3'); id3[8] = tag >> 7; id3[9] = tag & 127; }
      return Buffer.concat([id3, f(first || kbit), ...Array(4166).fill(f(kbit))]);
    };
    for (const [kbit, first, tag, junk] of [[96], [96, 32, 500], [128, 0, 45], [320], [320, 64], [320, 0, 0, true]]) {
      const { w, P, els } = browser(), a = els[0], data = mp3(kbit, first, tag); let sent = 0;
      if (junk) data.fill(7, 0, 4); // unreadable: the safe amount
      w.AudioContext = function () { return { state: 'running', currentTime: 0, decodeAudioData() {} }; };
      w.AbortController = AbortController; w.Uint8Array = Uint8Array;
      w.fetch = async () => ({ ok: true, body: { getReader: () => ({ read: async () => { const value = new Uint8Array(data.subarray(sent, sent += 16384)); return value.length ? { value } : { done: true }; } }) } });
      w.settings.maxBitRate = 0; w.settings.crossfade = 6;
      P.playList([{ id: 'a', title: 'a', duration: 200, suffix: 'flac', bitRate: 900 }, { id: 'b', title: 'b', duration: 200, suffix: 'opus', bitRate: 98 }], 0);
      a.duration = 200; a.paused = false; a.currentTime = 180; a.fire('timeupdate'); await new Promise((r) => setTimeout(r, 30));
      const secs = sent / kbit / 125; assert.ok(secs > 24 && secs < 30, kbit + ' kbit/s: ' + secs.toFixed(1) + ' s');
      P.stop();
    }
  },
  // The TV: more songs of the same years, also for a journey that came from the iPhone, and only while it is the one that plays
  async 'time machine on the TV: more music, name in its language'() {
    const { w, P, els } = browser(), asked = [];
    // The sound starts, then the answer of the server
    const wait = () => { els.forEach((a) => { if (a.src && !a.paused) a.fire('playing'); }); return new Promise((r) => setTimeout(r, 20)); };
    const songs = (n, name) => Array.from({ length: n }, (x, i) => ({ id: name + i, title: name + i, duration: 200 }));
    let more = songs(40, 'more');
    w.T = Object.assign((s, o) => s.replace(/\{(\w+)\}/g, (m, k) => o[k]), { n: w.T.n });
    w.Nav = { KEY: {}, onKey() {} };
    w.LibraryYears = { known: () => [], load: () => Promise.resolve([]), pages: 4 };
    w.API.randomSongs = async (n, genre, from, to) => { asked.push(from + '-' + to); return more; };
    vm.runInContext(fs.readFileSync(path.join(JS, 'timemachine.js'), 'utf8'), w, { filename: 'timemachine.js' });
    const trip = (n, id) => P.playList(songs(n, 'song'), 0, { context: { kind: 'timemachine', name: 'Mix', id } });
    trip(20, '1980-1989'); await wait(); assert.deepStrictEqual(asked, [], '20 left with the one that plays');
    for (let i = 0; i < 5; i++) P.next();
    await wait(); assert.deepStrictEqual(asked, ['1980-1989'], '15 left'); assert.strictEqual(P.queue().length, 60);
    // a year with a handful of songs doesn't ask again and again
    more = songs(3, 'song'); asked.length = 0; trip(3, '1987-1987'); await wait(); P.pause(); P.play(); P.pause(); P.play(); await wait();
    assert.ok(asked.length <= 2, 'asked ' + asked.length + ' times for one song');
    // went on to the iPhone: this one is paused and leaves its queue alone
    more = songs(40, 'other'); trip(3, '1990-1999'); P.pause(); await wait(); const n = P.queue().length; asked.length = 0;
    P.enqueue([], true); await wait(); assert.strictEqual(P.queue().length, n); assert.deepStrictEqual(asked, []);
    P.playList(songs(3, 'album'), 0, { context: { kind: 'album', name: 'A', id: '1980-1989' } }); await wait(); assert.deepStrictEqual(asked, [], 'other music');
    assert.strictEqual(w.TimeMachine.label({ name: 'Mix', id: '1987-1987' }), 'Zeitmaschine 1987');
    assert.strictEqual(w.TimeMachine.label({ name: 'Mix', id: '1980-1989' }), 'Zeitmaschine 1980er');
  },
};

(async () => {
  let failed = 0;
  for (const [name, run] of Object.entries(tests)) {
    try { await run(); console.log('ok    ' + name); } catch (e) { failed++; console.log('FAIL  ' + name + '\n' + e.stack); }
  }
  process.exit(failed ? 1 : 0);
})();
