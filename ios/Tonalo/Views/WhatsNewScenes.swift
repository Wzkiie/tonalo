import SwiftUI

// The small moving scenes on the pages after an update, drawn from the features they stand for.
// All of them run from one clock, stand still at a telling moment with Reduce Motion, and rest while their page isn't shown.

/// Seconds since the page came up, starting over after `length`.
private struct SceneClock<Content: View>: View {
    let shown: Bool
    let length: Double
    /// The moment to show when nothing may move
    let still: Double
    @ViewBuilder let content: (Double) -> Content
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var start = Date()

    var body: some View {
        TimelineView(.animation(paused: !shown || reduceMotion)) { context in
            content(reduceMotion ? still : shown ? max(0, context.date.timeIntervalSince(start)).truncatingRemainder(dividingBy: length) : 0)
        }
        .onChange(of: shown) { start = Date() }
        .accessibilityHidden(true)
    }
}

/// 0 before `from`, 1 after `to`, soft in between.
private func ease(_ t: Double, _ from: Double, _ to: Double) -> Double {
    let x = min(1, max(0, (t - from) / (to - from)))
    return x * x * (3 - 2 * x)
}
/// Up during `from…from+soft`, down again before `to`.
private func pulse(_ t: Double, _ from: Double, _ to: Double, soft: Double = 0.3) -> Double {
    ease(t, from, from + soft) * (1 - ease(t, to - soft, to))
}
private func cover(_ a: Color, _ b: Color) -> LinearGradient { LinearGradient(colors: [a, b], startPoint: .topLeading, endPoint: .bottomTrailing) }

private extension View {
    func scenePanel(padding: CGFloat = 18) -> some View {
        self.padding(padding)
            .frame(width: 300)
            .background(Color.panel, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
            .shadow(color: .black.opacity(0.35), radius: 24, y: 12)
    }
}

/// An audiobook runs into a damaged spot, hops over it and plays on.
struct HealScene: View {
    let shown: Bool
    let tint: Color
    private let bars = 34, broken = 15..<20

    var body: some View {
        SceneClock(shown: shown, length: 6, still: 3.4) { t in
            // Up to the spot, a moment of thought, the hop, on to the end
            let head = 0.42 * ease(t, 0.2, 2) + 0.2 * ease(t, 2.7, 3.2) + 0.38 * ease(t, 3.2, 5.6)
            let hop = sin(.pi * min(1, max(0, (t - 2.7) / 0.5)))
            let stuck = pulse(t, 1.9, 2.8, soft: 0.15)
            VStack(alignment: .leading, spacing: 18) {
                HStack(spacing: 12) {
                    RoundedRectangle(cornerRadius: 10, style: .continuous).fill(cover(tint, .indigo)).frame(width: 52, height: 52)
                        .overlay(Image(systemName: "book.fill").font(.system(size: 20)).foregroundStyle(.white.opacity(0.9)))
                    VStack(alignment: .leading, spacing: 8) {
                        Capsule().fill(.white.opacity(0.75)).frame(width: 120, height: 8)
                        Capsule().fill(.white.opacity(0.2)).frame(width: 76, height: 6)
                    }
                    Spacer(minLength: 0)
                    ZStack {
                        Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange).opacity(stuck).scaleEffect(0.6 + 0.4 * stuck)
                        Image(systemName: "checkmark.circle.fill").foregroundStyle(tint)
                            .opacity(pulse(t, 3.2, 5.9)).scaleEffect(0.6 + 0.4 * ease(t, 3.2, 3.5))
                    }
                    .font(.system(size: 24))
                }
                GeometryReader { g in
                    let step = g.size.width / CGFloat(bars)
                    ForEach(0..<bars, id: \.self) { i in
                        let bad = broken.contains(i), played = Double(i) / Double(bars) < head
                        let height = 14 + 44 * abs(sin(Double(i) * 1.7) * cos(Double(i) * 0.6))
                        Capsule()
                            .fill(bad ? Color.orange.opacity(0.35 + 0.5 * stuck) : played ? tint : Color.white.opacity(0.2))
                            .frame(width: step * 0.55, height: bad ? 7 : height)
                            .rotationEffect(.degrees(bad ? (i % 2 == 0 ? 38 : -38) : 0))
                            .position(x: step * (CGFloat(i) + 0.5) + (bad ? stuck * sin(t * 50) * 1.5 : 0), y: 46)
                    }
                    Circle().fill(.white).frame(width: 16, height: 16)
                        .shadow(color: tint, radius: 8)
                        .position(x: g.size.width * head, y: 46 - 38 * hop)
                }
                .frame(height: 84)
            }
            .scenePanel()
        }
    }
}

/// Three books take turns, each with its own speed on the dial.
struct PaceScene: View {
    let shown: Bool
    private let books: [(Color, Color, Double, String)] = [
        (.orange, .red, 0.8, "moon.fill"), (.teal, .blue, 1.5, "graduationcap.fill"), (.pink, .purple, 1.2, "mic.fill"),
    ]

    var body: some View {
        SceneClock(shown: shown, length: 7.5, still: 1.5) { t in
            let turn = Int(t / 2.5) % 3, local = t - Double(turn) * 2.5
            let move = Double(turn) + ease(local, 1.9, 2.5) // glides to the next book at the end of each turn
            let from = books[turn].2, to = books[(turn + 1) % 3].2
            let speed = from + (to - from) * ease(local, 1.9, 2.5)
            VStack(spacing: 20) {
                ZStack {
                    ForEach(0..<3, id: \.self) { i in
                        // -1, 0, 1: left, in front, right; the one going round passes behind
                        let raw = (Double(i) - move + 4.5).truncatingRemainder(dividingBy: 3) - 1.5
                        let near = max(0, 1 - abs(raw))
                        RoundedRectangle(cornerRadius: 14, style: .continuous).fill(cover(books[i].0, books[i].1))
                            .overlay(alignment: .leading) { Rectangle().fill(.black.opacity(0.18)).frame(width: 9) }
                            .overlay(Image(systemName: books[i].3).font(.system(size: 34)).foregroundStyle(.white.opacity(0.9)))
                            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .frame(width: 112, height: 150)
                            .shadow(color: books[i].1.opacity(0.5 * near), radius: 18, y: 10)
                            .scaleEffect(0.7 + 0.3 * near)
                            .rotation3DEffect(.degrees(-raw * 32), axis: (0, 1, 0), perspective: 0.6)
                            .offset(x: raw * 96)
                            .opacity(min(1, max(0, (1.5 - abs(raw)) * 3)) * (0.45 + 0.55 * near))
                            .zIndex(near)
                    }
                }
                .frame(height: 158)
                VStack(spacing: 10) {
                    Text(verbatim: speed.formatted(.number.precision(.fractionLength(1))) + "×")
                        .font(.system(size: 34, weight: .bold, design: .rounded)).monospacedDigit()
                    GeometryReader { g in
                        let x = g.size.width * (speed - 0.5) / 1.5
                        Capsule().fill(.white.opacity(0.15)).frame(height: 6).frame(maxHeight: .infinity)
                        Capsule().fill(Color.orange).frame(width: x, height: 6).frame(maxHeight: .infinity)
                        Circle().fill(.white).frame(width: 18, height: 18).position(x: x, y: g.size.height / 2)
                    }
                    .frame(width: 210, height: 20)
                }
            }
            .frame(width: 300)
        }
    }
}

/// Night falls, the sound gets smaller, the moon stays.
struct SleepScene: View {
    let shown: Bool
    private let stars: [(CGFloat, CGFloat, CGFloat)] = [(40, 46, 3), (84, 92, 2), (62, 150, 2.5), (232, 40, 2), (258, 104, 3), (214, 132, 2), (118, 34, 2), (270, 160, 2), (30, 104, 2)]

    var body: some View {
        SceneClock(shown: shown, length: 8, still: 4) { t in
            let night = ease(t, 0.8, 5) * (1 - ease(t, 7.3, 8))
            let loud = 1 - night
            ZStack {
                LinearGradient(colors: [.indigo.opacity(0.95 - 0.6 * night), Color(red: 0.05, green: 0.04, blue: 0.16)], startPoint: .top, endPoint: .bottom)
                ForEach(0..<stars.count, id: \.self) { i in
                    let twinkle = 0.65 + 0.35 * sin(t * 2.2 + Double(i) * 1.9)
                    Circle().fill(.white).frame(width: stars[i].2, height: stars[i].2)
                        .position(x: stars[i].0, y: stars[i].1)
                        .opacity(ease(night, Double(i) / 14, Double(i) / 14 + 0.3) * twinkle)
                }
                Image(systemName: "moon.fill").font(.system(size: 78))
                    .foregroundStyle(LinearGradient(colors: [.white, Color(red: 1, green: 0.9, blue: 0.65)], startPoint: .top, endPoint: .bottom))
                    .shadow(color: .white.opacity(0.25 + 0.35 * night), radius: 14 + 18 * night)
                    .rotationEffect(.degrees(-10 + 10 * night))
                    .position(x: 150, y: 118 - 26 * night)
                HStack(spacing: 5) {
                    ForEach(0..<19, id: \.self) { i in
                        let wave = 0.35 + 0.65 * abs(sin(t * 3.4 + Double(i) * 0.75))
                        Capsule().fill(.white.opacity(0.35 + 0.5 * loud)).frame(width: 5, height: 5 + 46 * wave * loud)
                    }
                }
                .frame(height: 54)
                .position(x: 150, y: 218)
            }
            .frame(width: 300, height: 270)
            .clipShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
            .shadow(color: .black.opacity(0.35), radius: 24, y: 12)
        }
    }
}

/// A finger holds an episode, the menu opens, the episode is done.
struct EpisodeScene: View {
    let shown: Bool
    let tint: Color
    private let colors: [(Color, Color)] = [(.purple, .pink), (.blue, .teal), (.orange, .yellow)]

    var body: some View {
        SceneClock(shown: shown, length: 6, still: 2.6) { t in
            let finger = pulse(t, 0.6, 3.3), held = pulse(t, 0.9, 3.5), menu = pulse(t, 1.6, 3.5, soft: 0.25)
            let tapped = pulse(t, 2.8, 3.4, soft: 0.15), done = ease(t, 3.5, 3.8) * (1 - ease(t, 5.6, 6))
            ZStack {
                VStack(spacing: 8) {
                    ForEach(0..<3, id: \.self) { i in
                        let on = i == 1
                        HStack(spacing: 12) {
                            RoundedRectangle(cornerRadius: 10, style: .continuous).fill(cover(colors[i].0, colors[i].1)).frame(width: 48, height: 48)
                                .overlay(Image(systemName: "mic.fill").foregroundStyle(.white.opacity(0.9)))
                            VStack(alignment: .leading, spacing: 8) {
                                Capsule().fill(.white.opacity(on ? 0.8 - 0.4 * done : 0.7)).frame(width: [110, 128, 96][i], height: 8)
                                Capsule().fill(.white.opacity(0.18)).frame(width: 60, height: 6)
                            }
                            Spacer(minLength: 0)
                            Image(systemName: "checkmark.circle.fill").font(.system(size: 24)).foregroundStyle(tint)
                                .scaleEffect(i == 0 ? 1 : on ? 0.4 + 0.6 * done : 1).opacity(i == 0 ? 1 : on ? done : 0)
                        }
                        .padding(10)
                        .background(Color.white.opacity(on ? 0.04 + 0.12 * held : 0.04), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                        .scaleEffect(on ? 1 + 0.04 * held : 1 - 0.03 * held)
                        .opacity(on ? 1 : 1 - 0.5 * held)
                    }
                }
                .scenePanel(padding: 14)
                Label("Mark as finished", systemImage: "checkmark.circle")
                    .font(.system(size: 14, weight: .semibold)).lineLimit(1)
                    .padding(.horizontal, 16).padding(.vertical, 13)
                    .background(tapped > 0.5 ? AnyShapeStyle(tint) : AnyShapeStyle(.regularMaterial), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .shadow(color: .black.opacity(0.4), radius: 16, y: 8)
                    .scaleEffect(0.5 + 0.5 * menu, anchor: .top).opacity(menu)
                    .offset(y: 66)
                Circle().fill(.white.opacity(0.35)).overlay(Circle().stroke(.white.opacity(0.7), lineWidth: 1.5))
                    .frame(width: 40, height: 40)
                    .scaleEffect(1.25 - 0.3 * held - 0.15 * tapped).opacity(finger)
                    .offset(x: 40, y: 4 + 68 * ease(t, 2.1, 2.7))
            }
        }
    }
}

/// The story: the line at the top fills, and the year rolls on.
struct YearsScene: View {
    let shown: Bool
    private let years = [1994, 2004, 2013, 2021]
    private let looks: [(Color, Color)] = [(.orange, .pink), (.purple, .indigo), (.teal, .blue), (.pink, .purple)]

    var body: some View {
        SceneClock(shown: shown, length: 8, still: 3) { t in
            let i = min(3, Int(t / 2)), local = t - Double(i) * 2
            let comes = ease(local, 0, 0.45), goes = ease(local, 1.7, 2)
            ZStack {
                ForEach(0..<4, id: \.self) { k in
                    cover(looks[k].0, looks[k].1).opacity(k == i ? 1 : k == (i + 1) % 4 ? goes : 0).zIndex(k == i ? 0 : 1)
                }
                VStack(spacing: 0) {
                    HStack(spacing: 5) {
                        ForEach(0..<4, id: \.self) { k in
                            Capsule().fill(.white.opacity(0.3)).frame(height: 4)
                                .overlay(alignment: .leading) {
                                    GeometryReader { g in Capsule().fill(.white).frame(width: g.size.width * (k < i ? 1 : k == i ? local / 2 : 0)) }
                                }
                        }
                    }
                    Spacer()
                    Text(verbatim: String(years[i])).font(.system(size: 62, weight: .black, design: .rounded)).monospacedDigit()
                        .foregroundStyle(.white)
                        .offset(y: 34 * (1 - comes) - 34 * goes).opacity(comes * (1 - goes))
                    HStack(spacing: 10) {
                        ForEach(0..<3, id: \.self) { k in
                            let pop = ease(local, 0.2 + Double(k) * 0.12, 0.6 + Double(k) * 0.12)
                            RoundedRectangle(cornerRadius: 10, style: .continuous).fill(.white.opacity(0.28)).frame(width: 52, height: 52)
                                .overlay(Image(systemName: "music.note").foregroundStyle(.white))
                                .scaleEffect(0.5 + 0.5 * pop).rotationEffect(.degrees((1 - pop) * 16 + Double(k - 1) * 5)).opacity(pop * (1 - goes))
                        }
                    }
                    .padding(.top, 14)
                    Spacer()
                }
                .padding(16)
                .zIndex(2)
            }
            .frame(width: 216, height: 290)
            .clipShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
            .shadow(color: looks[i].1.opacity(0.5), radius: 26, y: 10)
        }
    }
}

/// Months ticked on the phone appear on the computer, and the other way round.
struct MonthsScene: View {
    let shown: Bool
    let tint: Color
    /// When each month lights up on the side it was chosen; the other side follows 0.9 s later
    private let picks: [(month: Int, at: Double, phone: Bool)] = [(11, 0.5, true), (0, 1, true), (5, 3.2, false)]

    var body: some View {
        SceneClock(shown: shown, length: 6.5, still: 5) { t in
            let out = 1 - ease(t, 6, 6.5)
            HStack(alignment: .center, spacing: 0) {
                VStack(spacing: 0) {
                    grid(t, phone: true, cell: 15, columns: 3).opacity(0.3 + 0.7 * out)
                }
                .frame(width: 84, height: 156)
                .background(Color.panel, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(.white.opacity(0.35), lineWidth: 2.5))
                ZStack {
                    HStack(spacing: 5) { ForEach(0..<4, id: \.self) { _ in Circle().fill(.white.opacity(0.2)).frame(width: 4, height: 4) } }
                    ForEach(0..<picks.count, id: \.self) { i in
                        let p = picks[i], way = ease(t, p.at + 0.2, p.at + 0.9)
                        Circle().fill(tint).frame(width: 12, height: 12).shadow(color: tint, radius: 8)
                            .offset(x: (p.phone ? 1 : -1) * (-26 + 52 * way)).opacity(way > 0 && way < 1 ? 1 : 0)
                    }
                    Image(systemName: "lock.fill").font(.system(size: 12)).foregroundStyle(Color.subtle).offset(y: -20)
                }
                .frame(width: 58)
                VStack(spacing: 0) {
                    grid(t, phone: false, cell: 19, columns: 4).opacity(0.3 + 0.7 * out)
                        .frame(width: 142, height: 98)
                        .background(Color.panel, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(.white.opacity(0.35), lineWidth: 2.5))
                    Capsule().fill(.white.opacity(0.35)).frame(width: 162, height: 7).padding(.top, 3)
                }
            }
            .frame(width: 310)
        }
    }

    private func grid(_ t: Double, phone: Bool, cell: CGFloat, columns: Int) -> some View {
        VStack(spacing: 6) {
            ForEach(0..<(12 / columns), id: \.self) { row in
                HStack(spacing: 6) {
                    ForEach(0..<columns, id: \.self) { column in
                        let month = row * columns + column
                        let pick = picks.first { $0.month == month }
                        let at = pick.map { $0.phone == phone ? $0.at : $0.at + 0.9 }
                        let on = at.map { ease(t, $0, $0 + 0.25) } ?? 0
                        RoundedRectangle(cornerRadius: 5, style: .continuous).fill(.white.opacity(0.13))
                            .overlay(RoundedRectangle(cornerRadius: 5, style: .continuous).fill(tint).opacity(on))
                            .frame(width: cell, height: cell)
                            .scaleEffect(1 + 0.3 * sin(.pi * on))
                    }
                }
            }
        }
    }
}

/// The time machine: stars rush past while the years run back, then the year stands still.
struct JourneyScene: View {
    let shown: Bool
    private static let stars = (0..<70).map { i in (angle: Double(i) * 2.399, at: Double((i * 37) % 70) / 70) }

    var body: some View {
        SceneClock(shown: shown, length: 7, still: 5) { t in
            let way = ease(t, 0.8, 3.6), rush = pulse(t, 0.8, 3.7, soft: 0.6), there = ease(t, 3.5, 3.9)
            let hue = 0.76 + way * 0.11, glow = Color(hue: hue, saturation: 0.75, brightness: 1)
            ZStack {
                Color(red: 0.03, green: 0.02, blue: 0.09)
                RadialGradient(colors: [glow.opacity(0.4), .clear], center: .center, startRadius: 0, endRadius: 170)
                Canvas { g, size in
                    for s in Self.stars {
                        let far = (s.at + t * 0.03 + way * 3).truncatingRemainder(dividingBy: 1), r = far * far * 210
                        func at(_ r: Double) -> CGPoint { CGPoint(x: size.width / 2 + cos(s.angle) * r, y: size.height / 2 + sin(s.angle) * r) }
                        var path = Path()
                        path.move(to: at(r))
                        path.addLine(to: at(r + 1 + rush * far * 34))
                        g.stroke(path, with: .color(.white.opacity(0.2 + far * 0.8)), style: .init(lineWidth: 0.6 + far * 1.4, lineCap: .round))
                    }
                }
                Text(String(Int((2027 - way * 40).rounded())))
                    .font(.system(size: 86, weight: .black)).monospacedDigit().tracking(-3)
                    .foregroundStyle(LinearGradient(colors: [.white, .white, glow], startPoint: .top, endPoint: .bottom))
                    .shadow(color: glow.opacity(0.8), radius: 18)
                    .scaleEffect(1 - rush * 0.14 + there * 0.06)
            }
            .frame(width: 300, height: 230)
            .clipShape(RoundedRectangle(cornerRadius: 26))
        }
    }
}

/// Cards that fan out covers where there was only a symbol.
struct CoversScene: View {
    let shown: Bool

    var body: some View {
        SceneClock(shown: shown, length: 6, still: 3) { t in
            HStack(spacing: 16) {
                card("shuffle", 0.62, [(.orange, .red), (.teal, .blue), (.pink, .purple)], pulse(t, 0.7, 5.6, soft: 0.7))
                card("heart.fill", 0.92, [(.mint, .teal), (.yellow, .orange), (.indigo, .purple)], pulse(t, 1.2, 5.8, soft: 0.7))
            }
        }
    }

    private func card(_ icon: String, _ hue: Double, _ looks: [(Color, Color)], _ open: Double) -> some View {
        ZStack {
            LinearGradient(colors: [Color(hue: hue, saturation: 0.62, brightness: 0.82), Color(hue: hue, saturation: 0.8, brightness: 0.3)],
                           startPoint: .topLeading, endPoint: .bottomTrailing)
            Image(systemName: icon).font(.system(size: 44, weight: .semibold)).foregroundStyle(.white).opacity(1 - open)
            ForEach([2, 1, 0], id: \.self) { i in
                let side: Double = i == 0 ? 0 : i == 1 ? -1 : 1
                RoundedRectangle(cornerRadius: 8).fill(cover(looks[i].0, looks[i].1))
                    .frame(width: i == 0 ? 72 : 58, height: i == 0 ? 72 : 58)
                    .shadow(color: .black.opacity(0.4), radius: 6, y: 3)
                    .rotationEffect(.degrees(side * 13 * open)).offset(x: side * 36 * open, y: i == 0 ? 0 : 4)
                    .scaleEffect(0.6 + open * 0.4).opacity(open)
            }
        }
        .frame(width: 142, height: 142)
        .clipShape(RoundedRectangle(cornerRadius: 18))
    }
}

/// The logo, with a symbol for everything new floating around it.
struct WelcomeScene: View {
    let shown: Bool
    let items: [AppRelease.Item]
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation(paused: !shown || reduceMotion)) { context in
            let t = reduceMotion ? 0 : context.date.timeIntervalSinceReferenceDate
            ZStack {
                ForEach(0..<2, id: \.self) { i in
                    Circle().stroke(Color.accent.opacity(0.16 - Double(i) * 0.07), lineWidth: 1.5).frame(width: CGFloat(190 + i * 80))
                }
                ForEach(Array(items.enumerated()), id: \.element.id) { i, item in
                    let angle = Double(i) / Double(max(1, items.count)) * 2 * .pi + t * 0.16 - .pi / 2
                    let radius = shown ? 122 + 5 * sin(t * 1.3 + Double(i) * 1.7) : 20
                    Image(systemName: item.icon).font(.system(size: 19, weight: .semibold)).foregroundStyle(.white)
                        .frame(width: 46, height: 46)
                        .background(item.color.gradient, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .shadow(color: item.color.opacity(0.5), radius: 10, y: 4)
                        .scaleEffect(shown ? 1 : 0.3).opacity(shown ? 1 : 0)
                        .offset(x: cos(angle) * radius, y: sin(angle) * radius)
                        .animation(.spring(duration: 0.8, bounce: 0.35).delay(Double(i) * 0.06), value: shown)
                }
                TonaloLogo(size: 112)
                    .scaleEffect(shown ? 1 : 0.86)
                    .animation(.spring(duration: 0.6, bounce: 0.3), value: shown)
            }
            .frame(width: 310, height: 300)
        }
        .accessibilityHidden(true)
    }
}
