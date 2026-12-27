/* What only the TV has: playlists in the sidebar and the settings in sections, both made for the arrow keys.
   The PC and Mac do this in shell.js. */
var TV = (function () {
  'use strict';
  if (U.desktop) return null;
  var h = U.h, SHOWN = 4; // every row is one more press on the way down to the settings
  var main = U.$('#main'), nav = U.$('#sidebar .lib-list');
  var list = h('div.side-pls'), playlists = [], loadedAt = 0, seq = 0, entry = null;
  nav.classList.add('nav-clip');
  nav.appendChild(list);

  // ---------------- Sidebar: pinned playlists first, then in the order of the server
  function draw() {
    var cur = Nav.current(), had = cur && list.contains(cur) ? cur.dataset.id : null;
    list.innerHTML = '';
    UI.Pins.sort(playlists).slice(0, SHOWN).forEach(function (p) {
      var row = h('button.nav-item.side-pl.focusable', { dataset: { id: p.id }, onclick: function () {
        App.go('playlist', { id: p.id, name: p.name, owner: p.owner, count: p.songCount, coverArt: p.coverArt, pub: p.public }, { root: true });
      } }, UI.cover(p.coverArt || p.id, 80, 'tiny'), h('span.ellipsis', { text: p.name }));
      row.addEventListener('options', function () { Menus.playlist(p); });
      list.appendChild(row);
    });
    mark();
    if (had) Nav.focus(U.$$('.side-pl', list).filter(function (r) { return r.dataset.id === had; })[0] || U.$('.nav-item', nav));
  }
  // Only when no section above is the one we are in
  function mark() {
    var id = entry && entry.name === 'playlist' && !U.$('#sidebar .nav-item.active:not(.side-pl)') ? String(entry.params && entry.params.id) : '';
    U.$$('.side-pl', list).forEach(function (r) { r.classList.toggle('active', r.dataset.id === id); });
  }
  function refresh() {
    var my = ++seq;
    API.playlists().then(function (pls) { if (my === seq) { loadedAt = Date.now(); playlists = pls || []; draw(); } })
      .catch(function () { /* the views report a missing server, Home tries again */ });
  }
  ['createPlaylist', 'replacePlaylist', 'renamePlaylist', 'deletePlaylist', 'removeFromPlaylist', 'addToPlaylist'].forEach(function (k) {
    var f = API[k];
    if (f) API[k] = function () { return f.apply(API, arguments).then(function (r) { refresh(); return r; }); };
  });
  var toggle = UI.Pins.toggle;
  UI.Pins.toggle = function (p) { toggle(p); draw(); };

  // ---------------- Home: name and cover of the tile the remote is on, in place of the bare greeting
  function homeHead(el, greeting) {
    var art = h('div.hh-art'), title = h('div.hh-title.ellipsis', { text: greeting }), line = h('div.hh-sub.ellipsis');
    var small = h('div.hh-greeting.hidden', { text: greeting });
    el.addEventListener('navfocus', function (e) {
      var t = e.target, name = U.$('.label, .card-title', t), pic = U.$('.cover, .tile-art', t);
      if (!name || !pic) return;
      var sub = U.$('.card-sub', t);
      title.textContent = name.textContent;
      line.textContent = sub ? sub.textContent : t.dataset.sub || '';
      art.innerHTML = '';
      art.appendChild(pic.cloneNode(true));
      small.classList.remove('hidden');
      // Back up on the first tiles: the head belongs on the screen, too
      if (t.classList.contains('shortcut') && !Nav.pointerActive()) el.scrollTop = 0;
    });
    return h('div.home-head', null, art, h('div.hh-text', null, small, title, line));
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
    show(Math.min(tab, groups.length - 1));
  }

  return {
    settings: settings, homeHead: homeHead,
    // Another account or a fresh start: never show the playlists of the one before
    start: function () { entry = null; tab = 0; playlists = []; draw(); refresh(); },
    view: function (e) {
      entry = e; main.dataset.view = e.name; mark();
      if (e.name === 'home' && Date.now() - loadedAt > 300000) refresh();
    }
  };
})();
