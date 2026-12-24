import Foundation

/// One song heard to the end, or near enough: counted the same way as a scrobble (half the song, or four minutes).
struct Listen: Codable, Hashable {
    var song: Song
    var at: Date

    /// A listen is a song and a whole second, on every device.
    var second: Int { Int(at.timeIntervalSince1970.rounded(.down)) }
    var key: String { "\(song.id)|\(second)" }
    var day: Int { Int((Double(second) / 86400).rounded(.down)) }
}

/// One listen that can't be read (say, after a change to `Song`) must not take the others with it.
private struct LossyListen: Decodable {
    let listen: Listen?
    init(from decoder: Decoder) throws { listen = try? Listen(from: decoder) }
}

/// Every song heard on this iPhone and on the own paired devices, for "Recently played" and the year in review. Kept per
/// account, in a file left out of backups; it only goes to the own paired computer (see `TVLink.syncYear`), nowhere else.
/// Only this year and last year are kept.
@MainActor
enum ListenLog {
    /// Far more than a year of heavy listening; only a safety net for the file size.
    private static let limit = 60_000
    /// The log of the account last read, so the list doesn't read the file on every look.
    private static var cache: (account: UUID, listens: [Listen])?
    /// Goes up when a log is forgotten, so a read ahead that was on its way can't bring it back.
    private static var generation = 0

    private static let root: URL = {
        var url = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Listens", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
        return url
    }()

    private static func file(_ account: UUID) -> URL { root.appendingPathComponent(account.uuidString + ".json") }

    /// Oldest first. Read on the writer queue, so a write still on its way is never missed.
    static func all(_ account: UUID?) -> [Listen] {
        guard let account else { return [] }
        if let cache, cache.account == account { return cache.listens }
        let url = file(account)
        let listens = writer.sync { read(url) }
        cache = (account, listens)
        return listens
    }

    /// The same as `all`, read off the main thread: for the home page, which shouldn't wait for a file of a few megabytes.
    static func load(_ account: UUID?) async -> [Listen] {
        guard let account else { return [] }
        if let cache, cache.account == account { return cache.listens }
        let url = file(account)
        let started = generation
        let listens = await withCheckedContinuation { done in writer.async { done.resume(returning: read(url)) } }
        if generation == started, cache?.account != account { cache = (account, listens) }
        return cache?.account == account ? cache!.listens : listens
    }

    #if DEBUG
    /// Screenshots and tests: made-up listens, kept in memory only, never written over the real file.
    static func seed(_ listens: [Listen], account: UUID) {
        cache = (account, listens)
        NotificationCenter.default.post(name: changed, object: nil)
    }
    static var seeded = false
    #endif

    /// Reads the log ahead, off the main thread, so counting the first song after the start doesn't stall playback.
    static func warm(_ account: UUID?) {
        guard let account, cache?.account != account else { return }
        let url = file(account)
        let started = generation
        writer.async {
            let listens = read(url)
            Task { @MainActor in if generation == started, cache?.account != account { cache = (account, listens) } }
        }
    }

    /// A missing file is an empty log. A file that can't be read at all is kept aside, not written over by the next song.
    nonisolated private static func read(_ url: URL) -> [Listen] {
        guard let data = try? Data(contentsOf: url) else { return [] }
        if let list = try? JSONDecoder().decode([LossyListen].self, from: data) { return list.compactMap(\.listen) }
        let aside = url.deletingPathExtension().appendingPathExtension("unreadable.json")
        try? FileManager.default.removeItem(at: aside)
        try? FileManager.default.moveItem(at: url, to: aside)
        return []
    }

    static func note(_ song: Song, account: UUID?, at date: Date = Date()) {
        guard let account else { return }
        #if DEBUG
        if seeded { return } // made-up listens must never reach the file
        #endif
        var slim = song
        slim.playCount = nil // changes with every play, says nothing here
        var list = all(account)
        list.append(Listen(song: slim, at: date))
        // This year and last year only: enough for the review in January
        let year = Calendar.current.component(.year, from: date)
        if let start = Calendar.current.date(from: DateComponents(year: year - 1, month: 1, day: 1)),
           let first = list.first, first.at < start {
            list.removeAll { $0.at < start }
        }
        if list.count > limit { list.removeFirst(list.count - limit) }
        save(list, account: account)
    }

    /// Newest first, each song once. Sorted by time, not by when it was written: a clock set back must not split a day.
    static func recentSongs(_ account: UUID?, limit: Int = 100) -> [(song: Song, at: Date)] {
        var seen = Set<String>()
        var out: [(Song, Date)] = []
        for l in all(account).sorted(by: { $0.at > $1.at }) where seen.insert(l.song.id).inserted {
            out.append((l.song, l.at))
            if out.count == limit { break }
        }
        return out
    }

    static func clear(_ account: UUID?) {
        guard let account else { return }
        clear(account, upTo: Int(Date().timeIntervalSince1970))
    }

    // MARK: Comparing with the own devices

    /// When the history was cleared, here or on another own device (seconds since 1970). Without it, the next comparison
    /// would bring everything back.
    static func cleared(_ account: UUID) -> Int { UserDefaults.standard.integer(forKey: "listens.cleared." + account.uuidString) }

    static func clear(_ account: UUID, upTo time: Int) {
        let time = min(time, Int(Date().timeIntervalSince1970))
        guard time > cleared(account) else { return }
        UserDefaults.standard.set(time, forKey: "listens.cleared." + account.uuidString)
        save(all(account).filter { $0.second > time }, account: account)
    }

    /// Number of listens and a checksum for each day (UTC), so only days that differ are sent. The same in yearlog.js.
    nonisolated static func days(_ listens: [Listen], from first: Int) -> [Int: [Int]] {
        var out: [Int: [Int]] = [:], seen: Set<String> = []
        for l in listens where l.day >= first && seen.insert(l.key).inserted {
            var h: UInt32 = 2_166_136_261
            for unit in l.key.utf16 { h = (h ^ UInt32(unit)) &* 16_777_619 }
            let old = out[l.day] ?? [0, 0]
            out[l.day] = [old[0] + 1, (old[1] + Int(h)) % 4_294_967_296]
        }
        return out
    }

    /// The beginning of last year: nothing older is kept.
    static var oldest: Date {
        let cal = Calendar.current
        return cal.date(from: DateComponents(year: cal.component(.year, from: Date()) - 1, month: 1, day: 1)) ?? .distantPast
    }

    /// Adds what was heard on another own device. Returns how many were new.
    @discardableResult
    static func merge(_ listens: [Listen], account: UUID) -> Int {
        var list = all(account), have = Set(list.map(\.key))
        let from = Int(oldest.timeIntervalSince1970), until = Int(Date().timeIntervalSince1970) + 600, cleared = cleared(account)
        let fresh = listens.filter { $0.second >= from && $0.second <= until && $0.second > cleared && have.insert($0.key).inserted }
        guard !fresh.isEmpty else { return 0 }
        list = (list + fresh).sorted { $0.at < $1.at }
        if list.count > limit { list.removeFirst(list.count - limit) }
        save(list, account: account)
        return fresh.count
    }

    static func forget(_ account: UUID) {
        if cache?.account == account { cache = nil }
        generation += 1
        UserDefaults.standard.removeObject(forKey: "listens.cleared." + account.uuidString)
        let url = file(account)
        writer.async {
            try? FileManager.default.removeItem(at: url)
            try? FileManager.default.removeItem(at: url.deletingPathExtension().appendingPathExtension("unreadable.json"))
        }
        NotificationCenter.default.post(name: changed, object: nil)
    }

    /// Posted after every change, so an open "Recently played" page shows a song as soon as it counts.
    static let changed = Notification.Name("ListenLog.changed")

    /// Writes one after the other, off the main thread: after a year the file is a few megabytes.
    private static let writer = DispatchQueue(label: "ListenLog.writer", qos: .utility)

    private static func save(_ list: [Listen], account: UUID) {
        cache = (account, list)
        NotificationCenter.default.post(name: changed, object: nil)
        #if DEBUG
        if seeded { return }
        #endif
        let url = file(account)
        writer.async {
            if let data = try? JSONEncoder().encode(list) { try? data.write(to: url, options: .atomic) }
        }
    }
}

/// The numbers for one year, worked out from the listens of that year.
struct YearReview {
    struct Entry: Identifiable {
        var id: String
        var title: String
        var detail: String?
        var cover: String?
        var plays: Int
        var song: Song?
        /// The id is the server's id, not a name used because the server sent none.
        var hasId = false
        var minutes = 0
    }

    /// The most played song of the year among those released in one year (the time machine).
    struct Era: Identifiable {
        var id: Int { year }
        let year: Int
        let song: Song
        let plays: Int
    }

    /// What the year says about the listener. Worked out from how widely and how often the songs were played.
    enum Listener: String {
        case explorer, devoted, repeater, allRounder
    }

    let year: Int
    let listens: Int
    let minutes: Int
    let songCount: Int
    let artistCount: Int
    let topSongs: [Entry]
    let topArtists: [Entry]
    let topAlbums: [Entry]
    let topGenres: [Entry]
    /// Month (1–12) with the most listening and its minutes.
    let busiestMonth: (month: Int, minutes: Int)?
    let albumCount: Int
    let genreCount: Int
    /// The most played song of each artist in `topArtists`, by the artist's id.
    let artistSongs: [String: Song]
    /// The most played song of each genre in `topGenres`.
    let genreSongs: [String: Song]
    /// The release year in the middle of all listens, and the decade heard most. Only from songs with a year.
    let medianReleaseYear: Int?
    let topDecade: Int?
    /// Oldest release year first.
    let eras: [Era]
    let listener: Listener

    init(year: Int, listens all: [Listen], calendar: Calendar = .current) {
        var list = all.filter { calendar.component(.year, from: $0.at) == year }.sorted { $0.at < $1.at }
        // What the song said when it was last heard counts for all its listens – tags get corrected on the server
        let newest = Dictionary(list.map { ($0.song.id, $0.song) }, uniquingKeysWith: { $1 })
        for i in list.indices { list[i].song = newest[list[i].song.id] ?? list[i].song }
        // A song that moved to another device half-way can count on both: the same song again sooner than it could have
        // counted again is one listen
        var last: [String: Int] = [:]
        list = list.filter { l in
            if let before = last[l.song.id], Double(l.second - before) < min(Double(l.song.duration ?? 0) / 2, 240) - 2 { return false }
            last[l.song.id] = l.second
            return true
        }
        // Older entries from the computer have no artist id: they go by the name
        let ids = Dictionary(list.compactMap { l in l.song.artist.flatMap { a in l.song.artistId.map { (a, $0) } } }, uniquingKeysWith: { $1 })
        for i in list.indices where list[i].song.artistId == nil { list[i].song.artistId = list[i].song.artist.flatMap { ids[$0] } }
        self.year = year
        listens = list.count
        let seconds = list.reduce(0) { $0 + ($1.song.duration ?? 0) }
        minutes = seconds / 60

        func top(_ key: (Song) -> String?, limit: Int = 5, make: (String, [Listen]) -> Entry) -> [Entry] {
            Dictionary(grouping: list) { key($0.song) ?? "" }
                .filter { !$0.key.isEmpty }
                .map { make($0.key, $0.value) }
                .sorted { $0.plays != $1.plays ? $0.plays > $1.plays : $0.title.localizedCompare($1.title) == .orderedAscending }
                .prefix(limit).map { $0 }
        }

        func minutesOf(_ ls: [Listen]) -> Int { ls.reduce(0) { $0 + ($1.song.duration ?? 0) } / 60 }
        /// The song played most often in a group, the newest copy of it (titles and covers change on the server).
        func favorite(_ ls: [Listen]) -> Song {
            let counts = Dictionary(grouping: ls, by: \.song.id)
            let best = counts.max { $0.value.count != $1.value.count ? $0.value.count < $1.value.count : $0.key > $1.key }!
            return best.value.last!.song
        }

        topSongs = top({ $0.id }, limit: 50) { id, ls in
            let s = ls.last!.song
            return Entry(id: id, title: s.title, detail: s.artist, cover: s.coverArt ?? s.albumId, plays: ls.count, song: s, minutes: minutesOf(ls))
        }
        // Artists by id where the server sends one, else by name
        var artistSongs: [String: Song] = [:]
        let artists = top({ $0.artistId ?? $0.artist }) { id, ls in
            let s = ls.last!.song
            artistSongs[id] = favorite(ls)
            return Entry(id: id, title: s.artist ?? "", cover: s.artistId, plays: ls.count, minutes: minutesOf(ls))
        }
        topArtists = artists
        topAlbums = top({ $0.albumId ?? $0.album }) { id, ls in
            let s = ls.last!.song
            return Entry(id: id, title: s.album ?? "", detail: s.artist, cover: s.coverArt ?? s.albumId, plays: ls.count,
                         song: favorite(ls), hasId: s.albumId == id, minutes: minutesOf(ls))
        }
        var genreSongs: [String: Song] = [:]
        let genres = top({ $0.genre }) { id, ls in
            genreSongs[id] = favorite(ls)
            return Entry(id: id, title: id, plays: ls.count, minutes: minutesOf(ls))
        }
        topGenres = genres
        // `top` keeps only the first few, but the dictionaries were filled for every group: trim them to those shown
        self.artistSongs = artistSongs.filter { k, _ in artists.contains { $0.id == k } }
        self.genreSongs = genreSongs.filter { k, _ in genres.contains { $0.id == k } }
        songCount = Set(list.map(\.song.id)).count
        artistCount = Set(list.compactMap { $0.song.artistId ?? $0.song.artist }).count
        albumCount = Set(list.compactMap { $0.song.albumId ?? $0.song.album }).count
        genreCount = Set(list.compactMap { $0.song.genre?.isEmpty == false ? $0.song.genre : nil }).count

        // Release years: a year of 0 or one far in the future is a missing tag, not a year
        let dated = list.compactMap { l -> (Int, Listen)? in
            guard let y = l.song.year, y > 1900, y <= year else { return nil }
            return (y, l)
        }
        let released = dated.map(\.0).sorted()
        medianReleaseYear = released.isEmpty ? nil : released[released.count / 2]
        topDecade = Dictionary(grouping: released) { $0 / 10 * 10 }
            .max { $0.value.count != $1.value.count ? $0.value.count < $1.value.count : $0.key < $1.key }?.key
        // Only the ten years with the most listens (of two alike the newer one), shown from old to new
        eras = Dictionary(grouping: dated, by: \.0)
            .sorted { $0.value.count != $1.value.count ? $0.value.count > $1.value.count : $0.key > $1.key }
            .prefix(10)
            .map { y, ls in
                let song = favorite(ls.map(\.1))
                return Era(year: y, song: song, plays: ls.filter { $0.1.song.id == song.id }.count)
            }
            .sorted { $0.year < $1.year }

        // Few repeats over many artists: exploring. One artist with a large share: devoted. Few songs played over
        // and over: on repeat. Too little listening says nothing yet, so that stays the even "all-rounder".
        let songs = Set(list.map(\.song.id)).count
        let share = Double(artists.first?.plays ?? 0) / Double(max(list.count, 1))
        let perSong = Double(list.count) / Double(max(songs, 1))
        let perArtist = Double(Set(list.compactMap { $0.song.artistId ?? $0.song.artist }).count) / Double(max(list.count, 1))
        if list.count < 20 { listener = .allRounder }
        else if share >= 0.25 { listener = .devoted }
        else if perSong >= 4 { listener = .repeater }
        else if perArtist >= 0.3 { listener = .explorer }
        else { listener = .allRounder }

        let byMonth = Dictionary(grouping: list) { calendar.component(.month, from: $0.at) }
            .mapValues { $0.reduce(0) { $0 + ($1.song.duration ?? 0) } / 60 }
        busiestMonth = byMonth.max { $0.value != $1.value ? $0.value < $1.value : $0.key > $1.key }.map { ($0.key, $0.value) }
    }

    /// Years with at least one listen, newest first.
    static func years(in listens: [Listen], calendar: Calendar = .current) -> [Int] {
        Set(listens.map { calendar.component(.year, from: $0.at) }).sorted(by: >)
    }
}
