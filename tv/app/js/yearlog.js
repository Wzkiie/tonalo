/* Your year in music: every song heard on this device, and (on the PC and Mac) the story made from it.
   Counted like on the iPhone: a song counts after half its length or four minutes. Kept are title, artist, album, genre, year,
   length and the server's ids, with the time – per account, this year and last year only. The own paired iPhone compares this
   log with its own and passes on what is missing, sealed with the pairing's key, so all own devices show the same year.
   The TV only collects for the iPhone. Nothing goes anywhere else. */
var YearLog = (function () {
  'use strict';

  var MAX = U.desktop ? 60000 : 5000; // the TV has little storage, and the iPhone has the rest
  var songs = null, listens = null, saveTimer = 0;
  var cleared = 0;    // the history was cleared at this time (seconds), here or on another own device
  var rev = 0;        // goes up with every song heard here, so the iPhone knows there is something new
  var layer = null, cards = [], at = 0, review = null;

  function load() {
    if (listens) return;
    songs = U.ustore.get('yl.s', {}) || {};
    listens = U.ustore.get('yl.l', []) || [];
    cleared = +U.ustore.get('yl.c', 0) || 0;
    prune();
  }
  function yearStart(y) { return new Date(y, 0, 1).getTime(); }
  function prune() {
    var from = yearStart(new Date().getFullYear() - 1);
    if (!listens.length || listens[0][1] >= from) return;
    listens = listens.filter(function (l) { return l[1] >= from; });
    tidy();
    flush();
  }
  function tidy() {
    var used = {};
    listens.forEach(function (l) { used[l[0]] = 1; });
    Object.keys(songs).forEach(function (id) { if (!used[id]) delete songs[id]; });
  }
  function flush() {
    clearTimeout(saveTimer); saveTimer = 0;
    // The storage is full: the oldest quarter goes, rather than nothing being saved from now on
    while (!(U.ustore.set('yl.s', songs) && U.ustore.set('yl.l', listens)) && listens.length > 100) {
      listens = listens.slice(Math.ceil(listens.length / 4));
      tidy();
    }
  }
  // Another account: its log is its own. What is still unsaved goes to the old account first, unless that one is being removed.
  function reset(drop) {
    if (saveTimer && !drop) flush();
    clearTimeout(saveTimer); saveTimer = 0;
    songs = null; listens = null; review = null;
  }
  // Every change ends here: saved a little later, and the number in the settings is right while they are open
  function later() {
    if (!saveTimer) saveTimer = setTimeout(flush, 5000);
    showCount();
  }
  function label() { return T('{n} Songs in diesem Jahr', { n: count(new Date().getFullYear()) }); }
  function showCount() {
    var el = U.desktop && U.$('.year-count');
    if (el) el.textContent = label();
  }

  function record(s, when) {
    if (!s || !s.id || String(s.id) in {}) return;
    load();
    var id = String(s.id);
    // What the song says now counts for all its listens – tags get corrected on the server
    songs[id] = [String(s.title || ''), String(s.artist || ''), String(s.album || ''), String(s.genre || ''), +s.year || 0, +s.duration || 0, String(s.albumId || ''), String(s.coverArt || ''),
      String(s.artistId || (songs[id] && songs[id][8]) || '')];
    listens.push([id, when || Date.now()]);
    if (listens.length > MAX) listens.splice(0, listens.length - MAX);
    rev++;
    later();
  }

  // ---------------- Comparing with the own iPhone. A listen is a song and a whole second – both sides round down.
  function sec(l) { return Math.floor(l[1] / 1000); }
  function ident(l) { return l[0] + '|' + sec(l); }
  // FNV-1a, the same in ListenLog.swift. Added up over a day, the order doesn't matter
  function hash(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function days(from) {
    var out = {}, seen = {};
    listens.forEach(function (l) {
      var d = Math.floor(sec(l) / 86400), k = ident(l);
      if (d < from || seen[k]) return;
      seen[k] = 1;
      if (!out[d]) out[d] = [0, 0];
      out[d][0]++; out[d][1] = (out[d][1] + hash(k)) % 4294967296;
    });
    return out;
  }
  function clearTo(at) {
    if (!(at > cleared)) return;
    cleared = Math.min(at, Math.floor(Date.now() / 1000));
    listens = listens.filter(function (l) { return sec(l) > cleared; });
    tidy();
    U.ustore.set('yl.c', cleared);
    flush(); showCount();
  }
  function text(v) { return typeof v === 'string' ? v.slice(0, 300) : ''; }
  function number(v) { return typeof v === 'number' && isFinite(v) && v > 0 ? Math.floor(v) : 0; }
  // Only what is well-formed, from this year or last year, and not from before the history was cleared
  function merge(given, meta) {
    var have = {}, n = 0, from = yearStart(new Date().getFullYear() - 1) / 1000, until = Date.now() / 1000 + 600;
    var newest = Object.create(null);
    listens.forEach(function (l) { have[ident(l)] = 1; newest[l[0]] = Math.max(newest[l[0]] || 0, sec(l)); });
    U.asArray(given).forEach(function (l) {
      if (!Array.isArray(l) || typeof l[0] !== 'string' || !l[0] || l[0].length > 200 || l[0] in {}) return;
      var id = l[0], at = number(l[1]), m = meta && meta[id];
      if (at < from || at > until || at <= cleared || have[id + '|' + at]) return;
      if (!songs[id] && !Array.isArray(m)) return;
      if (Array.isArray(m) && at > (newest[id] || 0)) {
        songs[id] = [text(m[0]), text(m[1]), text(m[2]), text(m[3]), number(m[4]), number(m[5]), text(m[6]), text(m[7]), text(m[8]) || (songs[id] && songs[id][8]) || ''];
        newest[id] = at;
      }
      have[id + '|' + at] = 1;
      listens.push([id, at * 1000]); n++;
    });
    if (!n) return 0;
    listens.sort(function (a, b) { return a[1] - b[1]; });
    if (listens.length > MAX) { listens = listens.slice(-MAX); tidy(); }
    later();
    return n;
  }
  // What the iPhone asks (link.js has checked that it belongs to this account)
  function sync(q) {
    load();
    q = q || {};
    if (q.op === 'days') {
      var cfg = API.getConfig() || {}, last = listens[listens.length - 1], now = Player.current();
      return { days: days(number(q.from)), cleared: cleared, full: U.desktop, server: cfg.url || '', probe: last ? last[0] : now ? now.id : '' };
    }
    if (q.op === 'get') {
      var want = {}, seen = {}, out = { listens: [], songs: {} };
      U.asArray(q.days).forEach(function (d) { want[d] = 1; });
      listens.forEach(function (l) {
        var k = ident(l);
        if (!want[Math.floor(sec(l) / 86400)] || seen[k] || !songs[l[0]] || out.listens.length >= 3000) return;
        seen[k] = 1;
        out.listens.push([l[0], sec(l)]); out.songs[l[0]] = songs[l[0]];
      });
      return out;
    }
    if (q.op === 'put') {
      clearTo(number(q.cleared));
      return { added: U.desktop ? merge(q.listens, q.songs) : 0 };
    }
    return {};
  }

  // One year, oldest first. A song that moved to another device half-way can count on both: the same song again
  // sooner than it could have counted again is one listen
  function counted(year) {
    load();
    var a = yearStart(year), b = yearStart(year + 1), last = {};
    return listens.filter(function (l) { return l[1] >= a && l[1] < b && songs[l[0]]; })
      .sort(function (x, y) { return x[1] - y[1]; })
      .filter(function (l) {
        var before = last[l[0]], gap = Math.min(songs[l[0]][5] / 2, 240) - 2;
        if (before && sec(l) - before < gap) return false;
        last[l[0]] = sec(l);
        return true;
      });
  }
  function count(year) { return counted(year).length; }

  // Most played first, the same count by name: the same rules as YearReview in ListenLog.swift
  function top(map, n, name) {
    return Object.keys(map).map(function (k) { return { key: k, n: map[k].n, last: map[k].last, name: name(k, songs[map[k].last]) }; })
      .sort(function (a, b) { return b.n - a.n || a.name.localeCompare(b.name); }).slice(0, n);
  }
  function bump(map, key, id) { if (!key) return; if (!map[key]) map[key] = { n: 0 }; map[key].n++; map[key].last = id; }

  function compute(year) {
    var list = counted(year), byName = Object.create(null);
    var bySong = Object.create(null), byArtist = Object.create(null), byAlbum = Object.create(null), byGenre = Object.create(null);
    var months = [], played = [], days = {}, secs = 0;
    for (var m = 0; m < 12; m++) { months.push(0); played.push(0); }
    // Older entries have no artist id yet: they go by the name
    list.forEach(function (l) { var s = songs[l[0]]; if (s[8] && s[1]) byName[s[1]] = s[8]; });
    list.forEach(function (l) {
      var s = songs[l[0]];
      secs += s[5];
      bump(bySong, l[0], l[0]);
      bump(byArtist, s[8] || byName[s[1]] || s[1], l[0]);
      bump(byAlbum, s[6] || s[2], l[0]);
      bump(byGenre, s[3], l[0]);
      var d = new Date(l[1]);
      months[d.getMonth()] += s[5]; played[d.getMonth()]++;
      var dk = d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate();
      days[dk] = (days[dk] || 0) + 1;
    });
    var dayKeys = Object.keys(days);
    var bestDay = null;
    dayKeys.forEach(function (k) { if (!bestDay || days[k] > bestDay.n) bestDay = { k: +k, n: days[k] }; });
    var bestMonth = 0;
    months = months.map(function (s) { return Math.floor(s / 60); });
    months.forEach(function (c, i) { if (c > months[bestMonth]) bestMonth = i; });
    function cover(id) { return songs[id][7] || songs[id][6]; }
    return {
      year: year, count: list.length, minutes: Math.floor(secs / 60), days: dayKeys.length,
      songs: top(bySong, 30, function (k, s) { return s[0]; }).map(function (e) { return { id: e.key, n: e.n, s: songs[e.key] }; }),
      artists: top(byArtist, 5, function (k, s) { return s[1]; }).map(function (e) { return { name: e.name, n: e.n, cover: cover(e.last) }; }),
      albums: top(byAlbum, 5, function (k, s) { return s[2]; }).map(function (e) { return { name: e.name, artist: songs[e.last][1], n: e.n, cover: cover(e.last) }; }),
      genres: top(byGenre, 3, function (k) { return k; }).map(function (e) { return { name: e.key, n: e.n }; }),
      month: months[bestMonth] ? { index: bestMonth, n: played[bestMonth] } : null,
      day: bestDay ? { date: new Date(Math.floor(bestDay.k / 400), Math.floor((bestDay.k % 400) / 32), bestDay.k % 32), n: bestDay.n } : null
    };
  }

  // Im Dezember und Januar auf der Startseite; sonst nur über die Einstellungen
  function seasonYear() {
    var d = new Date();
    var y = d.getMonth() === 11 ? d.getFullYear() : d.getMonth() === 0 ? d.getFullYear() - 1 : 0;
    return y && count(y) >= 10 ? y : 0;
  }
  function anyYear() {
    var y = new Date().getFullYear();
    return count(y) >= 10 ? y : count(y - 1) >= 10 ? y - 1 : 0;
  }

  // ---------------- Story
  var PALETTES = [['#FF4F6D', '#FFB25B', '#7A5CFF'], ['#5B3DF5', '#7FD0FF', '#D6C8FF'], ['#2A7FFF', '#3FD6C9', '#FF6B9A'], ['#FF7A3D', '#E04E8A', '#FFD98A']];

  function buildCards(r) {
    var c = [];
    c.push({ kind: 'intro' });
    c.push({ kind: 'minutes' });
    if (r.songs[0]) c.push({ kind: 'song' });
    if (r.artists.length) c.push({ kind: 'artists' });
    if (r.albums.length) c.push({ kind: 'albums' });
    if (r.songs.length > 1) c.push({ kind: 'songs' });
    if (r.genres.length) c.push({ kind: 'genre' });
    if (r.month) c.push({ kind: 'month' });
    c.push({ kind: 'end' });
    return c;
  }

  function big(text) { return U.h('div.yl-big', { text: text }); }
  function small(text) { return U.h('div.yl-small', { text: text }); }
  function list(items, label) {
    return U.h('ol.yl-list', null, items.map(function (e) {
      return U.h('li', null, e.cover ? U.h('img.yl-cover', { src: API.cover(e.cover, 120), alt: '' }) : null,
        U.h('div.yl-li', null, U.h('div.yl-name', { text: e.name }), e.sub ? U.h('div.yl-sub', { text: e.sub }) : null),
        U.h('div.yl-n', { text: T('{n}×', { n: e.n }) }));
    }));
  }
  function monthName(i) { return new Date(2000, i, 1).toLocaleDateString(I18N.locale(), { month: 'long' }); }

  function face(card) {
    var r = review, k = card.kind, el = U.h('div.yl-card');
    if (k === 'intro') {
      el.appendChild(small(T('Dein Musikjahr')));
      el.appendChild(big(String(r.year)));
      el.appendChild(small(T('Das hast du gehört – hier und auf deinen gekoppelten Geräten.')));
    } else if (k === 'minutes') {
      el.appendChild(small(T('Du hast Musik gehört für')));
      el.appendChild(big(T('{n} Minuten', { n: r.minutes.toLocaleString(I18N.locale()) })));
      el.appendChild(small(T('{songs} Songs an {days} Tagen', { songs: r.count.toLocaleString(I18N.locale()), days: r.days })));
    } else if (k === 'song') {
      var s = r.songs[0];
      el.appendChild(small(T('Dein Song des Jahres')));
      if (s.s[7] || s.s[6]) el.appendChild(U.h('img.yl-hero', { src: API.cover(s.s[7] || s.s[6], 400), alt: '' }));
      el.appendChild(big(s.s[0]));
      el.appendChild(small(s.s[1] + ' · ' + T('{n}× gehört', { n: s.n })));
    } else if (k === 'artists') {
      el.appendChild(small(T('Deine Künstler')));
      el.appendChild(list(r.artists));
    } else if (k === 'albums') {
      el.appendChild(small(T('Deine Alben')));
      el.appendChild(list(r.albums.map(function (a) { return { name: a.name, sub: a.artist, n: a.n, cover: a.cover }; })));
    } else if (k === 'songs') {
      el.appendChild(small(T('Deine Top-Songs')));
      el.appendChild(list(r.songs.slice(0, 5).map(function (x) { return { name: x.s[0], sub: x.s[1], n: x.n, cover: x.s[7] || x.s[6] }; })));
    } else if (k === 'genre') {
      el.appendChild(small(T('Dein Genre')));
      el.appendChild(big(r.genres[0].name));
      el.appendChild(small(T('{p} % deiner Songs', { p: Math.round(r.genres[0].n * 100 / r.count) })));
    } else if (k === 'month') {
      el.appendChild(small(T('Dein stärkster Monat')));
      el.appendChild(big(monthName(r.month.index)));
      el.appendChild(small(T('{n} Songs', { n: r.month.n }) + (r.day ? ' · ' + T('Am meisten am {date}: {n} Songs', { date: r.day.date.toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'long' }), n: r.day.n }) : '')));
    } else if (k === 'end') {
      el.appendChild(big(T('Bis nächstes Jahr')));
      var row = U.h('div.yl-actions');
      row.appendChild(U.h('button.yl-btn.primary', { text: T('Top-Songs als Playlist speichern'), onclick: savePlaylist }));
      row.appendChild(U.h('button.yl-btn', { text: T('Schließen'), onclick: close }));
      el.appendChild(row);
    }
    return el;
  }

  function savePlaylist() {
    var ids = review.songs.map(function (x) { return x.id; });
    API.createPlaylist(T('Mein Musikjahr {year}', { year: review.year }), ids).then(function () {
      U.toast(T('Playlist gespeichert'));
    }).catch(function () { U.toast(T('Das hat nicht geklappt.')); });
  }

  function show() {
    if (!layer) return;
    var card = cards[at], p = PALETTES[at % PALETTES.length];
    layer.style.setProperty('--g1', p[0]); layer.style.setProperty('--g2', p[1]); layer.style.setProperty('--g3', p[2]);
    var stage = U.$('.yl-stage', layer);
    stage.innerHTML = '';
    stage.appendChild(face(card));
    U.$$('.yl-dot', layer).forEach(function (d, i) { d.classList.toggle('on', i <= at); });
  }
  function go(d) {
    var n = at + d;
    if (n < 0 || n >= cards.length) { if (n >= cards.length) close(); return; }
    at = n; show();
  }
  function key(e) {
    if (UI.modalOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); go(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); go(-1); }
  }
  function close() {
    if (!layer) return;
    layer.remove(); layer = null;
    document.removeEventListener('keydown', key, true);
  }

  function open(year) {
    if (layer) return;
    year = year || anyYear();
    if (!year) { U.toast(T('Noch zu wenig gehört – Tonalo zählt ab jetzt mit.')); return; }
    review = compute(year);
    cards = buildCards(review); at = 0;
    layer = U.h('div#yl-layer', null,
      U.h('div.yl-dots', null, cards.map(function () { return U.h('div.yl-dot'); })),
      U.h('button.yl-close', { title: T('Schließen'), onclick: close }, UI.icon('close')),
      U.h('div.yl-stage'),
      U.h('div.yl-zone.left', { onclick: function () { go(-1); } }),
      U.h('div.yl-zone.right', { onclick: function () { go(1); } }));
    document.body.appendChild(layer);
    document.addEventListener('keydown', key, true);
    show();
  }

  if (typeof Player !== 'undefined') Player.on('listen', function (s) { record(s); if (typeof Link !== 'undefined') Link.push(); });
  window.addEventListener('beforeunload', function () { if (saveTimer) flush(); });

  return { reset: reset, record: record, open: open, season: seasonYear, available: anyYear, count: count, label: label, compute: compute, sync: sync,
    rev: function () { return rev; } };
})();
