/* What only the TV has: the bar at the top, the large picture on Home and the settings in sections, made for the arrow keys.
   The PC and Mac do this in shell.js. */
var TV = (function () {
  'use strict';
  if (U.desktop) return null;
  var h = U.h, main = U.$('#main'), bar = U.$('#sidebar'), content = U.$('#content'), mini = U.$('#miniplayer');
  var LIBRARY = ['playlists', 'starred', 'albums', 'artists', 'genres', 'radio', 'books', 'queue'];

  // ---------------- The bar at the top: what is playing, the three ways in, the account. The library has its sections in a second row
  var item = function (view) { return U.$('.nav-item[data-view="' + view + '"]', bar); };
  var lib = h('button.nav-item.focusable', { onclick: function () { App.go(last, null, { root: true }); } }, Icon.el('library'), h('span', { 'data-i18n': '', text: 'Bibliothek' }));
  var last = 'playlists';
  var mid = h('div.tb-mid.nav-container', null, item('home'), item('search'), lib);
  var linkBtn = h('button.nav-item.tb-link.focusable.hidden', { onclick: showDevices });
  var right = h('div.tb-right.nav-container', null, linkBtn, U.$('#nav-user'), item('settings'));
  var tabs = h('div.tb-lib.nav-container', null, LIBRARY.map(item));
  // The panels stay in the page, out of sight: app.js looks for what is in them
  var old = h('div.hidden', null, [].slice.call(bar.children));
  mini.removeAttribute('data-region');
  U.$$('.nav-fallback', mini).forEach(function (x) { x.classList.remove('nav-fallback'); });
  // Moving bars while it plays, the line below shows how far it is, a new song slides in
  U.$('#mp-info').appendChild(h('span.mp-eq', null, h('i'), h('i'), h('i'), h('i')));
  U.$('#mp-info').appendChild(U.$('.mp-progress', mini));
  var chipSong = null;
  function chipState() {
    var book = App.bookMode(), s = Player.current(), st = Player.station();
    mini.classList.toggle('playing', book ? Book.playing() : !!(s || st) && !Player.paused());
    var key = book ? 'b' + Book.itemId() : st ? 'r' + st.name : s ? s.id : null;
    if (key === chipSong) return;
    var first = chipSong === null;
    chipSong = key;
    if (first) return;
    var info = U.$('#mp-info');
    info.classList.remove('fresh');
    void info.offsetWidth; // starts the animation again
    info.classList.add('fresh');
  }
  ['track', 'state', 'queue'].forEach(function (evt) { Player.on(evt, chipState); });
  ['track', 'state'].forEach(function (evt) { Book.on(evt, chipState); });
  [mini, mid, right, tabs, old].forEach(function (x) { bar.appendChild(x); });
  document.documentElement.classList.add('topbar');

  // Coming up from the page the remote lands where one is, not on whatever lies closest
  bar._enter = function () { return U.$('.nav-item.active', main.classList.contains('in-lib') ? tabs : bar) || U.$('.nav-item.here', bar) || item('home'); };

  // The settings begin at their sections, not at the option that happens to lie below the cog
  content._enter = function () { return U.$('.settings-nav .chip.active', content); };

  // Close to the top the page goes all the way up and the bar is there; further down the page has the screen to itself
  content.addEventListener('navfocus', function (e) {
    var v = U.$('.view', content);
    if (!v || Nav.pointerActive() || v.classList.contains('np')) return;
    var k = v.getBoundingClientRect().height / (v.offsetHeight || 1), r = e.target.getBoundingClientRect();
    if ((r.bottom - v.getBoundingClientRect().top) / k + v.scrollTop < v.clientHeight - 60) v.scrollTop = 0;
  });
  content.addEventListener('scroll', function (e) {
    if (e.target.classList && e.target.classList.contains('view')) main.classList.toggle('scrolled', e.target.scrollTop > 30);
  }, true);
  bar.addEventListener('navfocus', function () { var v = U.$('.view', content); if (v) v.scrollTop = 0; });

  function view(e) {
    main.dataset.view = e.name;
    var inLib = LIBRARY.indexOf(e.name) >= 0, active = U.$('.nav-item.active', tabs);
    if (inLib) last = e.name;
    main.classList.toggle('in-lib', inLib);
    main.classList.toggle('scrolled', e.view.el.scrollTop > 30);
    lib.classList.toggle('here', !!active);
    if (active) tabs._lastFocused = active;
    // One row for all players that are open on the way back
    var ctx = e.name === 'nowplaying' && U.$('.np-context', e.view.el);
    if (ctx) ctx.parentNode.insertBefore(npDevices, ctx.nextSibling);
  }

  // ---------------- Connected devices: one pill in the bar, one for each in the player. One's own before the guests of the jukebox
  var devices = [], npDevices = h('div.np-devices');
  function deviceIcon(d) { return /mac|pc|laptop|book|desktop|windows/i.test(d.device) && !/iphone|ipad/i.test(d.device) ? 'laptop' : 'phone'; }
  function deviceLabel(d) { return d.guest ? T('{name} (Gast)', { name: d.device }) : d.device; }
  function linked(list) {
    var had = Nav.current() === linkBtn;
    devices = list.filter(function (d) { return d && d.device; }).sort(function (a, b) { return (a.guest ? 1 : 0) - (b.guest ? 1 : 0); });
    linkBtn.innerHTML = '';
    linkBtn.classList.toggle('hidden', !devices.length);
    npDevices.innerHTML = '';
    if (!devices.length) { if (had) Nav.focus(U.$('#nav-user')); return; }
    linkBtn.title = T('Verbunden');
    linkBtn.appendChild(Icon.el(deviceIcon(devices[0])));
    linkBtn.appendChild(h('span.ellipsis', { text: devices[0].device }));
    if (devices.length > 1) linkBtn.appendChild(h('b', { text: '+' + (devices.length - 1) }));
    devices.slice(0, 3).forEach(function (d) { npDevices.appendChild(h('span.np-device', null, Icon.el(deviceIcon(d)), h('span.ellipsis', { text: deviceLabel(d) }))); });
    if (devices.length > 3) npDevices.appendChild(h('span.np-device', null, h('span', { text: '+' + (devices.length - 3) })));
  }
  function showDevices() {
    UI.modal(null, devices.map(function (d) { return { icon: deviceIcon(d), label: deviceLabel(d) }; })
      .concat({ icon: 'settings', label: T('Einstellungen'), action: function () { tab = 'iPhone'; App.go('settings', null, { root: true }); } }), { head: { title: T('Verbunden') } });
  }

  // ---------------- The DJ: a sheet over the lower part of the player. It stays open after a choice and shows what comes of it
  function djPanel() {
    var m = UI.modal(null, []), box = m.box, root = document.documentElement, timer = 0, shown = null;
    var title = h('div.dj-title.ellipsis'), busyTag = h('span.dj-wait', { text: T('wählt aus …') }), hint = h('div.dj-hint');
    var covers = h('div.dj-covers'), tiles = h('div.dj-tiles.nav-container.nav-row'), foot = h('div.dj-foot.nav-container.nav-row');
    function tile(icon, label, act) {
      var b = h('button.dj-tile.focusable', { onclick: act }, h('span.dj-ic', null, Icon.el(icon)), h('span.dj-label.ellipsis', { text: label }), Icon.el('check'));
      tiles.appendChild(b);
      return b;
    }
    function ask(kind, what) { if (DJ.busy()) return; DJ.change(kind, what); update(); }
    var first = tile('plus', T('Mehr davon'), function () { ask('more'); });
    tile('shuffle', T('Etwas anderes'), function () { ask('mood'); });
    // The wish that counts right now is marked, pressing it again takes it back
    var moods = DJ.moods().map(function (d) {
      return { id: d.id, el: tile(d.icon, d.label, function () {
        var on = DJ.wish();
        if (on && on.id === d.id) { DJ.clearWish(); update(); } else ask('set', d.id);
      }) };
    });
    var own = UI.button(T('Eigener Wunsch …'), function () {
      close();
      UI.prompt(T('Wunsch an den DJ'), '', T('Los'), function (text) { DJ.change('wish', text); djPanel(); });
    }, 'outline', 'edit');
    var drop = UI.button('', function () { DJ.clearWish(); update(); Nav.focus(own); }, 'outline', 'check');
    var stop = UI.button(T('DJ beenden'), function () { close(); DJ.stop(); U.toast(T('DJ beendet – die Warteschlange bleibt')); }, 'outline', 'close');
    [own, drop, stop].forEach(function (b) { foot.appendChild(b); });

    function close() { clearInterval(timer); root.classList.remove('dj-open'); m.close(); }
    function update() {
      // Closed with the back key, or another window took its place
      if (!document.body.contains(box)) { clearInterval(timer); root.classList.remove('dj-open'); return; }
      if (!DJ.playing() && !DJ.busy()) { close(); return; }
      var on = DJ.wish(), busy = DJ.busy(), info = DJ.info(), text = !!on && !on.id;
      title.textContent = DJ.line() || T('Sets aus deiner Bibliothek');
      box.classList.toggle('busy', busy);
      hint.textContent = T('Ersetzt die Songs nach dem aktuellen. Wünsche gehen an {host}.', { host: (info && info.host) || DJ.providerName() });
      moods.forEach(function (x) { x.el.classList.toggle('on', !!on && on.id === x.id); });
      if (text) U.$('span', drop).textContent = T('Wunsch entfernen: {name}', { name: on.label });
      drop.classList.toggle('hidden', !text);
      var i = Player.index(), list = Player.queue().slice(i + 1, i + 6), key = list.map(function (s) { return s.id; }).join(',');
      if (key === shown) return;
      shown = key;
      covers.innerHTML = '';
      list.forEach(function (s) {
        covers.appendChild(h('div.dj-song', null, UI.cover(s.coverArt || s.albumId, 300),
          h('div.dj-st.ellipsis', { text: s.title || '' }), h('div.dj-sa.ellipsis', { text: s.artist || '' })));
      });
    }

    box.classList.add('dj-sheet');
    box.innerHTML = '';
    box.appendChild(h('div.dj-top', null,
      h('div.dj-text', null, h('div.dj-badge', null, Icon.el('dj'), h('span', { text: 'DJ' }), busyTag), title, hint), covers));
    box.appendChild(tiles);
    box.appendChild(foot);
    root.classList.add('dj-open');
    update();
    timer = setInterval(update, 500);
    Nav.focus(first);
  }

  // ---------------- Home: the tile the remote is on fills the top of the page, name on the left and cover on the right
  function homeHead(el, greeting) {
    var pic = h('div.hh-pic'), title = h('div.hh-title.ellipsis', { text: greeting }), line = h('div.hh-sub.ellipsis', { text: ' ' }), timer = 0, shown = '';
    // Walking quickly along the tiles must not load every cover on the way
    function show(url) {
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (url === shown) return;
        shown = url;
        if (!url) { pic.style.backgroundImage = ''; pic.classList.remove('on'); return; }
        var img = new Image();
        img.onload = function () { if (shown === url) { pic.style.backgroundImage = 'url("' + url.replace(/"/g, '%22') + '")'; pic.classList.add('on'); } };
        img.src = url;
      }, 180);
    }
    el.addEventListener('navfocus', function (e) {
      var t = e.target, name = U.$('.label, .card-title', t);
      if (!name) return;
      var sub = U.$('.card-sub', t), img = U.$('.cover img', t);
      title.textContent = name.textContent;
      line.textContent = (sub ? sub.textContent : t.dataset.sub) || ' ';
      var url = img ? img.getAttribute('src') || '' : '';
      show(/[?&]size=\d+/.test(url) ? url.replace(/([?&]size=)\d+/, '$1800') : '');
    });
    el.insertBefore(h('div.hh-wrap', null, pic, h('div.hh-shade')), el.firstChild);
    return h('div.home-head', null, title, line);
  }
  // Pinned playlists first, as in the library
  function playlistRow() {
    var box = h('div');
    API.playlists().then(function (pls) {
      if (pls && pls.length) box.appendChild(UI.row(T('Playlists'), UI.Pins.sort(pls).slice(0, 12), UI.playlistCard, function () { App.go('playlists', null, { root: true }); }));
    }).catch(function () { /* the page itself reports a missing server */ });
    return box;
  }

  // ---------------- Settings: one section at a time. Walking along the tabs already shows them, OK is not needed
  var tab = 0;
  function settings(el) {
    var kids = [].slice.call(el.children), title = kids.shift(), groups = [];
    var tabs = h('div.chips.settings-nav.nav-container');
    function show(i) {
      tab = i;
      groups.forEach(function (g, n) { g.classList.toggle('hidden', n !== i); });
      [].forEach.call(tabs.children, function (c, n) {
        c.classList.toggle('active', n === i);
        if (n === i) { c.setAttribute('data-autofocus', ''); tabs._lastFocused = c; } else c.removeAttribute('data-autofocus');
      });
      el.scrollTop = 0;
    }
    function chip(name, i) {
      var c = UI.chip(name, function () { show(i); });
      // The pointer of the magic remote only passes over them: there it takes a click
      c.addEventListener('navfocus', function () { if (!Nav.pointerActive()) show(i); });
      return c;
    }
    kids.forEach(function (k) {
      if (k.classList.contains('version')) return;
      if (k.classList.contains('settings-section')) {
        tabs.appendChild(chip(k.textContent, groups.length));
        groups.push(h('section.settings-group'));
        el.removeChild(k);
      } else if (groups.length) groups[groups.length - 1].appendChild(k);
    });
    el.insertBefore(tabs, title.nextSibling);
    groups.forEach(function (g) { el.insertBefore(g, U.$('.version', el)); });
    if (typeof tab === 'string') tab = Math.max(0, [].map.call(tabs.children, function (c) { return c.textContent; }).indexOf(T(tab)));
    show(Math.min(tab, groups.length - 1));
  }

  return {
    settings: settings, homeHead: homeHead, playlistRow: playlistRow, view: view, linked: linked, djPanel: djPanel,
    // Another account or a fresh start
    start: function () { tab = 0; last = 'playlists'; linked([]); }
  };
})();
