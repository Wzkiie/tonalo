/* Dein Musikjahr am PC und Mac: ein Hörprotokoll nur auf diesem Gerät und die Story daraus.
   Gezählt wird wie am iPhone: ein Song zählt, wenn er zur Hälfte oder vier Minuten lief. Gespeichert werden Titel, Künstler,
   Album, Genre, Jahr, Länge und die Nummern des Songs beim Server, dazu die Uhrzeit – pro Benutzerkonto, nur lokal, nur dieses
   und das letzte Jahr. Nichts davon verlässt diesen Computer. */
var YearLog = (function () {
  'use strict';

  var MAX = 60000;
  var songs = null, listens = null, saveTimer = 0;
  var layer = null, cards = [], at = 0, review = null;

  function load() {
    if (listens) return;
    songs = U.ustore.get('yl.s', {}) || {};
    listens = U.ustore.get('yl.l', []) || [];
    prune();
  }
  function yearStart(y) { return new Date(y, 0, 1).getTime(); }
  function prune() {
    var from = yearStart(new Date().getFullYear() - 1);
    if (!listens.length || listens[0][1] >= from) return;
    listens = listens.filter(function (l) { return l[1] >= from; });
    var used = {};
    listens.forEach(function (l) { used[l[0]] = 1; });
    Object.keys(songs).forEach(function (id) { if (!used[id]) delete songs[id]; });
    flush();
  }
  function flush() {
    clearTimeout(saveTimer); saveTimer = 0;
    U.ustore.set('yl.s', songs);
    U.ustore.set('yl.l', listens);
  }
  function later() { if (!saveTimer) saveTimer = setTimeout(flush, 5000); }

  function record(s, when) {
    if (!U.desktop || !s || !s.id) return;
    load();
    var id = String(s.id);
    if (!songs[id]) songs[id] = [String(s.title || ''), String(s.artist || ''), String(s.album || ''), String(s.genre || ''), +s.year || 0, +s.duration || 0, String(s.albumId || ''), String(s.coverArt || '')];
    listens.push([id, when || Date.now()]);
    if (listens.length > MAX) listens.splice(0, listens.length - MAX);
    later();
  }

  function count(year) {
    load();
    var a = yearStart(year), b = yearStart(year + 1), n = 0;
    for (var i = 0; i < listens.length; i++) if (listens[i][1] >= a && listens[i][1] < b) n++;
    return n;
  }

  function top(map, n) {
    return Object.keys(map).map(function (k) { return { key: k, n: map[k].n, sample: map[k].sample }; })
      .sort(function (a, b) { return b.n - a.n; }).slice(0, n);
  }
  function bump(map, key, sample) { if (!map[key]) map[key] = { n: 0, sample: sample }; map[key].n++; }

  function compute(year) {
    load();
    var a = yearStart(year), b = yearStart(year + 1);
    var bySong = {}, byArtist = {}, byAlbum = {}, byGenre = {}, months = [], days = {}, secs = 0, n = 0;
    for (var m = 0; m < 12; m++) months.push(0);
    listens.forEach(function (l) {
      if (l[1] < a || l[1] >= b) return;
      var s = songs[l[0]]; if (!s) return;
      n++; secs += s[5];
      bump(bySong, l[0], l[0]);
      if (s[1]) bump(byArtist, s[1], l[0]);
      if (s[2]) bump(byAlbum, s[2] + '\u0001' + s[1], l[0]);
      if (s[3]) bump(byGenre, s[3], l[0]);
      var d = new Date(l[1]);
      months[d.getMonth()]++;
      var dk = d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate();
      days[dk] = (days[dk] || 0) + 1;
    });
    var dayKeys = Object.keys(days);
    var bestDay = null;
    dayKeys.forEach(function (k) { if (!bestDay || days[k] > bestDay.n) bestDay = { k: +k, n: days[k] }; });
    var bestMonth = 0;
    months.forEach(function (c, i) { if (c > months[bestMonth]) bestMonth = i; });
    return {
      year: year, count: n, minutes: Math.round(secs / 60), days: dayKeys.length,
      songs: top(bySong, 30).map(function (e) { return { id: e.key, n: e.n, s: songs[e.key] }; }),
      artists: top(byArtist, 5).map(function (e) { return { name: e.key, n: e.n, cover: songs[e.sample][7] || songs[e.sample][6] }; }),
      albums: top(byAlbum, 5).map(function (e) { var p = e.key.split('\u0001'); return { name: p[0], artist: p[1], n: e.n, cover: songs[e.sample][7] || songs[e.sample][6] }; }),
      genres: top(byGenre, 3).map(function (e) { return { name: e.key, n: e.n }; }),
      month: months[bestMonth] ? { index: bestMonth, n: months[bestMonth] } : null,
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
      el.appendChild(small(T('Das hast du gehört – und es bleibt auf diesem Computer.')));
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

  if (typeof Player !== 'undefined') Player.on('listen', function (s) { record(s); });
  window.addEventListener('beforeunload', function () { if (saveTimer) flush(); });

  return { record: record, open: open, season: seasonYear, available: anyYear, count: count, compute: compute };
})();
