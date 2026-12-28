/* App-Steuerung: Login, Router, Tasten, Mini-Player, Bildschirmschoner */
var App = (function () {
  'use strict';
  var K = Nav.KEY;
  var APP_ID = 'tonalo';

  var DEFAULTS = { maxBitRate: 0, format: 'mp3', scrobble: true, screensaver: U.desktop ? 0 : 3, startView: 'home', autoplay: true, leveling: 'off', crossfade: 0, oneClick: false };
  var settings = Object.assign({}, DEFAULTS);
  var account = null;   // aktives Konto {id, url, user, salt, token, abs?}
  var lastKind = 'music'; // was zuletzt lief: 'music' oder 'book' – danach richten sich Mini-Player und Tasten
  // Hörbuch-Modus: ein Hörbuch ist offen und es lief zuletzt (oder es läuft gar keine Musik)
  function bookMode() { return Book.active() && (lastKind === 'book' || (!Player.current() && !Player.station())); }

  var ahead = [];       // on the PC: what "forward" leads to, after going back
  var stack = [];       // [{name, params, view, scroll, focus}]
  var content, main, login, users;

  // ---------------- Skalierung (im Desktop-Browser zum Testen; TV läuft nativ 1920x1080)
  function fit() {
    var st = document.getElementById('stage');
    // Windows-App: die Bühne ist so groß wie das Fenster unter der Titelleiste, die Größe regelt der Zoom
    if (U.desktop) {
      var top = TonaloNative.titleBar();
      st.style.top = top + 'px'; st.style.width = window.innerWidth + 'px'; st.style.height = (window.innerHeight - top) + 'px';
      return;
    }
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    st.style.transform = s === 1 ? '' : 'scale(' + s + ')';
  }

  // ---------------- Fokus-Bereich
  function updateScope() {
    Nav.setScope(function () {
      if (UI.modalOpen()) return U.$('#modal-layer');
      if (!users.classList.contains('hidden')) return users;
      if (!login.classList.contains('hidden')) return login;
      return (!U.desktop && TimeMachine.layer()) || main;
    });
  }

  // ---------------- Konten
  function accounts() { return U.store.get('accounts', []) || []; }
  function saveAccounts(list) { U.store.set('accounts', list); }
  function accId(url, user) { return md5(API.normalizeUrl(url) + '|' + user.toLowerCase()).slice(0, 10); }

  // Flache Profilfarben
  var AVATAR_COLORS = ['#5b9dff', '#f59e0b', '#34d399', '#f472b6', '#a78bfa', '#fb7185', '#38bdf8', '#facc15', '#4ade80', '#fb923c'];
  function avatarColor(name) {
    var hash = parseInt(md5(String(name).toLowerCase()).slice(0, 6), 16);
    return AVATAR_COLORS[hash % AVATAR_COLORS.length];
  }
  function initial(name) { return String(name || '?').charAt(0).toUpperCase(); }

  // Alte Einzelkonto-Daten (v1.0) in das Mehrbenutzer-Format übernehmen
  function migrate() {
    var old = U.store.get('auth', null);
    if (!old || !old.token) return;
    var acc = Object.assign({ id: accId(old.url, old.user) }, old);
    saveAccounts([acc].concat(accounts().filter(function (a) { return a.id !== acc.id; })));
    ['queue', 'index', 'repeat', 'shuffle', 'pos', 'lastSearch', 'albumSort', 'lyricsOn', 'settings'].forEach(function (k) {
      var v = U.store.get(k);
      if (v !== undefined) { U.store.set('u.' + acc.id + '.' + k, v); U.store.del(k); }
    });
    U.store.del('auth');
  }

  function hideAllScreens() {
    main.classList.add('hidden');
    login.classList.add('hidden');
    users.classList.add('hidden');
  }

  // ---------------- Benutzerauswahl
  function showUsers() {
    if (UI.modalOpen()) UI.closeModal();
    var list = accounts();
    if (!list.length) { showLogin(); return; }
    if (!main.classList.contains('hidden') && stack.length) {
      var top = stack[stack.length - 1];
      top.scroll = top.view.el.scrollTop; top.focus = Nav.current();
    }
    hideAllScreens();
    users.classList.remove('hidden');
    var box = U.$('#user-list');
    box.innerHTML = '';
    var lastId = account ? account.id : U.store.get('lastAccount', null);
    var focusEl = null;
    list.forEach(function (acc) {
      var q = U.ustore.peek(acc.id, 'queue', []) || [], i = U.ustore.peek(acc.id, 'index', -1);
      var last = q[i];
      var host = acc.url.replace(/^https?:\/\//, '');
      var card = U.h('button.user-card.focusable' + (account && account.id === acc.id ? '.current' : ''),
        { onclick: function () { selectAccount(acc); } },
        U.h('div.avatar', { style: 'background:' + avatarColor(acc.user), text: initial(acc.user) }),
        U.h('div.user-name.ellipsis', { text: acc.user }),
        U.h('div.user-sub.muted.ellipsis', { text: host }),
        U.h('div.user-last.ellipsis', { text: last ? T('Zuletzt: {title}', { title: last.title }) : ' ' })
      );
      card.addEventListener('options', function () { userMenu(acc); });
      box.appendChild(card);
      if (acc.id === lastId) focusEl = card;
    });
    box.appendChild(U.h('button.user-card.focusable', { onclick: function () { showLogin(null, { adding: true }); } },
      U.h('div.avatar.add', null, Icon.el('plus', 80)),
      U.h('div.user-name', { text: T('Konto hinzufügen') }),
      U.h('div.user-sub.muted', { text: T('Neu anmelden') }),
      U.h('div.user-last', { text: ' ' })
    ));
    updateScope();
    Nav.focus(focusEl || box.firstChild);
  }

  function userMenu(acc) {
    UI.modal(acc.user, [
      { icon: 'play', label: T('Auswählen'), action: function () { selectAccount(acc); } },
      { icon: 'refresh', label: T('Neu anmelden (Passwort geändert)'), action: function () { showLogin(null, { prefill: acc, adding: true }); } },
      { icon: 'trash', label: T(U.desktop ? 'Konto von diesem Computer entfernen' : 'Konto von diesem TV entfernen'), danger: true, action: function () {
        UI.confirm(T('„{name}“ entfernen?', { name: acc.user }), T('Entfernen'), function () { removeAccount(acc); }, 'trash');
      } }
    ]);
  }

  function removeAccount(acc) {
    DJ.dropAccount(acc.id);
    if (account && account.id === acc.id) {
      Link.detach();
      Player.detach();
      Book.close();
      YearLog.reset(true);
      account = null;
      API.setConfig(null);
      ABS.setConfig(null);
      showBooksNav();
      stack = []; ahead = []; content.innerHTML = '';
    }
    saveAccounts(accounts().filter(function (a) { return a.id !== acc.id; }));
    if (U.desktop) Desktop.keepHeaders(accounts());
    if (acc.abs) ABS.logout(acc.abs);
    U.ustore.clear(acc.id);
    U.store.del('ident.' + acc.id);
    if (U.store.get('lastAccount') === acc.id) U.store.del('lastAccount');
    U.toast(T('Konto „{name}“ entfernt', { name: acc.user }));
    showUsers();
  }

  function selectAccount(acc) {
    if (account && account.id === acc.id && stack.length) { backToMain(); return; }
    if (account) { Link.detach(); Player.detach(); Book.close(); }
    account = acc;
    YearLog.reset(); // before the storage switches to the new account
    U.ustore.setNs(acc.id);
    API.setConfig(acc);
    if (U.desktop) Desktop.checkRoute();
    ABS.setConfig(acc.abs || null);
    lastKind = 'music';
    showBooksNav();
    if (ABS.connected()) ABS.libraries().then(function () { Link.push(); }).catch(function () { });
    settings = Object.assign({}, DEFAULTS, U.ustore.get('settings', {}));
    applyAccent(settings.accent);
    U.store.set('lastAccount', acc.id);
    startMain();
    API.ping().catch(function (e) {
      if (e.code === 40) showLogin(T('Anmeldung für „{name}“ abgelaufen – bitte Passwort neu eingeben.', { name: acc.user }), { prefill: acc, adding: true });
      else U.toast(T('Server nicht erreichbar: {msg}', { msg: e.message }), 4000);
    });
  }

  function showBooksNav() { var b = U.$('#nav-books'); if (b) b.classList.toggle('hidden', !ABS.connected()); }

  // ---------------- Audiobookshelf (gehört zum Konto, wie am iPhone)
  function saveAbs(c) {
    if (!account) return;
    if (c) account.abs = c; else delete account.abs;
    saveAccounts(accounts().map(function (a) { return a.id === account.id ? account : a; }));
  }

  function connectAbs(url, user, pass) {
    var u = API.normalizeUrl(url);
    return (U.desktop ? Desktop.tryHeaders(u) : Promise.resolve()).then(function () { return ABS.login(url, user, pass); }).then(function (c) {
      if (U.desktop) Desktop.commitHeaders();
      var old = account.abs;
      saveAbs(c);
      ABS.setConfig(c);
      U.store.set('lastAbsUrl', c.url);
      if (old) ABS.logout(old);
      showBooksNav();
      Link.push();
      ABS.libraries().then(function () { Link.push(); }).catch(function () { });
    }, function (e) { if (U.desktop) Desktop.dropHeaders(); throw e; });
  }

  function disconnectAbs() {
    Book.close();
    var old = account && account.abs;
    saveAbs(null);
    ABS.setConfig(null);
    if (old) ABS.logout(old);
    if (U.desktop) Desktop.keepHeaders(accounts());
    showBooksNav();
    lastKind = 'music';
    updateMini('init');
    Link.push();
  }

  function backToMain() {
    hideAllScreens();
    main.classList.remove('hidden');
    updateScope();
    var top = stack[stack.length - 1];
    if (top) focusView(top); else Nav.focusFirst();
  }

  function updateUserBadge() {
    var b = U.$('#nav-user');
    if (!account) return;
    var i = U.$('i', b);
    i.textContent = initial(account.user);
    i.style.background = avatarColor(account.user);
    U.$('span', b).textContent = account.user + (accounts().length > 1 ? '  ⇄' : '');
  }

  // ---------------- Login
  var loginOpts = {};
  var wantAbs = false; // Haken „Auch Audiobookshelf verbinden“: nach dem Navidrome-Login folgt gleich die zweite Maske
  function paintWantAbs() {
    var b = U.$('#btn-login-abs');
    b.classList.toggle('on', wantAbs);
    b.setAttribute('aria-checked', wantAbs ? 'true' : 'false');
  }
  function showLogin(msg, opts) {
    loginOpts = opts || {};
    hideAllScreens();
    login.classList.remove('hidden');
    var pre = loginOpts.prefill;
    U.$('#login-title').textContent = loginOpts.abs ? T('Mit Audiobookshelf verbinden') : loginOpts.replace ? T('Server oder Anmeldung ändern') : T('Mit Navidrome verbinden');
    U.$('#in-url').value = loginOpts.abs ? U.store.get('lastAbsUrl', '') : (pre && pre.url) || U.store.get('lastUrl', '');
    U.$('#in-user').value = loginOpts.abs ? (account ? account.user : '') : (pre && pre.user) || '';
    U.$('#in-pass').value = '';
    U.$('#login-msg').textContent = msg || '';
    U.$('#login-msg').className = 'msg';
    U.$('#btn-login-cancel').classList.toggle('hidden', !accounts().length);
    wantAbs = false;
    U.$('#btn-login-abs').classList.toggle('hidden', !!(loginOpts.abs || pre));
    paintWantAbs();
    if (U.desktop) Desktop.showHeaders(U.$('#in-url').value);
    updateScope();
    Nav.focus(U.$('#in-url').value ? U.$('#in-user').value ? U.$('#in-pass') : U.$('#in-user') : U.$('#in-url'), { noInputFocus: true });
  }

  function cancelLogin() {
    if (account && loginOpts.abs) backToMain();
    else if (account && stack.length && !loginOpts.adding) backToMain();
    else if (accounts().length) showUsers();
    else confirmExit();
  }

  function doLogin() {
    var url = U.$('#in-url').value, user = U.$('#in-user').value.trim(), pass = U.$('#in-pass').value;
    var msg = U.$('#login-msg');
    if (!url || !user || !pass) { msg.textContent = T('Bitte alle Felder ausfüllen.'); return; }
    if (loginOpts.abs) {
      msg.textContent = T('Verbinde …');
      msg.className = 'msg';
      connectAbs(url, user, pass).then(function () {
        U.$('#in-pass').value = '';
        U.toast(T('Audiobookshelf verbunden'));
        loginOpts = {};
        backToMain();
        go('books', null, { root: true });
      }).catch(function (e) {
        msg.className = 'msg error';
        if (U.desktop && Desktop.headerProblem(e, msg)) return;
        msg.textContent = e.message;
      });
      return;
    }
    var creds = API.makeCreds(url, user, pass);
    var prev = API.getConfig();
    API.setConfig(creds);
    msg.textContent = T('Verbinde …');
    msg.className = 'msg';
    (U.desktop ? Desktop.tryHeaders(creds.url) : Promise.resolve()).then(API.ping).then(function () {
      if (U.desktop) Desktop.commitHeaders();
      U.$('#in-pass').value = ''; // das Passwort selbst wird nirgends gebraucht, nur der Token
      var acc = Object.assign({ id: accId(creds.url, creds.user) }, creds);
      var before = accounts().filter(function (a) { return a.id === acc.id; })[0];
      if (before && before.alt) acc.alt = before.alt; // die zweite Adresse bleibt beim neu Anmelden
      if (before && before.abs) acc.abs = before.abs; // ebenso Audiobookshelf (auch wenn nur das Passwort neu ist)
      var old = loginOpts.replace && loginOpts.replace !== acc.id ? accounts().filter(function (a) { return a.id === loginOpts.replace; })[0] : null;
      if (old && before) {
        // Das neue Ziel gibt es schon als eigenes Konto: nichts vermischen, nichts überschreiben
        var dup = new Error(T('Dieses Konto ist schon angemeldet. Wähle „Benutzer wechseln“.'));
        dup.plain = true;
        throw dup;
      }
      if (old) {
        // Server oder Benutzer geändert: Hörbücher, zweite Adresse und alles, was am Konto hing (Warteschlange, Pins, Verlauf, Einstellungen), ziehen mit um.
        // Erst den Player lösen: er schreibt dabei zum letzten Mal unter die alte Kennung, und die wird danach umgezogen
        if (old.abs) acc.abs = old.abs;
        if (old.alt && !acc.alt) acc.alt = old.alt;
        if (account && account.id === old.id) { Link.detach(); Player.detach(); Book.close(); account = null; }
        moveAccountData(old.id, acc.id);
        DJ.dropAccount(old.id); // der DJ-Schlüssel hängt an der alten Kennung: der Eintrag soll nicht verwaisen
      }
      saveAccounts(accounts().filter(function (a) { return a.id !== acc.id && !(old && a.id === old.id); }).concat([acc]));
      if (U.desktop) Desktop.keepHeaders(accounts()); // Header der alten Adresse gehen mit
      U.store.set('lastUrl', creds.url);
      if (account && account.id === acc.id) { Link.detach(); Player.detach(); account = null; } // gleiches Konto neu angemeldet -> frisch laden
      var next = wantAbs;
      selectAccount(acc);
      if (next && account) showLogin(null, { abs: true });
    }).catch(function (e) {
      API.setConfig(prev);
      msg.className = 'msg error';
      if (U.desktop) { Desktop.dropHeaders(); if (Desktop.headerProblem(e, msg)) return; }
      msg.textContent = e.plain ? e.message : e.code === 40 ? T('Benutzername oder Passwort falsch.') : T('Verbindung fehlgeschlagen: {msg}', { msg: e.message });
    });
  }

  function logout() {
    if (account) removeAccount(account); else showUsers();
  }

  // Alles, was pro Konto gespeichert ist, unter die neue Kennung schreiben und die alte löschen
  function moveAccountData(from, to) {
    try {
      if (from === to) return;
      var a = 'nd.u.' + from + '.', b = 'nd.u.' + to + '.', keys = [], i;
      for (i = 0; i < localStorage.length; i++) if (localStorage.key(i).indexOf(a) === 0) keys.push(localStorage.key(i));
      // Hat das Ziel schon eigene Daten (das Konto gab es schon), gewinnen sie: nichts wird überschrieben
      keys.forEach(function (k) { var nk = b + k.slice(a.length); if (localStorage.getItem(nk) === null) localStorage.setItem(nk, localStorage.getItem(k)); });
      U.ustore.clear(from);
    } catch (e) { /* voll oder gesperrt: dann eben neu anfangen */ }
  }

  // Am PC: Server oder Benutzer des angemeldeten Kontos ändern
  function editServer() {
    if (account) showLogin(null, { prefill: account, replace: account.id });
  }

  // ---------------- Router
  function go(name, params, opts) {
    if (!Views[name]) return;
    var top = stack[stack.length - 1];
    if (top && top.name === name && JSON.stringify(top.params || {}) === JSON.stringify(params || {})) { focusView(top); return; }
    if (top) { top.scroll = top.view.el.scrollTop; top.focus = Nav.current(); }
    if (opts && opts.root && !U.desktop) stack = []; // on the PC "back" also leads out of a section again
    if (!(opts && opts.keepAhead)) ahead = [];
    var view = Views[name](params || {});
    var entry = { name: name, params: params, view: view };
    stack.push(entry);
    if (stack.length > 15) stack.splice(1, 1);
    mount(entry, true);
  }

  function mount(entry, fresh) {
    content.innerHTML = '';
    content.appendChild(entry.view.el);
    entry.view.el.scrollTop = entry.scroll || 0;
    U.$$('.nav-item').forEach(function (b) { b.classList.toggle('active', b.dataset.view === rootName()); });
    U.$('#miniplayer').classList.toggle('np-hidden', entry.name === 'nowplaying' || entry.name === 'bookplayer');
    syncMiniLayout();
    if (U.desktop) Shell.view(entry); else TV.view(entry);
    if (fresh) {
      entry.pendingFocus = true;
      // Fokus erst setzen, wenn Inhalte geladen sind (viewReady); bis dahin auf die Ansicht selbst
      var first = U.$('.focusable', entry.view.el);
      if (first && !entry.view.noAutoInput) Nav.focusFirst(entry.view.el);
    } else {
      focusView(entry);
    }
    UI.refreshPlaying();
    updateBack();
  }

  // Der Zurück-Knopf oben links (nur am PC): blass, solange es nichts gibt, wohin man zurück kann
  function updateBack() {
    var b = U.$('#btn-back');
    if (b) b.classList.toggle('dim', stack.length <= 1);
    if (U.desktop) Shell.ahead(ahead.length > 0);
  }

  function focusView(entry) {
    if (entry.focus && entry.view.el.contains(entry.focus)) Nav.focus(entry.focus);
    else Nav.focusFirst(entry.view.el);
  }

  // Ansichten melden, dass ihr Inhalt geladen ist
  function viewReady(el) {
    var top = stack[stack.length - 1];
    if (!top || top.view.el !== el || !top.pendingFocus) return;
    var cur = Nav.current();
    // Nur übernehmen, wenn der Nutzer nicht schon selbst navigiert hat
    if (top.keep) {
      // Neu geladen (z. B. Song aus der Playlist entfernt): an derselben Stelle weitermachen
      var all = U.$$('.focusable', el);
      el.scrollTop = top.keep.scroll;
      if (all.length) Nav.focus(all[Math.min(top.keep.focus, all.length - 1)]);
      top.keep = null;
    } else if (!cur || !el.contains(cur) || cur === U.$('.focusable', el)) {
      Nav.focusFirst(el);
    }
    top.pendingFocus = false;
  }

  function rootName() {
    for (var i = stack.length - 1; i >= 0; i--) {
      if (U.$('.nav-item[data-view="' + stack[i].name + '"]')) return stack[i].name;
    }
    return stack[0] && stack[0].name;
  }

  function back() {
    if (UI.closeModal()) return true;
    var cur = Nav.current();
    if (cur && cur.closest('#sidebar') && stack.length <= 1) { confirmExit(); return true; }
    if (stack.length > 1) {
      var left = stack.pop();
      if (U.desktop) { left.scroll = left.view.el.scrollTop; ahead.push(left); }
      mount(stack[stack.length - 1], false);
      return true;
    }
    if (U.desktop) return true;
    // The players hide the bar: from there it goes to Home
    if (stack[0] && (stack[0].name === 'nowplaying' || stack[0].name === 'bookplayer')) { go('home', null, { root: true }); return true; }
    // In der Wurzelansicht: erst zur Seitenleiste
    var active = U.$('.nav-item.active') || U.$('.nav-item');
    Nav.focus(active);
    return true;
  }

  // A deleted playlist: neither "back" nor "forward" leads there any more
  function forget(id) {
    function other(e) { return e.name !== 'playlist' || !e.params || e.params.id !== id; }
    var here = stack[stack.length - 1], gone = here && !other(here);
    ahead = ahead.filter(other);
    stack = stack.filter(other);
    if (gone && !stack.length) go('home', null, { root: true });
    else if (gone) mount(stack[stack.length - 1], false);
    else updateBack();
  }

  function forward() {
    if (UI.modalOpen() || !ahead.length) return;
    var top = stack[stack.length - 1];
    if (top) { top.scroll = top.view.el.scrollTop; top.focus = Nav.current(); }
    stack.push(ahead.pop());
    mount(stack[stack.length - 1], false);
  }

  function reload() {
    var top = stack.pop();
    if (!top) return;
    var keep = { scroll: top.view.el.scrollTop, focus: Math.max(0, U.$$('.focusable', top.view.el).indexOf(Nav.current())) };
    go(top.name, top.params, { keepAhead: true });
    var now = stack[stack.length - 1];
    if (now && now.name === top.name) now.keep = keep;
  }

  function confirmExit() { UI.confirm(T('Tonalo beenden?'), T('Beenden'), exit); }
  function exit() {
    try { if (window.webOS && webOS.platformBack) { webOS.platformBack(); return; } } catch (e) { /* weiter */ }
    window.close();
  }

  // ---------------- Fehler
  // The browser's own words for "no connection" are English and say nothing
  function errorText(e) { return e && e.name === 'TypeError' && /fetch|network/i.test(e.message) ? T('Server nicht erreichbar') : (e && e.message) || String(e); }
  function error(e) {
    console.error(e);
    U.toast(T('Fehler: {msg}', { msg: errorText(e) }));
    if (e && e.code === 40 && account) showLogin(T('Anmeldung abgelaufen – bitte Passwort neu eingeben.'), { prefill: account, adding: true });
  }

  // ---------------- Mini-Player
  function updateMiniBook(evt) {
    var mp = U.$('#miniplayer');
    mp.classList.remove('hidden');
    mp.classList.remove('live');
    mp.classList.add('book');
    syncMiniLayout();
    var id = Book.itemId();
    if (evt === 'track' || evt === 'init' || mp.dataset.kind !== 'book' || mp.dataset.item !== String(id)) {
      mp.dataset.kind = 'book';
      mp.dataset.item = String(id);
      U.$('#mp-cover').removeAttribute('src');
      if (id) ABS.cover(id, 160).then(function (url) { if (Book.itemId() === id) U.$('#mp-cover').src = url; }).catch(function () { });
      U.$('#mp-prev').innerHTML = Icon.skip(-1, Book.back, 30);
      U.$('#mp-next').innerHTML = Icon.skip(1, Book.forward, 30);
    }
    U.$('#mp-title').textContent = Book.title() || (Book.loading() ? T('Lädt …') : '');
    U.$('#mp-artist').textContent = (Book.chapter() && Book.chapter().title) || Book.author();
    U.$('#mp-play').innerHTML = Icon.svg(Book.playing() || Book.loading() ? 'pause' : 'play');
    var p = Book.position(), d = Book.duration();
    U.$('#mp-bar').style.width = (d ? Math.min(100, p / d * 100) : 0) + '%';
    U.$('#mp-pos').textContent = U.fmtTime(p);
    U.$('#mp-dur').textContent = U.fmtTime(d);
  }

  function updateMini(evt) {
    var mp0 = U.$('#miniplayer');
    if (bookMode()) { updateMiniBook(evt); return; }
    if (mp0.classList.contains('book')) {
      // Zurück zur Musik: Knöpfe und Anzeige wieder wie sonst
      mp0.classList.remove('book');
      mp0.dataset.kind = 'music';
      U.$('#mp-prev').innerHTML = Icon.svg('prev');
      U.$('#mp-next').innerHTML = Icon.svg('next');
      evt = 'init';
    }
    var s = Player.current(), st = Player.station();
    var mp = U.$('#miniplayer');
    mp.classList.toggle('hidden', !s && !st);
    mp.classList.toggle('live', !!st);
    syncMiniLayout();
    if (!s && !st) return;
    if (st && (evt === 'track' || evt === 'init')) {
      U.$('#mp-cover').src = UI.radioArt(st.name);
      U.$('#mp-title').textContent = st.name;
      U.$('#mp-artist').textContent = T('Live-Radio');
    } else if (evt === 'track' || evt === 'init') {
      U.$('#mp-cover').src = API.cover(s.coverArt || s.albumId, 120);
      U.$('#mp-title').textContent = s.title;
      U.$('#mp-artist').textContent = s.artist || '';
      var heart = U.$('#mp-heart');
      heart.innerHTML = Icon.svg(s.starred ? 'heartFill' : 'heart');
      heart.classList.toggle('on', !!s.starred);
    }
    if (evt !== 'time') {
      U.$('#mp-play').innerHTML = Icon.svg(Player.paused() ? 'play' : 'pause');
      U.$('#mp-shuffle').classList.toggle('on', Player.shuffle());
      U.$('#mp-shuffle').innerHTML = Icon.svg(Player.smart() ? 'sparkle' : 'shuffle');
      U.$('#mp-shuffle').title = Player.smart() ? T('Smart Shuffle') : T('Zufällig');
      var r = Player.repeat();
      U.$('#mp-repeat').classList.toggle('on', r !== 'off');
      U.$('#mp-repeat').innerHTML = r === 'one' ? Icon.repeatOne() : Icon.svg('repeat');
    }
    var p = Player.position(), d = Player.duration();
    U.$('#mp-bar').style.width = (d ? Math.min(100, p / d * 100) : 0) + '%';
    U.$('#mp-pos').textContent = U.fmtTime(p);
    U.$('#mp-dur').textContent = U.fmtTime(d);
  }

  // Inhalt endet über dem Mini-Player, damit nichts dahinter verschwindet
  function syncMiniLayout() {
    var mp = U.$('#miniplayer');
    var visible = !mp.classList.contains('hidden') && !mp.classList.contains('np-hidden');
    main.classList.toggle('mini-on', visible);
    var cur = Nav.current();
    if (!visible && cur && mp.contains(cur) && !main.classList.contains('hidden')) {
      var top = stack[stack.length - 1];
      if (top) Nav.focusFirst(top.view.el);
    }
  }

  // ---------------- Bildschirmschoner (OLED-Schutz)
  var lastInput = Date.now(), ssActive = false, ssMoveTimer = null;
  function touch() { lastInput = Date.now(); }
  function ssCheck() {
    var mins = settings.screensaver;
    if (!mins || ssActive || main.classList.contains('hidden')) return;
    if (Date.now() - lastInput > mins * 60000) ssShow();
  }
  function ssShow() {
    ssActive = true;
    ssFill();
    U.$('#screensaver').classList.remove('hidden');
    ssMove();
    ssMoveTimer = setInterval(ssMove, 15000);
  }
  // Cover und Titel des laufenden Songs – auch bei jedem Songwechsel, solange der Schoner läuft
  function ssFill() {
    if (bookMode()) {
      U.$('#ss-cover').style.display = '';
      var bid = Book.itemId();
      if (bid) ABS.cover(bid, 400).then(function (url) { if (Book.itemId() === bid) U.$('#ss-cover').src = url; }).catch(function () { });
      U.$('#ss-title').textContent = Book.title();
      U.$('#ss-artist').textContent = Book.author();
      return;
    }
    var s = Player.current(), st = Player.station();
    U.$('#ss-cover').style.display = s || st ? '' : 'none';
    if (st) U.$('#ss-cover').src = UI.radioArt(st.name);
    else if (s) U.$('#ss-cover').src = API.cover(s.coverArt || s.albumId, 400);
    U.$('#ss-title').textContent = st ? st.name : s ? s.title : '';
    U.$('#ss-artist').textContent = st ? T('Live-Radio') : s ? (s.artist || '') : '';
  }
  function ssMove() {
    var box = U.$('#ss-box');
    var st = document.getElementById('stage');
    var x = Math.random() * (st.offsetWidth - 520), y = Math.random() * (st.offsetHeight - 620);
    box.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
    var d = new Date();
    U.$('#ss-clock').textContent = (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
  }
  function ssHide() {
    ssActive = false;
    clearInterval(ssMoveTimer);
    U.$('#screensaver').classList.add('hidden');
    touch();
  }

  // webOS-eigenen Bildschirmschoner während der Wiedergabe unterdrücken (best effort, Luna-API)
  var lunaBridges = [];
  function luna(uri, params, cb) {
    if (typeof PalmServiceBridge === 'undefined') return;
    try {
      var b = new PalmServiceBridge();
      b.onservicecallback = function (msg) { try { if (cb) cb(JSON.parse(msg)); } catch (e) { /* egal */ } };
      b.call(uri, JSON.stringify(params || {}));
      lunaBridges.push(b);
      if (lunaBridges.length > 20) lunaBridges.splice(1, 1);
    } catch (e) { console.warn('luna', e); }
  }
  function blockTvScreensaver() {
    luna('luna://com.webos.service.tvpower/power/registerScreenSaverRequest', { subscribe: true, clientName: APP_ID }, function (msg) {
      if (!msg || !msg.timestamp) return;
      var playing = !Player.paused() || Book.playing();
      luna('luna://com.webos.service.tvpower/power/responseScreenSaverRequest', { clientName: APP_ID, ack: !playing && !ssActive, timestamp: msg.timestamp });
    });
  }

  // ---------------- Tasten
  var seekHoldTimer = null, seekHeld = false;
  function keyHandler(e, code) {
    if (U.desktop && Handling.key(e, code)) return true;
    touch();
    if (ssActive) { ssHide(); return true; }
    if (main.classList.contains('hidden') && !UI.modalOpen()) {
      var typing = document.activeElement && document.activeElement.tagName === 'INPUT';
      if (code === K.BACK || code === K.ESC) {
        if (typing) { document.activeElement.blur(); return true; }
        if (!users.classList.contains('hidden')) { if (account && stack.length) backToMain(); else confirmExit(); }
        else cancelLogin();
        return true;
      }
      return false;
    }
    if (UI.modalOpen() && main.classList.contains('hidden')) {
      if (code === K.BACK || code === K.ESC) { UI.closeModal(); return true; }
      return false;
    }
    var inInput = document.activeElement && document.activeElement.tagName === 'INPUT';
    if (code === K.BACK || code === K.ESC || (code === K.BACKSPACE && !inInput)) {
      if (inInput) { document.activeElement.blur(); return true; }
      return back();
    }
    if (bookMode()) {
      switch (code) {
        case K.PLAY: Book.play(); return true;
        case K.PAUSE: Book.pause(); return true;
        case K.PLAYPAUSE: case K.BLUE: Book.toggle(); return true;
        case K.STOP: Book.pause(); return true;
        case K.NEXT: Book.nextChapter(); return true;
        case K.PREV: Book.prevChapter(); return true;
        case K.FF: Book.skipForward(); return true;
        case K.RW: Book.skipBack(); return true;
        case K.RED: go('bookplayer'); return true;
      }
    }
    switch (code) {
      case K.PLAY: Player.play(); return true;
      case K.PAUSE: Player.pause(); return true;
      case K.PLAYPAUSE: case K.BLUE: Player.toggle(); return true;
      case K.STOP: Player.pause(); Player.seek(0); return true;
      case K.NEXT: Player.next(); return true;
      case K.PREV: Player.prev(); return true;
      case K.FF: case K.RW:
        // kurz: ±10 s spulen, gedrückt halten: Titel wechseln
        if (e.repeat) {
          if (!seekHeld) { seekHeld = true; if (code === K.FF) Player.next(); else Player.prev(); }
          return true;
        }
        seekHeld = false;
        Player.seekBy(code === K.FF ? 10 : -10);
        return true;
      case K.RED: go('nowplaying'); return true;
      case K.GREEN: go('search'); return true;
      case K.CH_UP: case K.CH_DOWN:
        for (var i = 0; i < 4; i++) Nav.move(code === K.CH_UP ? 'up' : 'down');
        return true;
    }
    return false;
  }

  // ---------------- Start
  function startMain() {
    hideAllScreens();
    main.classList.remove('hidden');
    updateScope();
    Player.restore();
    Link.attach();
    updateMini('init');
    updateUserBadge();
    offerRemoteQueue();
    stack = []; ahead = [];
    if (U.desktop) Shell.start(); else TV.start();
    TimeMachine.start();
    go(settings.startView === 'nowplaying' && !Player.current() ? 'home' : settings.startView, null, { root: true });
  }

  // Lief zuletzt auf einem anderen Gerät (z. B. dem iPhone) etwas, kann der TV dort weitermachen
  var offerModal = null; // das offene „Weiterhören?“-Fenster, sonst null
  function offerRemoteQueue() {
    if (!account || (UI.modalOpen() && !offerModal)) return;
    Player.checkRemote().then(function (o) {
      if (!o) return;
      // Ein älteres Angebot durch das aktuelle ersetzen – andere offene Dialoge aber nie anfassen
      if (offerModal) offerModal.close();
      else if (UI.modalOpen()) return;
      var s = o.songs[o.index];
      var m = UI.modal(null, [
        { icon: 'play', label: T('Hier weiterhören'), action: function () { Player.take(o, true); } },
        { icon: 'close', label: T('Nein, danke'), action: function () { Player.dismissRemote(o); } }
      ], { head: { coverId: s.coverArt || s.albumId, title: T('Von {device} weiterhören?', { device: o.device }),
        sub: s.title + (s.artist ? ' · ' + s.artist : '') } });
      offerModal = m;
      // Egal wie es zugeht (Knopf, Zurück-Taste, ersetzt): danach gilt es als geschlossen
      var close = m.close;
      m.close = function () { if (offerModal === m) offerModal = null; close(); };
      m.box.addEventListener('click', function () { if (offerModal === m) offerModal = null; });
    });
  }

  function init() {
    content = U.$('#content'); main = U.$('#main'); login = U.$('#login'); users = U.$('#users');
    // Icon-Platzhalter im HTML durch SVGs ersetzen
    I18N.applyStatic(document);
    U.$$('[data-icon]').forEach(function (i) { i.outerHTML = Icon.svg(i.getAttribute('data-icon'), +(i.getAttribute('data-size') || 24)); });
    fit();
    window.addEventListener('resize', fit);
    // App wieder im Vordergrund (webOS hält Apps im Hintergrund am Leben)
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && !main.classList.contains('hidden')) offerRemoteQueue();
    });
    document.addEventListener('webOSRelaunch', function () { if (!main.classList.contains('hidden')) offerRemoteQueue(); });
    updateScope();
    Nav.onKey(keyHandler);
    document.addEventListener('mousemove', function () { if (ssActive) ssHide(); else touch(); });
    document.addEventListener('click', function (e) { if (ssActive) { e.stopPropagation(); ssHide(); } }, true);
    setInterval(ssCheck, 10000);

    U.$$('.nav-item').forEach(function (b) {
      b.addEventListener('click', function () { go(b.dataset.view, null, { root: true }); });
    });
    U.$('#sidebar').classList.add('nav-container');
    U.$('#miniplayer')._lastFocused = U.$('#mp-play'); // beim ersten Betreten auf Play/Pause landen
    U.$('#mp-info').addEventListener('click', function () { go(bookMode() ? 'bookplayer' : 'nowplaying'); });
    U.$('#mp-open').addEventListener('click', function () { go(bookMode() ? 'bookplayer' : 'nowplaying'); });
    U.$('#mp-play').addEventListener('click', function () { if (bookMode()) Book.toggle(); else Player.toggle(); });
    U.$('#mp-prev').addEventListener('click', function () { if (bookMode()) Book.skipBack(); else Player.prev(); });
    U.$('#mp-next').addEventListener('click', function () { if (bookMode()) Book.skipForward(); else Player.next(); });
    U.$('#mp-shuffle').addEventListener('click', function () { Player.cycleShuffle(); });
    U.$('#mp-repeat').addEventListener('click', function () { Player.cycleRepeat(); });
    U.$('#mp-queue').addEventListener('click', function () { if (U.desktop) Shell.togglePanel(); else go('queue'); });
    U.$('#mp-lyrics').addEventListener('click', function () { U.ustore.set('lyricsOn', true); go('nowplaying'); });
    U.$('#mp-heart').addEventListener('click', function () {
      var s = Player.current(); if (!s) return;
      var on = !s.starred;
      API.star('song', s.id, on).then(function () {
        Player.setStarred(s, on);
        UI.setHeart(s.id, on);
        U.toast(on ? T('Zu Favoriten hinzugefügt') : T('Aus Favoriten entfernt'));
      }).catch(error);
    });

    U.$('#nav-user').addEventListener('click', showUsers);
    U.$('#btn-back').title = T('Einen Schritt zurück');
    U.$('#btn-back').addEventListener('click', function () { if (stack.length > 1) back(); });
    U.$('#btn-login').addEventListener('click', doLogin);
    U.$('#btn-login-cancel').addEventListener('click', cancelLogin);
    U.$('#btn-login-abs').addEventListener('click', function () { wantAbs = !wantAbs; paintWantAbs(); });
    ['#in-url', '#in-user', '#in-pass'].forEach(function (sel, i, arr) {
      U.$(sel).addEventListener('keydown', function (e) {
        if (e.keyCode !== 13) return;
        e.preventDefault(); e.stopPropagation();
        U.$(sel).blur();
        if (i < arr.length - 1) Nav.focus(U.$(arr[i + 1]), { noInputFocus: true });
        else { Nav.focus(U.$('#btn-login')); doLogin(); }
      });
    });

    ['track', 'state', 'time', 'sleep'].forEach(function (evt) {
      Book.on(evt, function () {
        if (evt === 'state' && Book.playing()) lastKind = 'book';
        if (evt === 'track' && Book.active()) lastKind = 'book';
        updateMini(evt);
        if (evt === 'track') { UI.refreshPlaying(); if (ssActive) ssFill(); }
        var top = stack[stack.length - 1];
        if (top && top.view.update) top.view.update('bk' + evt);
      });
    });
    ['track', 'state', 'time', 'queue', 'mode', 'sleep'].forEach(function (evt) {
      Player.on(evt, function () {
        if ((evt === 'state' && !Player.paused()) || (evt === 'track' && (Player.current() || Player.station()))) lastKind = 'music';
        updateMini(evt);
        if (evt === 'track') { UI.refreshPlaying(); if (ssActive) ssFill(); }
        var top = stack[stack.length - 1];
        if (top && top.view.update) top.view.update(evt);
      });
    });

    document.addEventListener('webOSRelaunch', function () { touch(); if (ssActive) ssHide(); });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { touch(); return; }
      if (U.desktop) return;
      // TV: HDMI or another app is on the screen. The music stops, and the phones hear of it at once
      Player.pause();
      Book.pause();
      Link.flush();
    });
    blockTvScreensaver();
    Book.init();
    Link.init();

    // Am TV beim Start immer die Benutzerauswahl zeigen (oder Login, wenn noch kein Konto existiert).
    // Am PC geht es mit dem zuletzt benutzten Konto gleich los: erst dann ist die Verbindung zum iPhone da,
    // und wer die App nebenher laufen lässt, will nicht jedes Mal ein Profil anklicken
    migrate();
    var last = U.desktop && accounts().filter(function (a) { return a.id === U.store.get('lastAccount', null); })[0];
    if (last) selectAccount(last);
    else if (accounts().length) showUsers(); else showLogin();
  }

  return {
    init: init, go: go, back: back, forward: forward, forget: forget, reload: reload, viewReady: viewReady, updateScope: updateScope,
    error: error, errorText: errorText, logout: logout, exit: exit, showUsers: showUsers,
    saveAbs: saveAbs, bookMode: bookMode, absLogin: function () { showLogin(null, { abs: true }); }, editServer: editServer, disconnectAbs: disconnectAbs,
    // Etwas kam vom iPhone: Bildschirmschoner weg, wie bei einem Tastendruck
    wake: function () { touch(); if (ssActive) ssHide(); },
    account: function () { return account; },
    // Am PC: zweite Adresse des Kontos setzen oder entfernen (leer)
    setAlt: function (url) {
      if (!account) return;
      if (url) account.alt = url; else delete account.alt;
      saveAccounts(accounts().map(function (a) { return a.id === account.id ? account : a; }));
      U.store.del('ident.' + account.id);
      API.setConfig(account);
      Player.addressChanged();
      Desktop.keepHeaders(accounts());
      Desktop.checkRoute();
    },
    // Der DJ kam dazu oder ist weg: Startseite, Radio und Einstellungen zeigen ihn (nicht mehr)
    djChanged: function () {
      var top = stack[stack.length - 1];
      if (top && ['home', 'radio', 'settings', 'nowplaying'].indexOf(top.name) >= 0) reload();
    },
    accountCount: function () { return accounts().length; },
    settings: function () { return settings; },
    setSetting: function (k, v) { if (k === 'accent') applyAccent(v); settings[k] = v; U.ustore.set('settings', settings); touch(); }
  };
})();

document.addEventListener('DOMContentLoaded', App.init);
