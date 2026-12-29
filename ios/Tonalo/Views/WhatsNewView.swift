import SwiftUI

/// What changed in each version. Shown once after an update, and any time from Settings.
/// For a new version: add a release at the top – its version must match MARKETING_VERSION.
struct AppRelease: Identifiable {
    let version: String
    let items: [Item]
    var id: String { version }

    struct Item: Identifiable {
        let icon: String
        let color: Color
        let title: LocalizedStringKey
        let text: LocalizedStringKey
        /// A small live picture of the feature instead of the plain symbol
        var visual: Visual? = nil
        /// Details below the text, one line each
        var points: [Point] = []
        /// Small enough to share the last page with the others like it
        var small = false
        var id: String { icon + "\(title)" }
    }

    struct Point { let icon: String; let text: LocalizedStringKey }

    enum Visual { case dj, devices, playing, refresh, heal, pace, sleep, episodes, years, months, journey, covers }

    /// These get a page of their own, the small ones share the last.
    var big: [Item] { items.filter { !$0.small } }
    var small: [Item] { items.filter(\.small) }
}

enum WhatsNew {
    static let releases: [AppRelease] = [
        AppRelease(version: "27.1", items: [
            .init(icon: "clock.arrow.circlepath", color: .purple, title: "Travel through time",
                  text: "Pick a year or a decade, set off, and hear only music from it. The time machine is at the top of Home, right under your favorites.",
                  visual: .journey, points: [
                    .init(icon: "infinity", text: "The music of that time goes on until you play something else"),
                    .init(icon: "desktopcomputer", text: "Take your journey along to your paired computer and back"),
                    .init(icon: "bolt.fill", text: "Opens at once and notices new music on your server"),
                  ]),
            .init(icon: "square.stack.fill", color: .blue, title: "Your covers in the picture",
                  text: "Mixes and radios on Home now show covers from your own library.",
                  visual: .covers, points: [
                    .init(icon: "magnifyingglass", text: "The genres in Search have covers and the number of songs, too"),
                  ]),
        ]),
        AppRelease(version: "26.5", items: [
            .init(icon: "waveform.path.ecg", color: .teal, title: "Audiobooks that keep going",
                  text: "A damaged file or a lost connection no longer simply ends your audiobook. Tonalo helps itself.",
                  visual: .heal, points: [
                    .init(icon: "forward.fill", text: "Skips the damaged spot and tells you where it is"),
                    .init(icon: "wifi", text: "Waits for the connection and plays on by itself"),
                    .init(icon: "server.rack", text: "Gets a converted version from your server if nothing else helps"),
                  ]),
            .init(icon: "book.fill", color: .orange, title: "Every book at its own pace",
                  text: "Slow for the thriller, fast for the textbook: every book and podcast can remember its own speed.",
                  visual: .pace, points: [
                    .init(icon: "gobackward", text: "Back 5 to 30 seconds after a break, so you find your way in again"),
                    .init(icon: "forward.end.fill", text: "The next podcast episode starts by itself"),
                    .init(icon: "gearshape.fill", text: "Switch on what you like in Settings, under Audiobooks & Podcasts"),
                  ]),
            .init(icon: "moon.stars.fill", color: .indigo, title: "Drift off gently",
                  text: "The sleep timer now slowly turns the sound down before it stops.",
                  visual: .sleep, points: [
                    .init(icon: "hand.tap.fill", text: "Choose your usual time, then one tap on the moon is enough"),
                    .init(icon: "clock.fill", text: "Hold the moon for other times"),
                  ]),
            .init(icon: "arrow.down.circle.fill", color: .teal, title: "Downloads that tidy up",
                  text: "Finished audiobooks and episodes can now remove themselves from your iPhone. Switch it on in Settings, under Downloads.", small: true),
        ]),
        AppRelease(version: "26.4", items: [
            .init(icon: "checkmark.circle.fill", color: .blue, title: "Podcasts at a press",
                  text: "Hold an episode to mark it as finished or not finished. Hold a podcast to do that for all its episodes at once.",
                  visual: .episodes, points: [
                    .init(icon: "server.rack", text: "Your Audiobookshelf server remembers it for all your devices"),
                  ]),
            .init(icon: "sparkles", color: .purple, title: "A shorter trip through the years",
                  text: "Your year as a story now shows the ten release years you listened to most, and moves on by itself.",
                  visual: .years),
            .init(icon: "calendar", color: .green, title: "Your year in the months you choose",
                  text: "The months in which Home shows your year are now the same on your iPhone and your paired computer. Needs Tonalo 26.4 there.",
                  visual: .months, points: [
                    .init(icon: "lock.fill", text: "Encrypted, and only in your home network"),
                    .init(icon: "clock.arrow.circlepath", text: "The latest choice counts, no matter where you made it"),
                  ]),
            .init(icon: "textformat", color: .pink, title: "Long names glide along",
                  text: "A title on the Home tiles that needs more than two lines now scrolls.", small: true),
            .init(icon: "number", color: .blue, title: "One version number everywhere",
                  text: "iPhone, TV, Windows and Mac now share one number: the year, then the release.", small: true),
        ]),
        AppRelease(version: "1.7.0", items: [
            .init(icon: "sparkles", color: .purple, title: "A DJ that listens to you",
                  text: "Wishes like “80s”, a genre or “only” one artist now decide which songs are played, set after set. Sets are longer and repeat less, and you can start right with a mood."),
            .init(icon: "heart.fill", color: .red, title: "It gets to know you",
                  text: "The DJ picks more of what you love and play a lot, and less of what you keep skipping. What it learns from skipping stays on your device."),
            .init(icon: "arrow.triangle.2.circlepath", color: .blue, title: "One year in music on all devices",
                  text: "Your iPhone compares what you heard with your paired computer and TV, encrypted in your home network. iPhone and computer show the same year. Needs Tonalo 1.12 there."),
            .init(icon: "magnifyingglass", color: .orange, title: "Top results first",
                  text: "Search shows the best matches further up, albums too."),
        ]),
        AppRelease(version: "1.6.1", items: [
            .init(icon: "sparkles", color: .purple, title: "Your year as a story",
                  text: "Home shows your year in music as a story: minutes, top songs, artists, genres and more, card by card, with your own songs behind it. Share a card or save your top songs as a playlist. December and January by default, other months in Settings. Your year is always in the profile menu."),
            .init(icon: "text.append", color: .green, title: "Added songs keep their order",
                  text: "Songs you add to play next line up in the order you added them, in their own section of the queue, ahead of the rest of the album or playlist."),
            .init(icon: "arrow.down.circle.fill", color: .blue, title: "Downloads that keep up",
                  text: "Downloaded playlists and favorites follow your server: new songs download on their own, removed ones go again."),
            .init(icon: "book.fill", color: .orange, title: "Audiobooks at a press",
                  text: "Hold a book in your library to play it, mark it as finished or add it to your favorites."),
        ]),
        AppRelease(version: "1.5.3", items: [
            .init(icon: "clock.arrow.circlepath", color: .blue, title: "Recently played",
                  text: "Every song you hear on this iPhone, by day, in your library. It stays on your iPhone."),
            .init(icon: "sparkles", color: .purple, title: "Your year in music",
                  text: "Minutes, top songs, artists, albums and your busiest month, worked out on your iPhone. It fills up from this version on."),
            .init(icon: "text.append", color: .green, title: "Queue your way",
                  text: "Albums and playlists can play next or go to the end of the queue. Under Appearance you choose what a swipe to the right does."),
            .init(icon: "plus.circle", color: .orange, title: "New playlists in the library",
                  text: "Make a new playlist with the plus at the top of your library."),
            .init(icon: "textformat", color: .blue, title: "Small things",
                  text: "Long song names scroll in the player, the shuffle button lights up while shuffle is on, and the search keeps your last 20 searches."),
        ]),
        AppRelease(version: "1.5.2", items: [
            .init(icon: "sparkles", color: .purple, title: "Smart Shuffle",
                  text: "Shuffle a playlist and a new song that fits follows every two songs. Choose it at the shuffle button of a playlist, or press the shuffle button in the player again."),
            .init(icon: "heart.text.square", color: .green, title: "Search knows your taste",
                  text: "Favorites and songs you hear often come first. If nothing fits well you get the closest matches, and a tapped song continues with songs like it."),
            .init(icon: "pin.fill", color: .orange, title: "Pins that stay",
                  text: "A playlist your server rebuilds every day keeps its pin, because pins follow the name. Opening a new playlist shows its title at once."),
            .init(icon: "checkmark.circle.fill", color: .blue, title: "Podcasts at a glance",
                  text: "Finished episodes get a check mark and a dimmed title, so you see what is left."),
        ]),
        AppRelease(version: "1.5.1", items: [
            .init(icon: "waveform", color: .blue, title: "Now playing, at a glance",
                  text: "The song that plays right now moves with small bars, on the Home tiles and in every playlist, album and search.", visual: .playing),
            .init(icon: "music.note.list", color: .purple, title: "DJ for your TV",
                  text: "Tap the DJ while your TV plays and its queue is replaced, so you hear the new set next. The DJ also has its own entry in your profile menu, and its tile on Home moves while it plays."),
            .init(icon: "arrow.clockwise", color: .green, title: "Pull to refresh everywhere",
                  text: "Audiobooks and podcasts refresh now too, and the doubled spinner is gone.", visual: .refresh),
            .init(icon: "person.2.fill", color: .orange, title: "Several accounts on one TV",
                  text: "Each profile pairs on its own, and the DJ goes to the TV with the right account."),
            .init(icon: "arrow.left.and.right", color: .blue, title: "Swipe a song",
                  text: "Swipe a song to the right to play it next, or to the left to add it to a playlist."),
            .init(icon: "magnifyingglass", color: .green, title: "Smarter search",
                  text: "Finds what you mean even with typos, searches Audiobookshelf too, and keeps your last five searches with covers. Swipe them like songs."),
        ]),
        AppRelease(version: "1.5.0", items: [
            .init(icon: "music.note.list", color: .purple, title: "DJ",
                  text: "An AI picks sets from your library, and you steer it with moods or a wish. Off until you set it up under Settings, with your own key or your own Ollama.", visual: .dj),
            .init(icon: "car.fill", color: .blue, title: "DJ in the car and at home",
                  text: "Start and steer the DJ on CarPlay. If you like, your paired TV and computer get the same setup.", visual: .devices),
        ]),
        AppRelease(version: "1.4.5", items: [
            .init(icon: "heart.fill", color: .pink, title: "Jukebox hearts",
                  text: "Songs from a guest show your own hearts, and the heart on CarPlay now switches the right song."),
            .init(icon: "line.3.horizontal", color: .blue, title: "Reorder the queue",
                  text: "Hold a song in the queue and drag it up or down."),
        ]),
        AppRelease(version: "1.4.4", items: [
            .init(icon: "applewatch", color: .green, title: "Better on the watch",
                  text: "Play and pause on the watch no longer stop the phone by mistake, covers show up, and skipping on the phone shows on the watch too."),
            .init(icon: "wifi", color: .blue, title: "Connection to TV and computer",
                  text: "The phone follows your TV and your computer at once and shows the one that is playing, also when the app is opened several times in a row."),
        ]),
        AppRelease(version: "1.4.3", items: [
            .init(icon: "book.fill", color: .indigo, title: "Audiobooks on the TV",
                  text: "A book playing on your TV or computer shows up here, and you control it from the phone. Play on moves it over, from the same spot."),
            .init(icon: "wifi", color: .blue, title: "Steadier connection",
                  text: "The phone finds your TV or computer more reliably after the app opens."),
        ]),
        AppRelease(version: "1.4.2", items: [
            .init(icon: "tv", color: .blue, title: "TV connection",
                  text: "Songs the TV can't play are converted, a switched-off TV is let go of sooner, and it's found again by itself."),
            .init(icon: "arrow.counterclockwise", color: .orange, title: "Starting over",
                  text: "A song you stopped long ago starts from the beginning. Audiobooks still continue where you were."),
        ]),
        AppRelease(version: "1.4.1", items: [
            .init(icon: "wrench.and.screwdriver.fill", color: .orange, title: "Fixes and speed",
                  text: "Big playlists download much faster, Continue listening follows the book you're playing, and seeking in music works again after an audiobook."),
            .init(icon: "applewatch", color: .pink, title: "Apple Watch and CarPlay",
                  text: "Audiobooks and podcasts show up on the watch and in the car, and switching between music and a book follows along."),
            .init(icon: "paintpalette.fill", color: .purple, title: "Look",
                  text: "Dark gray instead of pure black, with corner shape and cover size under Settings, Appearance. The library can sort by Recently played."),
        ]),
        AppRelease(version: "1.4.0", items: [
            .init(icon: "book.fill", color: .indigo, title: "Audiobooks and podcasts",
                  text: "Connect your Audiobookshelf server under Settings and listen in the same app, with chapters, speed, a sleep timer and your progress in sync."),
            .init(icon: "arrow.down.circle.fill", color: .teal, title: "Listen offline",
                  text: "Download books and episodes just like music. Your position goes to the server as soon as there's a connection again."),
            .init(icon: "heart.fill", color: .pink, title: "Your favorites in the library",
                  text: "Give books, podcasts and authors a heart and they show up in Your Library. Finished books have a check mark and a paler cover."),
            .init(icon: "person.crop.circle", color: .orange, title: "Authors and series",
                  text: "Open an author to see their books and series, sort them, and switch between tiles and a compact list."),
            .init(icon: "network", color: .blue, title: "At home and on the go",
                  text: "Audiobookshelf can have an address for outside and one for home, plus custom headers for Cloudflare Access and similar."),
            .init(icon: "sparkles", color: .purple, title: "Small things",
                  text: "Tapping the open tab again clears its filter, and the player and tabs no longer sit on top of the keyboard."),
        ]),
        AppRelease(version: "1.3.0", items: [
            .init(icon: "desktopcomputer", color: .teal, title: "Play on your computer",
                  text: "Tonalo now runs on Windows too. Pair your PC under Devices, and it works like the TV: see what's playing there and send music to it."),
            .init(icon: "person.2.wave.2", color: .purple, title: "Devices and Jukebox",
                  text: "Your own TV or computer is under Devices. Hosting a Jukebox and joining one have their own page."),
            .init(icon: "heart.fill", color: .pink, title: "Favorites offline",
                  text: "Your favorite songs open at once without a connection, from the saved copy or your downloads."),
        ]),
        AppRelease(version: "1.2.0", items: [
            .init(icon: "tv", color: .blue, title: "Play on your TV",
                  text: "While your TV plays Tonalo, the iPhone shows what's playing there, and music you pick plays on the TV. Pair once under TV & Jukebox."),
            .init(icon: "person.2.wave.2", color: .purple, title: "Jukebox",
                  text: "Friends join with a code, add songs and skip – on the TV at home, or in the car with your iPhone as the host, no Wi-Fi needed."),
            .init(icon: "car.fill", color: .green, title: "Better CarPlay",
                  text: "A Radio tab, colorful mixes, and shuffle, repeat and the heart show when they're on. A song that drops out goes on where it stopped."),
        ]),
        AppRelease(version: "1.1.0", items: [
            .init(icon: "dot.radiowaves.left.and.right", color: .purple, title: "Endless radio",
                  text: "Start a radio from a song, an artist, a genre or your favorites. It plays more of what you listen to and like, and less of what you skip."),
            .init(icon: "antenna.radiowaves.left.and.right", color: .red, title: "Radio stations",
                  text: "The stations set up on your server play live, with the song on air. If it's in your library, one tap plays it from there."),
            .init(icon: "infinity", color: .orange, title: "Autoplay",
                  text: "When an album or playlist ends, similar songs keep playing. You can turn it off in Settings."),
            .init(icon: "line.3.horizontal", color: .blue, title: "Reorder the queue",
                  text: "Hold a song in the queue and drag it where you want it."),
            .init(icon: "arrow.down.circle.fill", color: .teal, title: "Faster downloads",
                  text: "Five songs load at once, and a small counter above the player shows how far they are on every page."),
            .init(icon: "car.fill", color: .green, title: "CarPlay",
                  text: "Your music, playlists and downloads on the car screen, with a heart for your favorites."),
            .init(icon: "applewatch", color: .pink, title: "Apple Watch",
                  text: "Play, skip, like and change the volume from your wrist, and start your playlists there."),
        ]),
    ]

    static var currentVersion: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "" }
    static var current: AppRelease? { releases.first { $0.version == currentVersion } }

    private static let key = "whatsNewSeen"

    /// After an update, once per version. A fresh install has nothing new to tell, so it only remembers the version.
    static func shouldShow(hasAccounts: Bool) -> Bool {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-whatsNew") { return current != nil }
        #endif
        let seen = UserDefaults.standard.string(forKey: key)
        if seen == currentVersion { return false }
        if seen == nil && !hasAccounts { markSeen(); return false }
        return current != nil
    }

    static func markSeen() { UserDefaults.standard.set(currentVersion, forKey: key) }
}

/// The sheet after an update: a welcome page, then one new thing per page – tap or swipe to the next.
struct WhatsNewSheet: View {
    let release: AppRelease
    @Environment(\.dismiss) private var dismiss
    @State private var page = 0
    @State private var showAll = false

    /// Page 0 is the welcome, then the big items, then the small ones together
    private var count: Int { release.big.count + 1 + (release.small.isEmpty ? 0 : 1) }
    private var last: Bool { page == count - 1 }
    private var color: Color { (1...release.big.count).contains(page) ? release.big[page - 1].color : Color.accent }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Spacer()
                if !last {
                    Button { dismiss() } label: { Text("Skip").font(.system(size: 16, weight: .medium)).foregroundStyle(Color.subtle) }
                        .transition(.opacity)
                }
            }
            .frame(height: 32)
            .padding(.horizontal, 24)
            .padding(.top, 22)
            TabView(selection: $page) {
                WhatsNewWelcome(release: release, shown: page == 0)
                    .contentShape(Rectangle())
                    .onTapGesture { next() }
                    .tag(0)
                ForEach(Array(release.big.enumerated()), id: \.element.id) { i, item in
                    WhatsNewPage(item: item, shown: page == i + 1)
                        .contentShape(Rectangle())
                        .onTapGesture { next() }
                        .tag(i + 1)
                }
                if !release.small.isEmpty {
                    WhatsNewSmall(items: release.small, shown: page == count - 1)
                        .contentShape(Rectangle())
                        .onTapGesture { next() }
                        .tag(count - 1)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            HStack(spacing: 8) {
                ForEach(0..<count, id: \.self) { i in
                    Capsule().fill(i == page ? color : Color.white.opacity(0.22))
                        .frame(width: i == page ? 22 : 7, height: 7)
                }
            }
            .animation(.spring(duration: 0.35), value: page)
            .padding(.top, 8)
            .padding(.bottom, 16)
            Button { next() } label: {
                Text(last ? "Continue" : "Next").font(.headline).frame(maxWidth: .infinity).padding(.vertical, 16)
            }
            .buttonStyle(.borderedProminent)
            .buttonBorderShape(.capsule)
            .tint(color)
            .padding(.horizontal, 28)
            Button { showAll = true } label: {
                Text("Show changelog").font(.system(size: 15, weight: .medium)).frame(maxWidth: .infinity).padding(.vertical, 12)
                    .foregroundStyle(Color.subtle)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 28)
            .padding(.top, 4)
            .padding(.bottom, 8)
        }
        .animation(.easeInOut(duration: 0.25), value: last)
        .background {
            // A soft glow in the color of the page, changing with it
            RadialGradient(colors: [color.opacity(0.35), .clear], center: .init(x: 0.5, y: 0.34), startRadius: 10, endRadius: 380)
                .animation(.easeInOut(duration: 0.4), value: page)
                .background(Color.canvas)
                .ignoresSafeArea()
        }
        .sensoryFeedback(.selection, trigger: page)
        #if DEBUG
        .onAppear { page = min(count - 1, UserDefaults.standard.integer(forKey: "whatsNewPage")) } // -whatsNewPage 3 opens there (screenshots)
        #endif
        .presentationDragIndicator(.visible)
        .sheet(isPresented: $showAll) {
            NavigationStack {
                VersionHistoryView()
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { showAll = false } } }
            }
            .presentationDetents([.large])
        }
    }

    private func next() {
        if last { dismiss() } else { withAnimation(.easeInOut(duration: 0.3)) { page += 1 } }
    }
}

/// The first page: the app, and that it was updated.
private struct WhatsNewWelcome: View {
    let release: AppRelease
    let shown: Bool

    var body: some View {
        VStack(spacing: 22) {
            Spacer(minLength: 0)
            WelcomeScene(shown: shown, items: release.items)
            VStack(spacing: 10) {
                Text("Tonalo was updated").font(.system(size: 30, weight: .bold)).multilineTextAlignment(.center)
                Text("Version \(release.version)").font(.title3.weight(.medium)).foregroundStyle(Color.accent)
                Text("Here's what's new.").font(.body).foregroundStyle(Color.subtle)
            }
            Spacer(minLength: 0)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 32)
    }
}

private struct WhatsNewPage: View {
    let item: AppRelease.Item
    let shown: Bool

    var body: some View {
        GeometryReader { page in
            // Smaller phones get a smaller scene, so that the text stays in view
            let natural = sceneHeight
            let scale = min(1, page.size.height * (item.points.isEmpty ? 0.6 : 0.42) / natural)
            ScrollView {
                VStack(spacing: 20) {
                    scene
                        .frame(width: 300, height: natural)
                        .scaleEffect(scale)
                        .frame(height: natural * scale)
                        .padding(.top, 8)
                    VStack(spacing: 10) {
                        Text(item.title).font(.system(size: 26, weight: .bold))
                        Text(item.text).font(.body).foregroundStyle(Color.subtle).fixedSize(horizontal: false, vertical: true)
                    }
                    .multilineTextAlignment(.center)
                    .modifier(Arrives(shown: shown, order: 0))
                    if !item.points.isEmpty {
                        VStack(alignment: .leading, spacing: 12) {
                            ForEach(item.points.indices, id: \.self) { i in
                                HStack(alignment: .center, spacing: 12) {
                                    Image(systemName: item.points[i].icon).font(.system(size: 14, weight: .semibold))
                                        .foregroundStyle(item.color)
                                        .frame(width: 32, height: 32)
                                        .background(item.color.opacity(0.18), in: Circle())
                                        .accessibilityHidden(true)
                                    Text(item.points[i].text).font(.subheadline).fixedSize(horizontal: false, vertical: true)
                                    Spacer(minLength: 0)
                                }
                                .modifier(Arrives(shown: shown, order: i + 1))
                            }
                        }
                    }
                }
                .padding(.horizontal, 28)
                .padding(.bottom, 12)
                .frame(maxWidth: .infinity, minHeight: page.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollIndicators(.hidden)
            // Where the text goes on below, it fades out instead of being cut
            .mask { VStack(spacing: 0) { Color.black; LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom).frame(height: 14) } }
        }
    }

    private var sceneHeight: CGFloat {
        switch item.visual {
        case .heal: 200
        case .months: 190
        case .pace: 250
        case .episodes: 260
        case .sleep: 275
        default: 300
        }
    }

    @ViewBuilder private var scene: some View {
        switch item.visual {
        case .dj: DJPreview(shown: shown)
        case .devices: DevicesPreview(shown: shown, tint: item.color)
        case .playing: PlayingPreview(shown: shown)
        case .refresh: RefreshPreview(shown: shown, tint: item.color)
        case .heal: HealScene(shown: shown, tint: item.color)
        case .pace: PaceScene(shown: shown)
        case .sleep: SleepScene(shown: shown)
        case .episodes: EpisodeScene(shown: shown, tint: item.color)
        case .years: YearsScene(shown: shown)
        case .months: MonthsScene(shown: shown, tint: item.color)
        case .journey: JourneyScene(shown: shown)
        case .covers: CoversScene(shown: shown)
        case nil:
            Image(systemName: item.icon)
                .font(.system(size: 52, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 120, height: 120)
                .background(item.color.gradient, in: RoundedRectangle(cornerRadius: 30, style: .continuous))
                .shadow(color: item.color.opacity(0.5), radius: 24, y: 8)
                .symbolEffect(.bounce, value: shown)
        }
    }
}

/// The small things, together on the last page.
private struct WhatsNewSmall: View {
    let items: [AppRelease.Item]
    let shown: Bool

    var body: some View {
        GeometryReader { page in
            ScrollView { list.frame(maxWidth: .infinity, minHeight: page.size.height) }
                .scrollBounceBehavior(.basedOnSize)
                .scrollIndicators(.hidden)
        }
    }

    private var list: some View {
        VStack(spacing: 16) {
            VStack(spacing: 10) {
                Text("And also").font(.system(size: 28, weight: .bold))
                Text("Small things you notice every day.").font(.body).foregroundStyle(Color.subtle)
            }
            .modifier(Arrives(shown: shown, order: 0))
            ForEach(Array(items.enumerated()), id: \.element.id) { i, item in
                WhatsNewRow(item: item)
                    .padding(16)
                    .background(Color.panel, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                    .modifier(Arrives(shown: shown, order: i + 1))
            }
        }
        .padding(.horizontal, 24)
        .padding(.vertical, 8)
    }
}

/// Slides in when its page comes up, one after the other.
private struct Arrives: ViewModifier {
    let shown: Bool
    let order: Int
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .offset(y: shown || reduceMotion ? 0 : 16)
            .animation(.easeOut(duration: 0.4).delay(shown ? 0.1 + Double(order) * 0.1 : 0), value: shown)
    }
}

/// The DJ's sheet in miniature: a set that keeps changing, and the chips that steer it.
private struct DJPreview: View {
    let shown: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var step = 0
    private let timer = Timer.publish(every: 2.4, on: .main, in: .common).autoconnect()
    private let sets: [[[Color]]] = [
        [[.orange, .red], [.pink, .purple], [.purple, .indigo], [.pink, .red]],
        [[.teal, .blue], [.indigo, .blue], [.mint, .teal], [.blue, .purple]],
        [[.yellow, .orange], [.orange, .pink], [.red, .purple], [.yellow, .red]],
    ]
    private var chips: [LocalizedStringKey] { ["More like this", "Calmer", "More energy"] }

    var body: some View {
        let set = sets[step % sets.count]
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 6) {
                DJMark().frame(width: 18, height: 18)
                Text("DJ").font(.system(size: 13, weight: .bold))
            }
            .foregroundStyle(Color.accent)
            Text("Up next").font(.system(size: 11, weight: .semibold)).textCase(.uppercase).foregroundStyle(Color.subtle)
            HStack(spacing: 10) {
                ForEach(0..<4, id: \.self) { i in
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .fill(LinearGradient(colors: set[i], startPoint: .topLeading, endPoint: .bottomTrailing))
                        .aspectRatio(1, contentMode: .fit)
                        .overlay(alignment: .bottomLeading) {
                            Capsule().fill(.white.opacity(0.55)).frame(width: 22, height: 4).padding(7)
                        }
                        .scaleEffect(shown ? 1 : 0.6)
                        .opacity(shown ? 1 : 0)
                        .animation(.spring(duration: 0.5, bounce: 0.3).delay(Double(i) * 0.07), value: shown)
                        .id("\(step)-\(i)")
                        .transition(.scale(scale: 0.7).combined(with: .opacity))
                }
            }
            .animation(.spring(duration: 0.5, bounce: 0.25), value: step)
            Text("Steer the DJ").font(.system(size: 11, weight: .semibold)).textCase(.uppercase).foregroundStyle(Color.subtle)
            HStack(spacing: 6) {
                ForEach(0..<3, id: \.self) { i in
                    Text(chips[i])
                        .font(.system(size: 12, weight: .medium))
                        .lineLimit(1).minimumScaleFactor(0.8)
                        .padding(.horizontal, 10).padding(.vertical, 8)
                        .background(i == step % 3 ? Color.accent : Color.white.opacity(0.1), in: Capsule())
                        .foregroundStyle(i == step % 3 ? Color.black : Color.primary)
                        .scaleEffect(i == step % 3 ? 1.06 : 1)
                        .animation(.spring(duration: 0.35), value: step)
                }
            }
        }
        .padding(18)
        .frame(width: 300)
        .background(Color.panel, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
        .shadow(color: .black.opacity(0.35), radius: 24, y: 12)
        .onReceive(timer) { _ in if shown, !reduceMotion { step += 1 } }
    }
}

/// The DJ reaching the TV and the car: rings that spread from the phone to the devices around it.
private struct DevicesPreview: View {
    let shown: Bool
    let tint: Color
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pulse = false

    var body: some View {
        ZStack {
            ForEach(0..<3, id: \.self) { i in
                Circle().stroke(tint.opacity(0.5 - Double(i) * 0.14), lineWidth: 2)
                    .frame(width: 110 + CGFloat(i) * 70, height: 110 + CGFloat(i) * 70)
                    .scaleEffect(pulse ? 1.06 : 0.94)
                    .animation(reduceMotion ? nil : .easeInOut(duration: 1.8).repeatForever(autoreverses: true).delay(Double(i) * 0.25), value: pulse)
            }
            device("tv", x: -108, y: -70, delay: 0.1)
            device("car.fill", x: 108, y: -70, delay: 0.2)
            device("desktopcomputer", x: 0, y: 112, delay: 0.3)
            Image(systemName: "iphone")
                .font(.system(size: 34, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 74, height: 74)
                .background(Color.accent.gradient, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                .overlay(alignment: .topTrailing) {
                    DJMark().frame(width: 22, height: 22).foregroundStyle(.white)
                        .padding(5).background(tint.gradient, in: Circle()).offset(x: 8, y: -8)
                }
                .scaleEffect(shown ? 1 : 0.7)
                .animation(.spring(duration: 0.5, bounce: 0.35), value: shown)
        }
        .frame(width: 300, height: 300)
        .onAppear { pulse = true }
    }

    private func device(_ symbol: String, x: CGFloat, y: CGFloat, delay: Double) -> some View {
        Image(systemName: symbol)
            .font(.system(size: 24, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: 58, height: 58)
            .background(tint.gradient, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .shadow(color: tint.opacity(0.45), radius: 14, y: 6)
            .offset(x: shown ? x : x * 0.3, y: shown ? y : y * 0.3)
            .scaleEffect(shown ? 1 : 0.4)
            .opacity(shown ? 1 : 0)
            .animation(.spring(duration: 0.6, bounce: 0.3).delay(delay), value: shown)
    }
}

private struct WhatsNewRow: View {
    let item: AppRelease.Item

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: item.icon)
                .font(.system(size: 19, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 42, height: 42)
                .background(item.color.gradient, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            VStack(alignment: .leading, spacing: 4) {
                Text(item.title).font(.system(size: 17, weight: .semibold))
                Text(item.text).font(.subheadline).foregroundStyle(Color.subtle).fixedSize(horizontal: false, vertical: true)
                ForEach(item.points.indices, id: \.self) { i in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Image(systemName: item.points[i].icon).font(.system(size: 11, weight: .semibold)).foregroundStyle(item.color).frame(width: 16)
                        Text(item.points[i].text).font(.footnote).foregroundStyle(Color.subtle).fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.top, 3)
                }
            }
            Spacer(minLength: 0)
        }
    }
}

/// Every version, newest first – from Settings or from the update sheet. All of it open, one after the other.
struct VersionHistoryView: View {
    @State private var replay: AppRelease?

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 30) {
                ForEach(Array(WhatsNew.releases.enumerated()), id: \.element.id) { index, release in
                    section(release, newest: index == 0)
                }
            }
            .padding(.horizontal, 18)
            .padding(.top, 8)
            .padding(.bottom, 40)
        }
        .background(Color.canvas)
        .navigationTitle("What's New")
        .navigationBarTitleDisplayMode(.large)
        .sheet(item: $replay) { WhatsNewSheet(release: $0) }
    }

    private func section(_ release: AppRelease, newest: Bool) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(release.version).font(.system(size: 30, weight: .bold, design: .rounded))
                if release.version == WhatsNew.currentVersion {
                    Text("Current").font(.system(size: 11, weight: .bold)).textCase(.uppercase)
                        .foregroundStyle(Color.accent)
                        .padding(.horizontal, 8).padding(.vertical, 4)
                        .background(Color.accent.opacity(0.16), in: Capsule())
                }
                Spacer(minLength: 0)
                if release.items.contains(where: { $0.visual != nil }) {
                    Button { replay = release } label: {
                        Label("Play", systemImage: "play.fill").font(.system(size: 13, weight: .semibold))
                            .padding(.horizontal, 12).padding(.vertical, 7)
                            .background(Color.white.opacity(0.1), in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 4)
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(release.items.enumerated()), id: \.element.id) { i, item in
                    if i > 0 { Divider().overlay(Color.white.opacity(0.07)).padding(.leading, 70) }
                    WhatsNewRow(item: item).padding(.vertical, 14)
                }
            }
            .padding(.horizontal, 16)
            .background(Color.panel, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay {
                if newest {
                    RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Color.accent.opacity(0.35), lineWidth: 1)
                }
            }
        }
    }
}

/// A list where the song that plays moves on, with the bars jumping to it.
private struct PlayingPreview: View {
    let shown: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var current = 0
    private let timer = Timer.publish(every: 2.6, on: .main, in: .common).autoconnect()
    private let rows: [(Color, Color)] = [(.orange, .pink), (.teal, .blue), (.purple, .indigo), (.yellow, .orange)]

    var body: some View {
        VStack(spacing: 6) {
            ForEach(0..<rows.count, id: \.self) { i in
                let on = i == current
                HStack(spacing: 12) {
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .fill(LinearGradient(colors: [rows[i].0, rows[i].1], startPoint: .topLeading, endPoint: .bottomTrailing))
                        .frame(width: 44, height: 44)
                    VStack(alignment: .leading, spacing: 7) {
                        Capsule().fill(on ? Color.accent : Color.white.opacity(0.5)).frame(width: on ? 104 : 88, height: 7)
                        Capsule().fill(Color.white.opacity(0.18)).frame(width: 58, height: 5)
                    }
                    Spacer(minLength: 0)
                    if on { PlayingBars(active: shown).frame(width: 14, height: 12).transition(.scale.combined(with: .opacity)) }
                }
                .padding(8)
                .background(on ? Color.accent.opacity(0.18) : Color.clear, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .scaleEffect(shown ? 1 : 0.9)
                .opacity(shown ? 1 : 0)
                .animation(.spring(duration: 0.5, bounce: 0.3).delay(Double(i) * 0.07), value: shown)
            }
        }
        .animation(.spring(duration: 0.45, bounce: 0.2), value: current)
        .padding(12)
        .frame(width: 300)
        .background(Color.panel, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
        .shadow(color: .black.opacity(0.35), radius: 24, y: 12)
        .onReceive(timer) { _ in if shown, !reduceMotion { current = (current + 1) % rows.count } }
    }
}

/// A list that is pulled down, with the spinner turning, over and over.
private struct RefreshPreview: View {
    let shown: Bool
    let tint: Color
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: !shown || reduceMotion)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            let c = reduceMotion ? 0.7 : (sin(t * 1.6 - .pi / 2) + 1) / 2   // 0 up, 1 pulled
            ZStack(alignment: .top) {
                Image(systemName: "arrow.clockwise")
                    .font(.system(size: 26, weight: .bold))
                    .foregroundStyle(tint)
                    .rotationEffect(.degrees(c * 420))
                    .opacity(min(1, c * 1.6))
                    .padding(.top, 6)
                VStack(spacing: 8) {
                    ForEach(0..<4, id: \.self) { i in
                        HStack(spacing: 12) {
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                .fill(tint.opacity(0.55 - Double(i) * 0.08)).frame(width: 44, height: 44)
                            VStack(alignment: .leading, spacing: 7) {
                                Capsule().fill(Color.white.opacity(0.5)).frame(width: 96, height: 7)
                                Capsule().fill(Color.white.opacity(0.18)).frame(width: 56, height: 5)
                            }
                            Spacer(minLength: 0)
                        }
                    }
                }
                .padding(12)
                .background(Color.panel, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
                .offset(y: 44 * c)
            }
            .frame(width: 300, height: 300, alignment: .top)
            .clipped()
            .scaleEffect(shown ? 1 : 0.85).opacity(shown ? 1 : 0)
            .animation(.spring(duration: 0.5, bounce: 0.3), value: shown)
        }
    }
}
