import SwiftUI

struct HistoryArt: View {
    var body: some View {
        LinearGradient(colors: [Color(white: 0.3), Color(white: 0.12)], startPoint: .topLeading, endPoint: .bottomTrailing)
            .overlay { Image(systemName: "clock.arrow.circlepath").font(.system(size: 24, weight: .semibold)).foregroundStyle(Color.accent) }
            .aspectRatio(1, contentMode: .fit)
    }
}

/// The songs heard on this iPhone, newest first, grouped by day. From `ListenLog`, so it works offline too.
struct HistoryView: View {
    @Environment(AppModel.self) private var app
    @State private var entries: [(song: Song, at: Date)] = []
    @State private var confirmClear = false

    var body: some View {
        let songs = entries.map(\.song)
        let context = PlayerModel.Context(kind: .history, name: String(localized: "Recently played"))
        let playing = app.player.isPlaying(from: .history, id: nil)
        DetailPage(coverId: nil, title: String(localized: "Recently played")) {
            HistoryArt().clipShape(RoundedRectangle(cornerRadius: 4))
        } info: {
            Text("\(songs.count) songs").font(.system(size: 13)).foregroundStyle(Color.subtle)
        } actions: {
            HStack(spacing: 24) {
                Menu {
                    Button(role: .destructive) { confirmClear = true } label: { Label("Clear history", systemImage: "trash") }
                } label: { Image(systemName: "ellipsis").frame(width: 32, height: 32).contentShape(Rectangle()) }
                    .font(.system(size: 22)).foregroundStyle(Color.subtle)
                    .accessibilityLabel("More")
                    .disabled(songs.isEmpty)
                PlayButtons(playing: playing, from: .history,
                            play: { playing ? app.player.toggle() : app.player.play(songs, context: context) },
                            shuffle: { app.player.play(songs, shuffled: true, context: context) })
                    .disabled(songs.isEmpty)
            }
        } content: {
            NavigationLink(value: Route.yearReview) { YearBanner(year: entries.first.map { Calendar.current.component(.year, from: $0.at) }) }.buttonStyle(.plain).padding(.vertical, 6)
            if songs.isEmpty {
                Text("Songs you listen to on this iPhone show up here.")
                    .font(.system(size: 15)).foregroundStyle(Color.subtle).multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity).padding(40)
            }
            LazyVStack(alignment: .leading, spacing: 10) {
                ForEach(days, id: \.day) { group in
                    Text(group.title).font(.system(size: 17, weight: .bold)).padding(.top, 12)
                    ForEach(group.items, id: \.offset) { i, s in
                        SongRow(song: s, showCover: true) { app.player.play(songs, from: i, context: context) }
                    }
                }
            }
        }
        .confirmationDialog("Clear history?", isPresented: $confirmClear, titleVisibility: .visible) {
            Button("Clear history", role: .destructive) { ListenLog.clear(app.currentId); reload() }
        } message: {
            Text("Recently played and your year in review start again from zero. Nothing changes on the server.")
        }
        .onAppear(perform: reload)
        // A song counted while the page is open moves to the top
        .onReceive(NotificationCenter.default.publisher(for: ListenLog.changed)) { _ in reload() }
        .onChange(of: app.currentId) { reload() }
    }

    private func reload() { entries = ListenLog.recentSongs(app.currentId) }

    private struct Day { var day: Date; var title: String; var items: [(offset: Int, element: Song)] }

    /// Today, Yesterday, then the date. Each song keeps its place in the whole list, so playing from it continues from there.
    private var days: [Day] {
        let cal = Calendar.current
        var out: [Day] = []
        for (i, e) in entries.enumerated() {
            let day = cal.startOfDay(for: e.at)
            if out.last?.day != day {
                let title = cal.isDateInToday(day) ? String(localized: "Today")
                    : cal.isDateInYesterday(day) ? String(localized: "Yesterday")
                    : day.formatted(.dateTime.weekday(.wide).day().month(.wide))
                out.append(Day(day: day, title: title, items: []))
            }
            out[out.count - 1].items.append((i, e.song))
        }
        return out
    }
}

/// The way into the year in review, at the top of "Recently played".
private struct YearBanner: View {
    /// The year of the newest listen: in January that is still last year, until something is heard
    var year: Int?

    var body: some View {
        let year = year ?? Calendar.current.component(.year, from: Date())
        HStack(spacing: 14) {
            Image(systemName: "sparkles").font(.system(size: 24, weight: .semibold))
                .frame(width: 48, height: 48)
                .background(Color.white.opacity(0.18), in: RoundedRectangle(cornerRadius: 8))
            VStack(alignment: .leading, spacing: 2) {
                Text("Your \(String(year)) in music").font(.system(size: 17, weight: .bold))
                Text("Top songs, artists and minutes").font(.system(size: 13)).opacity(0.85)
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.system(size: 14, weight: .semibold)).opacity(0.7)
        }
        .foregroundStyle(.white)
        .padding(14)
        .background(LinearGradient(colors: [Color.accent, Color.accent.opacity(0.45)], startPoint: .topLeading, endPoint: .bottomTrailing),
                    in: RoundedRectangle(cornerRadius: 12))
        .contentShape(Rectangle())
    }
}

/// A look back at one year: minutes, top songs, artists, albums and genres, worked out on this iPhone.
struct YearReviewView: View {
    @Environment(AppModel.self) private var app
    @State private var year = Calendar.current.component(.year, from: Date())
    @State private var listens: [Listen] = []
    /// Worked out when the listens or the year change, not on every redraw: a year can hold thousands of listens.
    @State private var computed: YearReview?
    @State private var years: [Int] = []
    @State private var serverTop: [Album] = []
    @State private var launch: StoryLaunch?

    var body: some View {
        let review = computed ?? YearReview(year: year, listens: [])
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                if years.count > 1 {
                    Picker("Year", selection: $year) { ForEach(years, id: \.self) { Text(String($0)).tag($0) } }
                        .pickerStyle(.segmented)
                }
                hero(review)
                if review.listens == 0 {
                    Text("Nothing counted yet for \(String(year)). A song counts once you have heard half of it, or four minutes.")
                        .font(.system(size: 15)).foregroundStyle(Color.subtle)
                } else {
                    Button { launch = StoryLaunch(review: review) } label: {
                        Label("Play your year as a story", systemImage: "play.fill")
                            .font(.system(size: 16, weight: .bold)).foregroundStyle(.black)
                            .frame(maxWidth: .infinity).padding(.vertical, 14)
                            .background(Capsule().fill(.white))
                    }
                    .buttonStyle(.plain)
                    stats(review)
                    if let artist = review.topArtists.first { topArtist(artist) }
                    songs(review)
                    entries("Top artists", review.topArtists, round: true, route: artistRoute)
                    entries("Top albums", review.topAlbums, round: false, route: albumRoute)
                    extras(review)
                }
                if !serverTop.isEmpty { mostPlayedOnServer }
                Text(footnote(review)).font(.system(size: 12)).foregroundStyle(Color.subtle)
            }
            .padding(16)
            .padding(.bottom, 24)
        }
        .navigationTitle("Year in review")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear(perform: reload)
        .onReceive(NotificationCenter.default.publisher(for: ListenLog.changed)) { _ in reload() }
        .onChange(of: app.currentId) { reload() }
        .onChange(of: year) { computed = YearReview(year: year, listens: listens) }
        .fullScreenCover(item: $launch) { YearStoryView(review: $0.review, name: app.storyName) }
        .task(id: app.currentId) {
            serverTop = [] // not the last account's albums while the new ones load
            serverTop = (try? await app.client?.albumList("frequent", size: 10)) ?? []
        }
    }

    private func reload() {
        listens = ListenLog.all(app.currentId)
        let counted = YearReview.years(in: listens)
        years = Set(counted + [Calendar.current.component(.year, from: Date())]).sorted(by: >)
        // First the newest year with listens (last year in early January), and never a year this account doesn't have
        if computed == nil || !years.contains(year), let newest = counted.first ?? years.first { year = newest }
        computed = YearReview(year: year, listens: listens)
    }

    // MARK: Parts

    private func hero(_ r: YearReview) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Your \(String(r.year)) in music").font(.story(15, .heavy)).foregroundStyle(StoryPalette.violet.ink)
            Text(r.minutes.formatted()).font(.story(54)).minimumScaleFactor(0.5).lineLimit(1)
            Text("minutes of music").font(.story(17, .heavy))
        }
        .foregroundStyle(.white)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(20)
        // The same moving light as the story, so the page and the story look like one
        .background {
            ZStack {
                StoryBackground(kind: .blobs, palette: .violet)
                Color.black.opacity(0.2)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .accessibilityElement(children: .combine)
    }

    private func stats(_ r: YearReview) -> some View {
        HStack(spacing: 10) {
            stat(r.listens.formatted(), "plays")
            stat(r.songCount.formatted(), "songs")
            stat(r.artistCount.formatted(), "artists")
        }
    }

    private func stat(_ value: String, _ label: LocalizedStringKey) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.system(size: 24, weight: .bold)).lineLimit(1).minimumScaleFactor(0.6)
            Text(label).font(.system(size: 13)).foregroundStyle(Color.subtle)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 14)
        .background(Color.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 12))
        .accessibilityElement(children: .combine)
    }

    private func topArtist(_ e: YearReview.Entry) -> some View {
        VStack(spacing: 10) {
            Text("Your top artist").font(.system(size: 15, weight: .semibold)).foregroundStyle(Color.subtle)
            CoverView(id: e.cover, size: 300, round: true).frame(width: 160, height: 160)
            Text(e.title).font(.system(size: 26, weight: .bold)).multilineTextAlignment(.center)
            Text("\(e.plays) plays").font(.system(size: 15)).foregroundStyle(Color.subtle)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }

    private func songs(_ r: YearReview) -> some View {
        let all = r.topSongs.compactMap(\.song)
        let context = PlayerModel.Context(kind: .mix, name: String(localized: "Your top songs \(String(r.year))"))
        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Top songs").font(.system(size: 20, weight: .bold))
                Spacer()
                Button { app.player.play(all, context: context) } label: {
                    Label("Play all", systemImage: "play.fill").font(.system(size: 14, weight: .semibold))
                        .padding(.horizontal, 14).padding(.vertical, 8)
                        .background(Color.accent, in: Capsule()).foregroundStyle(.black)
                }
                .buttonStyle(.plain)
            }
            ForEach(Array(r.topSongs.prefix(5).enumerated()), id: \.element.id) { i, e in
                if let s = e.song {
                    HStack(spacing: 12) {
                        SongRow(song: s, number: i + 1, showCover: true) { app.player.play(all, from: i, context: context) }
                        Text("\(e.plays)×").font(.system(size: 13).monospacedDigit()).foregroundStyle(Color.subtle)
                            .frame(minWidth: 36, alignment: .trailing)
                    }
                }
            }
        }
    }

    private func entries(_ title: LocalizedStringKey, _ list: [YearReview.Entry], round: Bool, route: @escaping (YearReview.Entry) -> Route?) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.system(size: 20, weight: .bold))
            ForEach(Array(list.enumerated()), id: \.element.id) { i, e in
                let row = HStack(spacing: 12) {
                    Text("\(i + 1)").font(.system(size: 15).monospacedDigit()).foregroundStyle(Color.subtle).frame(minWidth: 18)
                    CoverView(id: e.cover, size: 120, round: round, corner: 2).frame(width: 48, height: 48)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(e.title).font(.system(size: 16)).lineLimit(1)
                        if let detail = e.detail { Text(detail).font(.system(size: 13)).foregroundStyle(Color.subtle).lineLimit(1) }
                    }
                    Spacer(minLength: 0)
                    Text("\(e.plays)×").font(.system(size: 13).monospacedDigit()).foregroundStyle(Color.subtle)
                        .frame(minWidth: 36, alignment: .trailing)
                }
                .contentShape(Rectangle())
                if let r = route(e) {
                    NavigationLink(value: r) { row }.buttonStyle(.plain)
                } else {
                    row
                }
            }
        }
    }

    @ViewBuilder private func extras(_ r: YearReview) -> some View {
        HStack(alignment: .top, spacing: 10) {
            if let genre = r.topGenres.first {
                tile("Top genre", genre.title, String(localized: "\(genre.plays) plays"))
            }
            if let m = r.busiestMonth {
                tile("Busiest month", Calendar.current.standaloneMonthSymbols[m.month - 1], String(localized: "\(m.minutes) minutes"))
            }
        }
    }

    private func tile(_ label: LocalizedStringKey, _ value: String, _ detail: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.system(size: 13)).foregroundStyle(Color.subtle)
            Text(value).font(.system(size: 20, weight: .bold)).lineLimit(2).minimumScaleFactor(0.7)
            Text(detail).font(.system(size: 13)).foregroundStyle(Color.subtle)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Color.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 12))
        .accessibilityElement(children: .combine)
    }

    private var mostPlayedOnServer: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Most played albums of all time").font(.system(size: 20, weight: .bold))
            Text("From your server's play counts, also from other devices.").font(.system(size: 13)).foregroundStyle(Color.subtle)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 14) {
                    ForEach(serverTop) { a in
                        NavigationLink(value: Route.album(a.id)) {
                            VStack(alignment: .leading, spacing: 6) {
                                CoverView(id: a.coverArt ?? a.id, size: 300, corner: 4).frame(width: 130, height: 130)
                                Text(a.name).font(.system(size: 14, weight: .medium)).lineLimit(1)
                                Text(a.artist ?? "").font(.system(size: 12)).foregroundStyle(Color.subtle).lineLimit(1)
                            }
                            .frame(width: 130, alignment: .leading)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    // MARK: Helpers

    /// Only with an id from the server; an artist known by name alone has no page to open.
    private func artistRoute(_ e: YearReview.Entry) -> Route? {
        e.cover.map { .artist($0) }
    }

    /// Only when the album was grouped by its server id, not by its name.
    private func albumRoute(_ e: YearReview.Entry) -> Route? {
        e.hasId ? .album(e.id) : nil
    }

    private func footnote(_ r: YearReview) -> String {
        // "Since" only when counting began during this year, not on January 1st of a year that was counted all along
        if let start = listens.first?.at, Calendar.current.component(.year, from: start) == r.year {
            return String(localized: "Counted on this iPhone since \(start.formatted(date: .long, time: .omitted)). Songs played on the TV or other devices are not included. Stays on this iPhone.")
        }
        return String(localized: "Counted on this iPhone only. Songs played on the TV or other devices are not included. Stays on this iPhone.")
    }
}
