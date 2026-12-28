/* Tonalo für Windows: was die App am PC anders macht als am TV – Maus, Tastatur, Lautstärke, Medientasten
   und Updates. Am TV gibt es TonaloNative nicht, dann tut diese Datei nichts. */
var Desktop = (function () {
  'use strict';
  if (!U.desktop) return null;
  var N = window.TonaloNative;
  var h = U.h, root = document.documentElement;
  root.classList.add('desktop');

  // ---------------- Dienst fürs iPhone: dieselbe Schnittstelle wie auf webOS, nur über Electron
  var bridges = {}, seq = 0;
  window.PalmServiceBridge = function () { this.id = ++seq; this.onservicecallback = null; };
  window.PalmServiceBridge.prototype.call = function (uri, params) { bridges[this.id] = this; N.service.call(this.id, uri, params); };
  window.PalmServiceBridge.prototype.cancel = function () { delete bridges[this.id]; N.service.cancel(this.id); };
  N.service.onMessage(function (id, msg) { var b = bridges[id]; if (b && b.onservicecallback) b.onservicecallback(msg); });

  // ---------------- Maus und Tastatur
  // Mit der Maus kein weißer Fokusring, mit den Pfeiltasten schon
  document.addEventListener('mousemove', function () { root.classList.add('mouse'); }, true);
  document.addEventListener('keydown', function () { root.classList.remove('mouse'); }, true);

  function mainOpen() { return !U.$('#main').classList.contains('hidden') && !UI.modalOpen(); }
  function typing() { return Handling.typing(); }

  Nav.onKey(function (e, code) {
    if (code === 32 && !typing() && mainOpen()) { if (App.bookMode()) Book.toggle(); else Player.toggle(); return true; }
    if (!(e.ctrlKey || e.metaKey) || !mainOpen()) return false;
    // Bei einem Hörbuch springen die Pfeile: Kapitel statt Song
    if (code === Nav.KEY.RIGHT && !typing()) { if (App.bookMode()) Book.nextChapter(); else Player.next(); return true; }
    if (code === Nav.KEY.LEFT && !typing()) { if (App.bookMode()) Book.prevChapter(); else Player.prev(); return true; }
    return false;
  });

  // Rechtsklick = Optionen (am TV die gelbe Taste)
  document.addEventListener('contextmenu', function (e) {
    e.preventDefault();
    var el = e.target.closest && e.target.closest('.focusable');
    if (!el || typing()) return;
    Nav.focus(el, { noScroll: true, noInputFocus: true });
    el.dispatchEvent(new CustomEvent('options', { bubbles: true }));
  });

  // Zurück- und Vorwärts-Taste der Maus
  document.addEventListener('mouseup', function (e) { if (e.button === 3) { e.preventDefault(); App.back(); } else if (e.button === 4) { e.preventDefault(); App.forward(); } });

  // ---------------- Lautstärke: im Mini-Player und in der Vollbildansicht (dort ist der Mini-Player weg)
  var volumeSyncs = [], lastVolume = Player.volume() || 1;
  Player.on('volume', function () {
    volumeSyncs = volumeSyncs.filter(function (v) { return v.box === mini || document.body.contains(v.box); });
    volumeSyncs.forEach(function (v) { v.sync(); });
  });
  var mini = null;

  function volumeControl(big) {
    var btn = big ? h('button.icon-btn.focusable', { title: T('Lautstärke') }) : h('button.mp-btn.focusable.nav-fallback', { title: T('Lautstärke') });
    var range = h('input.mp-volume', { type: 'range', min: 0, max: 100, step: 1 });
    function sync() {
      var v = Player.volume();
      range.value = Math.round(v * 100);
      range.style.setProperty('--fill', Math.round(v * 100) + '%');
      btn.innerHTML = Icon.svg(v ? 'volume' : 'mute');
    }
    btn.addEventListener('click', function () {
      if (Player.volume()) { lastVolume = Player.volume(); Player.setVolume(0); } else Player.setVolume(lastVolume || 1);
    });
    range.addEventListener('input', function () { Player.setVolume(range.value / 100); });
    var box = h('div.mp-volbox' + (big ? '.np-volume' : ''), null, btn, range);
    box.addEventListener('wheel', function (e) {
      e.preventDefault();
      Player.setVolume(Player.volume() + (e.deltaY < 0 ? 0.05 : -0.05));
    }, { passive: false });
    volumeSyncs.push({ box: box, sync: sync });
    sync();
    return box;
  }

  // ---------------- Medientasten und Windows-Medienanzeige
  var ms = navigator.mediaSession;
  function media() {
    if (App.bookMode()) {
      document.title = Book.title() ? Book.title() + ' · Tonalo' : 'Tonalo';
      if (!ms) return;
      var bid = Book.itemId();
      ms.metadata = new MediaMetadata({ title: Book.title(), artist: Book.author(), album: T('Hörbuch'), artwork: [] });
      if (bid) ABS.cover(bid, 512).then(function (url) { if (Book.itemId() === bid) ms.metadata = new MediaMetadata({ title: Book.title(), artist: Book.author(), album: T('Hörbuch'), artwork: [{ src: url, sizes: '512x512' }] }); }).catch(function () { });
      return;
    }
    var s = Player.current(), st = Player.station();
    document.title = st ? st.name + ' · Tonalo' : s ? s.title + (s.artist ? ' · ' + s.artist : '') : 'Tonalo';
    if (!ms) return;
    if (!s && !st) { ms.metadata = null; return; }
    var art = s ? API.cover(s.coverArt || s.albumId, 512) : '';
    ms.metadata = new MediaMetadata({
      title: st ? st.name : s.title || '',
      artist: st ? T('Radio') : s.artist || '',
      album: st ? '' : s.album || '',
      artwork: art ? [{ src: art, sizes: '512x512' }] : []
    });
  }
  function mediaState() {
    if (!ms) return;
    if (App.bookMode()) { ms.playbackState = Book.playing() ? 'playing' : 'paused'; return; }
    ms.playbackState = Player.current() || Player.station() ? (Player.paused() ? 'paused' : 'playing') : 'none';
  }
  if (ms) {
    ms.setActionHandler('play', function () { if (App.bookMode()) Book.play(); else Player.play(); });
    ms.setActionHandler('pause', function () { if (App.bookMode()) Book.pause(); else Player.pause(); });
    ms.setActionHandler('stop', function () { if (App.bookMode()) Book.pause(); else Player.pause(); });
    ms.setActionHandler('previoustrack', function () { if (App.bookMode()) Book.prevChapter(); else Player.prev(); });
    ms.setActionHandler('nexttrack', function () { if (App.bookMode()) Book.nextChapter(); else Player.next(); });
    ms.setActionHandler('seekto', function (d) { if (App.bookMode()) Book.seek(d.seekTime || 0); else if (!Player.station()) Player.seek(d.seekTime || 0); });
    ms.setActionHandler('seekbackward', function () { if (App.bookMode()) Book.skipBack(); });
    ms.setActionHandler('seekforward', function () { if (App.bookMode()) Book.skipForward(); });
  }

  // ---------------- Taskleiste (Windows) und Dock-Menü (Mac): Zustand hinaus, Befehle herein
  function transportState() {
    if (!N.transport) return;
    var book = App.bookMode(), s = Player.current(), st = Player.station();
    if (book) N.transport.state({ has: !!Book.title(), playing: Book.playing(), title: Book.title() || '', artist: Book.author() || '' });
    else N.transport.state({ has: !!(s || st), playing: !!(s || st) && !Player.paused(), title: st ? st.name : s ? s.title : '', artist: st ? '' : s ? s.artist : '' });
  }
  if (N.transport) N.transport.onCommand(function (c) {
    var book = App.bookMode();
    if (c === 'toggle') { if (book) Book.toggle(); else Player.toggle(); }
    else if (c === 'next') { if (book) Book.nextChapter(); else Player.next(); }
    else if (c === 'prev') { if (book) Book.prevChapter(); else Player.prev(); }
  });

  // ---------------- Stream-Deck-Plugin (streamdeck/): Zustand hinaus, Befehle herein – nur wenn in den Einstellungen eingeschaltet
  var sdTimer = 0;
  function sdState() {
    if (!N.streamDeck) return;
    clearTimeout(sdTimer);
    sdTimer = setTimeout(function () {
      var book = App.bookMode(), s = Player.current(), st = Player.station();
      var st2 = { shuffle: Player.shuffle(), smart: Player.smart(), volume: Player.volume(), dj: DJ.playing() };
      if (book) st2 = Object.assign(st2, { kind: 'book', playing: Book.playing(), title: Book.title() || '', artist: Book.author() || '' });
      else if (st) st2 = Object.assign(st2, { kind: 'station', playing: !Player.paused(), title: st.name || '', artist: T('Radio') });
      else if (s) st2 = Object.assign(st2, { kind: 'song', playing: !Player.paused(), title: s.title || '', artist: s.artist || '', album: s.album || '', starred: !!s.starred, coverUrl: API.cover(s.coverArt || s.albumId, 256) });
      else st2.kind = 'none';
      N.streamDeck.state(st2);
    }, 60);
  }
  function sdCommand(c, v) {
    var book = App.bookMode(), s = Player.current();
    switch (c) {
      case 'toggle': if (book) Book.toggle(); else Player.toggle(); break;
      case 'play': if (book) Book.play(); else Player.play(); break;
      case 'pause': if (book) Book.pause(); else Player.pause(); break;
      case 'next': if (book) Book.nextChapter(); else Player.next(); break;
      case 'prev': if (book) Book.prevChapter(); else Player.prev(); break;
      case 'shuffle': Player.cycleShuffle(); break; // Aus, Zufällig, Smart Shuffle
      case 'volumeUp': Player.setVolume(Player.volume() + 0.05); break;
      case 'volumeDown': Player.setVolume(Player.volume() - 0.05); break;
      case 'volume': Player.setVolume(v); break;
      case 'favorite':
        if (book || !s || Player.station()) return;
        var on = !s.starred;
        API.star('song', s.id, on).then(function () {
          Player.setStarred(s, on);
          UI.setHeart(s.id, on);
          U.toast(on ? T('Zu Favoriten hinzugefügt') : T('Aus Favoriten entfernt'));
        }).catch(App.error);
        break;
      case 'mix':
        API.randomSongs(150).then(function (list) { Player.playList(list, 0); }).catch(App.error);
        break;
      case 'radio':
        API.starred().then(function (r) {
          var seeds = U.shuffle(r.songs).slice(0, 10);
          return Radio.start(T('Dein Radio'), { seeds: seeds, seedId: seeds[0] && seeds[0].id, first: seeds[0] });
        }).catch(App.error);
        break;
      case 'dj':
        if (DJ.ready() && !(DJ.playing() && !Player.paused())) DJ.start();
        break;
    }
  }
  if (N.streamDeck) {
    N.streamDeck.onCommand(sdCommand);
    N.streamDeck.onConvert(function (bytes, mime) {
      return createImageBitmap(new Blob([bytes], { type: mime })).then(function (bmp) {
        var c = document.createElement('canvas');
        c.width = c.height = 144;
        var ctx = c.getContext('2d');
        ctx.drawImage(bmp, 0, 0, 144, 144);
        return c.toDataURL('image/jpeg', 0.85);
      });
    });
    ['track', 'state', 'volume', 'mode'].forEach(function (evt) { Player.on(evt, sdState); });
    ['track', 'state'].forEach(function (evt) { Book.on(evt, sdState); });
  }
  // With a Stream Deck on this computer the plugin is installed and kept up to date without asking. Its software
  // only loads it after a restart, so say that once. A failed copy (folder in use) is tried again at the next start.
  function pluginOffer() {
    if (!N.streamDeck) return;
    N.streamDeck.pluginStatus().then(function (st) {
      if (!st.available || st.current) return;
      N.streamDeck.pluginInstall().then(function (ok) {
        if (ok) U.toast(T('Plugin installiert. Starte die Stream-Deck-Software neu.'), 8000);
      });
    });
  }
  // Closing the window and starting with the computer: known and done by the main process
  function windowSetting() {
    var frag = document.createDocumentFragment();
    frag.appendChild(h('div.settings-section', { text: T('App') }));
    var keep = h('div.setting'), login = h('div.setting');
    frag.appendChild(keep); frag.appendChild(login);
    N.app.options().then(function (o) {
      var on = [[true, T('An')], [false, T('Aus')]];
      function row(el, label, desc, value, key) {
        el.appendChild(h('div', null, h('div.setting-label', { text: label }), h('div.setting-desc', { text: desc })));
        el.appendChild(Shell.choice(on, value, function (v) { N.app.set(key, v); }));
      }
      row(keep, T('Beim Schließen weiterlaufen'), T(Handling.mac ? 'Die Musik spielt weiter, und dein iPhone erreicht Tonalo noch. Über das Symbol im Dock öffnest du das Fenster wieder.' : 'Die Musik spielt weiter, und dein iPhone erreicht Tonalo noch. Über das Symbol neben der Uhr öffnest du das Fenster wieder.'), o.keep, 'keep');
      if (o.login === null) login.remove(); else row(login, T('Mit Windows starten'), T('Tonalo öffnet sich, wenn du dich anmeldest.'), o.login, 'login');
    });
    return frag;
  }

  // ---------------- Accent colour of one's own: a colour wheel, hue around it and paler towards the middle
  // Black text lies on the accent and the accent on a dark page: colours too dark for that are lightened, the wheel shows them so
  function wheelColor(hue, sat) {
    var c = [5, 3, 1].map(function (n) { var k = (n + hue / 60) % 6; return 1 - sat * Math.max(0, Math.min(k, 4 - k, 1)); });
    function lum(x) { return x.reduce(function (sum, v, i) { return sum + [.2126, .7152, .0722][i] * (v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4)); }, 0); }
    while (lum(c) < .25) c = c.map(function (v) { return v + (1 - v) * .04; });
    return c.map(function (v) { return Math.round(v * 255); });
  }
  function toHex(c) { return '#' + c.map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join(''); }
  // Where a colour lies on the wheel: the closest one, for colours that are not exactly on it
  function wheelPlace(hex) {
    var c = [1, 3, 5].map(function (i) { return parseInt(hex.substr(i, 2), 16); }), best = { d: Infinity };
    for (var a = 0; a < 360; a += 3) for (var s = 0; s <= 1.001; s += .04) {
      var w = wheelColor(a, s), d = Math.pow(w[0] - c[0], 2) + Math.pow(w[1] - c[1], 2) + Math.pow(w[2] - c[2], 2);
      if (d < best.d) best = { d: d, hue: a, sat: Math.min(1, s) };
    }
    return best;
  }
  function accentWheel(dots) {
    var now = App.settings().accent, own = now && !ACCENTS.some(function (x) { return x[0] === now; });
    var btn = h('button.swatch.wheel.focusable' + (own ? '.active' : ''), { title: T('Eigene Farbe'), onclick: open });
    btn.setAttribute('aria-label', T('Eigene Farbe'));
    function open() {
      var SIZE = 560, R = SIZE / 2, at = wheelPlace(App.settings().accent || ACCENTS[0][0]), hex, dragging = false;
      var canvas = h('canvas.wheel-disc'), dot = h('span.wheel-dot'), box = h('div.wheel-box', null, canvas, dot);
      canvas.width = canvas.height = SIZE;
      var ctx = canvas.getContext('2d'), img = ctx.createImageData(SIZE, SIZE);
      for (var y = 0; y < SIZE; y++) for (var x = 0; x < SIZE; x++) {
        var dx = x + .5 - R, dy = y + .5 - R, r = Math.sqrt(dx * dx + dy * dy), i = (y * SIZE + x) * 4;
        if (r > R) continue;
        var c = wheelColor((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, r / R);
        img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = Math.min(1, R - r) * 255;
      }
      ctx.putImageData(img, 0, 0);
      function paint() {
        hex = toHex(wheelColor(at.hue, at.sat));
        dot.style.left = 50 + 50 * at.sat * Math.cos(at.hue * Math.PI / 180) + '%';
        dot.style.top = 50 + 50 * at.sat * Math.sin(at.hue * Math.PI / 180) + '%';
        dot.style.backgroundColor = hex;
      }
      function pick(e) {
        var b = canvas.getBoundingClientRect(), px = (e.clientX - b.left) / b.width * 2 - 1, py = (e.clientY - b.top) / b.height * 2 - 1;
        at = { hue: (Math.atan2(py, px) * 180 / Math.PI + 360) % 360, sat: Math.min(1, Math.sqrt(px * px + py * py)) };
        paint();
        applyAccent(hex, true);
      }
      function done() {
        if (!dragging) return;
        dragging = false;
        App.setSetting('accent', hex);
        U.$$('.swatch', dots).forEach(function (s) { s.classList.toggle('active', s === btn); });
      }
      box.addEventListener('pointerdown', function (e) { if (e.button) return; e.preventDefault(); dragging = true; box.setPointerCapture(e.pointerId); pick(e); });
      box.addEventListener('pointermove', function (e) { if (dragging) pick(e); });
      box.addEventListener('pointerup', done);
      box.addEventListener('pointercancel', done);
      paint();
      var m = UI.modal(null, [{ label: T('Fertig'), icon: 'check' }], { head: { title: T('Eigene Farbe'), sub: T('Ziehen zum Auswählen') } });
      var close = m.close;
      m.close = function () { done(); close(); }; // Esc while still dragging: what is on the screen counts
      var list = U.$('.modal-list');
      list.insertBefore(box, list.firstChild);
    }
    return btn;
  }

  // ---------------- DJ am PC und Mac: ein eigenes Fenster über der Player-Leiste statt der TV-Liste (wie das Blatt am iPhone)
  var djp = null, djpTimer = 0;
  function djpClose() {
    if (!djp) return;
    clearInterval(djpTimer);
    document.removeEventListener('mousedown', djpOutside, true);
    document.removeEventListener('keydown', djpKey, true);
    djp.parentNode && djp.parentNode.removeChild(djp);
    djp = null;
  }
  function djpOutside(e) {
    if (djp && !djp.contains(e.target) && !(e.target.closest && e.target.closest('#mp-dj, #modal-layer'))) djpClose();
  }
  function djpKey(e) {
    if (e.key === 'Escape' && !UI.modalOpen()) { e.preventDefault(); e.stopPropagation(); djpClose(); }
  }
  function djPanel() {
    if (djp) { djpClose(); return; }
    djp = h('div#dj-panel');
    var title = h('div.djp-title'), busyTag = h('span.djp-busy', { text: T('wählt aus …') });
    var next = h('div.djp-next');
    var chips = h('div.djp-chips');
    var wish = h('input.djp-input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: T('Ein Wunsch, z. B. ruhig für den Abend') });
    var send = h('button.djp-send', { title: T('Wunsch senden') }, UI.icon('play'));
    var hint = h('div.djp-hint');
    var stop = h('button.djp-stop', { text: T('DJ beenden'), onclick: function () { DJ.stop(); U.toast(T('DJ beendet – die Warteschlange bleibt')); djpClose(); } });
    var shown = '';
    function ask(kind, text) { if (DJ.busy()) return; DJ.change(kind, text); update(); }
    function chip(label, icon, act) {
      var b = h('button.djp-chip', { onclick: act }, UI.icon(icon), h('span.ellipsis', { text: label }));
      chips.appendChild(b); return b;
    }
    // The wish that counts right now is marked, a click on it takes it back
    var chipsFor;
    function fillChips() {
      var on = DJ.wish(), key = JSON.stringify(on);
      if (key === chipsFor) return;
      chipsFor = key; chips.innerHTML = '';
      function drop() { DJ.clearWish(); update(); }
      chip(T('Mehr davon'), 'plus', function () { ask('more'); });
      chip(T('Etwas anderes'), 'shuffle', function () { ask('mood'); });
      DJ.moods().forEach(function (m) {
        var active = !!on && on.id === m.id, b = chip(m.label, active ? 'close' : m.icon, active ? drop : function () { ask('set', m.id); });
        if (active) { b.classList.add('on'); b.title = T('Wunsch entfernen'); }
      });
      if (on && !on.id) { var b = chip('„' + on.label + '“', 'close', drop); b.classList.add('on'); b.title = T('Wunsch entfernen'); }
    }
    function sendWish() {
      var v = wish.value.trim();
      if (!v || DJ.busy()) return;
      wish.value = '';
      ask('wish', v);
    }
    send.addEventListener('click', sendWish);
    wish.addEventListener('keydown', function (e) { if (e.keyCode === 13) { e.preventDefault(); e.stopPropagation(); sendWish(); } });
    djp.appendChild(h('div.djp-head', null, UI.icon('dj'), h('span.djp-name', { text: 'DJ' }), busyTag,
      h('button.djp-close', { title: T('Schließen'), onclick: djpClose }, UI.icon('close'))));
    djp.appendChild(title);
    djp.appendChild(next);
    djp.appendChild(h('div.djp-label', { text: T('DJ steuern') }));
    djp.appendChild(chips);
    djp.appendChild(h('div.djp-wish', null, wish, send));
    djp.appendChild(hint);
    djp.appendChild(stop);
    document.body.appendChild(djp);
    function update() {
      if (!djp) return;
      if (!DJ.playing() && !DJ.busy()) { djpClose(); return; }
      var busy = DJ.busy(), info = DJ.info();
      title.textContent = DJ.line() || T('Sets aus deiner Bibliothek');
      busyTag.style.display = busy ? '' : 'none';
      djp.classList.toggle('busy', busy);
      fillChips();
      send.disabled = busy;
      hint.textContent = T('Ersetzt die Songs nach dem aktuellen. Wünsche gehen an {host}.', { host: (info && info.host) || DJ.providerName() });
      var q = Player.queue(), i = Player.index(), list = q.slice(i + 1, i + 21);
      var key = list.map(function (s) { return s.id; }).join(',');
      if (key !== shown) {
        shown = key;
        next.innerHTML = '';
        if (list.length) {
          next.appendChild(h('div.djp-label', { text: T('Als Nächstes') }));
          var row = h('div.djp-row');
          list.forEach(function (s) {
            row.appendChild(h('div.djp-song', null, UI.cover(s.coverArt || s.albumId, 200, 'tiny'),
              h('div.djp-st.ellipsis', { text: s.title || '' }), h('div.djp-sa.ellipsis', { text: s.artist || '' })));
          });
          next.appendChild(row);
        }
      }
    }
    update();
    djpTimer = setInterval(update, 500);
    document.addEventListener('mousedown', djpOutside, true);
    document.addEventListener('keydown', djpKey, true);
  }
  // Der DJ-Knopf unten in der Player-Leiste: immer da, sobald ein KI-Schlüssel hinterlegt ist
  function djBarClick() {
    if (DJ.playing()) { djPanel(); return; }
    DJ.start().then(function (ok) { if (ok) djPanel(); });
  }
  function djBarState() {
    var b = U.$('#mp-dj');
    if (!b) return;
    b.classList.toggle('hidden', !DJ.ready());
    b.classList.toggle('on', DJ.playing());
    b.classList.toggle('dj-busy', DJ.busy());
  }

  // ---------------- DJ: Anbieter, Modell und Schlüssel am PC eintragen. Der Schlüssel geht sofort an den Hauptprozess und wird
  // hier aus dem Feld gelöscht; die Oberfläche liest ihn nie zurück.
  function djSetup() {
    var PROV = [['anthropic', 'Anthropic (Claude)'], ['gemini', 'Google Gemini'], ['ollamaCloud', 'Ollama Cloud'], ['ollama', T('Ollama (eigener Rechner)')]];
    var HINT = { anthropic: 'claude-haiku-5-5', gemini: 'gemini-2.5-flash', ollamaCloud: 'gpt-oss:120b', ollama: 'llama3.1' };
    var prov = (DJ.info() && DJ.info().provider) || 'anthropic';
    var m = UI.modal(null, [{ label: T('Abbrechen'), icon: 'prev' }], { head: { title: T('KI für den DJ'), sub: T('Der Schlüssel wird auf diesem Computer verschlüsselt gespeichert und geht nur an den Anbieter.') } });
    var chips = h('div.chips.nav-container');
    var model = h('input.modal-input.focusable', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: T('Modell') });
    var key = h('input.modal-input.focusable', { type: 'password', autocomplete: 'off', placeholder: T('API-Schlüssel') });
    var addr = h('input.modal-input.focusable', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: T('Adresse des Ollama-Servers') });
    var status = h('div.setting-desc'), mlist = h('div.chips.nav-container'), names = [], seq = 0;
    function drawModels() {
      mlist.innerHTML = '';
      names.forEach(function (n) {
        mlist.appendChild(UI.chip(n, function () { model.value = n; drawModels(); }, model.value.trim() === n));
      });
    }
    // Fragt den Anbieter, welche Modelle er mit diesem Schlüssel (oder auf diesem Ollama-Server) anbietet
    function load() {
      var q = { provider: prov };
      if (prov === 'ollama') q.address = addr.value.trim(); else q.key = key.value.trim();
      if (!(prov === 'ollama' ? q.address : q.key)) return;
      var mine = ++seq;
      status.textContent = T('Modelle werden geladen …');
      DJ.models(q).then(function (list) {
        if (mine !== seq) return;
        names = list;
        status.textContent = list.length ? T('Wähle ein Modell:') : T('Keine Modelle gefunden.');
        if (list.length && !model.value.trim()) model.value = list.indexOf(HINT[prov]) >= 0 ? HINT[prov] : list[0];
        drawModels();
      }, function (e) { if (mine === seq) status.textContent = e.message; });
    }
    function fill() {
      seq++; names = []; mlist.innerHTML = ''; status.textContent = '';
      chips.innerHTML = '';
      PROV.forEach(function (p) {
        chips.appendChild(UI.chip(p[1], function () { if (prov !== p[0]) { model.value = ''; key.value = ''; } prov = p[0]; fill(); }, prov === p[0]));
      });
      model.placeholder = T('Modell') + ' (' + HINT[prov] + ')';
      key.style.display = prov === 'ollama' ? 'none' : '';
      addr.style.display = prov === 'ollama' ? '' : 'none';
    }
    fill();
    function save() {
      var cfg = { provider: prov, model: model.value.trim() || HINT[prov] };
      if (prov === 'ollama') cfg.address = addr.value.trim(); else cfg.key = key.value.trim();
      if (prov === 'ollama' ? !cfg.address : !cfg.key) return;
      DJ.configure(cfg).then(function () {
        key.value = '';
        m.close();
        U.toast(T('DJ eingerichtet.'));
        App.reload();
      }, function (e) { U.toast((e && e.message) || T('Das hat nicht geklappt. Prüfe Modell, Schlüssel und Adresse.'), 7000); });
    }
    [key, addr].forEach(function (i) {
      i.addEventListener('change', load);
      i.addEventListener('paste', function () { setTimeout(load, 50); });
    });
    model.addEventListener('input', drawModels);
    [model, key, addr].forEach(function (i) {
      i.addEventListener('keydown', function (e) { if (e.keyCode === 13) { e.preventDefault(); e.stopPropagation(); save(); } });
    });
    var ok = h('button.modal-item.focusable', { onclick: save }, UI.icon('play'), h('span', { text: T('Speichern') }));
    var list = U.$('.modal-list', m.box);
    list.insertBefore(ok, list.firstChild);
    var more = h('button.modal-item.focusable', { onclick: load }, UI.icon('refresh'), h('span', { text: T('Modelle laden') }));
    list.insertBefore(h('div', null, chips, model, key, addr, status, mlist), ok);
    list.insertBefore(more, ok);
    Nav.focus(model, { noInputFocus: true });
  }

  // ---------------- Updates: kommen als neues Release auf GitHub, geladen und installiert wird in der App
  var upd = { state: 'idle' };
  var settingRow = null, offered = {};
  // "Install" was chosen. Kept for the session, a new language loads the page again in the middle of the download
  function wanted(on) {
    if (on === undefined) return sessionStorage.getItem('updWanted') === '1';
    if (on) sessionStorage.setItem('updWanted', '1'); else sessionStorage.removeItem('updWanted');
  }

  function statusText() {
    switch (upd.state) {
      case 'checking': return T('Suche nach Updates …');
      case 'none': return T('Tonalo ist aktuell');
      case 'available': return T('Tonalo {version} ist da', { version: shortVersion(upd.version) });
      case 'downloading': return T('Update wird geladen … {n} %', { n: Math.round(upd.percent || 0) });
      case 'ready': return T('Das Update wird geladen, danach startet Tonalo neu.');
      case 'error': return T('Fehler: {msg}', { msg: upd.error || '?' });
      default: return 'v' + shortVersion(APP_VERSION);
    }
  }

  // upd.manual: a Mac app that can't be replaced where it is, "download" opens the browser
  function load() { if (upd.manual) wanted(false); N.updates.download(); }
  // The offer may have been open for a while: if GitHub was asked again since, wait for that answer or ask once more
  function install() {
    wanted(true);
    if (upd.state === 'available') load();
    else if (upd.state === 'ready') N.updates.install();
    else N.updates.check();
  }

  function offer() {
    if (offered[upd.version] || UI.modalOpen()) return;
    offered[upd.version] = true;
    UI.modal(null, [
      { icon: 'play', label: upd.manual ? T('Herunterladen') : T('Jetzt installieren'), action: install },
      { icon: 'close', label: T('Später') }
    ], { head: { title: T('Tonalo {version} ist da', { version: shortVersion(upd.version) }), sub: upd.manual ? T('Lädt im Browser. Danach in „Programme“ ziehen.') : T('Das Update wird geladen, danach startet Tonalo neu.') } });
  }

  N.updates.onStatus(function (s) {
    upd = s || { state: 'idle' };
    if (upd.state === 'available') { if (wanted()) load(); else offer(); }
    if (upd.state === 'downloading') U.toast(statusText(), 4000);
    if (upd.state === 'ready' && wanted()) N.updates.install();
    if (upd.state === 'error' && wanted()) U.toast(statusText(), 6000);
    if (upd.state === 'error' || upd.state === 'none') wanted(false);
    if (settingRow && document.body.contains(settingRow)) fillSetting();
  });

  function fillSetting() {
    var label = U.$('.setting-label', settingRow), actions = U.$('.nav-container', settingRow);
    label.textContent = statusText();
    U.$('.setting-desc', settingRow).textContent = upd.manual ? T('Tonalo fragt bei GitHub nach neuen Versionen. Den Download öffnest du im Browser und ziehst die App danach in „Programme“.') : T('Updates kommen direkt von GitHub und werden in der App installiert.');
    actions.innerHTML = '';
    var busy = upd.state === 'checking' || upd.state === 'downloading';
    if (upd.state === 'available' || upd.state === 'ready') actions.appendChild(UI.button(upd.manual ? T('Herunterladen') : T('Jetzt installieren'), install, 'primary', 'play'));
    else if (!busy) actions.appendChild(UI.button(T('Nach Updates suchen'), function () { N.updates.check(); }, 'outline', 'refresh'));
  }

  function updateSetting() {
    var frag = document.createDocumentFragment();
    frag.appendChild(h('div.settings-sub', { text: T('Updates') }));
    settingRow = h('div.setting', null,
      h('div', null, h('div.setting-label'), h('div.setting-desc')),
      h('div.nav-container'));
    fillSetting();
    frag.appendChild(settingRow);
    return frag;
  }

  // ---------------- Eigene Header bei der Anmeldung (Cloudflare Access …). Die Werte kennt nur der Hauptprozess.
  var hdrBox = null, hdrRows = null;

  function headerRow(name, stored) {
    var nameIn = h('input.focusable.hdr-name', { type: 'text', placeholder: T('Name'), autocomplete: 'off', spellcheck: 'false' });
    var valueIn = h('input.focusable.hdr-value', { type: 'password', autocomplete: 'off', placeholder: stored ? T('Gespeichert') : T('Wert') });
    nameIn.value = name || '';
    var del = h('button.icon-btn.focusable', { title: T('Header entfernen') }, Icon.el('close'));
    var row = h('div.hdr-row', null, nameIn, valueIn, del);
    del.addEventListener('click', function () { row.remove(); Nav.focus(U.$('#btn-hdr-add')); });
    hdrRows.appendChild(row);
    return nameIn;
  }

  function fillHeaders(url) {
    hdrRows.innerHTML = '';
    if (!url) return Promise.resolve();
    return N.headers.names(API.normalizeUrl(url)).then(function (names) {
      hdrRows.innerHTML = '';
      names.forEach(function (n) { headerRow(n, true); });
      if (names.length) hdrBox.classList.remove('hidden');
    });
  }

  function typedValue() { return U.$$('.hdr-value', hdrRows).some(function (v) { return v.value; }); }

  function buildHeaders() {
    hdrRows = h('div#hdr-rows');
    hdrBox = h('div#hdr-box.hidden', null,
      hdrRows,
      h('div.hdr-actions', null,
        h('button#btn-hdr-add.btn.outline.focusable', { text: T('Header hinzufügen'), onclick: function () { Nav.focus(headerRow(''), { noInputFocus: true }); } }),
        h('button#btn-hdr-cf.btn.outline.focusable', { text: T('Cloudflare-Access-Header'), onclick: function () {
          var have = U.$$('.hdr-name', hdrRows).map(function (n) { return n.value.toLowerCase(); }), first = null;
          ['CF-Access-Client-Id', 'CF-Access-Client-Secret'].forEach(function (n) {
            if (have.indexOf(n.toLowerCase()) < 0) { var el = headerRow(n); first = first || el; }
          });
          if (first) Nav.focus(first.parentNode.querySelector('.hdr-value'), { noInputFocus: true });
        } })),
      h('p.hdr-hint.muted', { text: T('Wird bei jeder Anfrage an diesen Server mitgeschickt, auch für Musik und Cover. Für Cloudflare Access: in Zero Trust ein Service-Token anlegen und Client-ID und Client-Secret eintragen. Die Werte liegen verschlüsselt auf diesem Computer.') }));
    var toggle = h('button#btn-hdr.btn.outline.focusable', { text: T('Eigene Header'), onclick: function () { hdrBox.classList.toggle('hidden'); } });
    var login = U.$('#btn-login');
    login.parentNode.insertBefore(toggle, login);
    login.parentNode.insertBefore(hdrBox, login);
    // Andere Adresse: deren gespeicherte Header zeigen – aber nichts wegwerfen, was gerade eingetippt wurde
    U.$('#in-url').addEventListener('change', function () { if (!typedValue()) fillHeaders(U.$('#in-url').value); });
  }

  function showHeaders(url) {
    if (!hdrBox) buildHeaders(); // der Start zeigt die Anmeldung vor unserem DOMContentLoaded
    hdrBox.classList.add('hidden');
    fillHeaders(url);
  }

  function headerError(r) {
    switch (r.error) {
      case 'name': return T('Ungültiger Header-Name: {name}', { name: r.name || '?' });
      case 'empty': return T('Header „{name}“ hat keinen Wert.', { name: r.name });
      case 'value': return T('Ungültiger Wert für Header „{name}“.', { name: r.name });
      case 'many': return T('Zu viele Header.');
      case 'https': return T('Header gehen nur über https, im Heimnetz auch über http.');
      case 'crypto': return T('Die Header können auf diesem Computer nicht verschlüsselt gespeichert werden.');
      default: return T('Ungültige Server-URL.');
    }
  }

  function tryHeaders(url) {
    var rows = U.$$('.hdr-row', hdrRows).map(function (r) {
      return { name: U.$('.hdr-name', r).value, value: U.$('.hdr-value', r).value };
    });
    return N.headers.attempt(url, rows).then(function (r) {
      if (r && r.error) { var e = new Error(headerError(r)); e.headers = true; throw e; }
    });
  }

  // ---------------- Eigene Header nachträglich ändern (Einstellungen), ohne sich neu anzumelden.
  // Die neuen Header gelten erst nur zur Probe: antwortet der Server damit, werden sie gespeichert – sonst bleibt alles beim Alten.
  // check: eine Anfrage an genau diesen Server, die nur mit richtigen Headern gelingt.
  function editHeaders(title, url, check, done) {
    var m = UI.modal(title, [{ label: T('Abbrechen'), icon: 'prev', action: function () { N.headers.discard(); } }]);
    m.box.classList.add('hdr-modal');
    var rows = h('div.hdr-rows');
    var msg = h('div.msg');
    function row(name, stored) {
      var nameIn = h('input.focusable.hdr-name', { type: 'text', placeholder: T('Name'), autocomplete: 'off', spellcheck: 'false' });
      var valueIn = h('input.focusable.hdr-value', { type: 'password', autocomplete: 'off', placeholder: stored ? T('Gespeichert') : T('Wert') });
      nameIn.value = name || '';
      var del = h('button.icon-btn.focusable', { title: T('Header entfernen') }, Icon.el('close'));
      var el = h('div.hdr-row', null, nameIn, valueIn, del);
      del.addEventListener('click', function () { rows.removeChild(el); Nav.focus(add); });
      // Enter im Feld speichert
      [nameIn, valueIn].forEach(function (i) { i.addEventListener('keydown', function (e) { if (e.keyCode === 13) { e.preventDefault(); e.stopPropagation(); save(); } }); });
      rows.appendChild(el);
      return el;
    }
    var add = h('button.btn.outline.focusable', { text: T('Header hinzufügen'), onclick: function () { Nav.focus(U.$('.hdr-name', row('')), { noInputFocus: true }); } });
    var cf = h('button.btn.outline.focusable', { text: T('Cloudflare-Access-Header'), onclick: function () {
      var have = U.$$('.hdr-name', rows).map(function (n) { return n.value.toLowerCase(); }), first = null;
      ['CF-Access-Client-Id', 'CF-Access-Client-Secret'].forEach(function (n) {
        if (have.indexOf(n.toLowerCase()) < 0) { var el = row(n); first = first || el; }
      });
      if (first) Nav.focus(U.$('.hdr-value', first), { noInputFocus: true });
    } });
    var busy = false;
    function save() {
      if (busy) return;
      var list = U.$$('.hdr-row', rows).map(function (r) { return { name: U.$('.hdr-name', r).value, value: U.$('.hdr-value', r).value }; });
      busy = true;
      msg.className = 'msg';
      msg.textContent = T('Verbinde …');
      N.headers.attempt(url, list).then(function (r) {
        if (r && r.error) { var e = new Error(headerError(r)); e.headers = true; throw e; }
        return check();
      }).then(function () {
        return N.headers.commit();
      }).then(function () {
        busy = false;
        m.close();
        U.toast(T('Header gespeichert'));
        if (done) done();
      }, function (e) {
        busy = false;
        N.headers.discard();
        msg.className = 'msg error';
        msg.textContent = e && e.headers ? e.message : T('Mit diesen Headern antwortet der Server nicht. Es wurde nichts geändert.');
      });
    }
    var ok = h('button.modal-item.focusable', { onclick: save }, Icon.el('edit'), h('span', { text: T('Prüfen und speichern') }));
    var list = U.$('.modal-list', m.box);
    var body = h('div.hdr-body.nav-container', null, rows, h('div.hdr-actions', null, add, cf),
      h('p.hdr-hint.muted', { text: T('Wird bei jeder Anfrage an diesen Server mitgeschickt, auch für Musik und Cover. Ein leerer Wert behält den gespeicherten. Die Werte liegen verschlüsselt auf diesem Computer.') }), msg);
    list.insertBefore(ok, list.firstChild);
    list.insertBefore(body, ok);
    N.headers.names(url).then(function (names) {
      names.forEach(function (n) { row(n, true); });
      Nav.focus(names.length ? U.$('.hdr-value', rows) : add, { noInputFocus: true });
    });
    return m;
  }

  // Die Zeile in den Einstellungen: welche Header für den Server gespeichert sind, und der Weg, sie zu ändern
  function headerSetting(label, url, check) {
    var desc = h('div.setting-desc', { text: url });
    function refresh() {
      N.headers.names(url).then(function (names) {
        desc.textContent = names.length ? url + ' • ' + names.join(', ') : url + ' • ' + T('Keine eigenen Header');
      });
    }
    refresh();
    return h('div.setting', null, h('div', null, h('div.setting-label', { text: label }), desc),
      h('div.nav-container', null, UI.button(T('Ändern'), function () { editHeaders(label, url, check, refresh); }, 'outline', 'edit')));
  }

  // ---------------- Zwei Adressen für einen Server: zu Hause die im Heimnetz, unterwegs die von außen.
  // Wie am iPhone: die Heimadresse gilt erst, wenn dort derselbe Server antwortet wie außen, und nur in dem Netz, in dem das
  // geprüft wurde. In einem fremden Netz mit denselben Adressen bekäme sonst irgendein Gerät die Anmeldung, unverschlüsselt.
  var routeSeq = 0, homePrint = null, lastPrint = null, lastCheck = 0, routeShown = null;
  function hostOf(u) { return String(u || '').replace(/^https?:\/\//i, '').split(/[\/:?#]/)[0]; }
  function setHome(v) {
    var was = API.atHome();
    API.setHome(v);
    if (!v) homePrint = null;
    if (was && !v) Player.addressChanged();
    if (routeShown) routeShown();
  }
  function checkRoute() {
    var acc = App.account(), r = API.routes(), seq = ++routeSeq;
    lastCheck = Date.now();
    if (!acc || !r) { setHome(false); return; }
    var host = hostOf(r.home);
    N.net.state(host).then(function (n) {
      if (seq !== routeSeq) return;
      lastPrint = n.print;
      if (API.atHome() && n.print !== homePrint) setHome(false);
      if (n.same === false || !navigator.onLine) { setHome(false); return; }
      return Promise.all([API.identity(r.home), API.identity(r.outside)]).then(function (v) {
        var key = 'ident.' + acc.id, ok = false;
        if (v[0]) {
          if (v[1]) U.store.set(key, v[1]);
          // Von innen ist die Adresse von außen nicht immer erreichbar: dann zählt, was sie zuletzt geantwortet hat.
          // Noch nie von außen gesehen: kein Vertrauen.
          ok = U.store.get(key) === v[0];
        }
        return N.net.state(host).then(function (n2) {
          if (seq !== routeSeq || App.account() !== acc) return;
          ok = ok && n2.print === n.print; // das Netz darf beim Fragen nicht gewechselt haben
          homePrint = ok ? n.print : null;
          setHome(ok);
        });
      });
    });
  }
  API.onRouteLost(function () { homePrint = null; Player.addressChanged(); if (routeShown) routeShown(); checkRoute(); });
  window.addEventListener('online', checkRoute);
  window.addEventListener('offline', checkRoute);
  setInterval(function () {
    var r = API.routes();
    if (!r) return;
    N.net.state(hostOf(r.home)).then(function (n) {
      if (n.print !== lastPrint || Date.now() - lastCheck > 5 * 60 * 1000) checkRoute();
    });
  }, 20000);

  function editAlt(done) {
    var cfg = API.getConfig();
    var m = UI.modal(T('Zweite Adresse'), [{ label: T('Abbrechen'), icon: 'prev' }]);
    m.box.classList.add('hdr-modal');
    var input = h('input.modal-input.focusable', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: T('z. B. 192.168.1.10:4533') });
    input.value = cfg.alt || '';
    var msg = h('div.msg');
    var RULE = T('Eine der beiden Adressen muss im Heimnetz liegen, die andere von außen erreichbar sein.');
    function save() {
      var u = API.normalizeUrl(input.value);
      msg.className = 'msg error';
      if (!u) { msg.textContent = RULE; return; }
      if (u === cfg.url) { msg.textContent = T('Mit dieser Adresse bist du schon angemeldet.'); return; }
      if (API.isLocal(u) === API.isLocal(cfg.url)) { msg.textContent = RULE; return; }
      m.close();
      App.setAlt(u);
      U.toast(T('Zweite Adresse gespeichert'));
      done();
    }
    input.addEventListener('keydown', function (e) { if (e.keyCode === 13) { e.preventDefault(); e.stopPropagation(); save(); } });
    var list = U.$('.modal-list', m.box);
    var ok = h('button.modal-item.focusable', { onclick: save }, Icon.el('edit'), h('span', { text: T('Speichern') }));
    var body = h('div.hdr-body.nav-container', null, input,
      h('p.hdr-hint.muted', { text: RULE + ' ' + T('Zu Hause nimmt Tonalo die Adresse im Heimnetz, sobald dort derselbe Server antwortet, unterwegs die andere. Eigene Header gehen nur an die Adresse von außen.') }), msg);
    list.insertBefore(ok, list.firstChild);
    list.insertBefore(body, ok);
    if (cfg.alt) {
      var del = h('button.modal-item.focusable.danger', { onclick: function () { m.close(); App.setAlt(''); U.toast(T('Zweite Adresse entfernt')); done(); } },
        Icon.el('trash'), h('span', { text: T('Zweite Adresse entfernen') }));
      list.insertBefore(del, ok.nextSibling);
    }
    Nav.focus(input, { noInputFocus: true });
  }

  // Die Zeile in den Einstellungen: die zweite Adresse und welche der beiden gerade benutzt wird
  // Windows: a firewall that blocks the iPhone gives no sign on the phone, so say it here and offer to fix it
  function firewallSetting() {
    var box = h('div');
    function fill() {
      if (!N.firewall) return;
      N.firewall.status().then(function (st) {
        box.innerHTML = '';
        if (!st.blocked) return;
        var btn = UI.button(T('Freigeben'), function () {
          btn.disabled = true;
          N.firewall.allow().then(function (ok) {
            U.toast(ok ? T('Freigegeben. Verbinde dein iPhone jetzt noch einmal.') : T('Die Freigabe hat nicht geklappt. Dafür sind Administratorrechte nötig.'), 7000);
            fill();
          });
        }, 'primary', 'check');
        box.appendChild(h('div.setting', null, h('div', null,
          h('div.setting-label', { text: T('Die Windows-Firewall blockiert dein iPhone') }),
          h('div.setting-desc', { text: T('Ohne Freigabe erscheint beim Verbinden kein Code. Freigegeben wird nur Tonalo, nur in privaten Netzen. Windows fragt dafür nach Administratorrechten.') }))));
        box.appendChild(h('div.settings-actions.nav-container', null, btn));
      });
    }
    fill();
    return box;
  }
  function altSetting(changed) {
    var desc = h('div.setting-desc');
    function paint() {
      var cfg = API.getConfig();
      if (!cfg || !document.body.contains(desc)) return;
      desc.textContent = !cfg.alt ? T('Keine zweite Adresse')
        : cfg.alt + ' • ' + T('Gerade benutzt: {url}', { url: API.base() });
    }
    var row = h('div.setting', null, h('div', null, h('div.setting-label', { text: T('Zweite Adresse') }), desc),
      h('div.nav-container', null, UI.button(T('Ändern'), function () { editAlt(changed); }, 'outline', 'edit')));
    routeShown = function () { setTimeout(paint, 0); };
    setTimeout(paint, 0);
    return row;
  }

  function commitHeaders() {
    U.$$('.hdr-value', hdrRows).forEach(function (v) { v.value = ''; });
    return N.headers.commit();
  }

  // Antwortet ein Proxy statt Navidrome (Login-Seite, 403, keine CORS-Freigabe), sagt "Failed to fetch" niemandem etwas
  function headerProblem(e, msg) {
    if (e.headers) { msg.textContent = e.message; return true; }
    if (e.code != null || !/TypeError|SyntaxError/.test(e.name) && !/^HTTP 4/.test(e.message)) return false;
    msg.textContent = T('Keine Antwort von Navidrome. Liegt der Server hinter Cloudflare Access oder einem anderen Proxy, prüfe die eigenen Header.');
    return true;
  }

  // ---------------- Fenster
  document.addEventListener('DOMContentLoaded', function () {
    var bar = h('div#titlebar');
    document.body.appendChild(bar);
    function size() { bar.style.height = N.titleBar() + 'px'; }
    size();
    window.addEventListener('resize', size);
    var hint = U.$('.users-hint');
    if (hint) hint.textContent = T('Rechtsklick: Konto verwalten');
    pill = h('button#linkpill.focusable.hidden', { onclick: function () { Remote.sheet(); } });
    U.$('#topbar .top-side.end').insertBefore(pill, U.$('#topbar .nav-item[data-view="settings"]'));
    mini = volumeControl(false);
    U.$('.mp-right').insertBefore(mini, U.$('.mp-right').firstChild);
    var djBtn = h('button#mp-dj.mp-btn.focusable.nav-fallback.hidden', { title: 'DJ', onclick: djBarClick }, UI.icon('dj'));
    djBtn.addEventListener('options', function () { if (DJ.ready()) Menus.dj(); });
    U.$('.mp-right').insertBefore(djBtn, U.$('#mp-lyrics'));
    U.$('.mp-right').insertBefore(h('button#mp-devices.mp-btn.focusable.nav-fallback', { title: T('Geräte'), onclick: function () { Remote.sheet(); } }, UI.icon('laptop')), U.$('#mp-open'));
    Handling.columns();
    ['mode', 'track', 'state'].forEach(function (evt) { Player.on(evt, djBarState); });
    djBarState();
    ['track', 'state'].forEach(function (evt) { Player.on(evt, function () { media(); mediaState(); transportState(); }); Book.on(evt, function () { media(); mediaState(); transportState(); }); });
    N.updates.ready();
    setTimeout(pluginOffer, 5000);
  });

  // ---------------- In the top bar: which devices are connected right now, like on the TV. A click opens the list
  var pill = null, links = [];
  function linked(list) {
    if (!pill) return;
    var own = [], guests = [];
    links = list || [];
    document.dispatchEvent(new CustomEvent('links'));
    (list || []).forEach(function (p) { (p.guest ? guests : own).push(p.device); });
    var parts = [];
    if (own.length) parts.push(T('Verbunden mit {name}', { name: own.join(', ') }));
    if (guests.length) parts.push(T('Jukebox-Gäste: {names}', { names: guests.join(', ') }));
    var names = own.concat(guests); // one's own before the guests of the jukebox
    if (!names.length && Nav.current() === pill) Nav.focus(U.$('#nav-user'));
    pill.innerHTML = '';
    pill.classList.toggle('hidden', !names.length);
    document.documentElement.classList.toggle('linked', names.length > 0); // colors the devices button in the player
    if (!names.length) return;
    pill.title = parts.join(' · ');
    pill.appendChild(Icon.el(Link.deviceIcon(names[0])));
    pill.appendChild(h('span.ellipsis', { text: names[0] }));
    if (names.length > 1) pill.appendChild(h('b', { text: '+' + (names.length - 1) }));
  }

  return { showHeaders: showHeaders, tryHeaders: tryHeaders, commitHeaders: commitHeaders,
    dropHeaders: function () { N.headers.discard(); },
    // Auch die Adressen von Audiobookshelf: ihre Header bleiben, solange das Konto da ist
    keepHeaders: function (list) { var urls = []; list.forEach(function (a) { urls.push(a.url); if (a.alt) urls.push(a.alt); if (a.abs && a.abs.url) urls.push(a.abs.url); }); N.headers.keepOnly(urls); },
    headerProblem: headerProblem, headerSetting: headerSetting, altSetting: altSetting, firewallSetting: firewallSetting, checkRoute: checkRoute,
    updateSetting: updateSetting, accentWheel: accentWheel, djSetup: djSetup, djPanel: djPanel, volume: function () { return volumeControl(true); }, linked: linked, links: function () { return links; }, windowSetting: windowSetting };
})();
