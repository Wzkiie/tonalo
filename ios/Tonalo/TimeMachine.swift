import Foundation

/// A year or decade to travel to, with what the library has from it.
struct TimeStop: Identifiable, Hashable, Codable {
    let from: Int
    let to: Int
    var songs = 0
    var covers: [String] = []
    var id: Int { from }
    var name: String { from == to ? String(from) : String(localized: "\(String(from))s") }
}

/// The time machine: hear only songs from one year or decade. The computers have it, too (tv/app/js/timemachine.js) –
/// the range travels along as the context's id ("1980-1989"), so either side can keep the music going.
@MainActor enum TimeMachine {
    /// `library`: how the server's library stood when the years were fetched.
    private struct Saved: Codable { var at: Date; var years: [TimeStop]; var library: ScanStatus? }
    private static var kept: [UUID: Saved] = [:]
    private static var running: [UUID: Task<[TimeStop], Error>] = [:]
    private static var filling = false
    private static var asked: [UUID: Date] = [:]

    /// The years as last seen, at once: from memory or this device. Empty the very first time.
    static func known(_ app: AppModel) -> [TimeStop] {
        guard let account = app.currentId else { return [] }
        if kept[account] == nil, let data = LibraryCache.loadYears(account) { kept[account] = try? JSONDecoder().decode(Saved.self, from: data) }
        return kept[account]?.years ?? []
    }

    /// Fetched in the background once the home page stands or the app comes back, so the time machine opens without waiting.
    static func prepare(_ app: AppModel) async {
        guard app.isOnline, app.current?.hasMusic ?? true else { return }
        _ = try? await years(app)
    }

    /// The years of the library, from its albums (the Subsonic API has no list of years). Fetched again
    /// only when the library has changed since.
    static func years(_ app: AppModel) async throws -> [TimeStop] {
        guard let client = app.client, let account = app.currentId else { return [] }
        let known = known(app)
        if let task = running[account] { return known.isEmpty ? try await task.value : known }
        if !known.isEmpty, let last = asked[account], Date().timeIntervalSince(last) < 60 { return known }
        asked[account] = Date()
        let library = try? await client.scanStatus()
        if !known.isEmpty, let k = kept[account], isCurrent(k, library) { return known }
        if let task = running[account] { return try await task.value }
        let task = Task.detached(priority: .userInitiated) { try await fetch(client) }
        running[account] = task
        defer { running[account] = nil }
        let years = try await task.value
        // Not for an account that was removed meanwhile
        if !years.isEmpty, app.accounts.contains(where: { $0.id == account }) {
            let saved = Saved(at: Date(), years: years, library: library?.scanning == true ? nil : library)
            kept[account] = saved
            if let data = try? JSONEncoder().encode(saved) { LibraryCache.saveYears(data, account) }
        }
        return years
    }

    /// Another number of songs or folders means new (or removed) music. A scan without either may still have brought changed
    /// years, but servers scan every hour or more: that is looked at every six hours. Same for servers that don't tell.
    private static func isCurrent(_ saved: Saved, _ now: ScanStatus?) -> Bool {
        let recent = Date().timeIntervalSince(saved.at) < 6 * 3600
        guard let now, now.count != nil else { return recent }
        if now.scanning == true { return true } // half a library: after the scan
        guard let then = saved.library else { return false }
        if then.count != now.count || then.folderCount != now.folderCount { return false }
        return recent || (now.lastScan != nil && then.lastScan == now.lastScan)
    }

    /// All albums with a year, 500 at a time and four requests at once.
    nonisolated private static func fetch(_ client: SubsonicClient) async throws -> [TimeStop] {
        let now = Calendar.current.component(.year, from: Date()), size = 500
        var found: [Int: TimeStop] = [:], seen = Set<String>(), offset = 0, more = true
        while more, offset <= 20000 {
            // One alone first: most libraries need no second
            let count = offset == 0 ? 1 : 4, start = offset
            let pages = try await withThrowingTaskGroup(of: (Int, [Album]).self) { group in
                for i in 0..<count {
                    group.addTask { (i, try await client.albumList("byYear", size: size, offset: start + i * size, from: 1900, to: now)) }
                }
                var list: [(Int, [Album])] = []
                for try await page in group { list.append(page) }
                return list.sorted { $0.0 < $1.0 }.map(\.1)
            }
            for page in pages {
                let before = seen.count
                for a in page where seen.insert(a.id).inserted {
                    guard let year = a.year, (1900...now).contains(year) else { continue }
                    var stop = found[year] ?? TimeStop(from: year, to: year)
                    stop.songs += a.songCount ?? 1
                    if stop.covers.count < 18 { stop.covers.append(a.coverArt ?? a.id) }
                    found[year] = stop
                }
                if page.count < size || seen.count == before { more = false }
            }
            offset += count * size
        }
        return found.values.sorted { $0.from < $1.from }
    }

    static func decades(_ years: [TimeStop]) -> [TimeStop] {
        var list: [TimeStop] = []
        for y in years {
            let from = y.from / 10 * 10
            if list.last?.from != from { list.append(TimeStop(from: from, to: from + 9)) }
            list[list.count - 1].songs += y.songs
            list[list.count - 1].covers = Array((list[list.count - 1].covers + y.covers).prefix(18))
        }
        return list
    }

    static func context(_ stop: TimeStop) -> PlayerModel.Context {
        .init(kind: .timemachine, id: "\(stop.from)-\(stop.to)", name: String(localized: "Time machine \(stop.name)"))
    }

    /// Called on every song change of a journey: the music of that time goes on until something else is played.
    static func refillIfNeeded(_ player: PlayerModel) {
        guard !filling, player.upNext.count < 15, let context = player.context, let client = player.app?.client else { return }
        let range = (context.id ?? "").split(separator: "-").compactMap { Int($0) }
        guard range.count == 2 else { return }
        filling = true
        Task {
            defer { filling = false }
            guard let songs = try? await client.randomSongs(150, from: range[0], to: range[1]), player.context == context, player.tvName == nil else { return }
            let queue = player.queue, have = Set(queue.map(\.id))
            var fresh = songs.filter { !have.contains($0.id) }
            if fresh.isEmpty {
                // A small year: everything has played, so it starts over, without the last ones right again
                let recent = Set(queue.suffix(min(20, queue.count / 2)).map(\.id))
                fresh = songs.filter { !recent.contains($0.id) }
            }
            if !fresh.isEmpty { player.enqueue(fresh.shuffled()) }
        }
    }
}
