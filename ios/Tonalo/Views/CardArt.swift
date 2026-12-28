import SwiftUI

/// Covers for the colored cards and genre tiles, asked for once per account and kept in memory only.
@MainActor enum CardCovers {
    private static var kept: [String: [String]] = [:]
    private static var running: [String: Task<[String], Never>] = [:]

    static func covers(_ key: String, _ app: AppModel) async -> [String] {
        guard let account = app.currentId, let client = app.client else { return [] }
        let id = "\(account)|\(key)"
        if let hit = kept[id] { return hit }
        if let task = running[id] { return await task.value }
        // Not tied to the card: a page being rebuilt would cancel it and leave the card without its covers
        let task = Task { await fetch(key, client, account) }
        running[id] = task
        let found = await task.value
        running[id] = nil
        if !found.isEmpty { kept[id] = found }
        return found
    }

    private static func fetch(_ key: String, _ client: SubsonicClient, _ account: UUID) async -> [String] {
        func ids(_ albums: [Album]?) -> [String] { (albums ?? []).map { $0.coverArt ?? $0.id } }
        switch key {
        case "favorites", "radio":
            // One per album, or a favorite album shows up three times. The two cards show different ones
            var seen = Set<String>()
            let covers = (await SearchPool.favorites(client, account).song ?? []).filter { seen.insert($0.albumId ?? $0.id).inserted }.map { $0.coverArt ?? $0.id }
            return Array(key == "radio" && covers.count >= 6 ? covers.dropFirst(3).prefix(3) : covers.prefix(3))
        case "shuffle", "discover":
            return ids(try? await client.albumList("random", size: 3))
        default:
            guard key.hasPrefix("genre:") else { return [] }
            return ids(try? await client.albumList("byGenre", size: 3, genre: String(key.dropFirst(6))))
        }
    }
}

/// The picture of a colored card: fanned covers, or the artist, on a glowing background. Without either, the icon carries it.
struct CardArt: View {
    @Environment(AppModel.self) private var app
    let icon: String
    let hue: Double
    let size: CGFloat
    var key: String?
    var artist: String?
    @State private var covers: [String] = []

    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(hue: hue, saturation: 0.62, brightness: 0.82), Color(hue: turned(0.09), saturation: 0.8, brightness: 0.3)],
                           startPoint: .topLeading, endPoint: .bottomTrailing)
            RadialGradient(colors: [Color(hue: turned(-0.07), saturation: 0.5, brightness: 1).opacity(0.75), .clear],
                           center: .init(x: 0.85, y: 0.02), startRadius: 0, endRadius: size * 0.75)
            Color.clear.overlay { rings } // an overlay: they are larger than the card and mustn't stretch it
            if let artist {
                CoverView(id: artist, size: 300, round: true).frame(width: size * 0.56)
                    .overlay(Circle().strokeBorder(.white.opacity(0.85), lineWidth: 2))
                    .shadow(color: .black.opacity(0.4), radius: 8, y: 4)
                    .offset(y: -size * 0.12)
            } else if covers.isEmpty {
                Image(systemName: icon).font(.system(size: size * 0.32, weight: .semibold))
                    .foregroundStyle(LinearGradient(colors: [.white, .white.opacity(0.65)], startPoint: .top, endPoint: .bottom))
                    .shadow(color: .black.opacity(0.25), radius: 8, y: 4)
                    .offset(y: -size * 0.09)
            } else {
                fan.transition(.opacity.combined(with: .scale(scale: 0.9)))
            }
            // The title below stays readable on any cover
            LinearGradient(colors: [.clear, .black.opacity(0.62)], startPoint: .init(x: 0.5, y: 0.52), endPoint: .bottom)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
        .onAppear(perform: load)
        .onChange(of: app.currentId) { covers = []; load() }
    }

    private var fan: some View {
        ZStack {
            ForEach(Array(covers.prefix(3).enumerated().reversed()), id: \.offset) { i, id in
                let side: Double = i == 0 ? 0 : i == 1 ? -1 : 1
                CoverView(id: id, size: 200, corner: 6)
                    .frame(width: size * (i == 0 ? 0.5 : 0.4))
                    .rotationEffect(.degrees(side * 13))
                    .shadow(color: .black.opacity(0.45), radius: 6, y: 3)
                    .offset(x: side * size * 0.25, y: size * (i == 0 ? -0.1 : -0.07))
            }
        }
    }

    private var rings: some View {
        ZStack {
            ForEach(1..<5) { i in
                Circle().strokeBorder(.white.opacity(0.1), lineWidth: 1.5).frame(width: size * 0.42 * CGFloat(i))
            }
        }
        .offset(y: -size * 0.1)
    }

    private func turned(_ by: Double) -> Double { (hue + by + 1).truncatingRemainder(dividingBy: 1) }

    private func load() {
        guard artist == nil, covers.isEmpty, let key else { return }
        Task {
            let found = await CardCovers.covers(key, app)
            withAnimation(.easeOut(duration: 0.3)) { covers = found }
        }
    }
}

/// The time machine on the home page: a bit of its sky.
struct TimeMachineArt: View {
    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(hue: 0.69, saturation: 0.75, brightness: 0.55), Color(hue: 0.86, saturation: 0.7, brightness: 0.85)],
                           startPoint: .topLeading, endPoint: .bottomTrailing)
            Canvas { g, size in
                for (x, y, r) in [(0.14, 0.2, 1.2), (0.82, 0.14, 1.6), (0.9, 0.62, 1.0), (0.1, 0.7, 1.6), (0.34, 0.08, 0.9), (0.66, 0.92, 1.3), (0.28, 0.92, 0.9)] {
                    g.fill(Path(ellipseIn: CGRect(x: x * size.width - r, y: y * size.height - r, width: r * 2, height: r * 2)), with: .color(.white.opacity(0.85)))
                }
            }
            Image(systemName: "clock.arrow.circlepath").font(.system(size: 24, weight: .bold)).foregroundStyle(.white)
        }
        .aspectRatio(1, contentMode: .fit)
    }
}
