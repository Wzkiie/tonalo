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
    songs = null; listens = null;
    if (typeof YearStory !== 'undefined') YearStory.close();
  }
  // Every change ends here: saved a little later, and the number in the settings is right while they are open
  function later() {
    if (!saveTimer) saveTimer = setTimeout(flush, 5000);
    showCount();
  }
  function label() { return T.n(count(new Date().getFullYear()), '{n} Song in diesem Jahr', '{n} Songs in diesem Jahr'); }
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
      return { days: days(number(q.from)), cleared: cleared, full: U.desktop, season: U.desktop ? seasonRow() : undefined, server: cfg.url || '', probe: last ? last[0] : now ? now.id : '' };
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
      if (U.desktop && q.season) takeSeason(q.season);
      var added = U.desktop ? merge(q.listens, q.songs) : 0;
      if (added || q.cleared) seasonChanged(); // there may be enough for the banner now, or nothing left
      return { added: added };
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
    return Object.keys(map).map(function (k) { return { key: k, n: map[k].n, last: map[k].last, fav: favorite(map[k]), minutes: Math.floor(map[k].secs / 60), name: name(k, songs[map[k].last]) }; })
      .sort(function (a, b) { return b.n - a.n || a.name.localeCompare(b.name); }).slice(0, n);
  }
  function bump(map, key, id) {
    if (!key) return;
    var e = map[key] || (map[key] = { n: 0, secs: 0, songs: Object.create(null) });
    e.n++; e.last = id; e.secs += songs[id][5]; e.songs[id] = (e.songs[id] || 0) + 1;
  }
  // The song played most often in a group; with the same count the smaller id, as on the iPhone
  function favorite(e) {
    return Object.keys(e.songs).sort(function (a, b) { return e.songs[b] - e.songs[a] || (a < b ? -1 : 1); })[0];
  }
  function size(map) { return Object.keys(map).length; }

  function compute(year) {
    var list = counted(year), byName = Object.create(null);
    var bySong = Object.create(null), byArtist = Object.create(null), byAlbum = Object.create(null), byGenre = Object.create(null);
    var byYear = Object.create(null), released = [], decades = {};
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
      // A year of 0 or one in the future is a missing tag, not a year
      if (s[4] > 1900 && s[4] <= year) {
        bump(byYear, s[4], l[0]); released.push(s[4]);
        var dec = Math.floor(s[4] / 10) * 10;
        decades[dec] = (decades[dec] || 0) + 1;
      }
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
    function song(id) { return { id: id, title: songs[id][0], artist: songs[id][1], cover: cover(id), secs: songs[id][5] }; }
    released.sort(function (a, b) { return a - b; });
    var topDecade = 0;
    Object.keys(decades).forEach(function (d) { if (!topDecade || decades[d] >= decades[topDecade]) topDecade = +d; });
    var artists = top(byArtist, 5, function (k, s) { return s[1]; });
    // Few repeats over many artists: exploring. One artist with a large share: devoted. Few songs over and over: on repeat
    var listener = list.length < 20 ? 'allRounder' : artists.length && artists[0].n / list.length >= .25 ? 'devoted'
      : list.length / size(bySong) >= 4 ? 'repeater' : size(byArtist) / list.length >= .3 ? 'explorer' : 'allRounder';
    return {
      songCount: size(bySong), artistCount: size(byArtist), albumCount: size(byAlbum), genreCount: size(byGenre),
      medianYear: released.length ? released[Math.floor(released.length / 2)] : 0, decade: topDecade, listener: listener,
      // Only the ten years with the most listens (of two alike the newer one), shown from old to new
      eras: Object.keys(byYear).map(Number).sort(function (a, b) { return byYear[b].n - byYear[a].n || b - a; }).slice(0, 10).sort(function (a, b) { return a - b; }).map(function (y) {
        var id = favorite(byYear[y]);
        return { year: y, song: song(id), n: byYear[y].songs[id] };
      }),
      year: year, count: list.length, minutes: Math.floor(secs / 60), days: dayKeys.length,
      songs: top(bySong, 50, function (k, s) { return s[0]; }).map(function (e) { return { id: e.key, n: e.n, s: songs[e.key], song: song(e.key) }; }),
      artists: artists.map(function (e) { return { name: e.name, n: e.n, minutes: e.minutes, picture: songs[e.last][8], cover: cover(e.last), song: song(e.fav) }; }),
      albums: top(byAlbum, 5, function (k, s) { return s[2]; }).map(function (e) { return { name: e.name, artist: songs[e.last][1], n: e.n, cover: cover(e.last), song: song(e.fav) }; }),
      genres: top(byGenre, 5, function (k) { return k; }).map(function (e) { return { name: e.key, n: e.n, song: song(e.fav) }; }),
      months: months,
      month: months[bestMonth] ? { index: bestMonth, n: played[bestMonth], minutes: months[bestMonth] } : null,
      day: bestDay ? { date: new Date(Math.floor(bestDay.k / 400), Math.floor((bestDay.k % 400) / 32), bestDay.k % 32), n: bestDay.n } : null
    };
  }

  // When Home shows the year: December and January unless set otherwise, the same setting as on the iPhone (StorySeason in
  // YearStory.swift). Kept as [changed at (seconds), on, from, to]; when the two are compared the newer one counts
  function season() {
    var v = U.ustore.get('yl.season', null);
    return validSeason(v) ? { at: v[0], on: v[1], from: v[2], to: v[3] } : { at: 0, on: true, from: 12, to: 1 };
  }
  function validSeason(v) {
    function month(m) { return typeof m === 'number' && m >= 1 && m <= 12 && m === Math.floor(m); }
    return Array.isArray(v) && typeof v[0] === 'number' && v[0] >= 0 && typeof v[1] === 'boolean' && month(v[2]) && month(v[3]);
  }
  function seasonChanged() { if (U.desktop) document.dispatchEvent(new CustomEvent('season')); }
  function seasonRow() { var s = season(); return [s.at, s.on, s.from, s.to]; }
  function setSeason(change) {
    var s = season(), now = Math.floor(Date.now() / 1000);
    Object.keys(change).forEach(function (k) { s[k] = change[k]; });
    // Switched on by hand: a banner hidden before comes back, too
    if (change.on) U.ustore.set('yl.hidden', 0);
    U.ustore.set('yl.season', [Math.max(now, s.at + 1), s.on, s.from, s.to]);
    rev++; // so the iPhone compares
    if (typeof Link !== 'undefined') Link.push();
    seasonChanged();
  }
  function takeSeason(v) {
    if (!validSeason(v) || v[0] <= season().at || v[0] > Date.now() / 1000 + 86400) return;
    U.ustore.set('yl.season', v.slice(0, 4));
    seasonChanged();
  }
  // From January to June that is the year before: it is complete
  function seasonYear() {
    var d = new Date(), m = d.getMonth() + 1, s = season();
    if (!s.on || !(s.from <= s.to ? m >= s.from && m <= s.to : m >= s.from || m <= s.to)) return 0;
    var y = m <= 6 ? d.getFullYear() - 1 : d.getFullYear();
    return U.ustore.get('yl.hidden', 0) !== y && count(y) >= 10 ? y : 0;
  }
  // Hidden for this one year, on this computer
  function hide(year) { U.ustore.set('yl.hidden', year); seasonChanged(); }
  function anyYear() {
    var y = new Date().getFullYear();
    return count(y) >= 10 ? y : count(y - 1) >= 10 ? y - 1 : 0;
  }

  // The story itself is in yearstory.js, for the PC and Mac only
  function open(year) {
    year = year || anyYear();
    if (!year) { U.toast(T('Noch zu wenig gehört – Tonalo zählt ab jetzt mit.')); return; }
    YearStory.open(compute(year));
  }

  if (typeof Player !== 'undefined') Player.on('listen', function (s) { record(s); if (typeof Link !== 'undefined') Link.push(); });
  window.addEventListener('beforeunload', function () { if (saveTimer) flush(); });

  return { reset: reset, record: record, open: open, season: seasonYear, months: season, setMonths: setSeason, hide: hide, available: anyYear, count: count, label: label, compute: compute, sync: sync,
    rev: function () { return rev; } };
})();
