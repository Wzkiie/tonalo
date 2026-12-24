import SwiftUI
import AVFoundation

// MARK: - Look

/// Colors of one card: `ink` for the words, `glow` for the light behind them.
struct StoryPalette: Equatable {
    let ink: Color
    let glow: [Color]

    static let violet = StoryPalette(ink: .rgb(0xB4A8FF), glow: [.rgb(0x5B3DF5), .rgb(0x7FD0FF), .rgb(0xD6C8FF)])
    static let coral = StoryPalette(ink: .rgb(0xFF9C88), glow: [.rgb(0xFF4F6D), .rgb(0xFFB25B), .rgb(0x7A5CFF)])
    static let teal = StoryPalette(ink: .rgb(0x62E2D8), glow: [.rgb(0x2A7FFF), .rgb(0x3FD6C9), .rgb(0xFF6B9A)])
    static let amber = StoryPalette(ink: .rgb(0xFFCB6B), glow: [.rgb(0xFF7A3D), .rgb(0xE04E8A), .rgb(0xFFD98A)])
    static let cycle = [coral, violet, teal, amber]
}

extension Color {
    static func rgb(_ v: UInt32) -> Color {
        Color(red: Double(v >> 16 & 0xFF) / 255, green: Double(v >> 8 & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
    }
}

extension Font {
    /// Wide and heavy, for the big words and numbers of the story.
    static func story(_ size: CGFloat, _ weight: Font.Weight = .black) -> Font { .system(size: size, weight: weight).width(.expanded) }
}

/// The moving light behind a card, drawn rather than shipped as video: it follows the card's colors and costs nothing to download.
struct StoryBackground: View {
    enum Kind: Equatable { case rings, blobs, streaks, halo }
    let kind: Kind
    let palette: StoryPalette
    var animate = true
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let moving = animate && !reduceMotion
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: !moving)) { context in
            let t = moving ? context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 10_000) : 7
            Canvas { ctx, size in draw(&ctx, size, t) }
        }
        .background(Color.rgb(0x121214))
        .overlay { StoryGrain() }
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }

    private func draw(_ ctx: inout GraphicsContext, _ size: CGSize, _ t: Double) {
        let w = size.width, h = size.height
        let glow = palette.glow
        switch kind {
        case .rings:
            // Ripples that leave from above the top and below the bottom edge, like sound spreading out
            ctx.addFilter(.blur(radius: 14))
            for (y, i0) in [(-0.06, 0), (1.06, 3)] {
                for i in 0..<6 {
                    let phase = (t * 0.07 + Double(i) / 6).truncatingRemainder(dividingBy: 1)
                    let r = w * (0.2 + phase * 1.15)
                    let rect = CGRect(x: w / 2 - r, y: h * y - r * 0.5, width: r * 2, height: r)
                    let color = glow[(i + i0) % glow.count].opacity(min(1, (1 - phase) * 1.3))
                    ctx.stroke(Ellipse().path(in: rect), with: .color(color), lineWidth: 18 + 22 * phase)
                }
            }
        case .blobs:
            // Soft spots of light drifting in two corners, the middle stays dark for the words
            ctx.addFilter(.blur(radius: 46))
            for i in 0..<8 {
                let d = Double(i)
                let top = i.isMultiple(of: 2)
                let bx = top ? 0.12 : 0.88, by = top ? 0.08 : 0.92
                let x = w * (bx + 0.2 * sin(t * 0.23 + d * 1.3))
                let y = h * (by + 0.07 * cos(t * 0.19 + d * 2.1))
                let r = w * (0.22 + 0.07 * sin(t * 0.31 + d))
                let circle = Path(ellipseIn: CGRect(x: x - r, y: y - r * 0.7, width: r * 2, height: r * 1.4))
                ctx.fill(circle, with: .color(glow[i % glow.count].opacity(0.8)))
            }
        case .streaks:
            // Lights rushing out of the middle: the trip through time
            ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .radialGradient(
                Gradient(colors: [.clear, glow[0].opacity(0.55)]), center: CGPoint(x: w / 2, y: h / 2), startRadius: w * 0.35, endRadius: h * 0.75))
            ctx.addFilter(.blur(radius: 2.5))
            let maxR = hypot(w, h) / 2
            for i in 0..<44 {
                let seed = Double(i) * 12.9898
                let rand = { (k: Double) in (sin(seed * k) * 43758.5453).truncatingRemainder(dividingBy: 1).magnitude }
                let angle = rand(1) * 2 * .pi
                let p = (t * (0.18 + rand(2) * 0.3) + rand(3)).truncatingRemainder(dividingBy: 1)
                let r1 = maxR * p * p, r2 = r1 + maxR * (0.04 + 0.3 * p * p)
                var line = Path()
                line.move(to: CGPoint(x: w / 2 + cos(angle) * r1, y: h / 2 + sin(angle) * r1))
                line.addLine(to: CGPoint(x: w / 2 + cos(angle) * r2, y: h / 2 + sin(angle) * r2))
                ctx.stroke(line, with: .color(glow[i % glow.count].opacity(min(1, p * 1.6))),
                           style: StrokeStyle(lineWidth: 1 + 8 * p, lineCap: .round))
            }
        case .halo:
            let breathe = 1 + 0.08 * sin(t * 0.6)
            let center = CGPoint(x: w / 2, y: h * 0.42)
            ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .radialGradient(
                Gradient(colors: [glow[0].opacity(0.6), glow[1].opacity(0.22), .clear]),
                center: center, startRadius: 0, endRadius: w * 0.85 * breathe))
            ctx.addFilter(.blur(radius: 30))
            let r = w * 0.5 * breathe
            ctx.stroke(Path(ellipseIn: CGRect(x: center.x - r, y: center.y - r, width: r * 2, height: r * 2)),
                       with: .color(glow[2].opacity(0.35)), lineWidth: 26)
        }
    }
}

/// Fine film grain over the light, so the gradients don't band and the cards feel printed.
struct StoryGrain: View {
    private static let image: UIImage = {
        let n = 160
        var bytes = [UInt8](repeating: 255, count: n * n * 4)
        for i in stride(from: 0, to: bytes.count, by: 4) {
            let v = UInt8.random(in: 0...255)
            bytes[i] = v; bytes[i + 1] = v; bytes[i + 2] = v
        }
        guard let provider = CGDataProvider(data: Data(bytes) as CFData),
              let cg = CGImage(width: n, height: n, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: n * 4,
                               space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
                               provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
        else { return UIImage() }
        return UIImage(cgImage: cg)
    }()

    var body: some View {
        Image(uiImage: Self.image).resizable(resizingMode: .tile)
            .blendMode(.overlay).opacity(0.16)
            .ignoresSafeArea().allowsHitTesting(false)
    }
}

/// Three bars that move with the music, in the card's color.
private struct StoryBars: View {
    var color: Color = .white
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: reduceMotion)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            HStack(alignment: .bottom, spacing: 2.5) {
                ForEach(0..<3, id: \.self) { i in
                    let level = reduceMotion ? [0.5, 0.85, 0.6][i] : 0.55 + 0.45 * sin(t * [5.2, 6.4, 4.6][i] + [0, 1.7, 3.1][i])
                    Capsule().fill(color).frame(width: 3.5)
                        .frame(maxHeight: .infinity, alignment: .bottom)
                        .scaleEffect(y: max(0.2, level), anchor: .bottom)
                }
            }
        }
        .frame(width: 16, height: 16)
        .accessibilityHidden(true)
    }
}

// MARK: - Model

/// The story's own data: the year's numbers, the covers loaded ahead and the music behind the cards.
@MainActor @Observable
final class StoryModel {
    let review: YearReview
    let name: String?
    let music = StoryMusic()
    private(set) var images: [String: UIImage] = [:]

    init(review: YearReview, name: String?) {
        self.review = review
        self.name = name
    }

    func image(_ id: String?) -> UIImage? { id.flatMap { images[$0] } }

    /// Covers and artist pictures before they're needed: the cards change quickly, and an image to share can't wait for one.
    func preload(_ app: AppModel) async {
        let r = review
        var ids = r.topSongs.prefix(40).compactMap(\.cover)
        ids += r.topAlbums.compactMap(\.cover) + r.topArtists.compactMap(\.cover)
        ids += r.eras.compactMap { $0.song.coverArt ?? $0.song.albumId }
        ids += r.artistSongs.values.compactMap { $0.coverArt ?? $0.albumId }
        var seen = Set<String>()
        let unique = ids.filter { seen.insert($0).inserted }
        // A few at a time, the first cards first
        for chunk in stride(from: 0, to: unique.count, by: 6).map({ Array(unique[$0..<min($0 + 6, unique.count)]) }) {
            await withTaskGroup(of: (String, UIImage?).self) { group in
                for id in chunk { group.addTask { @MainActor in (id, await Self.fetch(id, app)) } }
                for await (id, img) in group { if let img { images[id] = img } }
            }
        }
    }

    private static func fetch(_ id: String, _ app: AppModel) async -> UIImage? {
        if let local = app.downloads.localCover(id), let img = UIImage(contentsOfFile: local.path) { return img }
        guard let client = app.client, let url = client.coverURL(id, size: 600) else { return nil }
        return await ImageLoader.shared.image(url, headers: client.headers)
    }
}

/// A small player of its own for the music behind the cards. Not the app's player: these bits don't count as heard,
/// aren't scrobbled and leave the queue alone.
@MainActor @Observable
final class StoryMusic {
    private(set) var song: Song?
    var muted = false {
        didSet {
            player.isMuted = muted
            if !muted, let song = pending { pending = nil; play(song) }
        }
    }
    /// The song for the card while muted: nothing streams until the sound is on.
    @ObservationIgnored private var pending: Song?
    @ObservationIgnored weak var app: AppModel?
    @ObservationIgnored private let player = AVPlayer()
    @ObservationIgnored private var task: Task<Void, Never>?
    @ObservationIgnored private var ended: NSObjectProtocol?
    @ObservationIgnored private var start: Double = 0

    init() {
        player.automaticallyWaitsToMinimizeStalling = true
        // A card that stays open longer than the song: start the same part again
        ended = NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: nil, queue: .main) { [weak self] note in
            MainActor.assumeIsolated {
                guard let self, (note.object as AnyObject?) === self.player.currentItem else { return }
                self.player.seek(to: CMTime(seconds: self.start, preferredTimescale: 600))
                self.player.play()
            }
        }
    }

    /// Fades over to another song, from a part a little into it. A song already playing goes on.
    func play(_ song: Song?) {
        guard let song, song.id != self.song?.id, let app, let client = app.client else { return }
        if muted { pending = song; return }
        self.song = song
        task?.cancel()
        task = Task { [weak self] in
            guard let self else { return }
            await self.ramp(to: 0, seconds: 0.35)
            if Task.isCancelled { return }
            let length = Double(song.duration ?? 0)
            let at = length > 90 ? min(length * 0.33, length - 45) : 0
            var seek = at
            let asset: AVURLAsset
            if let local = app.downloads.localURL(song.id) {
                asset = AVURLAsset(url: local)
            } else {
                let quality = app.streamingQuality.resolved(for: song)
                // A converted stream can't be seeked: the server starts it at that point instead
                let offset = quality.format != nil ? Int(at) : 0
                guard let url = client.streamURL(song, quality: quality, offset: offset) else { self.song = nil; return }
                if offset > 0 { seek = 0 }
                asset = AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": client.headers])
            }
            self.start = seek
            self.player.replaceCurrentItem(with: AVPlayerItem(asset: asset))
            if seek > 0 { await self.player.seek(to: CMTime(seconds: seek, preferredTimescale: 600)) }
            if Task.isCancelled { return }
            self.player.volume = 0
            self.player.play()
            await self.ramp(to: 0.85, seconds: 1.4)
        }
    }

    func stop() {
        if let ended { NotificationCenter.default.removeObserver(ended) }
        ended = nil
        task?.cancel()
        player.pause()
        player.replaceCurrentItem(with: nil)
        song = nil
    }

    private func ramp(to target: Float, seconds: Double) async {
        let from = player.volume, steps = 14
        for i in 1...steps {
            if Task.isCancelled { return }
            player.volume = from + (target - from) * Float(i) / Float(steps)
            try? await Task.sleep(for: .seconds(seconds / Double(steps)))
        }
    }
}

// MARK: - Cards

enum StoryPage: Hashable {
    case intro, minutes, songsIntro, countdown, topSong, topSongs, albums, artists, genresIntro, genres,
         releaseYear, erasIntro, eras, month, listener, summary

    /// The cards this year has something to say for, in order.
    static func list(for r: YearReview) -> [StoryPage] {
        var pages: [StoryPage] = [.intro, .minutes]
        if r.topSongs.count >= 2 { pages += [.songsIntro] }
        if r.topSongs.count >= 3 { pages += [.countdown] }
        if !r.topSongs.isEmpty { pages += [.topSong] }
        if r.topSongs.count >= 3 { pages += [.topSongs] }
        if !r.topAlbums.isEmpty { pages += [.albums] }
        if !r.topArtists.isEmpty { pages += [.artists] }
        if r.genreCount >= 2 { pages += [.genresIntro] }
        if !r.topGenres.isEmpty { pages += [.genres] }
        if r.medianReleaseYear != nil { pages += [.releaseYear] }
        if r.eras.count >= 2 { pages += [.erasIntro, .eras] }
        if r.busiestMonth != nil { pages += [.month] }
        pages += [.listener, .summary]
        return pages
    }

    /// Seconds before the card moves on by itself; nil for cards that wait for a tap.
    func duration(_ r: YearReview, inner: Int) -> Double? {
        switch self {
        case .intro: 4
        case .minutes: 7
        case .songsIntro, .genresIntro: 6
        case .countdown: 2.2
        case .topSong, .releaseYear, .month: 8
        case .erasIntro: 4.5
        case .eras: 5
        case .listener: 10
        case .topSongs, .albums, .artists, .genres, .summary: nil
        }
    }

    /// Steps inside a card (the countdown, the album stack, the artist cards, the years): "next" goes through these first.
    func steps(_ r: YearReview) -> Int {
        switch self {
        case .countdown: max(1, min(5, r.topSongs.count) - 1)
        case .albums: min(5, r.topAlbums.count)
        case .artists: min(5, r.topArtists.count) + 1
        case .eras: r.eras.count
        default: 1
        }
    }

    var shareable: Bool {
        switch self {
        case .minutes, .topSong, .topSongs, .genres, .releaseYear, .eras, .month, .listener, .summary: true
        default: false
        }
    }

    func palette(inner: Int) -> StoryPalette {
        switch self {
        case .intro, .albums, .artists, .erasIntro, .summary: .violet
        case .minutes: .teal
        case .songsIntro, .countdown, .topSong, .topSongs, .genresIntro, .genres: .coral
        case .releaseYear, .month: .amber
        case .eras: StoryPalette.cycle[inner % StoryPalette.cycle.count]
        case .listener: .teal
        }
    }
}

extension YearReview.Listener {
    var title: LocalizedStringKey {
        switch self {
        case .explorer: "Explorer"
        case .devoted: "Devoted fan"
        case .repeater: "On repeat"
        case .allRounder: "All-rounder"
        }
    }
    var symbol: String {
        switch self {
        case .explorer: "binoculars.fill"
        case .devoted: "heart.fill"
        case .repeater: "repeat"
        case .allRounder: "circle.hexagongrid.fill"
        }
    }
}

/// Words and pictures appear one after the other, not all at once.
private struct Appear: ViewModifier {
    let delay: Double
    let animate: Bool
    @State private var shown = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        let on = shown || !animate
        content
            .opacity(on ? 1 : 0)
            .offset(y: on || reduceMotion ? 0 : 24)
            .scaleEffect(on || reduceMotion ? 1 : 0.96)
            .task {
                guard animate, !shown else { return }
                try? await Task.sleep(for: .seconds(delay))
                withAnimation(.spring(duration: 0.8)) { shown = true }
            }
    }
}

private extension View {
    func appear(_ delay: Double = 0, _ animate: Bool) -> some View { modifier(Appear(delay: delay, animate: animate)) }
}

/// A number that counts up to its value.
private struct CountUp: View {
    let value: Int
    let animate: Bool
    let font: Font
    let color: Color
    @State private var start = Date()
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let moving = animate && !reduceMotion
        TimelineView(.animation(paused: !moving)) { context in
            let p = moving ? min(1, context.date.timeIntervalSince(start) / 2) : 1
            let eased = 1 - pow(1 - p, 3)
            Text(Int((Double(value) * eased).rounded()).formatted())
                .font(font).monospacedDigit().foregroundStyle(color)
                .lineLimit(1).minimumScaleFactor(0.4)
        }
        .onAppear { start = Date() }
        .accessibilityLabel(Text(value.formatted()))
    }
}

/// One card, the same for the screen and for the picture to share (`animate` off, nothing to tap).
struct StoryCard: View {
    @Environment(StoryModel.self) private var model
    let page: StoryPage
    let inner: Int
    var animate = true
    var genre: Binding<Int> = .constant(0)
    var flipped: Binding<Bool> = .constant(false)
    var onNext: () -> Void = {}
    var onPick: (Int) -> Void = { _ in }

    private var r: YearReview { model.review }
    private var ink: Color { page.palette(inner: inner).ink }

    var body: some View {
        ZStack {
            backdrop
            content
                .padding(.horizontal, 26)
                .padding(.top, animate ? 78 : 64)
                .padding(.bottom, animate ? 120 : 64) // the picture to share has no buttons to make room for
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    // MARK: Backgrounds

    @ViewBuilder private var backdrop: some View {
        let palette = page.palette(inner: inner)
        switch page {
        case .intro, .releaseYear, .listener: StoryBackground(kind: .rings, palette: palette, animate: animate)
        case .minutes, .songsIntro, .genresIntro, .genres, .summary: StoryBackground(kind: .blobs, palette: palette, animate: animate)
        case .erasIntro, .eras: StoryBackground(kind: .streaks, palette: palette, animate: animate)
        case .albums, .artists, .month: StoryBackground(kind: .halo, palette: palette, animate: animate)
        case .countdown: CoverWall(ids: r.topSongs.compactMap(\.cover), animate: animate)
        case .topSong, .topSongs:
            // The picture as an overlay: filling, it would otherwise make the card wider than the screen
            Color.rgb(0x121214)
                .overlay {
                    if let img = model.image(r.topSongs.first?.cover) {
                        Image(uiImage: img).resizable().scaledToFill()
                            .blur(radius: 50).opacity(page == .topSong ? 0.75 : 0.35)
                    }
                }
                .overlay(LinearGradient(colors: [.black.opacity(0.15), .black.opacity(0.7)], startPoint: .top, endPoint: .bottom))
                .overlay { StoryGrain() }
                .clipped()
                .ignoresSafeArea()
        }
    }

    // MARK: Content

    @ViewBuilder private var content: some View {
        switch page {
        case .intro: intro
        case .minutes: minutes
        case .songsIntro: songsIntro
        case .countdown: countdown
        case .topSong: topSong
        case .topSongs: topSongs
        case .albums: albums
        case .artists: artists
        case .genresIntro: genresIntro
        case .genres: genres
        case .releaseYear: releaseYear
        case .erasIntro: erasIntro
        case .eras: eras
        case .month: month
        case .listener: listener
        case .summary: summary
        }
    }

    private func big(_ text: Text, _ size: CGFloat = 40) -> some View {
        text.font(.story(size)).foregroundStyle(ink)
            .multilineTextAlignment(.center).minimumScaleFactor(0.5)
            .fixedSize(horizontal: false, vertical: true)
    }

    private func line(_ text: Text) -> some View {
        text.font(.system(size: 18, weight: .medium)).foregroundStyle(ink.opacity(0.92))
            .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
    }

    private func label(_ text: Text) -> some View {
        text.font(.story(19, .heavy)).foregroundStyle(ink).multilineTextAlignment(.center)
    }

    private func cover(_ id: String?, _ size: CGFloat, round: Bool = false) -> some View {
        ZStack {
            Rectangle().fill(Color.white.opacity(0.08))
            if let img = model.image(id) {
                Image(uiImage: img).resizable().scaledToFill()
            } else {
                Image(systemName: round ? "person.fill" : "music.note").font(.system(size: size * 0.3)).foregroundStyle(.white.opacity(0.35))
            }
        }
        .frame(width: size, height: size)
        .clipShape(round ? AnyShape(Circle()) : AnyShape(RoundedRectangle(cornerRadius: 6)))
    }

    private var intro: some View {
        VStack(spacing: 18) {
            Spacer()
            big(model.name.map { Text("Ready, \($0)?") } ?? Text("Ready?"), 42).appear(0.1, animate)
            label(Text("Your \(String(r.year)) in music")).opacity(0.8).appear(0.9, animate)
            Spacer()
        }
    }

    private var minutes: some View {
        VStack(spacing: 14) {
            Spacer()
            label(Text("Your year in minutes")).appear(0, animate)
            CountUp(value: r.minutes, animate: animate, font: .story(92), color: ink).appear(0.2, animate)
            big(Text("minutes of music"), 26).appear(0.4, animate)
            if r.minutes >= 120 {
                line(Text("That's \(r.minutes / 60) hours of music, start to finish.")).padding(.top, 10).appear(1.6, animate)
            }
            Spacer()
        }
    }

    private var songsIntro: some View {
        VStack(spacing: 18) {
            Spacer()
            big(Text("\(r.songCount) songs came along this year"), 34).appear(0.1, animate)
            line(Text("One of them was your favorite. Let's count down.")).appear(0.9, animate)
            Spacer()
        }
    }

    /// Places five to two, one after the other, over a wall of this year's covers.
    private var countdown: some View {
        let ranks = Array((2...max(2, min(5, r.topSongs.count))).reversed())
        let rank = ranks[min(inner, ranks.count - 1)]
        let e = r.topSongs[rank - 1]
        return VStack(spacing: 16) {
            Spacer()
            Text(verbatim: "#\(rank)").font(.story(44)).foregroundStyle(ink)
            cover(e.cover, 230).shadow(color: .black.opacity(0.6), radius: 24, y: 10)
            Text(e.title).font(.story(24)).foregroundStyle(.white).lineLimit(2).multilineTextAlignment(.center)
            if let a = e.detail { line(Text(a)) }
            Spacer()
        }
        .id(rank)
        .transition(.asymmetric(insertion: .scale(scale: 0.8).combined(with: .opacity), removal: .opacity))
    }

    private var topSong: some View {
        let e = r.topSongs[0]
        return VStack(spacing: 14) {
            Spacer()
            cover(e.cover, 250).shadow(color: .black.opacity(0.55), radius: 30, y: 12).appear(0, animate)
            label(Text("Your top song")).padding(.top, 14).appear(0.5, animate)
            Text(e.title).font(.story(32)).foregroundStyle(.white).multilineTextAlignment(.center)
                .lineLimit(3).minimumScaleFactor(0.5).appear(0.7, animate)
            if let a = e.detail { line(Text(a)).appear(0.8, animate) }
            line(Text("\(e.plays) plays")).opacity(0.75).appear(1.2, animate)
            Spacer()
        }
    }

    private var topSongs: some View {
        VStack(spacing: 22) {
            big(Text("Your top songs"), 30).appear(0, animate)
            VStack(alignment: .leading, spacing: 14) {
                ForEach(Array(r.topSongs.prefix(5).enumerated()), id: \.offset) { i, e in
                    Button { model.music.play(e.song) } label: {
                        HStack(spacing: 14) {
                            Text(verbatim: "\(i + 1)").font(.system(size: 22, weight: .semibold)).foregroundStyle(ink).frame(width: 24)
                            cover(e.cover, 70)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(e.title).font(.story(19)).foregroundStyle(ink).lineLimit(1)
                                if let a = e.detail { Text(a).font(.system(size: 16, weight: .medium)).foregroundStyle(ink.opacity(0.8)).lineLimit(1) }
                            }
                            Spacer(minLength: 0)
                            if animate, model.music.song?.id == e.id { StoryBars(color: ink) }
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .appear(0.15 + Double(i) * 0.12, animate)
                }
            }
            if animate { SavePlaylistButton(review: r).padding(.top, 6).appear(1, animate) }
            Spacer(minLength: 0)
        }
    }

    /// A stack of the top albums: each swipe takes one off, until the first place is left.
    private var albums: some View {
        let n = min(5, r.topAlbums.count)
        let left = max(1, n - inner) // places still in the stack, from 1
        let done = left == 1
        let top = r.topAlbums[0]
        return VStack(spacing: 22) {
            Spacer()
            ZStack {
                ForEach(Array(1...left), id: \.self) { rank in
                    let depth = Double(left - rank)
                    AlbumStackCard(id: r.topAlbums[rank - 1].cover, image: model.image(r.topAlbums[rank - 1].cover),
                                   draggable: rank == left && !done && animate, onSwipe: onNext)
                        .offset(x: depth * 9, y: -depth * 12)
                        .rotationEffect(.degrees(rank == left ? 0 : (rank.isMultiple(of: 2) ? 2.5 : -2.5)))
                        .zIndex(Double(rank))
                        .transition(.asymmetric(insertion: .identity, removal: .move(edge: .trailing).combined(with: .opacity)))
                }
            }
            .frame(height: 280)
            .appear(0, animate)
            if done {
                VStack(spacing: 10) {
                    label(Text("Your top album"))
                    Text(top.title).font(.story(28)).foregroundStyle(.white).multilineTextAlignment(.center).lineLimit(2).minimumScaleFactor(0.5)
                    if let a = top.detail { line(Text(a)) }
                    line(Text("\(top.plays) plays")).opacity(0.75)
                }
                .transition(.opacity.combined(with: .scale(scale: 0.95)))
            } else {
                VStack(spacing: 10) {
                    big(Text("\(r.albumCount) albums in your year"), 28)
                    line(Text("Swipe through the stack to find your top album.")).opacity(0.8)
                }
                .appear(0.4, animate)
            }
            Spacer()
        }
    }

    /// First a closed pack, then one card per artist from the fifth place to the first.
    @ViewBuilder private var artists: some View {
        let n = min(5, r.topArtists.count)
        if inner == 0 {
            VStack(spacing: 26) {
                Spacer()
                ArtistPack(year: r.year, count: n, animate: animate, onOpen: onNext)
                line(Text("Swipe up or tap to open")).opacity(0.8).appear(0.8, animate)
                Spacer()
            }
        } else {
            let rank = max(1, n - inner + 1)
            let e = r.topArtists[rank - 1]
            VStack(spacing: 20) {
                Spacer()
                Text(verbatim: "#\(rank)").font(.story(34)).foregroundStyle(ink)
                StoryArtistCard(entry: e, rank: rank, year: r.year, song: r.artistSongs[e.id], flipped: flipped)
                    .id(rank)
                    .transition(.asymmetric(insertion: .move(edge: .bottom).combined(with: .opacity), removal: .move(edge: .leading).combined(with: .opacity)))
                line(Text("Tap to flip, swipe for the next card")).opacity(0.75)
                Spacer()
            }
        }
    }

    private var genresIntro: some View {
        VStack(spacing: 18) {
            Spacer()
            big(Text("\(r.genreCount) genres in one year"), 34).appear(0.1, animate)
            if let g = r.topGenres.first { line(Text("\(g.title) led the way.")).appear(0.9, animate) }
            Spacer()
        }
    }

    private var genres: some View {
        let selected = min(genre.wrappedValue, max(0, r.topGenres.count - 1))
        return VStack(spacing: 0) {
            big(Text("Your top genres"), 28).padding(.bottom, 22).appear(0, animate)
            Rectangle().fill(.white.opacity(0.7)).frame(height: 1)
            ForEach(Array(r.topGenres.enumerated()), id: \.offset) { i, e in
                let on = i == selected
                Button {
                    genre.wrappedValue = i
                    model.music.play(r.genreSongs[e.id])
                } label: {
                    HStack(spacing: 14) {
                        Text(verbatim: "\(i + 1)").font(.system(size: 22, weight: .medium)).frame(width: 22)
                        VStack(alignment: .leading, spacing: 6) {
                            Text(e.title).font(.story(on ? 34 : 28)).lineLimit(1).minimumScaleFactor(0.4)
                            if on && animate { Text("Tap another genre to hear it").font(.system(size: 15, weight: .medium)).opacity(0.85) }
                        }
                        Spacer(minLength: 8)
                        if on && animate { StoryBars() } else { Image(systemName: "play.fill").font(.system(size: 18)) }
                    }
                    .foregroundStyle(on ? .white : ink)
                    .padding(.vertical, on ? 22 : 16)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .appear(0.1 + Double(i) * 0.1, animate)
                Rectangle().fill(ink.opacity(0.6)).frame(height: 1)
            }
            Spacer(minLength: 0)
        }
    }

    @ViewBuilder private var releaseYear: some View {
        if let median = r.medianReleaseYear {
            VStack(spacing: 14) {
                Spacer()
                label(Text("On average, your music is from")).appear(0, animate)
                Text(String(median)).font(.story(112)).foregroundStyle(ink).lineLimit(1).minimumScaleFactor(0.5).appear(0.3, animate)
                if let d = r.topDecade {
                    line(Text("Most of what you heard came out in the \(String(d))s.")).appear(1.1, animate)
                }
                Spacer()
            }
        }
    }

    private var erasIntro: some View {
        VStack(spacing: 18) {
            Spacer()
            big(Text("Time for a trip through time"), 34).appear(0.1, animate)
            line(Text("The years most of your music came from, and your top song from each.")).appear(0.8, animate)
            Spacer()
        }
    }

    private var eras: some View {
        let i = min(inner, max(0, r.eras.count - 1))
        let era = r.eras[i]
        let title = era.song.title, artist = era.song.artist ?? ""
        return VStack(spacing: 18) {
            Spacer(minLength: 0)
            Text(String(era.year)).font(.story(64)).foregroundStyle(ink)
                .contentTransition(.numericText()).id("y\(era.year)")
            cover(era.song.coverArt ?? era.song.albumId, 220)
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(ink, lineWidth: 3))
                .shadow(color: ink.opacity(0.6), radius: 20)
                .id("c\(era.year)").transition(.scale(scale: 0.9).combined(with: .opacity))
            line(Text("“\(title)” by \(artist) is your most played song from \(String(era.year)).")).padding(.top, 6)
            line(Text("\(era.plays)× this year")).opacity(0.75)
            Spacer(minLength: 0)
            if animate {
                ScrollViewReader { scroller in
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 10) {
                            ForEach(Array(r.eras.enumerated()), id: \.offset) { k, e in
                                Button { onPick(k) } label: {
                                    Text(String(e.year)).font(.story(17))
                                        .foregroundStyle(k == i ? Color.black : .white)
                                        .padding(.horizontal, 16).padding(.vertical, 10)
                                        .background(Capsule().fill(k == i ? ink : Color.white.opacity(0.1)))
                                }
                                .buttonStyle(.plain).id(k)
                            }
                        }
                        .padding(.horizontal, 26)
                    }
                    .padding(.horizontal, -26)
                    .onChange(of: i, initial: true) { _, k in withAnimation { scroller.scrollTo(k, anchor: .center) } }
                }
            }
        }
    }

    @ViewBuilder private var month: some View {
        if let m = r.busiestMonth {
            VStack(spacing: 14) {
                Spacer()
                label(Text("Your strongest month")).appear(0, animate)
                Text(Calendar.current.standaloneMonthSymbols[m.month - 1]).font(.story(58)).foregroundStyle(ink)
                    .lineLimit(1).minimumScaleFactor(0.4).appear(0.3, animate)
                line(Text("\(m.minutes) minutes of music in one month.")).appear(1, animate)
                Spacer()
            }
        }
    }

    private var listener: some View {
        let type = r.listener
        return VStack(spacing: 16) {
            Spacer()
            label(Text("What kind of listener are you?")).appear(0, animate)
            FloatingSymbol(name: type.symbol, palette: page.palette(inner: inner), animate: animate)
                .frame(height: 190).appear(0.4, animate)
            // One word, never broken in the middle: smaller instead
            Text(type.title).font(.story(42)).foregroundStyle(ink).multilineTextAlignment(.center)
                .lineLimit(1).minimumScaleFactor(0.4).appear(0.9, animate)
            line(listenerText).opacity(0.9).appear(1.4, animate)
            Spacer()
        }
    }

    private var listenerText: Text {
        switch r.listener {
        case .explorer: Text("You got around: \(r.artistCount) artists in one year. Something new kept making you curious.")
        case .devoted: Text("\(r.topArtists.first?.title ?? "") was with you all year: \(r.topArtists.first?.plays ?? 0) of your plays.")
        case .repeater: Text("When a song is good, you play it again. And again.")
        case .allRounder: Text("A bit of everything, nothing too much. A well-balanced year.")
        }
    }

    private var summary: some View {
        VStack(spacing: 20) {
            label(Text("Your \(String(r.year)) in music"))
            if let a = r.topArtists.first {
                cover(a.cover, 150, round: true).shadow(color: .black.opacity(0.5), radius: 18)
            }
            HStack(alignment: .top, spacing: 18) {
                column(Text("Top artists"), r.topArtists.prefix(5).map(\.title))
                column(Text("Top songs"), r.topSongs.prefix(5).map(\.title))
            }
            HStack(alignment: .top, spacing: 18) {
                VStack(alignment: .leading, spacing: 4) {
                    small(Text("Minutes"))
                    Text(r.minutes.formatted()).font(.story(30)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.5)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                VStack(alignment: .leading, spacing: 4) {
                    small(Text("Top genre"))
                    Text(r.topGenres.first?.title ?? "–").font(.story(22)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.5)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            Spacer(minLength: 0)
            Text("Tonalo").font(.story(15, .heavy)).foregroundStyle(ink.opacity(0.8))
        }
        .appear(0, animate)
    }

    private func small(_ text: Text) -> some View {
        text.font(.system(size: 13, weight: .heavy).width(.expanded)).foregroundStyle(ink).textCase(.uppercase)
    }

    private func column(_ title: Text, _ items: [String]) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            small(title)
            ForEach(Array(items.enumerated()), id: \.offset) { i, t in
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(verbatim: "\(i + 1)").font(.system(size: 14, weight: .semibold)).foregroundStyle(ink)
                    Text(t).font(.system(size: 16, weight: .bold)).foregroundStyle(.white).lineLimit(1)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The covers of the year, dimmed, slowly coming closer behind the countdown.
private struct CoverWall: View {
    @Environment(StoryModel.self) private var model
    let ids: [String]
    let animate: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var zoom = 1.0

    var body: some View {
        GeometryReader { geo in
            let cols = 5, side = geo.size.width / CGFloat(cols)
            let rows = Int(geo.size.height / side) + 2
            VStack(spacing: 0) {
                ForEach(0..<rows, id: \.self) { row in
                    HStack(spacing: 0) {
                        ForEach(0..<cols, id: \.self) { col in
                            let k = row * cols + col
                            let id = ids.isEmpty ? nil : ids[k % ids.count]
                            Group {
                                if let img = model.image(id) { Image(uiImage: img).resizable().scaledToFill() } else { Color.white.opacity(0.04) }
                            }
                            .frame(width: side * 0.62, height: side * 0.62).clipped()
                            .opacity([0.18, 0.32, 0.12, 0.25][k % 4])
                            .frame(width: side, height: side)
                        }
                    }
                }
            }
            .scaleEffect(zoom)
            .frame(width: geo.size.width, height: geo.size.height, alignment: .top)
            .clipped()
        }
        .background(Color.rgb(0x121214))
        .overlay(RadialGradient(colors: [.clear, .black.opacity(0.75)], center: .center, startRadius: 80, endRadius: 520))
        .overlay { StoryGrain() }
        .ignoresSafeArea()
        .onAppear { if animate, !reduceMotion { withAnimation(.linear(duration: 12)) { zoom = 1.25 } } }
    }
}

private struct AlbumStackCard: View {
    let id: String?
    let image: UIImage?
    let draggable: Bool
    let onSwipe: () -> Void
    @State private var drag = CGSize.zero

    var body: some View {
        ZStack {
            Rectangle().fill(Color.white.opacity(0.08))
            if let image { Image(uiImage: image).resizable().scaledToFill() }
        }
        .frame(width: 250, height: 250)
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .shadow(color: .black.opacity(0.5), radius: 14, y: 8)
        .offset(drag)
        .rotationEffect(.degrees(Double(drag.width) / 18))
        .gesture(DragGesture()
            .onChanged { if draggable { drag = $0.translation } }
            .onEnded { v in
                guard draggable else { return }
                if abs(v.translation.width) > 80 || abs(v.translation.height) > 80 { onSwipe() }
                withAnimation(.spring) { drag = .zero }
            })
        .onTapGesture { if draggable { onSwipe() } }
    }
}

/// A shiny pack, opened with a swipe up.
private struct ArtistPack: View {
    let year: Int
    let count: Int
    let animate: Bool
    let onOpen: () -> Void
    @State private var lift = 0.0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: !animate || reduceMotion)) { context in
            let t = animate && !reduceMotion ? context.date.timeIntervalSinceReferenceDate : 0
            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: 10)
                    .fill(LinearGradient(colors: [.rgb(0xE8F7FF), .rgb(0xF3D9FF), .rgb(0xC9F3F0), .rgb(0xFFFFFF)],
                                         startPoint: .topLeading, endPoint: .bottomTrailing))
                RoundedRectangle(cornerRadius: 10)
                    .fill(AngularGradient(colors: [.rgb(0x7FE7FF), .rgb(0xFF9FE0), .rgb(0xB49BFF), .rgb(0x9FFFE8), .rgb(0x7FE7FF)],
                                          center: .center, angle: .degrees(t.truncatingRemainder(dividingBy: 360) * 30)))
                    .blendMode(.softLight).opacity(0.9)
                VStack(alignment: .leading, spacing: 0) {
                    Text("Your top artists")
                        .font(.system(size: 62, weight: .black).width(.condensed))
                        .foregroundStyle(.black).lineSpacing(-8).minimumScaleFactor(0.5)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer()
                    HStack {
                        Text(verbatim: "TONALO \(year)").font(.system(size: 15, weight: .heavy).width(.expanded))
                        Spacer()
                        Text(verbatim: "1–\(count)").font(.system(size: 17, weight: .bold).width(.condensed))
                    }
                    .foregroundStyle(.black)
                }
                .padding(26)
            }
            .frame(width: 280, height: 400)
            .rotation3DEffect(.degrees(animate && !reduceMotion ? sin(t * 0.8) * 6 : 0), axis: (x: 0.2, y: 1, z: 0))
        }
        .offset(y: lift)
        .shadow(color: .rgb(0xB49BFF).opacity(0.45), radius: 40)
        .gesture(DragGesture()
            .onChanged { if animate { lift = min(0, $0.translation.height) } }
            .onEnded { v in
                guard animate else { return }
                if v.translation.height < -60 { onOpen() }
                withAnimation(.spring) { lift = 0 }
            })
        .onTapGesture { if animate { onOpen() } }
        .accessibilityAddTraits(.isButton)
    }
}

/// One top artist as a collector's card. Tapped, it turns around and shows their song of the year.
private struct StoryArtistCard: View {
    @Environment(StoryModel.self) private var model
    let entry: YearReview.Entry
    let rank: Int
    let year: Int
    let song: Song?
    @Binding var flipped: Bool

    private var strip: LinearGradient {
        let p = StoryPalette.cycle[(rank - 1) % StoryPalette.cycle.count]
        return LinearGradient(colors: [p.glow[0], p.glow[1], p.glow[2]], startPoint: .top, endPoint: .bottom)
    }

    var body: some View {
        ZStack {
            front.opacity(flipped ? 0 : 1)
            back.opacity(flipped ? 1 : 0).rotation3DEffect(.degrees(180), axis: (x: 0, y: 1, z: 0))
        }
        .frame(width: 300, height: 430)
        .rotation3DEffect(.degrees(flipped ? 180 : 0), axis: (x: 0, y: 1, z: 0), perspective: 0.6)
        .animation(.spring(duration: 0.6), value: flipped)
        .onTapGesture { flipped.toggle() }
        .accessibilityAddTraits(.isButton)
    }

    private func shell<C: View>(@ViewBuilder _ content: () -> C) -> some View {
        HStack(spacing: 0) {
            ZStack { Sparkles(); content() }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            ZStack {
                strip
                VStack {
                    Text(verbatim: "TONALO \(year)").font(.system(size: 17, weight: .heavy).width(.condensed))
                        .fixedSize().rotationEffect(.degrees(90)).frame(width: 30, height: 150)
                    Spacer()
                    Text(verbatim: "#\(rank)").font(.system(size: 20, weight: .black).width(.condensed))
                        .fixedSize().rotationEffect(.degrees(90)).frame(width: 30, height: 50)
                }
                .foregroundStyle(.black).padding(.vertical, 22)
            }
            .frame(width: 52)
        }
        .background(Color.rgb(0x111114))
        .clipShape(RoundedRectangle(cornerRadius: 22))
        .overlay(RoundedRectangle(cornerRadius: 22).stroke(.white.opacity(0.12), lineWidth: 1))
        .shadow(color: .black.opacity(0.5), radius: 24, y: 12)
    }

    private var front: some View {
        shell {
            VStack(alignment: .leading, spacing: 12) {
                ZStack {
                    Circle().stroke(LinearGradient(colors: [.white.opacity(0.9), .white.opacity(0.3)], startPoint: .top, endPoint: .bottom), lineWidth: 3)
                    picture(entry.cover, round: true).padding(3)
                }
                .frame(width: 180, height: 180)
                .frame(maxWidth: .infinity)
                Spacer(minLength: 0)
                Text(entry.title).font(.system(size: 40, weight: .black).width(.condensed)).foregroundStyle(.white)
                    .lineLimit(2).minimumScaleFactor(0.4)
                Rectangle().fill(.white.opacity(0.5)).frame(height: 1)
                HStack(alignment: .top) {
                    stat(Text("Plays"), entry.plays.formatted())
                    Spacer()
                    stat(Text("Minutes"), entry.minutes.formatted())
                }
            }
            .padding(20)
        }
    }

    private var back: some View {
        shell {
            VStack(spacing: 14) {
                Spacer(minLength: 0)
                Text("Your most played song by \(entry.title)").font(.system(size: 14, weight: .heavy).width(.expanded))
                    .foregroundStyle(.white.opacity(0.8)).multilineTextAlignment(.center)
                picture(song?.coverArt ?? song?.albumId, round: false).frame(width: 150, height: 150)
                Text(song?.title ?? "").font(.system(size: 28, weight: .black).width(.condensed)).foregroundStyle(.white)
                    .multilineTextAlignment(.center).lineLimit(3).minimumScaleFactor(0.5)
                Spacer(minLength: 0)
            }
            .padding(20)
        }
    }

    private func stat(_ title: Text, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            title.font(.system(size: 12, weight: .heavy).width(.expanded)).foregroundStyle(.white.opacity(0.75)).textCase(.uppercase)
            Text(value).font(.system(size: 34, weight: .bold).width(.condensed)).foregroundStyle(.white)
        }
    }

    private func picture(_ id: String?, round: Bool) -> some View {
        ZStack {
            Rectangle().fill(Color.white.opacity(0.08))
            if let img = model.image(id) {
                Image(uiImage: img).resizable().scaledToFill()
            } else {
                Image(systemName: round ? "person.fill" : "music.note").font(.system(size: 44)).foregroundStyle(.white.opacity(0.35))
            }
        }
        .clipShape(round ? AnyShape(Circle()) : AnyShape(RoundedRectangle(cornerRadius: 6)))
    }
}

/// Small sparkles on the dark side of a card, always in the same places.
private struct Sparkles: View {
    var body: some View {
        Canvas { ctx, size in
            for i in 0..<70 {
                let a = (sin(Double(i) * 12.9898) * 43758.5453).truncatingRemainder(dividingBy: 1).magnitude
                let b = (sin(Double(i) * 78.233) * 12345.6789).truncatingRemainder(dividingBy: 1).magnitude
                let s = 1 + 2 * (Double(i % 5) / 4)
                ctx.fill(Path(ellipseIn: CGRect(x: a * size.width, y: b * size.height, width: s, height: s)),
                         with: .color(Color.rgb(0xFFE6A8).opacity(0.25 + 0.4 * b)))
            }
        }
        .allowsHitTesting(false)
    }
}

/// A big symbol in the card's colors, floating slowly.
private struct FloatingSymbol: View {
    let name: String
    let palette: StoryPalette
    let animate: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: !animate || reduceMotion)) { context in
            let t = animate && !reduceMotion ? context.date.timeIntervalSinceReferenceDate : 0
            Image(systemName: name)
                .font(.system(size: 130, weight: .bold))
                .foregroundStyle(LinearGradient(colors: palette.glow, startPoint: .topLeading, endPoint: .bottomTrailing))
                .shadow(color: palette.glow[0].opacity(0.7), radius: 30)
                .offset(y: sin(t * 1.1) * 8)
                .rotation3DEffect(.degrees(sin(t * 0.7) * 14), axis: (x: 0, y: 1, z: 0))
        }
        .accessibilityHidden(true)
    }
}

/// Saves the year's top songs as a playlist on the server. Saved again, it replaces the songs of the same playlist.
private struct SavePlaylistButton: View {
    @Environment(AppModel.self) private var app
    let review: YearReview
    @State private var state = Phase.idle
    private enum Phase { case idle, saving, saved }

    var body: some View {
        Button { Task { await save() } } label: {
            HStack(spacing: 8) {
                if state == .saving { ProgressView().tint(.black) } else { Image(systemName: state == .saved ? "checkmark" : "plus") }
                Text(state == .saved ? "Saved to your playlists" : "Save as playlist")
            }
            .font(.system(size: 16, weight: .bold))
            .foregroundStyle(.black)
            .padding(.horizontal, 22).padding(.vertical, 13)
            .background(Capsule().fill(.white))
        }
        .buttonStyle(.plain)
        .disabled(state != .idle || !app.isOnline)
        .opacity(app.isOnline ? 1 : 0.5)
        .frame(maxWidth: .infinity)
    }

    private func save() async {
        guard let client = app.client else { return }
        state = .saving
        let name = String(localized: "Top songs \(String(review.year))")
        let ids = review.topSongs.map(\.id)
        do {
            let mine = try await client.playlists().first { $0.name == name && ($0.owner == nil || $0.owner == client.account.username) }
            if let mine {
                try await client.replacePlaylistSongs(mine.id, songIds: ids)
            } else {
                try await client.createPlaylist(name: name, songIds: ids)
            }
            app.playlistsChanged()
            state = .saved
        } catch {
            state = .idle
            app.notify(String(localized: "The playlist couldn't be saved."))
        }
    }
}

// MARK: - Story

/// The year as a story: full-screen cards, tapped or swiped through, with the year's own songs behind them.
struct YearStoryView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var model: StoryModel
    @State private var index = 0
    @State private var inner = 0
    @State private var progress = 0.0
    @State private var genre = 0
    @State private var flipped = false
    @State private var resumeMusic = false
    @State private var resumeBook = false
    @State private var shared: SharedImage?
    private let pages: [StoryPage]

    init(review: YearReview, name: String?) {
        _model = State(initialValue: StoryModel(review: review, name: name))
        pages = StoryPage.list(for: review)
    }

    private var page: StoryPage { pages[index] }
    private var r: YearReview { model.review }

    var body: some View {
        GeometryReader { geo in
            ZStack {
                StoryCard(page: page, inner: inner, genre: $genre, flipped: $flipped, onNext: next, onPick: pick)
                    .id(index)
                    .transition(.opacity)
                chrome
            }
            .contentShape(Rectangle())
            .gesture(SpatialTapGesture().onEnded { v in v.location.x < geo.size.width * 0.28 ? back() : next() })
            .gesture(DragGesture(minimumDistance: 30).onEnded { v in
                let dx = v.translation.width, dy = v.translation.height
                if abs(dx) > abs(dy) {
                    if dx < -60 { next() } else if dx > 60 { back() }
                } else if dy > 140 { dismiss() }
            })
        }
        .environment(model)
        .background(Color.black)
        .preferredColorScheme(.dark)
        .statusBarHidden()
        .task { await model.preload(app) }
        .task(id: "\(index)-\(inner)-\(shared == nil)") { await tick() }
        .onChange(of: "\(index)-\(inner)") { playForCard() }
        .onAppear(perform: start)
        .onDisappear(perform: finish)
        .accessibilityAction(.escape) { dismiss() }
        // Something else started the music (lock screen, headphones, Watch): it wins, the story goes quiet
        .onChange(of: app.player.isPlaying) { _, playing in
            guard playing, app.player.tvName == nil else { return }
            model.music.stop()
            resumeMusic = false
        }
        .onChange(of: app.bookPlayer.isPlaying) { _, playing in
            guard playing else { return }
            model.music.stop()
            resumeBook = false
        }
        .sheet(item: $shared) { ActivitySheet(items: [$0.image]).ignoresSafeArea() }
    }

    // MARK: Chrome

    private var chrome: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                circleButton("xmark", Text("Close")) { dismiss() }
                Spacer(minLength: 0)
                if let song = model.music.song {
                    HStack(spacing: 8) {
                        StoryBars()
                        HStack(spacing: 0) {
                            Text(song.title).bold()
                            if let a = song.artist { Text(verbatim: " · " + a) }
                        }
                        .font(.system(size: 14)).foregroundStyle(.white).lineLimit(1)
                    }
                    .padding(.horizontal, 14).frame(height: 40)
                    .background(Capsule().fill(.black.opacity(0.4)))
                    .transition(.opacity)
                }
                Spacer(minLength: 0)
                circleButton(model.music.muted ? "speaker.slash.fill" : "speaker.wave.2.fill", Text(model.music.muted ? "Sound on" : "Sound off")) {
                    model.music.muted.toggle()
                }
            }
            .padding(.horizontal, 16).padding(.top, 8)
            .animation(.easeOut(duration: 0.3), value: model.music.song?.id)
            Spacer()
            HStack {
                Color.clear.frame(width: 52, height: 52)
                Spacer()
                if page.shareable {
                    Button(action: share) {
                        Text("Share card").font(.system(size: 17, weight: .bold)).foregroundStyle(.black)
                            .padding(.horizontal, 26).padding(.vertical, 14)
                            .background(Capsule().fill(.white))
                    }
                    .buttonStyle(.plain)
                }
                Spacer()
                circleButton("chevron.right", Text("Next"), size: 52) { next() }
            }
            .padding(.horizontal, 20).padding(.bottom, 14)
            bar.padding(.horizontal, 20).padding(.bottom, 10)
        }
    }

    private func circleButton(_ symbol: String, _ label: Text, size: CGFloat = 42, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.system(size: size * 0.4, weight: .semibold)).foregroundStyle(.white)
                .frame(width: size, height: size)
                .background(Circle().fill(.black.opacity(0.4)))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    /// One bar for the whole story, filled card by card.
    private var bar: some View {
        let steps = Double(page.steps(r))
        let timed = page.duration(r, inner: inner) != nil ? progress : 0
        let within = (Double(inner) + timed) / steps
        let total = (Double(index) + min(1, within)) / Double(pages.count)
        return GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(.white.opacity(0.25))
                Capsule().fill(.white).frame(width: g.size.width * total)
            }
        }
        .frame(height: 4)
        .accessibilityElement()
        .accessibilityLabel(Text("Card \(index + 1) of \(pages.count)"))
    }

    // MARK: Moving on

    private func next() {
        if inner + 1 < page.steps(r) {
            withAnimation(.spring(duration: 0.55)) { inner += 1 }
            flipped = false
        } else if index + 1 < pages.count {
            withAnimation(.easeInOut(duration: 0.35)) { index += 1; inner = 0 }
            flipped = false
        } else {
            dismiss()
        }
    }

    private func back() {
        if inner > 0 {
            withAnimation(.spring(duration: 0.45)) { inner -= 1 }
        } else if index > 0 {
            withAnimation(.easeInOut(duration: 0.35)) { index -= 1; inner = 0 }
        }
        flipped = false
    }

    private func pick(_ k: Int) {
        withAnimation(.spring(duration: 0.5)) { inner = k }
    }

    /// The timed cards move on by themselves. Paused while the share sheet is open.
    private func tick() async {
        progress = 0
        // With VoiceOver the cards wait for a swipe: reading one takes longer than its time
        guard shared == nil, !UIAccessibility.isVoiceOverRunning, let seconds = page.duration(r, inner: inner) else { return }
        let begin = Date()
        while !Task.isCancelled {
            let p = Date().timeIntervalSince(begin) / seconds
            progress = min(1, p)
            if p >= 1 { next(); return }
            try? await Task.sleep(for: .milliseconds(50))
        }
    }

    /// The song behind each card. Nil keeps the one playing.
    private func playForCard() {
        let songs = r.topSongs.compactMap(\.song)
        func rank(_ n: Int) -> Song? { songs.indices.contains(n - 1) ? songs[n - 1] : songs.last }
        let song: Song?
        switch page {
        case .intro, .minutes: song = rank(min(6, songs.count))
        case .songsIntro, .countdown: song = rank(min(4, songs.count))
        case .topSong, .topSongs, .summary: song = rank(1)
        case .albums: song = inner + 1 >= page.steps(r) ? r.topAlbums.first?.song : nil
        case .artists:
            let n = min(5, r.topArtists.count)
            song = inner == 0 ? nil : r.artistSongs[r.topArtists[max(0, n - inner)].id]
        case .genresIntro, .genres:
            genre = 0
            song = r.topGenres.first.flatMap { r.genreSongs[$0.id] }
        case .releaseYear: song = r.eras.first { $0.year == r.medianReleaseYear }?.song ?? rank(2)
        case .erasIntro: song = nil
        case .eras: song = r.eras.indices.contains(inner) ? r.eras[inner].song : nil
        case .month: song = rank(2)
        case .listener: song = r.listener == .devoted ? r.topArtists.first.flatMap { r.artistSongs[$0.id] } : rank(3)
        }
        model.music.play(song)
    }

    private func start() {
        model.music.app = app
        try? AVAudioSession.sharedInstance().setActive(true)
        // The story brings its own music: what played before waits and goes on afterwards
        if app.player.tvName != nil {
            model.music.muted = true // the music plays on the TV, the phone stays quiet
        } else if app.player.isPlaying {
            app.player.toggle()
            resumeMusic = true
        }
        if app.bookPlayer.isPlaying {
            app.bookPlayer.toggle()
            resumeBook = true
        }
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        if let i = args.firstIndex(of: "-demoStoryPage"), i + 1 < args.count, let n = Int(args[i + 1]), pages.indices.contains(n) {
            index = n
            if let k = args.firstIndex(of: "-demoStoryStep"), k + 1 < args.count, let s = Int(args[k + 1]) { inner = min(s, pages[n].steps(r) - 1) }
        }
        #endif
        playForCard()
    }

    private func finish() {
        model.music.stop()
        if resumeMusic && !app.player.isPlaying { app.player.toggle() }
        if resumeBook && !app.bookPlayer.isPlaying { app.bookPlayer.toggle() }
    }

    /// The card as it stands, as a picture: without the buttons, with the moving light held still.
    private func share() {
        let card = StoryCard(page: page, inner: inner, animate: false, genre: .constant(genre))
            .environment(model)
            .environment(app)
            .frame(width: 390, height: 844)
            .environment(\.colorScheme, .dark)
        let renderer = ImageRenderer(content: card)
        renderer.scale = 3
        guard let image = renderer.uiImage else { return }
        #if DEBUG
        try? image.pngData()?.write(to: FileManager.default.temporaryDirectory.appendingPathComponent("story-share.png"))
        #endif
        shared = SharedImage(image: image)
    }
}

struct SharedImage: Identifiable {
    let id = UUID()
    let image: UIImage
}

struct ActivitySheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

// MARK: - Entry points

/// A year's story, ready to open.
struct StoryLaunch: Identifiable {
    let id = UUID()
    let review: YearReview
}

extension AppModel {
    /// The name the story greets with: the account's user name, if it reads like one.
    var storyName: String? {
        guard let u = current?.username, !u.isEmpty, !u.contains("@"), u.count <= 24 else { return nil }
        return u.prefix(1).uppercased() + u.dropFirst()
    }
}

/// On the home page in December and January: the year's story, one tap away.
struct YearStoryTile: View {
    @Environment(AppModel.self) private var app
    let review: YearReview
    var onHide: () -> Void = {}
    @State private var launch: StoryLaunch?

    /// Hidden for one year only: next December the new year shows again. The story stays in the year in review.
    static func isHidden(_ year: Int) -> Bool { UserDefaults.standard.bool(forKey: "storyTileHidden-\(year)") }
    static func hide(_ year: Int) { UserDefaults.standard.set(true, forKey: "storyTileHidden-\(year)") }

    /// December shows this year, January the one just over.
    static var season: Int? {
        let now = Date(), cal = Calendar.current
        let year = cal.component(.year, from: now)
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-demoYear") { return year }
        #endif
        return StorySeason.year(for: cal.component(.month, from: now), year: year)
    }

    /// The year to offer on the home page, if it's the season and there's enough of it: not for a handful of songs.
    static func load(_ app: AppModel) async -> YearReview? {
        guard let year = season, !isHidden(year) else { return nil }
        let listens = await ListenLog.load(app.currentId)
        let found = await Task.detached { YearReview(year: year, listens: listens) }.value
        return found.listens >= 10 ? found : nil
    }

    var body: some View {
        Button { launch = StoryLaunch(review: review) } label: {
            // Small, like a banner: the home page belongs to the music, the story is one tap away
            HStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Your \(String(review.year)) in music").font(.story(19)).foregroundStyle(StoryPalette.violet.ink)
                        .lineLimit(1).minimumScaleFactor(0.6)
                    Text("Your songs, artists and minutes, card by card.").font(.system(size: 13, weight: .medium))
                        .foregroundStyle(.white.opacity(0.85)).lineLimit(2)
                }
                Spacer(minLength: 0)
                Text("Start").font(.system(size: 15, weight: .bold)).foregroundStyle(.black)
                    .padding(.horizontal, 18).padding(.vertical, 9)
                    .background(Capsule().fill(.white))
            }
            .padding(.horizontal, 18)
            .frame(height: 88)
            .background {
                ZStack {
                    StoryBackground(kind: .blobs, palette: .violet, animate: false)
                    Color.black.opacity(0.3)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 14 * Theme.shared.cardShape.scale))
        }
        .buttonStyle(.plain)
        .overlay(alignment: .topTrailing) {
            Button(action: hide) {
                Image(systemName: "xmark").font(.system(size: 10, weight: .bold)).foregroundStyle(.white.opacity(0.85))
                    .frame(width: 22, height: 22).background(Circle().fill(.black.opacity(0.45)))
                    .padding(6).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text("Hide"))
        }
        .contextMenu {
            Button(action: hide) { Label("Hide", systemImage: "eye.slash") }
        }
        .padding(.horizontal, 16)
        .fullScreenCover(item: $launch) { YearStoryView(review: $0.review, name: app.storyName) }
    }

    private func hide() {
        Self.hide(review.year)
        app.notify(String(localized: "Hidden. Your year in music stays in your profile menu."))
        withAnimation { onHide() }
    }
}

#if DEBUG
/// Screenshots without a real year: a made-up one from the server's songs, kept in memory only.
enum DemoYear {
    @MainActor static func seed(_ app: AppModel) async {
        guard let account = app.currentId, let songs = try? await app.client?.randomSongs(220), !songs.isEmpty else { return }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = .current
        let year = cal.component(.year, from: Date())
        let now = Date()
        var listens: [Listen] = []
        // A few favorites played a lot, a long tail played once or twice
        let weights = songs.indices.map { 1 / pow(Double($0) + 1, 0.85) }
        let total = weights.reduce(0, +)
        for _ in 0..<1400 {
            var x = Double.random(in: 0..<total), k = 0
            while k < weights.count - 1 && x > weights[k] { x -= weights[k]; k += 1 }
            // More music in summer
            let month = [1, 2, 3, 4, 5, 6, 6, 7, 7, 7, 8, 8, 9, 10, 11, 12].randomElement()!
            guard let date = cal.date(from: DateComponents(year: year, month: month, day: Int.random(in: 1...28), hour: Int.random(in: 7...23))),
                  date < now else { continue }
            listens.append(Listen(song: songs[k], at: date))
        }
        ListenLog.seeded = true
        ListenLog.seed(listens.sorted { $0.at < $1.at }, account: account)
    }
}
#endif

/// When Home offers the year as a story: December and January unless set otherwise in Settings.
enum StorySeason {
    static let onKey = "storySeasonOn", fromKey = "storySeasonFrom", toKey = "storySeasonTo"

    static let atKey = "storySeasonAt"

    /// When it was last changed, in seconds: compared with the paired computers, the newer setting counts.
    /// Set before there was a time for it: older than any other change, but newer than never touched.
    static var changedAt: Int {
        UserDefaults.standard.object(forKey: atKey) as? Int ?? (isOn && from == 12 && to == 1 ? 0 : 1)
    }
    static func changed() { UserDefaults.standard.set(max(Int(Date().timeIntervalSince1970), changedAt + 1), forKey: atKey) }
    static var row: [Any] { [changedAt, isOn, from, to] }
    static func take(at: Int, on: Bool, from: Int, to: Int) -> Bool {
        guard at > changedAt, Double(at) < Date().timeIntervalSince1970 + 86400, 1...12 ~= from, 1...12 ~= to else { return false }
        let d = UserDefaults.standard
        d.set(on, forKey: onKey); d.set(from, forKey: fromKey); d.set(to, forKey: toKey); d.set(at, forKey: atKey)
        return true
    }

    static var isOn: Bool { UserDefaults.standard.object(forKey: onKey) as? Bool ?? true }
    static var from: Int { UserDefaults.standard.object(forKey: fromKey) as? Int ?? 12 }
    static var to: Int { UserDefaults.standard.object(forKey: toKey) as? Int ?? 1 }

    /// The year to show in `month`, or nil outside the window. In the first half of a year that is the year
    /// before (it is complete), later on the year so far.
    static func year(for month: Int, year: Int) -> Int? {
        guard isOn else { return nil }
        let from = from, to = to
        let inside = from <= to ? (from...to).contains(month) : (month >= from || month <= to)
        guard inside else { return nil }
        return month <= 6 ? year - 1 : year
    }
}

/// Settings > Year in music: whether and when Home shows the story tile.
struct StorySeasonSettings: View {
    @Environment(AppModel.self) private var app
    @AppStorage(StorySeason.onKey) private var on = true
    @AppStorage(StorySeason.fromKey) private var from = 12
    @AppStorage(StorySeason.toKey) private var to = 1

    var body: some View {
        List {
            Section {
                Toggle("Show on Home", isOn: mine($on))
                if on {
                    Picker("From", selection: mine($from)) { months }
                    Picker("Until", selection: mine($to)) { months }
                }
            } footer: {
                Text("Home shows your year as a story in these months. From January to June that is the year before. Your year in music is always in your profile menu.")
            }
        }
        .navigationTitle("Year in music")
        .navigationBarTitleDisplayMode(.inline)
    }

    /// Changed here by hand (not taken over from a computer): remembers when, and passes it on.
    private func mine<T>(_ value: Binding<T>) -> Binding<T> {
        Binding { value.wrappedValue } set: { value.wrappedValue = $0; StorySeason.changed(); app.tv.syncYear() }
    }

    private var months: some View {
        ForEach(1...12, id: \.self) { Text(Calendar.current.standaloneMonthSymbols[$0 - 1]).tag($0) }
    }
}
