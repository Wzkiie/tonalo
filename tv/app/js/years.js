// The years of the library with their songs and covers, kept for each account, for the time machine. No interface in here, so that
// the TV can use it, too (nothing calls it there yet). Same rules as on the iPhone (ios/Tonalo/TimeMachine.swift).
var LibraryYears = (function () {
  'use strict';
  var KEY = 'years', SIZE = 500, COVERS = 18, OLD = 6 * 3600 * 1000, ASK = 60000;
  var running = null;     // { id, promise }: never two at once
  var asked = {};         // account: { at, library }, when the server was last asked how its library stands

  function account() { var a = App.account(); return a ? a.id : null; }
  // Also false when the clock was set back
  function within(at, ms) { var d = Date.now() - at; return d >= 0 && d < ms; }

  // { at, years, library } as stored, or null. library: how the server's library stood when the years were fetched
  function saved(id) {
    var s = id ? U.ustore.peek(id, KEY, null) : null;
    return s && Array.isArray(s.years) ? s : null;
  }
  function known() { var s = saved(account()); return s ? s.years : []; }

  // Another number of songs or folders means new (or removed) music. A scan without either may still have brought changed years,
  // but servers scan every hour or more: that is looked at every six hours. Same for servers that don't tell.
  function isCurrent(s, now) {
    var recent = within(s.at, OLD), then = s.library;
    if (!now) return recent;
    if (now.scanning) return true; // half a library: after the scan
    if (now.count === null) return recent;
    if (!then || then.count !== now.count || then.folderCount !== now.folderCount) return false;
    return recent || (!!now.lastScan && then.lastScan === now.lastScan);
  }

  // From the albums (the Subsonic API has no list of years), 500 at a time and several requests at once
  function fetchAll(id) {
    var found = {}, seen = {}, now = new Date().getFullYear();
    function add(albums) {
      var fresh = 0;
      albums.forEach(function (a) {
        if (seen[a.id]) return;
        seen[a.id] = 1; fresh++;
        var y = +a.year;
        if (!y || y < 1900 || y > now) return;
        var e = found[y] || (found[y] = { year: y, songs: 0, covers: [] });
        e.songs += a.songCount || 1;
        if (e.covers.length < COVERS) e.covers.push(a.coverArt || a.id);
      });
      return albums.length === SIZE && fresh > 0;
    }
    function step(offset) {
      if (account() !== id) return Promise.reject(new Error('account changed'));
      var pages = [], n = offset ? self.pages : 1; // one alone first: most libraries need no second
      for (var i = 0; i < n; i++) pages.push(API.albumList('byYear', SIZE, offset + i * SIZE, { fromYear: 1900, toYear: now }));
      return Promise.all(pages).then(function (lists) {
        var more = true;
        lists.forEach(function (l) { if (!add(l)) more = false; });
        return more && offset + n * SIZE <= 20000 ? step(offset + n * SIZE) : null;
      });
    }
    return step(0).then(function () { return Object.keys(found).sort().map(function (y) { return found[y]; }); });
  }

  function refresh(id) {
    var last = asked[id], status;
    if (last && within(last.at, ASK)) {
      if (saved(id)) return Promise.resolve(saved(id).years);
      status = Promise.resolve(last.library);
    } else {
      last = asked[id] = { at: Date.now(), library: null };
      status = API.scanStatus().catch(function () { return null; }).then(function (s) { last.library = s; return s; });
    }
    // Asked before the lists: music that arrives in between is noticed the next time
    return status.then(function (library) {
      if (account() !== id) throw new Error('account changed');
      var have = saved(id);
      if (have && isCurrent(have, library)) return have.years;
      return fetchAll(id).then(function (years) {
        if (account() !== id) throw new Error('account changed'); // or removed: nothing of it is stored again
        U.ustore.set(KEY, { at: Date.now(), years: years, library: library && !library.scanning ? library : null });
        return years;
      });
    });
  }

  // The years as they are now. Fetched again only if the library has changed. Fails only without an answer from the server
  function load() {
    var id = account();
    if (!id) return Promise.reject(new Error('no account'));
    if (running) return running.id === id ? running.promise : running.promise.then(load, load);
    var mine = running = { id: id };
    function over() { if (running === mine) running = null; }
    mine.promise = refresh(id);
    mine.promise.then(over, over);
    return mine.promise;
  }

  // pages: how many requests at once, a TV may want fewer
  var self = { known: known, load: load, pages: 4 };
  return self;
})();
