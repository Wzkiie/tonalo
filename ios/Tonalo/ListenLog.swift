import Foundation

/// One song heard to the end, or near enough: counted the same way as a scrobble (half the song, or four minutes).
struct Listen: Codable, Hashable {
    var song: Song
    var at: Date
}

/// One listen that can't be read (say, after a change to `Song`) must not take the others with it.
private struct LossyListen: Decodable {
    let listen: Listen?
    init(from decoder: Decoder) throws { listen = try? Listen(from: decoder) }
}

/// Every song heard on this iPhone, for "Recently played" and the year in review. Stays on this iPhone (per account,
/// in a file left out of backups) and is never sent anywhere. Only this year and last year are kept.
@MainActor
enum ListenLog {
    /// Far more than a year of heavy listening; only a safety net for the file size.
    private static let limit = 40_000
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
        save([], account: account)
    }

    static func forget(_ account: UUID) {
        if cache?.account == account { cache = nil }
        generation += 1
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

    init(year: Int, listens all: [Listen], calendar: Calendar = .current) {
        let list = all.filter { calendar.component(.year, from: $0.at) == year }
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

        topSongs = top({ $0.id }, limit: 50) { id, ls in
            let s = ls.last!.song
            return Entry(id: id, title: s.title, detail: s.artist, cover: s.coverArt ?? s.albumId, plays: ls.count, song: s)
        }
        // Artists by id where the server sends one, else by name
        topArtists = top({ $0.artistId ?? $0.artist }) { id, ls in
            let s = ls.last!.song
            return Entry(id: id, title: s.artist ?? "", cover: s.artistId, plays: ls.count)
        }
        topAlbums = top({ $0.albumId ?? $0.album }) { id, ls in
            let s = ls.last!.song
            return Entry(id: id, title: s.album ?? "", detail: s.artist, cover: s.coverArt ?? s.albumId, plays: ls.count, hasId: s.albumId == id)
        }
        topGenres = top({ $0.genre }, limit: 3) { id, ls in Entry(id: id, title: id, plays: ls.count) }
        songCount = Set(list.map(\.song.id)).count
        artistCount = Set(list.compactMap { $0.song.artistId ?? $0.song.artist }).count

        let byMonth = Dictionary(grouping: list) { calendar.component(.month, from: $0.at) }
            .mapValues { $0.reduce(0) { $0 + ($1.song.duration ?? 0) } / 60 }
        busiestMonth = byMonth.max { $0.value != $1.value ? $0.value < $1.value : $0.key > $1.key }.map { ($0.key, $0.value) }
    }

    /// Years with at least one listen, newest first.
    static func years(in listens: [Listen], calendar: Calendar = .current) -> [Int] {
        Set(listens.map { calendar.component(.year, from: $0.at) }).sorted(by: >)
    }
}
