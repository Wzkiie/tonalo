// Time machine (PC and Mac): pick a year, travel there, hear only songs from it
var TimeMachine = (function () {
  'use strict';
  if (!U.desktop) return { open: function () {}, start: function () {} };
  var h = U.h;
  var layer = null, years = [], stops = [], at = 0, decades = false, travelling = 0, asleep = [], before = null, wheelAt = 0, wheelLast = 0, wheelWay = 0, wheelPeak = 0, filling = false, trips = 0, tabbed = false, waiting = null;

  // A sky of stars: drifting while choosing, streaks while travelling
  var speed = 1, frame = 0;
  function sky(canvas) {
    var g = canvas.getContext('2d'), stars = [], last = 0, calm = matchMedia('(prefers-reduced-motion: reduce)').matches, now = 1;
    for (var i = 0; i < 420; i++) stars.push({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random() });
    function draw(t) {
      var w = canvas.clientWidth, hgt = canvas.clientHeight, dt = Math.min(50, t - last || 16);
      last = t;
      if (canvas.width !== w || canvas.height !== hgt) { canvas.width = w; canvas.height = hgt; }
      now += (speed - now) * .05;
      g.clearRect(0, 0, w, hgt);
      stars.forEach(function (p) {
        var old = p.z;
        p.z -= dt * .000035 * now;
        if (p.z <= .02) { p.z = old = 1; p.x = Math.random() * 2 - 1; p.y = Math.random() * 2 - 1; }
        var x = w / 2 + p.x / p.z * w * .35, y = hgt / 2 + p.y / p.z * hgt * .35;
        var tail = old + Math.max(0, now - 1) * .0016;
        g.strokeStyle = 'rgba(255,255,255,' + Math.min(1, (1 - p.z) * 1.1) + ')';
        g.lineWidth = (1 - p.z) * 2.4 + .3;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(w / 2 + p.x / tail * w * .35, hgt / 2 + p.y / tail * hgt * .35);
        g.lineTo(x + .5, y);
        g.stroke();
      });
      if (!calm) frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
  }

  // Each decade has its colour
  function hue(year) { var h_ = { 1950: 38, 1960: 22, 1970: 45, 1980: 312, 1990: 172, 2000: 205, 2010: 248, 2020: 275 }[Math.floor(year / 10) * 10]; return h_ === undefined ? 30 : h_; }

  var coverTimer = 0, shownStop = '';
  function showCovers(stop) {
    clearTimeout(coverTimer);
    coverTimer = setTimeout(function () {
      if (!layer || shownStop === stop.name) return;
      shownStop = stop.name;
      var box = layer.querySelector('.tm-covers');
      box.innerHTML = '';
      stop.covers.slice(0, 6).forEach(function (id, i) {
        var img = h('img', { src: API.cover(id, 300), alt: '' });
        img.style.animationDelay = (i * 70) + 'ms, ' + (-i * 1.3) + 's';
        box.appendChild(img);
      });
    }, 180);
  }

  function stopsFor() {
    if (!decades) return years.map(function (y) { return { from: y.year, to: y.year, name: String(y.year), songs: y.songs, covers: y.covers }; });
    var list = [], by = {};
    years.forEach(function (y) {
      var d = Math.floor(y.year / 10) * 10, e = by[d];
      if (!e) { e = by[d] = { from: d, to: d + 9, name: T('{year}er', { year: d }), songs: 0, covers: [] }; list.push(e); }
      e.songs += y.songs;
      e.covers = e.covers.concat(y.covers).slice(0, 18);
    });
    return list;
  }

  // ---------------- Choosing
  function select(i) {
    if (travelling || !stops.length) return;
    at = Math.max(0, Math.min(stops.length - 1, i));
    var items = layer.querySelectorAll('.tm-year');
    [].forEach.call(items, function (el, n) {
      var d = n - at, far = Math.abs(d), side = d > 0 ? 1 : -1;
      var x = d ? side * (27 + (far - 1) * 19) : 0;
      el.style.transform = 'translate(-50%, -50%) translateX(' + x + 'vw) translateZ(' + (d ? -far * 130 : 60) + 'px) rotateY(' + (d ? -side * Math.min(52, 26 + far * 9) : 0) + 'deg) scale(' + (d ? .68 : 1) + ')';
      el.style.opacity = far > 2 ? 0 : 1 - far * .3;
      el.style.filter = far > 1 ? 'blur(' + (far - 1) * 2 + 'px)' : '';
      el.style.pointerEvents = far > 2 ? 'none' : '';
      el.classList.toggle('on', !d);
    });
    [].forEach.call(layer.querySelectorAll('.tm-bar'), function (el, n) { el.classList.toggle('on', n === at); });
    layer.style.setProperty('--tm', hue(stops[at].from));
    showCovers(stops[at]);
    layer.querySelector('.tm-count').textContent = T.n(stops[at].songs, '{n} Song', '{n} Songs');
  }

  function draw() {
    stops = stopsFor();
    var wheel = layer.querySelector('.tm-wheel');
    wheel.innerHTML = '';
    stops.forEach(function (s, i) {
      wheel.appendChild(h('button.tm-year', { text: s.name, onclick: function () { if (i === at) travel(); else select(i); } }));
    });
    var line = layer.querySelector('.tm-line'), most = Math.max.apply(null, stops.map(function (x) { return x.songs; }));
    line.innerHTML = '';
    stops.forEach(function (x, i) {
      var bar = h('button.tm-bar', { title: x.name, onclick: function () { select(i); } }, h('i'));
      bar.firstChild.style.height = Math.round(10 + 90 * x.songs / most) + '%';
      line.appendChild(bar);
    });
    select(at);
  }

  function setDecades(on) {
    if (on === decades || travelling) return;
    var year = stops[at] ? stops[at].from : 0;
    decades = on;
    var next = stopsFor();
    at = 0;
    next.forEach(function (s, i) { if (s.from <= year) at = i; });
    [].forEach.call(layer.querySelectorAll('.tm-mode button'), function (b, i) { b.classList.toggle('on', !!i === on); });
    draw();
  }

  // The library has changed since: the chosen year stays in front, and what was chosen with Tab, too. A journey isn't disturbed
  function renew(list) {
    if (travelling) { waiting = list; return; }
    waiting = null;
    if (JSON.stringify(list) === JSON.stringify(years)) return;
    var year = stops[at] ? stops[at].from : 0, row = document.activeElement && document.activeElement.parentNode, cls = '', on = 0;
    if (row && layer.contains(row) && /^tm-(wheel|line)$/.test(row.className)) {
      cls = '.' + row.className;
      on = stops[[].indexOf.call(row.children, document.activeElement)].from;
    }
    years = list;
    function place(from) { var n = 0; stopsFor().forEach(function (s, i) { if (s.from <= from) n = i; }); return n; }
    at = place(year);
    draw();
    if (cls) layer.querySelector(cls).children[place(on)].focus({ preventScroll: true });
  }

  // ---------------- The journey
  function shuffled(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  function travel() {
    var stop = stops[at];
    if (!stop || travelling) return;
    var calm = matchMedia('(prefers-reduced-motion: reduce)').matches, length = calm ? 600 : 3200, start = Date.now();
    var songs = API.randomSongs(150, undefined, stop.from, stop.to);
    var number = layer.querySelector('.tm-number'), tunnel = layer.querySelector('.tm-tunnel');
    layer.classList.add('travel');
    speed = 26;
    tunnel.innerHTML = '';
    if (!calm) stop.covers.forEach(function (id, i) {
      var img = h('img', { src: API.cover(id, 300), alt: '' }), angle = i * 2.4;
      img.style.setProperty('--x', Math.round(Math.cos(angle) * 62) + 'vw');
      img.style.setProperty('--y', Math.round(Math.sin(angle) * 62) + 'vh');
      img.style.animationDelay = (i * 110) + 'ms';
      tunnel.appendChild(img);
    });
    var begin = new Date().getFullYear(), target = stop.from;
    number.textContent = begin;
    travelling = setInterval(function () {
      var t = Math.min(1, (Date.now() - start) / length), eased = 1 - Math.pow(1 - t, 3);
      number.textContent = Math.round(begin + (target - begin) * eased);
      if (t >= 1) arrive(stop, songs);
    }, 40);
  }

  function arrive(stop, songs) {
    clearInterval(travelling);
    travelling = -1;
    var mine = layer, trip = ++trips;
    var number = layer.querySelector('.tm-number');
    number.textContent = stop.name;
    speed = .4;
    layer.classList.add('arrived');
    var shown = new Promise(function (done) { setTimeout(done, 1300); });
    Promise.all([songs, shown]).then(function (r) {
      if (layer !== mine || trip !== trips) return; // closed or turned back on the way
      if (!r[0].length) { U.toast(T('Keine Songs zum Abspielen')); back(); return; }
      Player.playList(shuffled(r[0]), 0, { context: { kind: 'timemachine', name: T('Zeitmaschine {year}', { year: stop.name }), id: stop.from + '-' + stop.to } }); // the iPhone uses the same id
      close();
      App.go('nowplaying');
    }).catch(function (e) { if (layer === mine && trip === trips) { back(); App.error(e); } });
  }

  function back() {
    clearInterval(travelling);
    trips++;
    travelling = 0;
    speed = 1;
    layer.classList.remove('travel', 'arrived');
    layer.querySelector('.tm-tunnel').innerHTML = '';
    select(at);
    if (waiting) renew(waiting);
  }

  // ---------------- Opening and closing
  function close() {
    if (!layer) return;
    clearInterval(travelling);
    travelling = 0;
    window.removeEventListener('keydown', key, true);
    cancelAnimationFrame(frame);
    clearTimeout(coverTimer);
    layer.remove();
    layer = null;
    asleep.forEach(function (el) { el.inert = false; });
    asleep = [];
    if (before && document.contains(before)) before.focus({ preventScroll: true });
    before = null;
  }

  function key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var k = e.key;
    if (k === 'Tab') { tabbed = true; e.stopImmediatePropagation(); return; }
    // A button chosen with Tab does what it says. After a click with the mouse Enter still starts the journey
    if ((k === 'Enter' || k === ' ') && tabbed && layer.contains(document.activeElement)) { e.stopImmediatePropagation(); return; }
    tabbed = false;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (k === 'Escape' || k === 'Backspace') { if (travelling) back(); else close(); }
    else if (k === 'ArrowLeft') select(at - 1);
    else if (k === 'ArrowRight') select(at + 1);
    else if (k === 'ArrowUp' || k === 'ArrowDown') setDecades(!decades);
    else if (k === 'Enter' || k === ' ') travel();
  }

  // One year per notch of a mouse wheel. A trackpad sends a stream that rolls on after the fingers are gone: a bit of way is
  // needed for each year, and the rolling on (weaker than the push before it) doesn't count
  function wheel(e) {
    e.preventDefault();
    var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY, now = Date.now(), size;
    if (e.deltaMode) d *= 40; // lines instead of pixels
    size = Math.abs(d);
    if (now - wheelLast > 160 || d * wheelWay < 0) wheelWay = wheelPeak = 0;
    wheelLast = now;
    wheelPeak = Math.max(size, wheelPeak * .97);
    if (!d || size < wheelPeak * .5 || now - wheelAt < 130) return;
    wheelWay += d;
    if (Math.abs(wheelWay) < 80) return;
    wheelAt = now;
    select(at + (wheelWay > 0 ? 1 : -1));
    wheelWay = 0;
  }

  function open() {
    if (layer) return;
    before = document.activeElement;
    decades = false; years = []; stops = []; waiting = null;
    travelling = 0; tabbed = false;
    layer = h('div#tm-layer.loading', { onwheel: wheel, onmousedown: function () { tabbed = false; } },
      h('canvas.tm-sky'), h('div.tm-covers'), h('div.tm-tunnel'), h('div.tm-flash'),
      h('button.tm-close', { title: T('Schließen'), onclick: close }, UI.icon('close')),
      h('div.tm-title', { text: T('Zeitmaschine') }),
      h('div.tm-choose', null,
        h('div.tm-mode', null,
          h('button.on', { text: T('Jahre'), onclick: function () { setDecades(false); } }),
          h('button', { text: T('Jahrzehnte'), onclick: function () { setDecades(true); } })),
        h('div.tm-wheel'), h('div.tm-floor'),
        h('div.tm-count'), h('div.tm-line'),
        h('button.tm-go', { text: T('Reise starten'), onclick: travel })),
      h('div.tm-flight', null, h('div.tm-welcome', { text: T('Willkommen in') }), h('div.tm-number')));
    asleep = [].filter.call(document.body.children, function (el) { return !el.inert && el.id !== 'titlebar' && el.tagName !== 'SCRIPT'; });
    asleep.forEach(function (el) { el.inert = true; });
    document.body.appendChild(layer);
    speed = 1; shownStop = '';
    sky(layer.querySelector('.tm-sky'));
    window.addEventListener('keydown', key, true); // before the navigation of the page behind (nav.js), which listens on the document
    var mine = layer, have = LibraryYears.known();
    function show(list) {
      years = list;
      at = Math.floor(list.length / 2);
      layer.classList.remove('loading');
      draw();
    }
    if (have.length) show(have);
    LibraryYears.load().then(function (list) {
      if (layer !== mine) return;
      if (have.length) { if (list.length) renew(list); return; }
      if (!list.length) { close(); U.toast(T('In deiner Bibliothek sind keine Jahresangaben.')); return; }
      show(list);
    }).catch(function (e) { if (layer === mine && !have.length) { close(); App.error(e); } });
  }

  // ---------------- In the background, so that it opens without waiting: once the first page stands, and when the window comes back
  var startTimer = 0, started = false;
  function prepare() {
    if (!started || !App.account()) return;
    // Open at that moment: it shows the new years, too
    LibraryYears.load().then(function (list) { if (layer && years.length && list.length) renew(list); }).catch(function () { /* next time */ });
  }
  function start() {
    var tries = 0;
    started = false;
    clearTimeout(startTimer);
    startTimer = setTimeout(function wait() {
      if (U.$('#content .loading') && ++tries < 20) { startTimer = setTimeout(wait, 1000); return; }
      started = true;
      prepare();
    }, 2000);
  }
  window.addEventListener('focus', prepare);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) prepare(); });

  // ---------------- The music of that year goes on until something else is played
  function topUp() {
    var c = Player.context(), range = c && c.kind === 'timemachine' && /^(\d+)-(\d+)$/.exec(c.id);
    if (filling || !range || Player.remoteActive() || // another device plays: that one keeps it going
      Player.queue().length - Player.index() > 15) return;
    filling = true;
    API.randomSongs(150, undefined, +range[1], +range[2]).then(function (songs) {
      filling = false;
      if (Player.context() !== c) return;
      var queue = Player.queue(), have = {}, recent = {};
      queue.forEach(function (s, i) { have[s.id] = 1; if (i >= queue.length - Math.min(20, Math.floor(queue.length / 2))) recent[s.id] = 1; });
      var fresh = songs.filter(function (s) { return !have[s.id]; });
      // A small year: everything has played, so it starts over, without the last ones right again
      if (!fresh.length) fresh = songs.filter(function (s) { return !recent[s.id]; });
      if (fresh.length) Player.enqueue(shuffled(fresh), true);
    }).catch(function () { filling = false; });
  }
  Player.on('track', topUp);

  return { open: open, close: close, start: start };
})();
