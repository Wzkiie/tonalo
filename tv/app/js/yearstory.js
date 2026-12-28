/* Your year in music as a story, on the PC and Mac only: the same cards, numbers and songs as on the iPhone
   (YearStory.swift), laid out for a wide window. It gets everything from YearLog.compute and sends nothing anywhere. */
var YearStory = (function () {
  'use strict';
  if (!U.desktop) return { open: function () {}, close: function () {} };

  var h = U.h;
  var VIOLET = { ink: '#B4A8FF', glow: ['#5B3DF5', '#7FD0FF', '#D6C8FF'] };
  var CORAL = { ink: '#FF9C88', glow: ['#FF4F6D', '#FFB25B', '#7A5CFF'] };
  var TEAL = { ink: '#62E2D8', glow: ['#2A7FFF', '#3FD6C9', '#FF6B9A'] };
  var AMBER = { ink: '#FFCB6B', glow: ['#FF7A3D', '#E04E8A', '#FFD98A'] };
  var CYCLE = [CORAL, VIOLET, TEAL, AMBER];

  var layer = null, r = null, pages = [], at = 0, step = 0, face = null, began = 0, held = 0, timer = 0;
  var calm = false; // the system asks for less motion

  // ---------------- Small parts
  // d: seconds until it appears
  function rise(el, d) { el.classList.add('ys-in'); el.style.animationDelay = d + 's'; return el; }
  function line(text, d) { return rise(h('div.ys-line', { text: text }), d); }
  function label(text, d) { return rise(h('div.ys-label', { text: text }), d); }
  // Long titles get smaller instead of running out of their column. perLine: letters that fit at full size
  function big(text, size, perLine, d, cls) {
    text = String(text);
    var word = text.split(/\s+/).reduce(function (n, w) { return Math.max(n, w.length); }, 1);
    var k = Math.min(1, perLine / word, Math.sqrt(perLine * 2.4 / text.length));
    var el = h('div.ys-big' + (cls || ''), { text: text });
    el.dataset.size = (size * Math.max(.32, k)).toFixed(2);
    el.dataset.full = size;
    return rise(el, d || 0);
  }
  // How wide the letters really are depends on the system's font: measured, and smaller until no word is cut and it takes three lines at most
  function fit() {
    if (!layer) return;
    var u = Math.min(innerHeight / 100, innerWidth * .006);
    U.$$('.ys-card:not(.leave) .ys-big', layer).forEach(function (el) {
      var size = +el.dataset.size, least = size * .3, most = el.dataset.full * u * 3.2;
      el.classList.remove('cut');
      for (; ; size *= .93) {
        el.style.fontSize = 'calc(var(--u) * ' + size.toFixed(2) + ')';
        if (size < least) { el.classList.add('cut'); return; }
        if (el.scrollWidth <= el.clientWidth + 1 && el.offsetHeight <= most) return;
      }
    });
  }
  function num(n) { return n.toLocaleString(I18N.locale()); }
  function plays(n) { return T('{n}× gehört', { n: num(n) }); }
  function picture(id, cls, other) {
    var box = h('div.ys-pic' + (cls || ''), null, UI.icon(other === undefined ? 'album' : 'artist'));
    function put(id, next) {
      if (!id) { if (next) put(next); return; }
      var img = h('img', { src: API.cover(id, 600), alt: '', draggable: 'false' });
      img.addEventListener('error', function () { img.remove(); if (next) put(next); });
      box.appendChild(img);
    }
    put(id, other);
    return box;
  }
  function bars() { return h('span.ys-bars', null, h('i'), h('i'), h('i')); }
  function button(cls, text, fn) {
    // Clicked with the mouse it gives the keyboard back to the story: space means "next" again
    return h('button' + cls, { text: text, onclick: function (e) { if (e.detail) this.blur(); fn.call(this, e); } });
  }
  function center() { return h('div.ys-card.center', null, [].slice.call(arguments)); }
  function split(left, right, cls) { return h('div.ys-card.split' + (cls || ''), null, h('div.ys-left', null, left), h('div.ys-right', null, right)); }
  // Swaps the content with a new entrance: for the cards with steps
  function swap(box, items) { box.textContent = ''; items.forEach(function (x) { if (x) box.appendChild(x); }); }

  function countUp(el, value) {
    if (calm) { el.textContent = num(value); return; }
    var from = performance.now(), mine = layer;
    requestAnimationFrame(function tick(now) {
      if (layer !== mine || !layer) return;
      var p = Math.max(0, Math.min(1, (now - from - 200) / 2000));
      el.textContent = num(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    });
  }

  // ---------------- The cards. show(step) is called for the first step too; song(step) undefined keeps the one playing
  function rank(n) { var s = r.songs[Math.min(n, r.songs.length) - 1]; return s && s.song; }

  var CARDS = {
    intro: { look: 'rings', color: VIOLET, secs: 4, song: function () { return rank(6); }, make: function () {
      var user = (API.getConfig() || {}).user || '';
      return { el: center(big(user && user.indexOf('@') < 0 ? T('Bereit, {name}?', { name: user }) : T('Bereit?'), 15, 15, .1), label(T('Dein Musikjahr {year}', { year: r.year }), .9)) };
    } },
    minutes: { look: 'blobs', color: TEAL, secs: 7, song: function () { return rank(6); }, make: function () {
      var n = big(num(r.minutes), 32, 7, .2);
      n.classList.add('ys-number');
      return { el: center(label(T('Dein Jahr in Minuten'), 0), n, big(T('Minuten Musik'), 7, 30, .4),
        r.minutes >= 120 ? line(T('Das sind {n} Stunden Musik am Stück.', { n: num(Math.floor(r.minutes / 60)) }), 1.6) : null),
        show: function () { countUp(n, r.minutes); } };
    } },
    songsIntro: { look: 'blobs', color: CORAL, secs: 6, song: function () { return rank(4); }, make: function () {
      return { el: center(big(T('{n} Songs waren dieses Jahr dabei', { n: num(r.songCount) }), 12, 22, .1), line(T('Einer davon war dein Liebling. Zählen wir runter.'), .9)) };
    } },
    countdown: { look: 'wall', color: CORAL, secs: 2.6, steps: function () { return Math.min(5, r.songs.length) - 1; }, song: function () { return rank(4); }, make: function () {
      var left = h('div.ys-left'), right = h('div.ys-right');
      return { el: h('div.ys-card.split', null, left, right), show: function (i) {
        var n = Math.min(5, r.songs.length) - i, e = r.songs[n - 1];
        swap(left, [h('div.ys-pop', null, picture(e.song.cover, '.large'))]);
        swap(right, [big('#' + n, 22, 4, .05), big(e.song.title, 9, 17, .12, '.white'), line(e.song.artist, .2), line(plays(e.n), .28)]);
      } };
    } },
    topSong: { look: 'photo', color: CORAL, secs: 8, song: function () { return rank(1); }, make: function () {
      var e = r.songs[0];
      return { el: split([rise(picture(e.song.cover, '.huge'), 0)],
        [label(T('Dein Top-Song'), .5), big(e.song.title, 13, 14, .7, '.white'), line(e.song.artist, .8), line(plays(e.n), 1.2)]) };
    } },
    topSongs: { look: 'photo', dim: true, color: CORAL, song: function () { return rank(1); }, make: function () {
      var list = h('div.ys-list', null, r.songs.slice(0, 5).map(function (e, i) {
        var b = h('button.ys-row', { onclick: function (ev) { if (ev.detail) this.blur(); Music.play(e.song); } },
          h('span.ys-rank', { text: String(i + 1) }), picture(e.song.cover),
          h('span.ys-rowtext', null, h('b', { text: e.song.title }), h('span', { text: e.song.artist })), bars(), h('span.ys-count', { text: T('{n}×', { n: num(e.n) }) }));
        b.dataset.song = e.song.id;
        return rise(b, .15 + i * .12);
      }));
      return { el: split([big(T('Deine Top-Songs'), 10, 11, 0), line(T('Klick auf einen Song, um reinzuhören.'), .5), rise(saveButton(), 1)], [list], '.wide') };
    } },
    albums: { look: 'halo', color: VIOLET, steps: function () { return r.albums.length; }, song: function (i) { return i + 1 >= r.albums.length ? r.albums[0].song : undefined; }, make: function () {
      var n = r.albums.length, right = h('div.ys-right'), was = -1;
      var stack = h('div.ys-stack', { onclick: function (e) { if (step < n - 1) { e.stopPropagation(); go(1); } } }, r.albums.map(function (a) { return picture(a.cover, '.large'); }));
      return { el: h('div.ys-card.split', null, h('div.ys-left', null, rise(stack, 0)), right), show: function (i) {
        var left = n - i;
        [].forEach.call(stack.children, function (el, k) {
          var place = k + 1, deep = left - place;
          el.style.zIndex = n - deep;
          el.classList.toggle('gone', place > left);
          el.style.transform = place > left ? '' : 'translate(' + deep * 5 + '%,' + -deep * 6 + '%) rotate(' + (deep ? (place % 2 ? -2.5 : 2.5) : 0) + 'deg)';
        });
        var done = left === 1, a = r.albums[0];
        if (done) swap(right, [label(T('Dein Top-Album'), 0), big(a.name, 12, 14, .1, '.white'), line(a.artist, .2), line(plays(a.n), .3)]);
        else if (was < 0 || was === n - 1) swap(right, [big(T('{n} Alben in deinem Jahr', { n: num(r.albumCount) }), 12, 14, .3), line(T('Klick dich durch den Stapel bis zu deinem Top-Album.'), .5)]);
        was = i;
      } };
    } },
    artists: { look: 'halo', color: VIOLET, steps: function () { return r.artists.length + 1; }, song: function (i) { return i ? r.artists[r.artists.length - i].song : undefined; }, make: function () {
      var n = r.artists.length;
      var pack = h('button.ys-pack', { onclick: function (e) { if (e.detail) this.blur(); go(1); } }, h('span.ys-foil'), h('b', { text: T('Deine Top-Künstler') }),
        h('span.ys-packfoot', null, h('span', { text: 'TONALO ' + r.year }), h('span', { text: n > 1 ? '1–' + n : '1' })));
      var cards = r.artists.map(function (a, k) { return artistCard(a, k + 1); }), hint = h('div.ys-hint');
      return { el: h('div.ys-card.center.ys-artists', null, h('div.ys-deck', null, pack, cards), hint), show: function (i) {
        pack.classList.toggle('open', i > 0);
        pack.disabled = i > 0;
        cards.forEach(function (c, k) {
          var turn = n - k, off = i - turn; // 0: in the middle, above: already seen, below: still to come
          c.classList.remove('flip');
          c.disabled = off !== 0;
          c.classList.toggle('front', off === 0);
          c.style.zIndex = 20 - Math.abs(off);
          c.style.opacity = off < 0 ? 0 : '';
          c.style.transform = off < 0 ? 'translateY(60%) scale(.8)' : off === 0 ? '' : 'translateX(' + -(46 + off * 34) + '%) scale(' + (.86 - off * .06) + ') rotateY(24deg)';
        });
        hint.textContent = i ? T('Karte anklicken zum Umdrehen') : T('Klicken zum Öffnen');
      } };
    } },
    genresIntro: { look: 'blobs', color: CORAL, secs: 6, song: function () { return r.genres[0].song; }, make: function () {
      return { el: center(big(T('{n} Genres in einem Jahr', { n: num(r.genreCount) }), 13, 18, .1), line(T('Vorne lag {name}.', { name: r.genres[0].name }), .9)) };
    } },
    genres: { look: 'blobs', color: CORAL, song: function () { return r.genres[0].song; }, make: function () {
      var top = r.genres[0].n;
      var list = h('div.ys-list.ys-genres', null, r.genres.map(function (g, i) {
        var fill = h('i.ys-fill');
        fill.style.width = Math.max(3, g.n * 100 / top) + '%';
        var b = h('button.ys-row', { onclick: function (ev) { if (ev.detail) this.blur(); Music.play(g.song); } }, fill, h('span.ys-rank', { text: String(i + 1) }),
          h('span.ys-rowtext', null, h('b', { text: g.name })), bars(), h('span.ys-count', { text: T('{p} %', { p: Math.round(g.n * 100 / r.count) }) }));
        b.dataset.song = g.song.id;
        return rise(b, .1 + i * .1);
      }));
      return { el: split([big(T('Deine Top-Genres'), 10, 11, 0), line(T('Klick auf ein Genre, um reinzuhören.'), .5)], [list], '.wide') };
    } },
    releaseYear: { look: 'rings', color: AMBER, secs: 8, song: function () {
      var e = r.eras.filter(function (x) { return x.year === r.medianYear; })[0];
      return e ? e.song : rank(2);
    }, make: function () {
      return { el: center(label(T('Im Schnitt stammt deine Musik aus dem Jahr'), 0), big(String(r.medianYear), 38, 5, .3),
        line(T('Das meiste, was du gehört hast, erschien in den {d}ern.', { d: r.decade }), 1.1)) };
    } },
    erasIntro: { look: 'streaks', color: VIOLET, secs: 4.5, song: function () { return undefined; }, make: function () {
      return { el: center(big(T('Zeit für eine Zeitreise'), 13, 16, .1), line(T('Aus diesen Jahren kommt deine Musik am häufigsten, und das ist dein Top-Song aus jedem.'), .8)) };
    } },
    eras: { look: 'streaks', color: function (i) { return CYCLE[i % 4]; }, secs: 5, steps: function () { return r.eras.length; }, song: function (i) { return r.eras[i].song; }, make: function () {
      var left = h('div.ys-left'), right = h('div.ys-right');
      var years = h('div.ys-years', null, r.eras.map(function (e, i) { return button('.ys-year', String(e.year), function () { pick(i); }); }));
      return { el: h('div.ys-card.ys-eras', null, h('div.split', null, left, right), years), show: function (i) {
        var e = r.eras[i];
        swap(left, [h('div.ys-pop', null, picture(e.song.cover, '.large.ring'))]);
        swap(right, [big(String(e.year), 24, 5, 0), label(T('Dein meistgehörter Song aus {year}', { year: e.year }), .1), big(e.song.title, 8, 18, .15, '.white'), line(e.song.artist + ' · ' + plays(e.n), .25)]);
        [].forEach.call(years.children, function (b, k) { b.classList.toggle('on', k === i); });
        var b = years.children[i];
        years.scrollTo({ left: b.offsetLeft - (years.clientWidth - b.offsetWidth) / 2, behavior: calm ? 'auto' : 'smooth' });
      } };
    } },
    month: { look: 'halo', color: AMBER, secs: 9, song: function () { return rank(2); }, make: function () {
      var most = r.month.minutes || 1;
      function name(i, how) { return new Date(2000, i, 1).toLocaleDateString(I18N.locale(), { month: how }); }
      var chart = h('div.ys-months', null, r.months.map(function (m, i) {
        var bar = h('i');
        bar.style.height = Math.max(1.5, m * 100 / most) + '%';
        bar.style.animationDelay = .5 + i * .06 + 's';
        return h('div' + (i === r.month.index ? '.on' : ''), { title: T('{n} Minuten', { n: num(m) }) }, h('span.ys-col', null, bar), h('span', { text: name(i, 'short').replace('.', '') }));
      }));
      return { el: center(label(T('Dein stärkster Monat'), 0), big(name(r.month.index, 'long'), 19, 9, .2), line(T('{n} Minuten Musik in einem Monat.', { n: num(r.month.minutes) }), .6), chart,
        r.day ? line(T('Am meisten am {date}: {n} Songs', { date: r.day.date.toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'long' }), n: num(r.day.n) }), 1.4) : null) };
    } },
    listener: { look: 'rings', color: TEAL, secs: 10, song: function () { return r.listener === 'devoted' ? r.artists[0].song : rank(3); }, make: function () {
      var t = {
        explorer: ['search', T('Entdecker'), T('Du warst viel unterwegs: {n} Künstler in einem Jahr. Immer wieder hat dich etwas Neues neugierig gemacht.', { n: num(r.artistCount) })],
        devoted: ['heartFill', T('Treuer Fan'), T('{name} war das ganze Jahr bei dir: {n} deiner Wiedergaben.', { name: r.artists[0] ? r.artists[0].name : '', n: num(r.artists[0] ? r.artists[0].n : 0) })],
        repeater: ['repeat', T('Dauerschleife'), T('Wenn ein Song gut ist, hörst du ihn nochmal. Und nochmal.')],
        allRounder: ['sparkle', T('Allrounder'), T('Von allem etwas, von nichts zu viel. Ein ausgewogenes Jahr.')]
      }[r.listener];
      return { el: center(label(T('Was für ein Hörer bist du?'), 0), rise(h('div.ys-symbol', null, h('div', null, UI.icon(t[0]))), .4), big(t[1], 15, 14, .9), line(t[2], 1.4)) };
    } },
    summary: { look: 'blobs', color: VIOLET, song: function () { return rank(1); }, make: function () {
      function column(title, names) {
        return h('div.ys-column', null, h('h4', { text: title }), h('ol', null, names.map(function (n) { return h('li', null, h('span', { text: n })); })));
      }
      function fact(title, value) { return h('div.ys-fact', null, h('h4', { text: title }), h('b', { text: value })); }
      var a = r.artists[0];
      var sheet = h('div.ys-sheet', null,
        h('div.ys-sheethead', null, a ? picture(a.picture, '.round', a.cover) : null,
          h('div', null, h('h3', { text: T('Dein Musikjahr {year}', { year: r.year }) }),
            h('div.ys-facts', null, fact(T('Minuten'), num(r.minutes)), r.genres[0] ? fact(T('Top-Genre'), r.genres[0].name) : null))),
        h('div.ys-columns', null, a ? column(T('Top-Künstler'), r.artists.map(function (x) { return x.name; })) : null,
          column(T('Top-Songs'), r.songs.slice(0, 5).map(function (x) { return x.song.title; }))),
        h('div.ys-mark', { text: 'Tonalo' }));
      return { el: h('div.ys-card.center', null, rise(sheet, 0), rise(h('div.ys-actions', null, saveButton(),
        button('.ys-btn', T('Nochmal ansehen'), function () { at = 0; step = 0; page(); }), button('.ys-btn', T('Schließen'), close)), .5)) };
    } }
  };

  // The cards this year has something to say for, in order
  function pagesFor(r) {
    var p = ['intro', 'minutes'], n = r.songs.length;
    if (n >= 2) p.push('songsIntro');
    if (n >= 3) p.push('countdown');
    if (n) p.push('topSong');
    if (n >= 3) p.push('topSongs');
    if (r.albums.length) p.push('albums');
    if (r.artists.length) p.push('artists');
    if (r.genreCount >= 2) p.push('genresIntro');
    if (r.genres.length) p.push('genres');
    if (r.medianYear) p.push('releaseYear');
    if (r.eras.length >= 2) p.push('erasIntro', 'eras');
    if (r.month) p.push('month');
    p.push('listener', 'summary');
    return p;
  }

  // A top artist as a collector's card: clicked, it turns around and shows their song of the year
  function artistCard(a, place) {
    var p = CYCLE[(place - 1) % 4];
    function side(cls, items) {
      var strip = h('div.ys-strip', null, h('span', { text: 'TONALO ' + r.year }), h('span', { text: '#' + place }));
      strip.style.background = 'linear-gradient(' + p.glow.join(',') + ')';
      return h('div.ys-side' + cls, null, h('div.ys-sidebody', null, items), strip);
    }
    function stat(title, n) { return h('div', null, h('small', { text: title }), h('b', { text: num(n) })); }
    var name = big(a.name, 5.6, 10, 0, '.white');
    name.classList.remove('ys-in');
    var card = h('button.ys-artist', { onclick: function (e) { if (e.detail) this.blur(); this.classList.toggle('flip'); } }, h('div.ys-turn', null,
      side('', [picture(a.picture, '.round', a.cover), name, h('hr'), h('div.ys-stats', null, stat(T('Wiedergaben'), a.n), stat(T('Minuten'), a.minutes))]),
      side('.back', [h('small', { text: T('Dein meistgehörter Song von {name}', { name: a.name }) }), picture(a.song.cover), h('b', { text: a.song.title })])));
    return card;
  }

  // The same name as on the iPhone, and the same playlist again instead of a second one
  var saved = false;
  function saveButton() {
    var b = button('.ys-btn.primary.ys-save', '', function () {
      if (saved) return;
      var name = T('Top-Songs {year}', { year: r.year }), ids = r.songs.map(function (x) { return x.id; }), user = (API.getConfig() || {}).user;
      saved = true; labels();
      API.playlists().then(function (all) {
        var mine = all.filter(function (p) { return p.name === name && (!p.owner || p.owner === user); })[0];
        return mine ? API.replacePlaylist(mine.id, ids) : API.createPlaylist(name, ids);
      }).catch(function () { saved = false; labels(); b.textContent = T('Das hat nicht geklappt.'); }); // a toast would be behind the story
    });
    b.textContent = saved ? T('In deinen Playlists gespeichert') : T('Als Playlist speichern');
    b.disabled = saved;
    return b;
  }
  function labels() {
    if (!layer) return;
    U.$$('.ys-save', layer).forEach(function (b) { b.textContent = saved ? T('In deinen Playlists gespeichert') : T('Als Playlist speichern'); b.disabled = saved; });
  }

  // ---------------- Music behind the cards: its own audio element. The app's player rests, so nothing here counts as a listen
  // or changes the queue
  var Music = (function () {
    var audio = null, song = null, wish = null, want = 0, level = 0, muted = false, off = false, timer = 0, converted = false, turn = 0;
    var resumeMusic = false, resumeBook = false;

    function startAt(s) { return s.secs ? Math.max(0, Math.min(s.secs * .33, s.secs - 45)) : 0; }
    function load(s, convert) {
      var mine = ++turn, from = startAt(s), set = App.settings();
      song = s; converted = !!convert || !!set.maxBitRate; level = 0;
      if (converted) audio.src = API.streamUrl(s.id, { maxBitRate: set.maxBitRate || 320, format: set.maxBitRate ? set.format : 'mp3', offset: from });
      else {
        audio.src = API.streamUrl(s.id);
        audio.addEventListener('loadedmetadata', function () { if (mine === turn && from) audio.currentTime = from; }, { once: true });
      }
      var p = audio.play();
      if (p) p.catch(function () { /* the error event decides */ });
      want = 1; mark();
    }
    function tick() {
      if (!audio) return;
      // Out quickly, in slowly
      if (want > level) level = Math.min(want, level + (audio.readyState > 2 ? .036 : 0));
      else if (want < level) level = Math.max(want, level - .15);
      audio.volume = Math.max(0, Math.min(1, level * .85 * Player.volume()));
      if (!want && !level && wish) { var s = wish; wish = null; load(s); }
      else if (!want && !level && !audio.paused) audio.pause();
    }
    function play(s) {
      if (!s || off || !audio) return;
      if (wish ? wish.id === s.id : song && song.id === s.id) return;
      if (muted) { wish = s; mark(); return; }
      if (!song || audio.paused) { wish = null; load(s); return; }
      wish = s; want = 0; mark();
    }
    function mute(on) {
      if (off || !audio) return;
      muted = on;
      if (on) want = 0;
      else if (wish || !audio.src) { var s = wish || song; wish = null; if (s) load(s); }
      else { want = 1; audio.play().catch(function () {}); }
      mark();
    }
    // What is heard, in the pill at the top and at the rows with the moving bars
    function mark() {
      if (!layer) return;
      var s = wish || song, pill = U.$('.ys-pill', layer);
      pill.style.display = off || !s ? 'none' : '';
      if (s) U.$('.ys-pilltext', pill).textContent = s.title + ' · ' + s.artist;
      pill.title = muted ? T('Ton an') : T('Ton aus');
      var ic = U.$('.ic', pill); if (ic) pill.replaceChild(UI.icon(muted ? 'mute' : 'volume'), ic);
      U.$$('[data-song]', layer).forEach(function (el) { el.classList.toggle('on', !off && !muted && !!s && el.dataset.song === String(s.id)); });
    }
    // Something else plays now, started by a media key or from the iPhone: the story is quiet from here on
    function yield_() {
      if (!audio || off) return;
      if (!Player.paused()) resumeMusic = false; else if (Book.playing()) resumeBook = false; else return;
      off = true; want = 0; wish = null; mark();
    }
    Player.on('state', yield_);
    Book.on('state', yield_);

    return {
      play: play, mark: mark, toggle: function () { mute(!muted); },
      start: function () {
        // While this PC controls another device, that one keeps playing
        off = Player.remoteActive(); muted = false; song = wish = null; want = level = 0; resumeMusic = resumeBook = false;
        if (off) return;
        if (!Player.paused()) { resumeMusic = true; Player.pause(); }
        if (Book.playing()) { resumeBook = true; Book.pause(); }
        audio = new Audio();
        audio.volume = 0;
        audio.addEventListener('ended', function () { if (song && want) load(song, converted); });
        audio.addEventListener('error', function () { if (audio && song && !converted && !wish) load(song, true); });
        timer = setInterval(tick, 50);
      },
      stop: function () {
        clearInterval(timer); turn++;
        if (audio) { var a = audio; audio = null; a.pause(); a.removeAttribute('src'); a.load(); }
        song = wish = null;
        if (resumeMusic && Player.paused() && !Player.remoteActive()) Player.play();
        else if (resumeBook && !Book.playing()) Book.play();
        resumeMusic = resumeBook = false;
      },
      state: function () { return { song: song && song.id, playing: !!audio && !audio.paused, volume: audio ? audio.volume : 0, time: audio ? audio.currentTime : 0, muted: muted, off: off }; }
    };
  })();

  // ---------------- The moving light behind a card. Drawn small and scaled up by the browser: soft for free
  var Light = (function () {
    var cv = null, ctx = null, look = '', color = null, frame = 0, last = 0;
    function rgba(hex, a) { var n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + Math.max(0, Math.min(1, a)).toFixed(3) + ')'; }
    function rand(i, k) { var v = Math.sin(i * 12.9898 * k) * 43758.5453; return Math.abs(v % 1); }
    function draw(t) {
      var fine = look === 'streaks', H = fine ? 480 : 200, W = Math.round(H * Math.max(1, innerWidth / Math.max(1, innerHeight)));
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      ctx.filter = 'none';
      ctx.fillStyle = '#121214'; ctx.fillRect(0, 0, W, H);
      var g = color.glow, i, x, y, q;
      if (look === 'rings') {
        ctx.filter = 'blur(' + H * .018 + 'px)';
        [[-.06, 0], [1.06, 3]].forEach(function (o) {
          for (i = 0; i < 6; i++) {
            var ph = (t * .07 + i / 6) % 1, R = W * (.12 + ph * .62);
            ctx.strokeStyle = rgba(g[(i + o[1]) % 3], (1 - ph) * 1.2);
            ctx.lineWidth = H * (.025 + .035 * ph);
            ctx.beginPath(); ctx.ellipse(W / 2, H * o[0], R, R * .42, 0, 0, 7); ctx.stroke();
          }
        });
      } else if (look === 'blobs') {
        ctx.filter = 'blur(' + H * .07 + 'px)';
        for (i = 0; i < 8; i++) {
          var up = i % 2 === 0;
          x = W * ((up ? .1 : .9) + .13 * Math.sin(t * .23 + i * 1.3));
          y = H * ((up ? .06 : .94) + .1 * Math.cos(t * .19 + i * 2.1));
          q = H * (.3 + .09 * Math.sin(t * .31 + i));
          ctx.fillStyle = rgba(g[i % 3], .8);
          ctx.beginPath(); ctx.ellipse(x, y, q, q * .75, 0, 0, 7); ctx.fill();
        }
      } else if (look === 'streaks') {
        q = ctx.createRadialGradient(W / 2, H / 2, H * .35, W / 2, H / 2, W * .6);
        q.addColorStop(0, rgba(g[0], 0)); q.addColorStop(1, rgba(g[0], .5));
        ctx.fillStyle = q; ctx.fillRect(0, 0, W, H);
        ctx.filter = 'blur(1.5px)'; ctx.lineCap = 'round';
        var far = Math.sqrt(W * W + H * H) / 2;
        for (i = 0; i < 60; i++) {
          var a = rand(i + 1, 1) * 6.2832, p = (t * (.18 + rand(i + 1, 2) * .3) + rand(i + 1, 3)) % 1;
          var r1 = far * (.12 + .88 * p * p), r2 = r1 + far * (.03 + .22 * p * p);
          ctx.strokeStyle = rgba(g[i % 3], p * 1.4); ctx.lineWidth = .7 + 5 * p;
          ctx.beginPath(); ctx.moveTo(W / 2 + Math.cos(a) * r1, H / 2 + Math.sin(a) * r1); ctx.lineTo(W / 2 + Math.cos(a) * r2, H / 2 + Math.sin(a) * r2); ctx.stroke();
        }
      } else if (look === 'halo') {
        var b = 1 + .08 * Math.sin(t * .6);
        q = ctx.createRadialGradient(W / 2, H * .48, 0, W / 2, H * .48, W * .55 * b);
        q.addColorStop(0, rgba(g[0], .85)); q.addColorStop(.45, rgba(g[0], .42)); q.addColorStop(1, rgba(g[0], 0));
        ctx.fillStyle = q; ctx.fillRect(0, 0, W, H);
        ctx.filter = 'blur(' + H * .04 + 'px)';
        ctx.strokeStyle = rgba(g[1], .3); ctx.lineWidth = H * .045;
        ctx.beginPath(); ctx.ellipse(W / 2, H * .48, H * .62 * b, H * .62 * b, 0, 0, 7); ctx.stroke();
      }
    }
    function loop(now) {
      frame = requestAnimationFrame(loop);
      if (now - last < 32) return;
      last = now;
      if (look !== 'wall' && look !== 'photo') draw(now / 1000);
    }
    return {
      start: function (el) { cv = el; ctx = cv.getContext('2d'); },
      set: function (l, c) {
        look = l; color = c;
        cancelAnimationFrame(frame);
        draw(calm ? 7 : performance.now() / 1000);
        if (!calm && l !== 'wall' && l !== 'photo') frame = requestAnimationFrame(loop);
      },
      stop: function () { cancelAnimationFrame(frame); cv = ctx = null; }
    };
  })();

  // Fine film grain, so the soft gradients don't show bands
  function grain() {
    var c = document.createElement('canvas'), n = c.width = c.height = 160, x = c.getContext('2d'), d = x.createImageData(n, n);
    for (var i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.random() * 256; d.data[i + 3] = 255; }
    x.putImageData(d, 0, 0);
    return 'url(' + c.toDataURL() + ')';
  }

  function scene(card) {
    var back = U.$('.ys-scene', layer), items = [];
    if (card.look === 'wall') {
      var ids = r.songs.map(function (e) { return e.song.cover; }).filter(Boolean), tiles = [];
      for (var i = 0; ids.length && i < 60; i++) {
        var im = h('img', { src: API.cover(ids[i % ids.length], 300), alt: '' });
        im.style.opacity = [.34, .55, .24, .44][(i + Math.floor(i / 10)) % 4];
        im.addEventListener('error', function () { this.style.visibility = 'hidden'; });
        tiles.push(im);
      }
      items.push(h('div.ys-wall', null, tiles), h('div.ys-vignette'));
    } else if (card.look === 'photo' && r.songs[0] && r.songs[0].song.cover) {
      var ph = h('img.ys-photo' + (card.dim ? '.dim' : ''), { src: API.cover(r.songs[0].song.cover, 300), alt: '' });
      ph.addEventListener('error', function () { ph.remove(); });
      items.push(ph, h('div.ys-shade'));
    }
    swap(back, items);
  }

  // ---------------- Moving on
  function card() { return CARDS[pages[at]]; }
  function steps() { var c = card(); return c.steps ? c.steps() : 1; }
  function page() {
    var c = card(), stage = U.$('.ys-stage', layer), old = stage.lastElementChild;
    [].slice.call(stage.children, 0, -1).forEach(function (el) { el.remove(); });
    if (old) { old.classList.add('leave'); old.inert = true; setTimeout(function () { old.remove(); }, 260); }
    scene(c);
    face = c.make();
    stage.appendChild(face.el);
    show();
  }
  function show() {
    var c = card(), p = typeof c.color === 'function' ? c.color(step) : c.color, s = c.song(step);
    layer.style.setProperty('--ink', p.ink);
    p.glow.forEach(function (g, i) { layer.style.setProperty('--g' + (i + 1), g); });
    Light.set(c.look, p);
    if (face.show) face.show(step);
    fit();
    began = performance.now(); held = 0;
    Music.play(s);
    Music.mark();
    progress(0);
    U.$('.ys-arrow.left', layer).style.visibility = at || step ? '' : 'hidden';
    U.$('.ys-arrow.right', layer).style.visibility = at === pages.length - 1 ? 'hidden' : '';
  }
  function progress(p) {
    var n = steps();
    U.$$('.ys-seg i', layer).forEach(function (el, i) {
      el.style.transform = 'scaleX(' + (i < at ? 1 : i > at ? 0 : card().secs ? (step + p) / n : (step + 1) / n) + ')';
    });
  }
  // The cards with a time move on by themselves, but not while nobody is looking
  function tick() {
    if (!layer) return;
    var secs = card().secs, now = performance.now();
    if (document.hidden) { held = held || now; return; }
    if (held) { began += now - held; held = 0; }
    if (!secs) return;
    var p = (now - began) / 1000 / secs;
    if (p >= 1) go(1); else progress(p);
  }
  function go(d) {
    if (!layer) return;
    if (step + d >= 0 && step + d < steps()) { step += d; show(); return; }
    if (at + d < 0) return;
    if (at + d >= pages.length) { close(); return; }
    at += d; step = 0; page();
  }
  function pick(i) { step = i; show(); }

  function key(e) {
    if (UI.modalOpen()) return;
    var b = document.activeElement, own = b && b.tagName === 'BUTTON' && layer.contains(b);
    if (e.key === 'Tab') return; // the page behind is inert
    if (own && (e.key === 'Enter' || e.key === ' ')) { e.stopPropagation(); return; }
    if (e.metaKey && e.key.length === 1 && e.key !== 'f') return; // Cmd+Q and the like
    e.stopPropagation();
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ' || e.key === 'Enter') go(1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') go(-1);
    else if (e.key === 'm' || e.key === 'M') Music.toggle();
    else if (!e.ctrlKey) return;
    e.preventDefault();
  }
  var asleep = [], before = null;
  function close() {
    if (!layer) return;
    clearInterval(timer);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('resize', fit);
    Light.stop();
    layer.remove(); layer = null; face = null;
    asleep.forEach(function (el) { el.inert = false; }); asleep = [];
    if (before && document.contains(before)) before.focus({ preventScroll: true });
    before = null;
    Music.stop();
  }

  function open(review) {
    if (layer) return;
    r = review; pages = pagesFor(r); at = 0; step = 0; saved = false;
    calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    before = document.activeElement;
    var light = h('canvas.ys-light'), dust = h('div.ys-grain');
    dust.style.backgroundImage = grain();
    layer = h('div#ys-layer', { onclick: function (e) {
      if (e.target.closest('button')) return;
      go(e.clientX < innerWidth * .28 ? -1 : 1);
    } }, light, h('div.ys-scene'), dust, h('div.ys-stage'),
      h('div.ys-top', null, h('div.ys-segs', null, pages.map(function () { return h('div.ys-seg', null, h('i')); })),
        h('button.ys-pill', { onclick: function (e) { if (e.detail) this.blur(); Music.toggle(); } }, UI.icon('volume'), h('span.ys-pilltext')),
        h('button.ys-close', { title: T('Schließen'), onclick: close }, UI.icon('close'))),
      h('button.ys-arrow.left', { title: T('Zurück'), onclick: function (e) { if (e.detail) this.blur(); go(-1); } }, UI.icon('back')),
      h('button.ys-arrow.right', { title: T('Weiter'), onclick: function (e) { if (e.detail) this.blur(); go(1); } }, UI.icon('back')));
    asleep = [].filter.call(document.body.children, function (el) { return !el.inert && el.id !== 'titlebar' && el.tagName !== 'SCRIPT'; });
    asleep.forEach(function (el) { el.inert = true; });
    document.body.appendChild(layer);
    window.addEventListener('keydown', key, true); // before nav.js, or Enter would press the page behind
    window.addEventListener('resize', fit);
    Light.start(light);
    Music.start();
    page();
    timer = setInterval(tick, 50);
  }

  // ---------------- On the home page, in the months set below: the year as a wide banner
  function live(cls, fill) { // filled again whenever the months change, here or on the iPhone
    var el = h('div.' + cls);
    function paint() { el.innerHTML = ''; fill(el); }
    document.addEventListener('season', function again() { if (el.isConnected || !el._shown) paint(); else document.removeEventListener('season', again); });
    setTimeout(function () { el._shown = true; }, 2000);
    paint();
    return el;
  }
  function banner() {
    return live('year-banner', function (el) {
      var year = YearLog.season();
      if (!year) return;
      var r = YearLog.compute(year), covers = [], had = {};
      r.songs.concat(r.albums).forEach(function (s) { if (s.cover && !had[s.cover] && covers.length < 5) { had[s.cover] = 1; covers.push(s.cover); } });
      var hide = h('button.yb-hide', { title: T('Ausblenden'), onclick: function (e) {
        e.stopPropagation();
        YearLog.hide(year); U.toast(T('Ausgeblendet. Dein Musikjahr findest du weiter in den Einstellungen.'), 4000);
      } }, UI.icon('close'));
      el.appendChild(h('div.yb-box', null,
        h('button.yb-open.focusable', { onclick: function () { YearLog.open(year); } },
          h('span.yb-text', null,
            h('span.yb-title', { text: T('Dein Musikjahr {year}', { year: year }) }),
            h('span.yb-sub', { text: T('{n} Minuten', { n: r.minutes.toLocaleString(I18N.locale()) }) + ' · ' + T.n(r.count, '{n} Song', '{n} Songs') + (r.artists[0] ? ' · ' + r.artists[0].name : '') }),
            h('span.yb-go', null, UI.icon('play'), h('span', { text: T('Ansehen') }))),
          h('span.yb-covers', null, covers.map(function (c) { return UI.cover(c, 300); }))),
        hide));
    });
  }
  // Settings: whether and in which months, compared with the iPhone
  function monthsSetting() {
    return live('year-months', function (el) {
      var s = YearLog.months(), names = [];
      for (var i = 0; i < 12; i++) names.push([i + 1, new Date(2000, i, 1).toLocaleDateString(I18N.locale(), { month: 'long' })]);
      function set(k) { return function (v) { var c = {}; c[k] = v; YearLog.setMonths(c); }; }
      el.appendChild(Shell.setting(T('Auf der Startseite zeigen'), T('In diesen Monaten zeigt die Startseite dein Jahr. Von Januar bis Juni ist es das Jahr davor. Gilt auch auf deinem gekoppelten iPhone.'),
        Shell.choice([[true, T('An')], [false, T('Aus')]], s.on, set('on'))));
      if (!s.on) return;
      el.appendChild(Shell.setting(T('Von'), null, Shell.choice(names, s.from, set('from'))));
      el.appendChild(Shell.setting(T('Bis'), null, Shell.choice(names, s.to, set('to'))));
    });
  }

  return { banner: banner, monthsSetting: monthsSetting, open: open, close: close, go: go, state: function () { return { open: !!layer, page: pages[at], step: step, pages: pages, music: Music.state() }; } };
})();
