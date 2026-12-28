/* The frame of the Windows and Mac app: top bar with search, library with playlists on the left, what is playing and
   what comes next on the right. Works with the same views and the same player as the TV. Without TonaloNative
   (on the TV) this file does nothing. Moves the existing elements instead of building new ones, so app.js keeps working. */
var Shell = (function () {
  'use strict';
  if (!U.desktop) return null;
  var h = U.h, root = document.documentElement;
  var main = U.$('#main'), sidebar = U.$('#sidebar'), content = U.$('#content');
  var WIDE = 1900, MAX = 60; // CSS pixels from which all three columns fit; songs shown in the panel
  var entry = null;          // the view on screen, as app.js keeps it

  function nav(view) { return U.$('.nav-item[data-view="' + view + '"]'); }

  // ---------------- Top bar
  var field = h('input.focusable', { id: 'top-input', type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: T('Suchen') });
  (function () {
    var home = nav('home'), search = nav('search'), settings = nav('settings'), user = U.$('#nav-user');
    home.title = T('Start'); search.title = T('Suchen'); settings.title = T('Einstellungen');
    var clear = h('button.top-clear.hidden', { title: T('Leeren'), onclick: function () { field.value = ''; paintClear(); focusSearch(); query(); } }, UI.icon('close'));
    var bar = h('div#topbar.nav-container', { dataset: { region: 'top' } },
      h('div.top-side', null, U.$('.brand', sidebar), U.$('#btn-back'),
        h('button#btn-forward.icon-btn.dim', { title: T('Vorwärts'), onclick: function () { App.forward(); } }, UI.icon('back'))),
      h('div.top-mid', null, home, h('div.top-search', null, search, field, clear)),
      h('div.top-side.end', null, settings, user));
    main.insertBefore(bar, main.firstChild);
    function paintClear() { clear.classList.toggle('hidden', !field.value); }

    // The field drives the search view, which keeps its own logic (recent searches, typos, audiobooks)
    var later = U.debounce(query, 400);
    function query() { if (entry && entry.name === 'search') entry.view.query(field.value, false); }
    field.addEventListener('focus', function () { if (!entry || entry.name !== 'search') openSearch(); });
    field.addEventListener('input', function () { paintClear(); if (!entry || entry.name !== 'search') openSearch(true); later(); });
    field.addEventListener('keydown', function (e) {
      if (e.keyCode !== 13) return;
      e.preventDefault();
      if (entry && entry.name === 'search') { field.blur(); entry.view.query(field.value, true); }
    });
    field.paint = paintClear;
  })();
  function openSearch(keep) {
    var typed = field.value;
    App.go('search', null, { root: true });
    field.value = keep ? typed : U.ustore.get('lastSearch', ''); // the view opens with the last search
    Nav.focus(field);
    if (!keep) field.select();
    field.paint();
  }
  function focusSearch() { Nav.focus(field); field.select(); }
  // Down from the top bar leads into the content; the player bar would win otherwise
  Nav.onKey(function (e, code) {
    if (code !== Nav.KEY.DOWN || UI.modalOpen() || !entry || main.classList.contains('hidden')) return false;
    var cur = Nav.current();
    if (!cur || !cur.closest('#topbar')) return false;
    field.blur();
    Nav.focusFirst(entry.view.el);
    return true;
  });
  // The search view tells what it is looking for (opened again, or a recent search picked)
  function searched(q) { if (document.activeElement !== field) { field.value = q; field.paint(); } }

  // ---------------- Library: the sections as chips, below them favorites and the playlists
  var look = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: T('Playlists durchsuchen') }), finder = h('div.lib-find.hidden', null, UI.icon('search'), look);
  var list = h('div.lib-rows'), playlists = [], seq = 0, loadedAt = 0;
  (function () {
    var lib = U.$('.side-panel.lib', sidebar), chips = U.$('.lib-list', sidebar);
    U.$('.side-panel', sidebar).classList.add('hidden'); // brand, home and search live in the top bar now
    var fold = h('button.lib-fold.focusable', { title: T('Bibliothek'), onclick: function () { U.store.set('libSmall', !U.store.get('libSmall', false)); layout(); } }, UI.icon('library'), h('span', { text: T('Bibliothek') }));
    var plus = h('button.lib-plus.focusable', { title: T('Neue Playlist'), onclick: create }, UI.icon('plus'));
    var glass = h('button.lib-plus.focusable', { title: T('Playlists durchsuchen'), onclick: function () {
      var on = finder.classList.toggle('hidden') === false;
      if (on) look.focus(); else if (look.value) { look.value = ''; drawLibrary(); }
    } }, UI.icon('search'));
    glass.classList.add('lib-glass');
    look.addEventListener('input', drawLibrary);
    look.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); glass.click(); } });
    lib.replaceChild(h('div.lib-head', null, fold, glass, plus), U.$('.side-label', lib));
    list.addEventListener('scroll', function () { list.classList.toggle('scrolled', list.scrollTop > 0); });
    lib.insertBefore(list, chips.nextSibling);
    lib.insertBefore(finder, list);
    var fav = nav('starred');
    fav.classList.add('lib-row');
    fav.title = T('Favoriten');
    fav.parentNode.insertBefore(h('button.nav-item.lib-row.focusable', { title: T('Zeitmaschine'), onclick: function () { TimeMachine.open(); } },
      UI.icon('clock'), h('span', { text: T('Zeitmaschine') })), fav.nextSibling);
  })();
  function create() {
    UI.prompt(T('Neue Playlist'), '', T('Speichern'), function (name) {
      if (name && name.trim()) API.createPlaylist(name.trim(), []).catch(App.error);
    });
  }
  function rowOf(p) {
    var el = h('button.lib-row.focusable', { title: p.name, dataset: { id: p.id }, onclick: function () {
      App.go('playlist', { id: p.id, name: p.name, coverArt: p.coverArt, owner: p.owner, count: p.songCount, pub: p.public });
    } }, UI.cover(p.coverArt || p.id, 120, 'tiny'),
      h('span.lr-text', null, h('span.lr-title.ellipsis', { text: p.name }),
        h('span.lr-sub', null, UI.Pins.has(p) ? UI.icon('pin') : null, h('span.ellipsis', { text: T.n(p.songCount || 0, '{n} Song', '{n} Songs') }))));
    el._playlist = p; // songs can be dropped here
    el.addEventListener('options', function () { Menus.playlist(p); });
    return el;
  }
  function drawLibrary() {
    var top = list.scrollTop;
    list.innerHTML = '';
    var q = SmartSearch.normalize(look.value);
    UI.Pins.sort(playlists).forEach(function (p) { if (!q || SmartSearch.normalize(p.name).indexOf(q) >= 0) list.appendChild(rowOf(p)); });
    if (q && !list.firstChild) list.appendChild(h('div.lib-none', { text: T('Nichts gefunden.') }));
    list.scrollTop = top;
    mark();
  }
  function mark() {
    var id = entry && entry.name === 'playlist' ? String(entry.params && entry.params.id) : '';
    U.$$('.lib-row[data-id]', list).forEach(function (r) { r.classList.toggle('active', r.dataset.id === id); });
  }
  function refresh() {
    var my = ++seq;
    // The views report a missing server, here it only tries again (the address may be about to change)
    API.playlists().then(function (pls) { if (my === seq) { loadedAt = Date.now(); playlists = pls || []; drawLibrary(); } })
      .catch(function () { setTimeout(function () { if (my === seq && App.account()) refresh(); }, 10000); });
  }
  // Anything that changes a playlist here shows up at once; changes from other devices when the window comes back
  ['createPlaylist', 'replacePlaylist', 'renamePlaylist', 'deletePlaylist', 'removeFromPlaylist', 'addToPlaylist'].forEach(function (k) {
    var f = API[k];
    if (f) API[k] = function () { return f.apply(API, arguments).then(function (r) { refresh(); return r; }); };
  });
  var toggle = UI.Pins.toggle;
  UI.Pins.toggle = function (p) { toggle(p); drawLibrary(); };
  window.addEventListener('focus', function () { if (App.account() && Date.now() - loadedAt > 60000) refresh(); });

  // ---------------- Right: what is playing and what comes next
  var head = h('span.sp-name.ellipsis'), body = h('div.sp-body'), shown = '';
  var panel = h('aside#sidepanel.nav-container', { dataset: { region: 'right' } },
    h('div.sp-head', null, head, h('button.icon-btn.sp-queue.focusable', { title: T('Warteschlange'), onclick: function () { App.go('queue'); } }, UI.icon('reorder')), h('button.icon-btn.focusable', { title: T('Schließen'), onclick: togglePanel }, UI.icon('close'))), body);
  main.insertBefore(panel, content.nextSibling);
  var narrowOpen = false; // a narrow window starts without the panel

  function wide() { return window.innerWidth >= WIDE; }
  function panelOn() { return wide() ? U.store.get('sidePanel', true) !== false : narrowOpen; }
  function togglePanel() {
    if (full()) { App.go('queue'); return; }
    if (wide()) U.store.set('sidePanel', !panelOn()); else narrowOpen = !narrowOpen;
    layout();
  }
  function full() { return !!entry && (entry.name === 'nowplaying' || entry.name === 'bookplayer'); }
  function playing() { return App.bookMode() || !!Player.current() || !!Player.station(); }
  function layout() {
    var open = panelOn() && !full() && playing();
    main.classList.toggle('full', full());
    main.classList.toggle('panel-on', open);
    main.classList.toggle('lib-small', !!U.store.get('libSmall', false) || (open && !wide()));
    U.$('#mp-queue').classList.toggle('on', open);
    if (open) draw(); else { shown = ''; body.innerHTML = ''; }
    var cur = Nav.current();
    if (cur && ((!open && panel.contains(cur)) || (full() && sidebar.contains(cur))) && entry) Nav.focusFirst(entry.view.el);
  }

  function now(img, title, sub, open, extra) {
    var pic = h('img.sp-cover', { alt: '' });
    if (typeof img === 'string') pic.src = img; else if (img) img.then(function (u) { pic.src = u; }).catch(function () { });
    return h('div.sp-now', null, h('button.sp-open.focusable', { title: T('Vollbild'), onclick: open }, pic),
      h('div.sp-title', { text: title || '' }), sub, extra);
  }
  function songs(title, from, items) {
    if (!items.length) return;
    body.appendChild(h('h3.sp-label', { text: title }));
    U.$('.sp-label:last-child', body).appendChild(h('button.show-all.focusable', { text: T('Alle anzeigen'), onclick: function () { App.go('queue'); } }));
    var box = UI.trackList(items, { showCover: true, header: false, onPlay: function (i) { Player.jump(from + i); },
      queueFrom: from, removeLabel: T('Aus Warteschlange entfernen'),
      remove: function (at) { at.map(function (i) { return from + i; }).sort(function (a, b) { return b - a; }).forEach(function (i) { Player.removeAt(i); }); },
      menuExtra: function (i) { return [{ icon: 'close', label: T('Aus Warteschlange entfernen'), action: function () { Player.removeAt(from + i); } }]; } });
    body.appendChild(box);
  }
  function draw() {
    if (!main.classList.contains('panel-on')) return;
    var key, st = Player.station();
    if (App.bookMode()) {
      var chapters = Book.chapters() || [], at = Book.chapterIndex();
      key = ['book', Book.itemId(), Book.episodeId(), Book.title(), at, chapters.length].join('|');
      if (key === shown) return;
      shown = key; body.innerHTML = ''; head.textContent = T('Läuft gerade');
      body.appendChild(now(Book.itemId() ? ABS.cover(Book.itemId(), 600) : null, Book.title(),
        h('div.sp-artist', { text: (Book.chapter() && Book.chapter().title) || Book.author() || '' }), function () { App.go('bookplayer'); }));
      body.scrollTop = 0;
      return;
    }
    if (st) {
      var all = Player.stations() || [];
      key = 'radio|' + st.id + '|' + all.length;
      if (key === shown) return;
      shown = key; body.innerHTML = ''; head.textContent = T('Live-Radio');
      body.appendChild(now(UI.radioArt(st.name), st.name, h('div.sp-artist', { text: T('Live-Radio') }), function () { App.go('nowplaying'); }));
      var others = all.filter(function (x) { return x.id !== st.id; });
      if (others.length) body.appendChild(h('h3.sp-label', { text: T('Sender') }));
      others.forEach(function (x) {
        body.appendChild(h('button.lib-row.focusable', { onclick: function () { Player.playStation(x); } },
          h('div.cover.tiny', null, h('img.loaded', { alt: '', src: UI.radioArt(x.name) })), h('span.lr-text', null, h('span.lr-title.ellipsis', { text: x.name }))));
      });
      body.scrollTop = 0;
      return;
    }
    var s = Player.current(), q = Player.queue(), i = Player.index();
    if (!s) return;
    var c = Player.context(), added = Math.min(Player.added(), q.length - i - 1);
    head.textContent = c && c.kind === 'radio' ? T('Radio · {name}', { name: c.name })
      : c && c.kind === 'dj' ? (DJ.line() ? T('DJ · {name}', { name: DJ.line() }) : 'DJ') : T('Läuft gerade');
    // Only what the list shows counts: the time ticks and the volume must not rebuild it
    var next = q.slice(i + 1, i + 1 + MAX);
    key = [s.id, i, q.length, added].concat(next.map(function (x) { return x.id; })).join('|');
    if (key === shown) return;
    var same = shown.split('|')[0] === String(s.id), top = body.scrollTop;
    shown = key; body.innerHTML = '';
    var artist = h('button.sp-artist.focusable', { text: s.artist || '', onclick: function () { if (s.artistId) App.go('artist', { id: s.artistId }); } });
    body.appendChild(now(API.cover(s.coverArt || s.albumId, 600), s.title, artist, function () { App.go('nowplaying'); }));
    songs(T('In der Warteschlange'), i + 1, next.slice(0, added));
    songs(T('Als Nächstes'), i + 1 + Math.min(added, MAX), next.slice(added));
    body.scrollTop = same ? top : 0;
  }
  ['track', 'queue', 'mode', 'state'].forEach(function (evt) { Player.on(evt, layout); });
  ['track', 'state'].forEach(function (evt) { Book.on(evt, layout); });
  // Chapters pass without an event of their own
  Book.on('time', function () { if (App.bookMode()) draw(); });
  window.addEventListener('resize', layout);

  // ---------------- Settings: one page with sections, switches and drop-down fields
  function setting(label, desc, control) {
    return h('div.setting', null, h('div', null, h('div.setting-label', { text: label }), desc ? h('div.setting-desc', { text: desc }) : null), control);
  }
  // On and off become a switch, everything else a field with a list
  function choice(values, current, pick) {
    var box = h('div.pick.nav-container'), btn;
    if (values.length === 2 && values[0][0] === true) {
      btn = h('button.switch.focusable', { role: 'switch', onclick: function () { current = !current; paint(); pick(current); } });
      var paint = function () { btn.classList.toggle('on', !!current); btn.setAttribute('aria-checked', String(!!current)); };
      paint();
      box.appendChild(btn);
      return box;
    }
    var label = h('span.ellipsis');
    function name() { label.textContent = (values.filter(function (v) { return v[0] === current; })[0] || values[0])[1]; }
    btn = h('button.pick-btn.focusable', { onclick: function () { if (pop && pop.parentNode === box) closePop(); else open(); } }, label, h('span.pick-arrow'));
    function open() {
      closePop();
      pop = h('div.pick-list', null, values.map(function (v) {
        return h('button.pick-item.focusable' + (v[0] === current ? '.on' : ''), { onclick: function () { current = v[0]; name(); closePop(); Nav.focus(btn); pick(current); } },
          h('span', { text: v[1] }), v[0] === current ? UI.icon('check') : null);
      }));
      box.appendChild(pop);
      // Opens upwards when there is no room below
      if (pop.getBoundingClientRect().bottom > content.getBoundingClientRect().bottom - 10) pop.classList.add('up');
      Nav.focus(U.$('.pick-item.on', pop) || pop.firstChild, { noScroll: true });
    }
    name();
    box.appendChild(btn);
    return box;
  }
  var pop = null;
  function closePop() { if (pop && pop.parentNode) pop.parentNode.removeChild(pop); pop = null; }
  // Before app.js, where Escape means one step back
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !pop || !pop.isConnected) return;
    e.preventDefault(); e.stopPropagation();
    var btn = U.$('.pick-btn', pop.parentNode);
    closePop(); Nav.focus(btn);
  }, true);
  document.addEventListener('mousedown', function (e) { if (pop && !pop.parentNode.contains(e.target)) closePop(); }, true);
  Nav.onKey(function (e, code) {
    if (!pop) return false;
    if (!pop.isConnected) { pop = null; return false; }
    if (code !== Nav.KEY.UP && code !== Nav.KEY.DOWN) return code === Nav.KEY.LEFT || code === Nav.KEY.RIGHT;
    var next = Nav.current() && Nav.current()[code === Nav.KEY.UP ? 'previousSibling' : 'nextSibling'];
    if (next && pop.contains(next)) Nav.focus(next, { noScroll: true });
    return true;
  });

  var tab = ''; // the chosen section, kept while the app runs
  // Groups the flat list of views.js into sections and adds a search over them
  function settings(el) {
    var kids = [].slice.call(el.children), title = kids.shift(), groups = [], cur = null;
    var page = h('div.settings-page'), find = h('input.focusable', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: T('Suchen') }), jumps = h('div.settings-jumps');
    kids.forEach(function (k) {
      if (k.classList.contains('settings-section')) { cur = h('section.settings-group', null, k); groups.push(cur); page.appendChild(cur); return; }
      if (!cur || k.classList.contains('version')) { page.appendChild(k); return; }
      // A single button belongs to the row above it, on its right side
      var row = cur.lastElementChild;
      if (k.classList.contains('settings-actions') && k.children.length < 2 && row.classList.contains('setting') && row.children.length === 1) row.appendChild(k);
      else cur.appendChild(k);
    });
    groups = groups.filter(function (g) { if (g.children.length < 2) page.removeChild(g); return g.children.length > 1; });
    page.insertBefore(h('div.settings-top', null, title, h('label.settings-find', null, UI.icon('search'), find), jumps), page.firstChild);
    // The sections are tabs: only the chosen one is on the page. A search looks through all of them.
    var names = groups.map(function (g) { return g.firstChild.textContent; });
    function show() {
      var at = Math.max(0, names.indexOf(tab)), searching = !!find.value;
      groups.forEach(function (g, i) { g.classList.toggle('off', !searching && i !== at); });
      [].forEach.call(jumps.children, function (b, i) { b.classList.toggle('active', !searching && i === at); });
    }
    groups.forEach(function (g, i) {
      jumps.appendChild(h('button.chip', { text: names[i], onclick: function () {
        tab = names[i];
        if (find.value) { find.value = ''; find.dispatchEvent(new Event('input')); }
        show();
        el.scrollTop = 0;
      } }));
    });
    show();
    el.appendChild(page);
    find.addEventListener('keydown', function (e) { if (e.keyCode === 13) e.preventDefault(); });
    find.addEventListener('input', function () {
      var q = SmartSearch.normalize(find.value);
      var has = function (x) { return SmartSearch.normalize(x.textContent).indexOf(q) >= 0; };
      groups.forEach(function (g) {
        var all = has(g.firstChild), any = false;
        [].slice.call(g.children, 1).forEach(function (r) { var on = all || has(r); any = any || on; r.classList.toggle('unfound', !on); });
        g.classList.toggle('unfound', !any);
      });
      show();
    });
  }

  // ---------------- What app.js and views.js report
  return {
    setting: setting, choice: choice, settings: settings,
    // Another account or a fresh start: never show the library of the one before
    create: create,
    ahead: function (on) { U.$('#btn-forward').classList.toggle('dim', !on); },
    start: function () { entry = null; look.value = ''; finder.classList.add('hidden'); playlists = []; shown = ''; list.innerHTML = ''; field.value = ''; field.paint(); refresh(); layout(); },
    view: function (e) { entry = e; main.dataset.view = e.name; if (document.activeElement !== field) { field.value = e.name === 'search' ? U.ustore.get('lastSearch', '') : ''; field.paint(); } mark(); layout(); Handling.view(e); },
    searched: searched, focusSearch: focusSearch, togglePanel: togglePanel
  };
})();
