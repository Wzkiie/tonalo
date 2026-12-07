# Performance notes: loading times and shuffle

Status: findings from reading the code. **Nothing was measured, nothing was built or run, no code was changed.**
Every item is a hypothesis until someone has profiled it (iOS: Instruments Time Profiler in the simulator; TV: Chrome
DevTools Performance). Reviewed on 2026-12-07. Line numbers are from commit `3c92a04` and will drift.

Scope reminder (see `AGENTS.md`): `ios/` is open for changes. `tv/`, `desktop/` and `site/` need a word with Milo and the
maintainer first, because several apps share those files. `android/` and `linux/` do not exist in the repo yet.

How to test: `node tv/tools/mock_server.js 4599` serves a fake library. For the shuffle items, add a playlist with about
5,000 songs to the mock server first.

## What is already good (leave alone)

- Home page shows the saved state at once (`LibraryCache`), then refreshes all rows in parallel (`BrowseViews.swift` `load()`).
- Covers: memory plus disk cache, duplicate requests merged, disk limit with trim at launch (`ImageLoader.swift`).
- Next songs are prefetched (`Prefetcher.swift`). `LibrarySync` uses a sliding window of 8 requests.
- `ListenLog` is read and written off the main thread and warmed at song start.
- TV: covers load lazily through `IntersectionObserver` (600 px margin), `persist()` is debounced (300 ms).

## A. Shuffle on big playlists (the reported problem)

Priority order. All are hypotheses.

1. **Shuffle outside the playlist page refetches the whole playlist.** `SubsonicClient.call` asks the server first and uses
   the saved copy only when the request fails. `getPlaylist` has no paging, so 5,000 songs means several MB of JSON to
   download and decode before `player.play(...)` runs. Affects `WatchBridge.swift` (`play`, around line 212), the
   CarPlay playlist lists, and on the TV `playlistMenu`/`withSongs` in `ui.js` (no cache there at all).
   Idea: start with `client.cached("getPlaylist", ["id": id])` and refresh in the background, then weave the rest in
   (Smart Shuffle already does a similar thing with `weave`). Playlists can change, so an out-of-date start is only
   acceptable if the real list replaces the queue tail afterwards.
2. **The first song is random, so it is never prefetched.** A normal play starts at song 1, which is often already cached.
   Shuffle starts a cold stream (transcoding, NAS disk spin-up). Symptom check: slow only on the first start, fast afterwards.
   Idea: pick the first song, start it, and only then build the rest of the queue.
3. **`PlayerModel.persist()` runs on the main thread at every `load()`.** It JSON-encodes up to 1,000 full `Song` objects
   into `UserDefaults` (`PlayerModel.swift` around line 708), then `syncToServer()` builds an ID signature of up to
   500 IDs. Probably tens of milliseconds, not seconds. Idea: debounce and move the encoding off the main thread
   (the TV already debounces by 300 ms).
4. **Playlist page rebuilds `Array(songs.enumerated())` with `id: \.offset`** (`DetailViews.swift` around line 213).
   That is O(n) per redraw and SwiftUI cannot match rows by song. Starting playback changes player state and redraws
   the page. Idea: `ForEach` over indices or a stable row id (watch out for duplicate songs in one playlist).
5. **Unchecked:** `PlayHistory.note` (UserDefaults dictionary, 300 entries max, probably fine), `ListenLog.warm`
   (off main thread, fine), `updateNowPlaying`, `loadArtwork`. Profile before touching.

## B. Cover images (iOS)

6. **Covers are not decoded at display size.** `UIImage(data:)` decodes on first draw, on the main thread, at full pixel
   size. Idea: `CGImageSourceCreateThumbnailAtIndex` or `byPreparingForDisplay()` inside the loader task
   (`BookPlayer.swift` around line 272 already uses the latter), with the target size taken from `size`.
7. **Memory cache counts items, not bytes.** `countLimit = 400` with 800 px covers can be hundreds of MB. Idea:
   `totalCostLimit` with cost = width x height x 4.
8. **Disk cache stores each size separately** (key = user, id, size), so one cover can exist 4 times. `trimDisk` removes by
   modification date, not last access (a cache hit does not touch the file). Idea: one large variant, scaled down
   locally, plus touching the file on a hit for real LRU.
9. **Cover requests are not cancelled or limited.** Scrolling fast leaves requests running for rows that are gone,
   because the shared task in `running[url]` outlives the view's `.task`. Idea: a concurrency limit and cancel when
   the last waiter leaves.
10. **`UIImage.averageColor` creates a new `CIContext` on every call**, which is expensive. Idea: one static context and a
    cache per cover id (used by `loadCoverColor` in `PlayerViews.swift`).

## C. Networking and startup (iOS)

11. **`ServerSession` has no connection tuning.** `httpMaximumConnectionsPerHost` and `waitsForConnectivity` are not set.
    `urlCache = nil` and `reloadIgnoringLocalCacheData` are deliberate (the token is in the URL, see comments), so
    conditional requests (ETag/304) are not used. Do not enable `URLCache` without solving the token-in-URL problem.
12. **Home page waits for every row** (`BrowseViews.swift` 205-248): `sections` is only replaced after the whole task
    group and the playlists, stations and genres requests are done, so one slow row (for example `random`) delays all.
    Idea: publish each row as soon as it arrives.
13. **`LibraryCache.load` reads and decodes the JSON file on every call.** Idea: a small in-memory layer, mainly for
    `getArtists` on large libraries.
14. **`ListenLog.recentSongs` sorts all listens (up to 40,000) on every call**, and every counted listen posts `changed`,
    which can trigger it again for an open "Recently played" page. Idea: the list is already oldest-first, so iterate
    from the end instead of sorting.
15. **`AppModel.init` does `downloads.reload()` and `player.restore()` synchronously** before the first screen. Not read in
    detail. Worth a Time Profiler run on cold start with a large download index.

## D. TV and desktop (`tv/app`) (ask first)

16. **No API response cache.** The iOS "last known state first" idea is missing. `home()` in `views.js` waits for
    `Promise.all` of 5 album lists before drawing. Idea: cache the last answers in `localStorage`/`sessionStorage`,
    draw them at once, then refresh.
17. **Artist page without Last.fm** (`views.js` around line 186): up to 30 `getAlbum` requests at once. Idea: limit to
    5 to 8 at a time, or fewer albums, and cache the result.
18. **`persistNow` writes the queue every time**: `U.ustore.set('queue', queue.slice(0, 1000))` stringifies up to 1,000
    songs synchronously into `localStorage`, and line 1091 triggers `persist()` about every 5 seconds of playback.
    Idea: write the queue only when it changes (dirty flag) and keep the position write separate. Weak TV CPUs will
    notice this most. Unmeasured.
19. **25 synchronous scripts in `index.html`**, including all 8 language files (about 260 KB), of which one is needed.
    Idea: load the active language on demand, `defer` the rarely needed ones (`book.js`, `bookviews.js`, `yearlog.js`,
    `dj.js`, `smartsearch.js`), maybe bundle and minify.
20. **Images:** no `decoding="async"` on cover `<img>` elements. `coverColor()` in `ui.js` loads the same cover a second
    time into a new `Image`; it could reuse the element that is already loaded.
21. **`playlistMenu` / `artistShuffle`** fetch everything again and, for artists, one `getAlbum` per album in parallel
    with no limit (`ui.js` around line 577).

## Suggested order

1. iOS: A1 (shuffle from the saved state), A3, A4, B6 to B8. Small, local changes with a likely effect on scrolling,
   start and shuffle.
2. iOS: C12, C14.
3. TV (after asking): D16, D18, D19.
4. Measure first (mock server, 5,000-song playlist), then decide which of A2 to A5 matter.

## Open questions for Milo

- Which branch? `AGENTS.md` says `milo`; the cloud session was set up on `claude/busy-gates-uj94ye`.
- Should shuffle be allowed to start from a possibly out-of-date saved playlist (A1)?
- Is anyone able to run the iOS app in the simulator and profile it? Changes written without a Mac stay untested.
