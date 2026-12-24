/* Mouse and keyboard on the Windows and Mac app, the way a desktop player is used: songs are selected with a click and played
   with a double click, menus open at the pointer, songs are dragged into playlists and through the queue, lists are sorted
   and filtered, the progress bar is dragged. On the TV this file does nothing. */
var Handling = (function () {
  'use strict';
  if (!U.desktop) return null;
  var h = U.h, root = document.documentElement, mac = window.TonaloNative.platform === 'darwin';
  var MOD = mac ? '⌘' : T('Strg');

  function closest(e, sel) { return e.target && e.target.closest ? e.target.closest(sel) : null; }
  function mod(e) { return mac ? e.metaKey : e.ctrlKey; }

  // ---------------- Menus at the pointer. A menu opened by a right click or a button in the same moment opens there
  var spot = null;
  function setSpot(x, y, box) { spot = { x: x, y: y, box: box || null, t: performance.now() }; }
  document.addEventListener('contextmenu', function (e) { setSpot(e.clientX, e.clientY); }, true);
  document.addEventListener('click', function (e) {
    if (closest(e, '#modal-layer')) { if (spot) spot.t = performance.now(); return; } // a menu that leads to the next one
    var b = closest(e, 'button');
    if (!b) { spot = null; return; }
    var r = b.getBoundingClientRect();
    setSpot(r.left, r.bottom + 6, r);
  }, true);
  // UI.modal asks here where a menu belongs; null: a window in the middle
  function place(opts) {
    if (!spot || performance.now() - spot.t > (opts.follow ? 4000 : 80)) return null;
    return spot;
  }
  function put(box, at) {
    var w = box.offsetWidth, hh = box.offsetHeight, gap = 12;
    var x = at.box && at.x + w > innerWidth - gap ? at.box.right - w : at.x, y = at.y;
    if (y + hh > innerHeight - gap) y = at.box ? at.box.top - hh - 6 : y - hh;
    box.style.left = Math.max(gap, Math.min(x, innerWidth - w - gap)) + 'px';
    box.style.top = Math.max(gap + 40, Math.min(y, innerHeight - hh - gap)) + 'px';
  }
  // A right click beside an open menu closes it
  document.addEventListener('contextmenu', function (e) {
    var layer = closest(e, '#modal-layer');
    if (layer && layer.classList.contains('pop') && !closest(e, '.modal')) UI.closeModal();
  });

  // ---------------- Song lists
  var picked = null, from = null; // the list with the selection, and the row a range starts at
  function rows(list) { return [].filter.call(list.querySelectorAll('.track'), function (r) { return !r.parentNode.classList.contains('unfound'); }); }
  function selection() { return picked && picked.isConnected ? rows(picked).filter(function (r) { return r.classList.contains('sel'); }) : []; }
  function clear() { if (picked) [].forEach.call(picked.querySelectorAll('.sel'), function (r) { r.classList.remove('sel'); }); picked = null; from = null; }
  function select(row, e) {
    var list = row._list;
    if (picked !== list) clear();
    picked = list;
    if (e && e.shiftKey && from && from.isConnected) {
      var all = rows(list), a = all.indexOf(from), b = all.indexOf(row);
      all.forEach(function (r, i) { r.classList.toggle('sel', i >= Math.min(a, b) && i <= Math.max(a, b)); });
      return;
    }
    if (e && mod(e)) { row.classList.toggle('sel'); from = row; return; }
    [].forEach.call(list.querySelectorAll('.sel'), function (r) { r.classList.remove('sel'); });
    row.classList.add('sel'); from = row;
  }
  // True: the click only selected. The number, the picture and the Enter key play at once
  function click(e, row) {
    if (!e.detail) return false;
    if (closest(e, '.t-num, .t-main .cover')) {
      var cur = Player.current();
      if (cur && cur.id === row._song.id && row.classList.contains('playing') && !App.bookMode()) { Player.toggle(); return true; }
      return e.detail > 1;
    }
    if (App.settings().oneClick && !e.shiftKey && !mod(e)) return e.detail > 1;
    select(row, e);
    return true;
  }
  document.addEventListener('dblclick', function (e) {
    var row = closest(e, '.track');
    if (!row || !row._list || App.settings().oneClick || e.shiftKey || mod(e) || closest(e, '.t-num, .t-heart, .to, .t-main .cover')) return;
    row._play();
  });
  document.addEventListener('mousedown', function (e) {
    if (e.button === 0 && !closest(e, '.track, #modal-layer, .t-more')) clear();
  });

  function songsOf(list) { return list.map(function (r) { return r._song; }); }
  // A menu for one song, or for all selected ones if it is opened on one of them
  function menu(row, single) {
    var sel = selection();
    if (sel.length < 2 || sel.indexOf(row) < 0) { if (picked !== row._list || sel.indexOf(row) < 0) select(row); single(); return; }
    var songs = songsOf(sel), o = row._list._opts, items = [
      { icon: 'play', label: T('Abspielen'), action: function () { Player.playList(songs, 0); } },
      { icon: 'playNext', label: T('Als Nächstes abspielen'), action: function () { Player.playNext(songs); } },
      { icon: 'addQueue', label: T('Zur Warteschlange hinzufügen'), action: function () { Player.enqueue(songs); } },
      { icon: 'heart', label: T('Zu Favoriten hinzufügen'), action: function () { star(songs); } },
      { icon: 'plus', label: T('Zur Playlist hinzufügen'), action: function () { Menus.addToPlaylist(songs); } }
    ];
    if (o.remove) items.push({ icon: 'close', label: o.removeLabel, action: function () { o.remove(sel.map(function (r) { return r._i; })); } });
    UI.modal(null, items, { head: { title: T('{n} Songs ausgewählt', { n: songs.length }) } });
  }
  function star(songs) {
    var fresh = songs.filter(function (s) { return !s.starred; });
    Promise.all(fresh.map(function (s) {
      return API.star('song', s.id, true).then(function () { s.starred = new Date().toISOString(); Player.setStarred(s, true); UI.setHeart(s.id, true); });
    })).then(function () { U.toast(T('Zu Favoriten hinzugefügt')); }).catch(App.error);
  }

  // Called by UI.trackList for every list
  function list(el, songs, opts) {
    el._opts = opts; el._songs = songs;
    [].forEach.call(el.querySelectorAll('.track'), function (r) { r.parentNode.draggable = true; });
    if (opts.sortable && songs.length > 1) sorting(el, songs, opts);
  }

  // Sorting by the column heads, filtering with a field in the action bar. The array itself is put in order, so the big play
  // button and "next song" follow what is on screen
  function sorting(el, songs, opts) {
    var original = songs.slice(), heads = { title: el.querySelector('.tl-head .t-main'), album: el.querySelector('.tl-head .t-album'), duration: el.querySelector('.tl-head .t-dur') };
    var all = U.ustore.get('sort', {}) || {}, now = all[opts.sortable] || null;
    function text(s, k) { return String(k === 'album' ? s.album || '' : s.title || ''); }
    function apply() {
      var order = original.slice();
      if (now) {
        var k = now[0], d = now[1];
        order.sort(function (a, b) {
          var v = k === 'duration' ? (a.duration || 0) - (b.duration || 0) : text(a, k).localeCompare(text(b, k), undefined, { numeric: true, sensitivity: 'base' });
          return v * d || original.indexOf(a) - original.indexOf(b);
        });
      }
      var byI = new Map();
      [].forEach.call(el.querySelectorAll('.track'), function (r) { byI.set(r._song, r); });
      order.forEach(function (s, i) {
        songs[i] = s;
        var r = byI.get(s);
        r.querySelector('.t-num > span').textContent = i + 1;
        el.appendChild(r.parentNode);
      });
      el.classList.toggle('sorted', !!now);
      Object.keys(heads).forEach(function (k) {
        var x = heads[k]; if (!x) return;
        x.classList.toggle('up', !!now && now[0] === k && now[1] > 0);
        x.classList.toggle('down', !!now && now[0] === k && now[1] < 0);
      });
    }
    Object.keys(heads).forEach(function (k) {
      var x = heads[k]; if (!x) return;
      x.classList.add('sorts');
      x.title = T('Sortieren');
      // Up, down, and back to the list's own order
      x.addEventListener('click', function () {
        now = !now || now[0] !== k ? [k, 1] : now[1] > 0 ? [k, -1] : null;
        all = U.ustore.get('sort', {}) || {};
        if (now) all[opts.sortable] = now; else delete all[opts.sortable];
        U.ustore.set('sort', all);
        clear(); apply();
      });
    });
    if (now) apply();
    if (!opts.bar) return;
    var field = h('input.focusable', { type: 'text', placeholder: T('In der Liste suchen'), autocomplete: 'off', spellcheck: 'false' });
    var none = h('div.empty.hidden', { text: T('Nichts gefunden.') });
    el.appendChild(none);
    field.addEventListener('input', function () {
      var words = SmartSearch.normalize(field.value).split(' ').filter(Boolean), n = 0;
      clear();
      [].forEach.call(el.querySelectorAll('.track'), function (r) {
        var s = r._song, hay = SmartSearch.normalize([s.title, s.artist, s.album].join(' '));
        var hit = words.every(function (w) { return hay.indexOf(w) >= 0; });
        r.parentNode.classList.toggle('unfound', !hit);
        if (hit) n++;
      });
      none.classList.toggle('hidden', n > 0);
    });
    field.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      if (field.value) { field.value = ''; field.dispatchEvent(new Event('input')); } else Nav.focusFirst(el);
    });
    opts.bar.appendChild(h('div.list-find', { onclick: function () { field.focus(); } }, UI.icon('search'), field));
  }
  function find() {
    var f = document.querySelector('#content .list-find input');
    if (!f) return false;
    Nav.focus(f); f.focus(); f.select();
    return true;
  }

  // ---------------- Dragging songs: into a playlist, to the favorites, into the queue, and to another place in a list
  var drag = null, over = null, ghost = h('div#drag-ghost');
  function mark(el, cls) {
    if (over && (over.el !== el || over.cls !== cls)) over.el.classList.remove(over.cls);
    over = el ? { el: el, cls: cls } : null;
    if (el) el.classList.add(cls);
  }
  document.addEventListener('dragstart', function (e) {
    var line = closest(e, '.track-row'), row = line && line.querySelector('.track');
    if (!row || !row._list) { e.preventDefault(); return; } // pictures and the like stay where they are
    var sel = selection();
    if (sel.indexOf(row) < 0) { select(row); sel = [row]; }
    drag = { rows: sel, songs: songsOf(sel), list: row._list };
    ghost.textContent = sel.length > 1 ? T('{n} Songs', { n: sel.length }) : row._song.title + ' · ' + (row._song.artist || '');
    document.body.appendChild(ghost);
    e.dataTransfer.setDragImage(ghost, -14, 10);
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', drag.songs.map(function (s) { return (s.artist ? s.artist + ' – ' : '') + s.title; }).join('\n'));
    root.classList.add('dragging');
  });
  // Where the songs would land: { el, cls, drop }
  function target(e) {
    var lib = closest(e, '.lib-row'), line = closest(e, '.track-row');
    if (lib && lib._playlist) return Menus.ownPlaylist(lib._playlist) ? { el: lib, cls: 'drop-on', drop: function () { Menus.addTo(lib._playlist, drag.songs); } } : null;
    if (lib && lib.dataset.view === 'starred') return { el: lib, cls: 'drop-on', drop: function () { star(drag.songs); } };
    var row = line && line.querySelector('.track'), l = row && row._list, o = l && l._opts;
    if (row && (o.queueFrom !== undefined || (o.reorder && l === drag.list && !l.classList.contains('sorted')))) {
      var r = line.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
      if (o.queueFrom === undefined) return { el: line, cls: after ? 'drop-after' : 'drop-before', drop: function () { o.reorder(drag.rows.map(function (x) { return x._i; }), row._i + (after ? 1 : 0)); } };
      return { el: line, cls: after ? 'drop-after' : 'drop-before', drop: function () { intoQueue(o.queueFrom + row._i + (after ? 1 : 0)); } };
    }
    var q = closest(e, '#sidepanel, #mp-queue');
    if (q && drag.list._opts.queueFrom === undefined) return { el: q, cls: 'drop-on', drop: function () { Player.enqueue(drag.songs); } };
    return null;
  }
  // Moves songs of the queue, or puts new ones at that place
  function intoQueue(to) {
    var o = drag.list._opts, i;
    if (o.queueFrom !== undefined) {
      var at = drag.rows.map(function (r) { return o.queueFrom + r._i; });
      // From the back for those moving down, from the front for those moving up: no place shifts under the next one
      var down = at.filter(function (x) { return x < to; }), up = at.filter(function (x) { return x >= to; });
      for (i = down.length - 1; i >= 0; i--) if (down[i] !== to - (down.length - i)) Player.move(down[i], to - (down.length - i));
      for (i = 0; i < up.length; i++) if (up[i] !== to + i) Player.move(up[i], to + i);
      return;
    }
    var ids = function () { return Player.queue().map(function (x) { return x.id; }); };
    var before = ids(), n = drag.songs.length, first = 0;
    Player.enqueue(drag.songs);
    // enqueue decides where the songs go; from there they move to the place they were dropped at
    var after = ids();
    if (after.length !== before.length + n) return;
    while (first < before.length && before[first] === after[first]) first++;
    for (i = 0; i < n; i++) { if (first > to) Player.move(first + i, to + i); else if (first < to) Player.move(first, to + n - 1); }
  }
  document.addEventListener('dragover', function (e) {
    if (!drag) return;
    var t = target(e);
    mark(t && t.el, t && t.cls);
    if (t) { e.preventDefault(); e.dataTransfer.dropEffect = drag.list._opts.queueFrom !== undefined || t.cls !== 'drop-on' ? 'move' : 'copy'; }
    // Near the edge the list scrolls along
    var box = closest(e, '.view, .sp-body, .lib-rows');
    if (box) { var r = box.getBoundingClientRect(); if (e.clientY < r.top + 70) box.scrollTop -= 14; else if (e.clientY > r.bottom - 70) box.scrollTop += 14; }
  });
  document.addEventListener('drop', function (e) {
    e.preventDefault();
    var t = drag && target(e);
    if (t) t.drop();
    end();
  });
  document.addEventListener('dragend', end);
  function end() { mark(null); drag = null; root.classList.remove('dragging'); if (ghost.parentNode) ghost.remove(); }

  // ---------------- Progress bar: drag it, and see the time under the pointer
  var scrub = null, bubble = h('div#time-bubble');
  function length() { return App.bookMode() ? Book.duration() : Player.station() ? 0 : Player.duration(); }
  function spotIn(bar, x) { var r = (U.$('.np-bar', bar) || bar).getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)); }
  function showTime(bar, x) {
    var d = length(), r = bar.getBoundingClientRect(), f = spotIn(bar, x);
    if (!d) { bubble.remove(); return; }
    bubble.textContent = U.fmtTime(f * d);
    if (!bubble.parentNode) document.body.appendChild(bubble);
    bubble.style.left = Math.max(r.left, Math.min(r.right, x)) + 'px';
    bubble.style.top = r.top - 8 + 'px';
    if (scrub) bar.style.setProperty('--scrub', f * 100 + '%');
  }
  document.addEventListener('pointerdown', function (e) {
    var bar = closest(e, '.mp-progress, .np-progress');
    if (!bar || e.button !== 0 || !length()) return;
    e.preventDefault();
    scrub = bar; bar.classList.add('scrubbing'); showTime(bar, e.clientX);
  });
  document.addEventListener('pointermove', function (e) {
    var bar = scrub || closest(e, '.mp-progress, .np-progress');
    if (bar) showTime(bar, e.clientX); else if (bubble.parentNode) bubble.remove();
  });
  function drop(e, seek) {
    if (!scrub) return;
    var bar = scrub, f = spotIn(bar, e.clientX), d = length();
    scrub = null; bar.classList.remove('scrubbing'); bubble.remove();
    if (seek && d) { if (App.bookMode()) Book.seek(f * d); else Player.seek(f * d); }
  }
  document.addEventListener('pointerup', function (e) { drop(e, true); });
  document.addEventListener('pointercancel', function (e) { drop(e, false); });
  // The seek is done: the bar's own click (made for the remote control) stays out of it
  document.addEventListener('click', function (e) { if (e.detail && closest(e, '.mp-progress, .np-progress')) { e.preventDefault(); e.stopPropagation(); } }, true);

  // ---------------- The title stays at the top while a long list scrolls, with its play button
  var bar = null;
  function view(entry) {
    if (bar) { bar.remove(); bar = null; }
    clear();
    var el = entry.view.el;
    if (['playlist', 'album', 'artist', 'starred', 'genre'].indexOf(entry.name) < 0) return;
    bar = h('div.stickybar');
    U.$('#content').appendChild(bar);
    function paint() {
      if (!bar || !el.isConnected) return;
      var big = U.$('.action-bar .play-big', el), title = U.$('.hero-title', el);
      var on = !!big && !!title && big.getBoundingClientRect().bottom < el.getBoundingClientRect().top + 60;
      if (on && bar.dataset.title !== title.textContent) {
        bar.dataset.title = title.textContent; bar.innerHTML = '';
        bar.appendChild(h('button.play-big', { title: T('Abspielen'), onclick: function () { U.$('.action-bar .play-big', el).click(); } }, UI.icon('play')));
        bar.appendChild(h('button.sb-title.ellipsis', { text: title.textContent, onclick: function () { el.scrollTo({ top: 0, behavior: 'smooth' }); } }));
      }
      bar.classList.toggle('on', on);
    }
    if (!el._sticky) { el._sticky = true; el.addEventListener('scroll', function () { paint(); }, { passive: true }); }
    el._paint = paint; paint();
  }

  // ---------------- Columns: their inner edges can be dragged, a double click brings back the usual width
  function columns() {
    var main = U.$('#main'), w = U.store.get('columns', {}) || {};
    var kinds = { lib: ['--sidebar', 320, 640, 440, '#sidebar'], panel: ['--panel', 380, 720, 470, '#sidepanel'] };
    function set() {
      Object.keys(kinds).forEach(function (k) {
        var c = kinds[k], room = innerWidth - 900 - (k === 'lib' ? (w.panel || 470) : (w.lib || 440));
        if (w[k]) main.style.setProperty(c[0] + '-own', Math.max(c[1], Math.min(c[2], Math.max(c[1], room), w[k])) + 'px'); else main.style.removeProperty(c[0] + '-own');
      });
    }
    Object.keys(kinds).forEach(function (k) {
      var c = kinds[k], grip = h('div.grip.grip-' + k), pane = U.$(c[4]);
      main.appendChild(grip);
      grip.addEventListener('pointerdown', function (e) {
        e.preventDefault(); grip.setPointerCapture(e.pointerId); grip.classList.add('on');
        var x0 = e.clientX, w0 = pane.getBoundingClientRect().width;
        function move(ev) { w[k] = Math.max(c[1], Math.min(c[2], w0 + (ev.clientX - x0) * (k === 'lib' ? 1 : -1))); set(); }
        function up() { grip.removeEventListener('pointermove', move); grip.classList.remove('on'); U.store.set('columns', w); }
        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', up, { once: true });
        grip.addEventListener('pointercancel', up, { once: true });
      });
      grip.addEventListener('dblclick', function () { delete w[k]; U.store.set('columns', w); set(); });
    });
    window.addEventListener('resize', set);
    set();
  }

  // ---------------- Keys
  function typing() { var a = document.activeElement; return !!a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && a.type !== 'range')); }
  function ready() { return !U.$('#main').classList.contains('hidden') && !UI.modalOpen(); }
  function key(e, code) {
    if (!ready()) return false;
    var K = Nav.KEY, book = App.bookMode();
    if (e.altKey && !mod(e) && !typing() && (code === K.LEFT || code === K.RIGHT)) { if (code === K.LEFT) App.back(); else App.forward(); return true; }
    if (!mod(e)) {
      if (code === K.ESC && !typing() && selection().length) { clear(); return true; }
      if ((e.key === 'Delete' || (mac && e.key === 'Backspace')) && !typing()) {
        var sel = selection();
        if (sel.length && picked._opts.remove) { picked._opts.remove(sel.map(function (r) { return r._i; })); return true; }
        return e.key === 'Backspace' && sel.length > 0;
      }
      return false;
    }
    if (e.altKey) return false;
    var c = e.key.toLowerCase();
    if (c === 'f') { if (!find()) Shell.focusSearch(); return true; }
    if (c === 'k' || c === 'l') { Shell.focusSearch(); return true; }
    if (c === ',') { App.go('settings', null, { root: true }); return true; }
    if (c === '/' || c === '?' || (e.shiftKey && c === '7')) { shortcuts(); return true; }
    if (typing()) return false;
    if (c === 'n') { Shell.create(); return true; }
    if (c === '[') { App.back(); return true; }
    if (c === ']') { App.forward(); return true; }
    if (c === 's' && !book) { Player.cycleShuffle(); return true; }
    if (c === 'r' && !book) { Player.cycleRepeat(); return true; }
    if (code === K.UP || code === K.DOWN) { Player.setVolume(Player.volume() + (code === K.UP ? .05 : -.05)); return true; }
    if (c === 'a') {
      var l = picked && picked.isConnected ? picked : U.$('#content .tracklist');
      if (l) { clear(); picked = l; rows(l).forEach(function (r) { r.classList.add('sel'); }); from = rows(l)[0]; }
      return true;
    }
    return false;
  }
  function table() {
    var left = mac ? '⌥ ←' : 'Alt + ←', right = mac ? '⌥ →' : 'Alt + →', plus = mac ? ' ' : ' + ';
    return h('div.key-table', null, [
      [T('Leertaste'), T('Play/Pause')], [MOD + plus + '← / →', T('Song wechseln')], [MOD + plus + '↑ / ↓', T('Lautstärke')],
      [MOD + plus + 'S', T('Zufallswiedergabe')], [MOD + plus + 'R', T('Wiederholen')],
      [MOD + plus + 'K', T('Suchen')], [MOD + plus + 'F', T('In der Liste suchen')], [left + ' / ' + right, T('Zurück und vorwärts')],
      [T('Klick'), T('Song auswählen')], [T('Doppelklick'), T('Song abspielen')], [T('Umschalt') + ' / ' + MOD + ' + ' + T('Klick'), T('Mehrere Songs auswählen')],
      [MOD + plus + 'A', T('Alle Songs auswählen')], [mac ? '⌫' : T('Entf'), T('Aus Playlist oder Warteschlange entfernen')], [T('Rechtsklick'), T('Optionen')],
      [MOD + plus + 'N', T('Neue Playlist')], [MOD + plus + ',', T('Einstellungen')], [MOD + plus + '+ / −', T('Größer, kleiner')], [MOD + plus + '0', T('Standardgröße')], [MOD + plus + '/', T('Diese Übersicht')]
    ].map(function (k) { return h('div', null, h('kbd', { text: k[0] }), h('span', { text: k[1] })); }));
  }
  function shortcuts() {
    var m = UI.modal(T('Tastenkürzel'), [{ icon: 'check', label: T('Schließen') }]);
    m.box.classList.add('keys-modal');
    m.box.insertBefore(table(), U.$('.modal-list', m.box));
  }

  return { place: place, put: put, click: click, menu: menu, list: list, view: view, columns: columns, key: key, table: table, typing: typing, mac: mac };
})();
