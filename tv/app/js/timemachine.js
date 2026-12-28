// Time machine: pick a year, travel there, hear only songs from it. On the computer a layer over the window, on the TV one over
// the stage, made for the remote (tv). The TV runs Chromium 68: it only moves things, nothing is drawn anew for each picture
var TimeMachine = (function () {
  'use strict';
  var h = U.h, tv = !U.desktop;
  var layer = null, years = [], stops = [], at = 0, decades = false, travelling = 0, asleep = [], before = null, wheelAt = 0, wheelLast = 0, wheelWay = 0, wheelPeak = 0, filling = false, topped = '', trips = 0, tabbed = false, waiting = null;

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

  // The TV: stars on a few sheets, drawn once. The style sheet moves them towards the viewer, quicker ones with tails on the journey
  function stillSky(box) {
    function sheet(cls, count, tail) {
      var c = h('canvas' + cls), g = c.getContext('2d');
      c.width = 960; c.height = 540;
      g.lineCap = 'round';
      for (var i = 0; i < count; i++) {
        var a = Math.random() * Math.PI * 2, r = 40 + Math.random() * 520, x = Math.cos(a), y = Math.sin(a);
        g.strokeStyle = 'rgba(255,255,255,' + (.35 + Math.random() * .65) + ')';
        g.lineWidth = .8 + Math.random() * 1.4;
        g.beginPath();
        g.moveTo(480 + x * r, 270 + y * r);
        g.lineTo(480 + x * (r + tail * r) + .1, 270 + y * (r + tail * r));
        g.stroke();
      }
      box.appendChild(c);
    }
    for (var i = 0; i < 3; i++) sheet('.tm-drift', 34, 0);
    for (i = 0; i < 2; i++) sheet('.tm-rush', 70, .16);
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
      stop.covers.slice(0, tv ? 4 : 6).forEach(function (id, i) {
        var img = h('img', { src: API.cover(id, 300), alt: '' });
        img.style.animationDelay = (i * 70) + 'ms, ' + (-i * 1.3) + 's';
        box.appendChild(img);
      });
    }, tv ? 400 : 180);
  }

  function nameOf(from, to) { return from === to ? String(from) : T('{year}er', { year: from }); }
  function stopsFor() {
    if (!decades) return years.map(function (y) { return { from: y.year, to: y.year, name: nameOf(y.year, y.year), songs: y.songs, covers: y.covers }; });
    var list = [], by = {};
    years.forEach(function (y) {
      var d = Math.floor(y.year / 10) * 10, e = by[d];
      if (!e) { e = by[d] = { from: d, to: d + 9, name: nameOf(d, d + 9), songs: 0, covers: [] }; list.push(e); }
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
    if (tv) turn(items);
    else [].forEach.call(items, function (el, n) {
      var d = n - at, far = Math.abs(d), side = d > 0 ? 1 : -1;
      var x = d ? side * (27 + (far - 1) * 19) : 0;
      el.style.transform = 'translate(-50%, -50%) translateX(' + x + 'vw) translateZ(' + (d ? -far * 130 : 60) + 'px) rotateY(' + (d ? -side * Math.min(52, 26 + far * 9) : 0) + 'deg) scale(' + (d ? .68 : 1) + ')';
      el.style.opacity = far > 2 ? 0 : 1 - far * .3;
      el.style.filter = far > 1 ? 'blur(' + (far - 1) * 2 + 'px)' : '';
      el.style.pointerEvents = far > 2 ? 'none' : '';
      el.classList.toggle('on', !d);
    });
    [].forEach.call(layer.querySelectorAll('.tm-bar'), function (el, n) { el.classList.toggle('on', n === at); });
    var colour = hue(stops[at].from);
    if (!tv) layer.style.setProperty('--tm', colour);
    else if (colour !== painted) { // the ground is as large as the screen: painted anew only for another colour
      painted = colour;
      layer.style.setProperty('--tm', colour);
      layer.style.setProperty('--tm2', colour + 55);
    }
    showCovers(stops[at]);
    layer.querySelector('.tm-count').textContent = T.n(stops[at].songs, '{n} Song', '{n} Songs');
    if (tv) aim();
  }

  // The TV: only the years beside the chosen one are there at all, without blur
  function turn(items) {
    var near = span * .83 + 30, next = span * .64 + 50;
    var seen = (near + next) * .85 + span * .21 < 930 ? 3 : 2; // the second one beside it only if it isn't cut off
    [].forEach.call(items, function (el, n) {
      var d = n - at, far = Math.abs(d), side = d > 0 ? 1 : -1, there = far < 4;
      if (el.classList.contains('on') !== !d) el.classList.toggle('on', !d);
      if (el.classList.contains('near') !== there) el.classList.toggle('near', there);
      if (!there) return;
      el.style.transform = 'translate(-50%, -50%) translateX(' + (d ? side * (near + (far - 1) * next) : 0) + 'px) translateZ(' + (d ? -far * 120 : 0) + 'px) rotateY(' + (d ? -side * Math.min(50, 24 + far * 9) : 0) + 'deg) scale(' + (!d ? 1 : far === 1 ? .66 : .5) + ')';
      el.style.opacity = far < seen ? 1 - far * .28 : 0;
      el.style.pointerEvents = far < seen ? '' : 'none';
    });
  }

  function draw() {
    stops = stopsFor();
    var wheel = layer.querySelector('.tm-wheel');
    wheel.innerHTML = '';
    stops.forEach(function (s, i) {
      wheel.appendChild(h('button.tm-year' + (tv ? '.focusable' : ''), { text: s.name, onclick: function () { if (i === at) travel(); else select(i); } }));
    });
    var line = layer.querySelector('.tm-line'), most = Math.max.apply(null, stops.map(function (x) { return x.songs; }));
    line.innerHTML = '';
    stops.forEach(function (x, i) {
      var bar = h('button.tm-bar' + (tv ? '.focusable' : ''), { title: tv ? null : x.name, onclick: function () { select(i); } }, h('i'));
      bar.firstChild.style.height = Math.round(10 + 90 * x.songs / most) + '%';
      line.appendChild(bar);
    });
    if (tv) {
      layer.classList.toggle('decades', decades);
      wheel.firstChild.classList.add('near'); // only those are laid out
      wheel.classList.remove('wide');
      span = wheel.firstChild.offsetWidth; // all are as wide as each other, but "1980s" isn't in every language
      if (span > 640) { wheel.classList.add('wide'); span = wheel.firstChild.offsetWidth; }
      layer.querySelector('.tm-frame').style.width = span + 'px';
    }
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
    var calm = matchMedia('(prefers-reduced-motion: reduce)').matches, length = calm ? 600 : 3200, start = Date.now(), wide = tv ? 1190 : 62, high = tv ? 670 : 62;
    var songs = API.randomSongs(150, undefined, stop.from, stop.to);
    var number = layer.querySelector('.tm-number'), tunnel = layer.querySelector('.tm-tunnel');
    layer.classList.add('travel');
    speed = 26;
    tunnel.innerHTML = '';
    if (!calm) stop.covers.slice(0, tv ? 8 : 18).forEach(function (id, i) {
      var img = h('img', { src: API.cover(id, 300), alt: '' }), angle = i * 2.4;
      img.style.setProperty('--x', Math.round(Math.cos(angle) * wide) + (tv ? 'px' : 'vw'));
      img.style.setProperty('--y', Math.round(Math.sin(angle) * high) + (tv ? 'px' : 'vh'));
      img.style.animationDelay = (i * (tv ? 250 : 110)) + 'ms';
      tunnel.appendChild(img);
    });
    var begin = new Date().getFullYear(), target = stop.from;
    number.textContent = begin;
    number.classList.remove('long');
    travelling = setInterval(function () {
      var t = Math.min(1, (Date.now() - start) / length), eased = 1 - Math.pow(1 - t, 3);
      number.textContent = Math.round(begin + (target - begin) * eased);
      if (t >= 1) arrive(stop, songs);
    }, tv ? 80 : 40);
  }

  function arrive(stop, songs) {
    clearInterval(travelling);
    travelling = -1;
    var mine = layer, trip = ++trips;
    var number = layer.querySelector('.tm-number');
    number.textContent = stop.name;
    number.classList.toggle('long', stop.name.length > 6);
    speed = .4;
    layer.classList.add('arrived');
    var shown = new Promise(function (done) { setTimeout(done, 1300); });
    Promise.all([songs, shown]).then(function (r) {
      if (layer !== mine || trip !== trips) return; // closed or turned back on the way
      if (!r[0].length) { U.toast(T('Keine Songs zum Abspielen')); back(); return; }
      Player.playList(shuffled(r[0]), 0, { context: { kind: 'timemachine', name: T('Zeitmaschine {year}', { year: stop.name }), id: stop.from + '-' + stop.to } }); // the iPhone uses the same id
      close();
      App.go('nowplaying');
    }).catch(function (e) { if (layer === mine && trip === trips) { if (tv && e && e.code === 40) close(); else back(); App.error(e); } });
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
    clearTimeout(calmTimer);
    layer.remove();
    layer = null;
    if (tv) {
      LibraryYears.pages = 1;
      if (!before || !document.contains(before) || !before.offsetParent) before = U.$('.tm-tile');
      if (before) Nav.focus(before, { noScroll: true }); else Nav.focusFirst();
      before = null;
      return;
    }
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

  // ---------------- The remote: four rows, up and down goes from one to the next, left and right changes the year
  var ROWS = ['mode', 'years', 'line', 'go'], row = 1, span = 0, painted = null, calmTimer = 0;
  var held = 0, heldSince = 0, heldAt = 0, listening = false;
  function rowOf(el) { return el.closest('.tm-mode') ? 0 : el.closest('.tm-wheel') ? 1 : el.closest('.tm-line') ? 2 : el.closest('.tm-go') ? 3 : -1; }
  // The frame goes to where the row is. Also after the years were drawn anew
  function aim() {
    if (UI.modalOpen() || layer.classList.contains('loading')) return;
    var el = row === 0 ? layer.querySelector('.tm-mode .on') : row === 1 ? layer.querySelector('.tm-year.on') : row === 2 ? layer.querySelector('.tm-bar.on') : layer.querySelector('.tm-go');
    if (el) Nav.focus(el, { noScroll: true });
  }
  // Held down it runs, quicker the longer it is held
  function step(way, now) {
    var time = now - heldSince;
    if (time > 700) {
      layer.classList.add('quick');
      clearTimeout(calmTimer);
      calmTimer = setTimeout(function () { if (layer) layer.classList.remove('quick'); }, 260);
    }
    select(at + way * (decades || time < 900 ? 1 : time < 2200 ? 2 : 4));
  }
  // Before the keys of the page behind (app.js). true: nobody else gets the key
  function remote(e, code) {
    var K = Nav.KEY, now = Date.now(), again = held === code && (e.repeat || now - heldAt < 400);
    if (!again) heldSince = now;
    held = code; heldAt = now;
    // Still held from closing the time machine: the page behind doesn't get it
    if (!layer) return again && hush === code;
    // A pairing code is on the screen, or the screen saver
    if (UI.modalOpen() || !U.$('#screensaver').classList.contains('hidden')) return false;
    App.wake();
    layer.classList.remove('pointer');
    if (code === K.BACK || code === K.ESC || code === K.BACKSPACE) {
      if (again) return true;
      hush = code;
      if (travelling) back(); else close();
      return true;
    }
    // What plays can be paused in here, too. Not on the journey: there the next music is on its way
    if (!travelling && (code === K.PLAY || code === K.PAUSE || code === K.PLAYPAUSE || code === K.STOP)) return false;
    if (travelling || !stops.length) return true;
    var focus = Nav.current(), inside = focus && layer.contains(focus);
    if (code === K.LEFT || code === K.RIGHT) {
      var way = code === K.LEFT ? -1 : 1;
      if (row === 0) Nav.focus(layer.querySelectorAll('.tm-mode button')[way < 0 ? 0 : 1], { noScroll: true });
      else step(way, now);
    } else if (code === K.UP || code === K.DOWN) {
      row = Math.max(0, Math.min(ROWS.length - 1, row + (code === K.UP ? -1 : 1)));
      aim();
    } else if (code === K.ENTER && !again) {
      if (!inside) aim();
      else if (row === 2 && focus.classList.contains('on')) travel();
      else focus.click();
    }
    return true;
  }
  var hush = 0;
  if (tv) {
    document.addEventListener('keyup', function () { held = 0; hush = 0; }, true);
    // HDMI or another app: no music may start behind it
    document.addEventListener('visibilitychange', function () { if (document.hidden && layer && travelling) back(); });
  }

  function openOnTv() {
    before = Nav.current();
    row = 1; painted = null;
    LibraryYears.pages = 2; // more than in the background: somebody waits
    layer = h('div#tm-layer.tv.loading', { dataset: { row: ROWS[1] }, onwheel: notch, onmousemove: pointed,
      // Also from the pointer (nav.js)
      onnavfocus: function (e) { var r = rowOf(e.target); layer.dataset.row = ROWS[r] || ''; if (r >= 0) row = r; } },
      h('div.tm-sky'), h('div.tm-covers'), h('div.tm-tunnel'), h('div.tm-flash'),
      h('button.tm-close.focusable', { onclick: close }, UI.icon('close')),
      h('div.tm-title', { text: T('Zeitmaschine') }),
      h('div.tm-wait', { text: T('Lädt …') }),
      h('div.tm-choose', null,
        h('div.tm-mode', null,
          h('button.on.focusable', { text: T('Jahre'), onclick: function () { setDecades(false); } }),
          h('button.focusable', { text: T('Jahrzehnte'), onclick: function () { setDecades(true); } })),
        h('div.tm-drum', null, h('div.tm-frame'), h('div.tm-wheel')), h('div.tm-floor'),
        h('div.tm-count'), h('div.tm-line'),
        h('button.tm-go.focusable', { text: T('Reise starten'), onclick: travel })),
      h('div.tm-flight', null, h('div.tm-welcome', { text: T('Willkommen in') }), h('div.tm-number')),
      h('div.tm-hint.choosing', { text: T('Links und rechts wechseln das Jahr, gedrückt halten läuft schneller') }),
      h('div.tm-hint.leaving', { text: T('Zurück bricht die Reise ab') }));
    U.$('#stage').appendChild(layer);
    stillSky(layer.querySelector('.tm-sky'));
  }
  // The pointer counts only once it really moves: the years go by under a resting one, and it would take the focus from the keys
  var spot = '';
  function pointed(e) {
    var now = e.clientX + '|' + e.clientY;
    if (spot && now !== spot) layer.classList.add('pointer');
    spot = now;
  }
  // The wheel of the Magic Remote: one year per notch
  function notch(e) {
    var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY, now = Date.now();
    e.preventDefault();
    if (!d || travelling || !stops.length || now - wheelAt < 90) return;
    wheelAt = now;
    App.wake();
    select(at + (d > 0 ? 1 : -1));
  }

  function openOnComputer() {
    before = document.activeElement;
    tabbed = false;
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
    speed = 1;
    sky(layer.querySelector('.tm-sky'));
    window.addEventListener('keydown', key, true); // before the navigation of the page behind (nav.js), which listens on the document
  }

  function open() {
    if (layer) return;
    decades = false; years = []; stops = []; waiting = null;
    travelling = 0; shownStop = '';
    if (tv) openOnTv(); else openOnComputer();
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
    if (tv) {
      LibraryYears.pages = 1; // one after the other: the start and the music come first
      if (!listening) { listening = true; Nav.onKey(remote); } // after app.js, so that it is asked first
    }
    startTimer = setTimeout(function wait() {
      if (U.$('#content .loading') && ++tries < 20) { startTimer = setTimeout(wait, 1000); return; }
      started = true;
      prepare();
    }, tv ? 8000 : 2000);
  }
  window.addEventListener('focus', prepare);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) prepare(); });

  // ---------------- The music of that year goes on until something else is played
  function topUp() {
    var c = Player.context(), range = c && c.kind === 'timemachine' && /^(\d+)-(\d+)$/.exec(c.id);
    if (filling || !range || Player.remoteActive() || // another device plays: that one keeps it going
      Player.queue().length - Player.index() > 15) return;
    // The TV keeps its queue when the music went on to another device: only the one that plays gets more. Asked once for each song
    if (tv) {
      var mark = Player.queue().length + '|' + Player.index();
      if (Player.paused() || mark === topped) return;
      topped = mark;
    }
    filling = true;
    API.randomSongs(150, undefined, +range[1], +range[2]).then(function (songs) {
      filling = false;
      if (Player.context() !== c) return;
      if (tv && Player.paused()) { topped = ''; return; }
      var queue = Player.queue(), have = {}, recent = {};
      queue.forEach(function (s, i) { have[s.id] = 1; if (i >= queue.length - Math.min(20, Math.floor(queue.length / 2))) recent[s.id] = 1; });
      var fresh = songs.filter(function (s) { return !have[s.id]; });
      // A small year: everything has played, so it starts over, without the last ones right again
      if (!fresh.length) fresh = songs.filter(function (s) { return !recent[s.id]; });
      if (fresh.length) Player.enqueue(shuffled(fresh), true);
    }).catch(function () { filling = false; });
  }
  Player.on('track', topUp);
  if (tv) Player.on('state', topUp);

  // "Time machine 1987" in the language of this device, whoever sent the music
  function label(c) {
    var range = /^(\d+)-(\d+)$/.exec(c.id);
    return range ? T('Zeitmaschine {year}', { year: nameOf(+range[1], +range[2]) }) : T('Zeitmaschine');
  }

  return { open: open, close: close, start: start, label: label, layer: function () { return layer; } };
})();
