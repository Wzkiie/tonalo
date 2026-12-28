import SwiftUI

/// The time machine: pick a year or decade, travel there, hear only songs from it.
struct TimeMachineView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.ui) private var ui
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var calm

    @State private var years: [TimeStop] = []
    @State private var decades = false
    /// Where the drum stands, in stops: between two of them while a finger turns it.
    @State private var turn = 0.0
    @State private var grabbed: Double?
    /// The stop whose covers are shown: follows once the drum rests, so years rushing past load nothing.
    @State private var resting: TimeStop?
    @State private var loading = true
    @State private var error: String?
    @State private var phase = Phase.choosing
    @State private var number = 0
    @State private var journey: Task<Void, Never>?
    @State private var sky = StarSky()

    private enum Phase { case choosing, travelling, arrived }

    private var stops: [TimeStop] { decades ? TimeMachine.decades(years) : years }
    private var index: Int { min(max(Int(turn.rounded()), 0), max(stops.count - 1, 0)) }
    private var stop: TimeStop? { stops.indices.contains(index) ? stops[index] : nil }
    private var chosen: Int? { stop?.from }
    /// Each decade has its color, the same ones as on the computer.
    private var hue: Double {
        guard let stop else { return 0.6 }
        return ([1950: 38, 1960: 22, 1970: 45, 1980: 312, 1990: 172, 2000: 205, 2010: 248, 2020: 275][stop.from / 10 * 10] ?? 30) / 360
    }
    private var glow: Color { Color(hue: hue, saturation: 0.75, brightness: 1) }
    private var second: Color { Color(hue: (hue + 0.15).truncatingRemainder(dividingBy: 1), saturation: 0.7, brightness: 1) }
    private var ink: LinearGradient { LinearGradient(colors: [.white, .white, glow, second], startPoint: .top, endPoint: .bottom) }

    var body: some View {
        GeometryReader { geo in
            ZStack {
                background
                if phase == .choosing, let resting { FloatingCovers(ids: Array(resting.covers.prefix(4)), calm: calm).id(resting.name).transition(.opacity) }
                if phase != .choosing, !calm, let stop { FlyingCovers(ids: stop.covers, size: geo.size).opacity(phase == .arrived ? 0 : 1) }
                if phase == .choosing { choosing(geo.size).transition(.opacity) } else { flight(geo.size).transition(.opacity) }
                closeButton
            }
            .animation(.easeInOut(duration: 0.35), value: phase)
            .animation(.easeInOut(duration: 0.4), value: resting)
        }
        .environment(\.colorScheme, .dark)
        .statusBarHidden(phase != .choosing)
        .sensoryFeedback(.selection, trigger: chosen)
        .sensoryFeedback(.success, trigger: phase) { _, new in new == .arrived }
        .task { await load() }
        .task(id: stop) { if (try? await Task.sleep(for: .milliseconds(180))) != nil { resting = stop } }
        // Closed on the way: the music doesn't start afterwards
        .onDisappear { journey?.cancel() }
    }

    private var background: some View {
        ZStack {
            Color(red: 0.015, green: 0.015, blue: 0.04)
            RadialGradient(colors: [glow.opacity(0.34), .clear], center: .init(x: 0.5, y: 0.42), startRadius: 0, endRadius: 340)
            RadialGradient(colors: [second.opacity(0.26), .clear], center: .init(x: 0.5, y: 1.1), startRadius: 0, endRadius: 420)
            TimelineView(.animation(paused: calm)) { time in
                Canvas { g, size in sky.draw(&g, size, time.date, speed: phase == .travelling ? 26 : phase == .arrived ? 0.4 : 1) }
            }
            .accessibilityHidden(true)
        }
        .ignoresSafeArea()
    }

    private var closeButton: some View {
        Button { if phase == .choosing { dismiss() } else { turnBack() } } label: {
            Image(systemName: "xmark").font(.system(size: 15, weight: .bold)).foregroundStyle(.white)
                .frame(width: 36, height: 36).background(Circle().fill(.white.opacity(0.14)))
                .frame(width: 52, height: 52).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(phase == .choosing ? Text("Close") : Text("Cancel"))
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
        .padding(.trailing, 8)
    }

    // MARK: Choosing

    private func choosing(_ size: CGSize) -> some View {
        VStack(spacing: 0) {
            Text("Time machine").font(.system(size: 15, weight: .bold)).textCase(.uppercase).tracking(6)
                .foregroundStyle(Color(hue: hue, saturation: 0.4, brightness: 1))
                .padding(.top, 16)
            Spacer(minLength: 12)
            if stops.isEmpty {
                LoadState(loading: loading, error: error) { await load() }
                if !loading, error == nil { Text("Your library has no release years.").foregroundStyle(.secondary).multilineTextAlignment(.center).padding(30) }
            } else {
                HStack(spacing: 4) {
                    mode("Years", on: false)
                    mode("Decades", on: true)
                }
                .padding(4).background(Capsule().fill(.white.opacity(0.1)))
                wheel(size)
                Capsule().fill(LinearGradient(colors: [.clear, glow, .clear], startPoint: .leading, endPoint: .trailing))
                    .frame(width: size.width * 0.7, height: 2).shadow(color: glow, radius: 14)
                Text("\(stop?.songs ?? 0) songs").font(.system(size: 16, weight: .medium)).foregroundStyle(.white.opacity(0.75))
                    .contentTransition(.numericText()).padding(.top, 22)
                line.padding(.top, 20)
                Button(action: travel) {
                    Text("Start the journey").font(.system(size: 18, weight: .heavy)).foregroundStyle(.black)
                        .padding(.horizontal, 36).frame(height: 56)
                        .background(Capsule().fill(LinearGradient(colors: [glow, second], startPoint: .leading, endPoint: .trailing)))
                        .shadow(color: glow.opacity(0.5), radius: 20)
                }
                .buttonStyle(.plain).padding(.top, 28)
            }
            Spacer(minLength: 12)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func mode(_ title: LocalizedStringKey, on: Bool) -> some View {
        Button { setDecades(on) } label: {
            Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(decades == on ? .black : .white)
                .padding(.horizontal, 18).frame(height: 36).background(Capsule().fill(decades == on ? .white : .clear)).contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(decades == on ? .isSelected : [])
    }

    /// The years stand on a drum, the chosen one in front.
    private func wheel(_ size: CGSize) -> some View {
        let width = min(size.width, 520), font = width * (decades ? 0.21 : 0.25), step = width * 0.42
        let list = stops, front = index
        return ZStack {
            ForEach(Array(list.enumerated()).filter { abs(Double($0.offset) - turn) < 7 }, id: \.element.id) { i, s in
                let d = Double(i) - turn, near = max(-1, min(1, d)), far = abs(d)
                Text(s.name).font(.system(size: font, weight: .black)).monospacedDigit().tracking(-font * 0.04).lineLimit(1).fixedSize()
                    .foregroundStyle(i == front ? AnyShapeStyle(ink) : AnyShapeStyle(.white.opacity(0.5)))
                    .shadow(color: i == front ? glow.opacity(0.7) : .clear, radius: 18)
                    .scaleEffect(1 - abs(near) * 0.45)
                    .rotation3DEffect(.degrees(near * -48), axis: (0, 1, 0), perspective: 0.6)
                    .opacity(max(0, 1 - far * 0.55))
                    .offset(x: (near * 0.47 + (d - near) * 0.24) * width)
                    .zIndex(-far)
            }
        }
        .frame(width: size.width, height: font * 1.9)
        .contentShape(Rectangle())
        .gesture(DragGesture(minimumDistance: 6)
            .onChanged { v in
                let from = grabbed ?? turn
                grabbed = from
                turn = min(max(from - v.translation.width / step, -0.35), Double(list.count) - 0.65)
            }
            .onEnded { v in
                let from = grabbed ?? turn
                grabbed = nil
                // A swipe carries on a little, five stops at most: far away years are quicker on the timeline
                let aim = from - v.predictedEndTranslation.width / step
                go(Int(min(max(aim, turn - 5), turn + 5).rounded()))
            })
        .simultaneousGesture(SpatialTapGesture().onEnded { tap in
            let x = tap.location.x - size.width / 2
            if abs(x) < width * 0.28 { travel() } else { go(index + (x > 0 ? 1 : -1)) }
        })
        .accessibilityElement()
        .accessibilityLabel(decades ? Text("Decades") : Text("Years"))
        .accessibilityValue(Text(stop?.name ?? ""))
        .accessibilityAdjustableAction { go(index + ($0 == .increment ? 1 : -1)) }
    }

    /// Timeline: one bar per stop, as high as it has songs. A finger runs along it.
    private var line: some View {
        let list = stops, most = max(list.map(\.songs).max() ?? 1, 1)
        return GeometryReader { geo in
            let slot = min(geo.size.width / CGFloat(max(list.count, 1)), 30), left = (geo.size.width - slot * CGFloat(list.count)) / 2
            HStack(alignment: .bottom, spacing: 0) {
                ForEach(list) { s in
                    RoundedRectangle(cornerRadius: 2).fill(s.from == chosen ? AnyShapeStyle(glow) : AnyShapeStyle(.white.opacity(0.25)))
                        .frame(height: 6 + (geo.size.height - 6) * CGFloat(s.songs) / CGFloat(most))
                        .padding(.horizontal, slot > 6 ? 1.5 : 0.5)
                        .frame(width: slot)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height, alignment: .bottom)
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0).onChanged { v in
                let i = min(max(Int((v.location.x - left) / slot), 0), list.count - 1)
                if i != index { withAnimation(.snappy(duration: 0.25)) { turn = Double(i) } }
            })
        }
        .frame(height: 60)
        .frame(maxWidth: 460)
        .padding(.horizontal, 32)
        .accessibilityHidden(true) // the drum above does the same
    }

    private func go(_ i: Int) {
        withAnimation(.snappy) { turn = Double(min(max(i, 0), max(stops.count - 1, 0))) }
    }

    private func setDecades(_ on: Bool) {
        guard on != decades else { return }
        let year = chosen ?? 0
        decades = on
        turn = Double((on ? stops.firstIndex { $0.from == year / 10 * 10 } : stops.firstIndex { $0.from >= year }) ?? 0)
    }

    private func load() async {
        if years.isEmpty { show(TimeMachine.known(app)) }
        loading = years.isEmpty; error = nil
        do {
            let fresh = try await TimeMachine.years(app)
            // Not under a finger or on the way; the next visit shows it
            if years.isEmpty || (phase == .choosing && grabbed == nil) { show(fresh) }
        } catch is CancellationError { return } catch { if years.isEmpty { self.error = error.localizedDescription } }
        loading = false
    }

    /// Newer years take the place of the known ones, the chosen one stays in front.
    private func show(_ new: [TimeStop]) {
        guard !new.isEmpty, new != years else { return }
        let before = years.isEmpty ? nil : chosen
        years = new
        turn = Double(before.flatMap { b in stops.firstIndex { $0.from >= b } } ?? stops.count / 2)
    }

    // MARK: The journey

    private func flight(_ size: CGSize) -> some View {
        VStack(spacing: 14) {
            Text("Welcome to").font(.system(size: 18, weight: .bold)).textCase(.uppercase).tracking(6).foregroundStyle(.white)
                .opacity(phase == .arrived ? 1 : 0)
            Text(phase == .arrived ? stop?.name ?? "" : String(number))
                .font(.system(size: min(size.width * 0.34, 200), weight: .black)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.5)
                .foregroundStyle(ink).shadow(color: glow.opacity(0.8), radius: 26)
                .scaleEffect(phase == .arrived || calm ? 1 : 0.86)
                .animation(.spring(duration: 0.5, bounce: 0.4), value: phase)
        }
        .padding(.horizontal, 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
    }

    private func travel() {
        guard phase == .choosing, let stop, let client = app.client else { return }
        let begin = Calendar.current.component(.year, from: Date()), length = calm ? 0.6 : 3.2
        number = begin
        phase = .travelling
        journey = Task {
            async let answer = client.randomSongs(150, from: stop.from, to: stop.to)
            do {
                let start = Date()
                while true {
                    let t = min(1, Date().timeIntervalSince(start) / length)
                    number = Int((Double(begin) + Double(stop.from - begin) * (1 - pow(1 - t, 3))).rounded())
                    if t >= 1 { break }
                    try await Task.sleep(for: .milliseconds(40))
                }
                phase = .arrived
                try await Task.sleep(for: .seconds(1.3))
                let songs = try await answer
                try Task.checkCancellation()
                guard !songs.isEmpty else { app.notify(String(localized: "No songs from this time.")); turnBack(); return }
                app.player.play(songs.shuffled(), context: TimeMachine.context(stop))
                dismiss()
                if !app.player.tvGuest { ui.nowPlaying() }
            } catch {
                // Turned back or closed: nothing to say
                guard !Task.isCancelled else { return }
                turnBack()
                self.app.notify(error.localizedDescription)
            }
        }
    }

    private func turnBack() {
        journey?.cancel()
        journey = nil
        phase = .choosing
    }
}

/// A sky of stars: drifting while choosing, streaks while travelling.
@MainActor private final class StarSky {
    private var stars = (0..<260).map { _ in (x: Double.random(in: -1...1), y: Double.random(in: -1...1), z: Double.random(in: 0.02...1)) }
    private var last: Date?
    private var now = 1.0

    func draw(_ g: inout GraphicsContext, _ size: CGSize, _ date: Date, speed: Double) {
        let dt = min(0.05, max(0, last.map { date.timeIntervalSince($0) } ?? 0.016))
        last = date
        now += (speed - now) * min(1, dt * 3)
        for i in stars.indices {
            stars[i].z -= dt * 0.035 * now
            if stars[i].z <= 0.02 { stars[i] = (.random(in: -1...1), .random(in: -1...1), 1) }
            let s = stars[i], tail = s.z + max(0, now - 1) * 0.0022 + 0.001
            func at(_ z: Double) -> CGPoint { CGPoint(x: size.width / 2 + s.x / z * size.width * 0.5, y: size.height / 2 + s.y / z * size.height * 0.4) }
            let p = at(s.z)
            guard p.x > -50, p.y > -50, p.x < size.width + 50, p.y < size.height + 50 else { continue }
            var path = Path()
            path.move(to: at(tail))
            path.addLine(to: CGPoint(x: p.x + 0.5, y: p.y))
            g.stroke(path, with: .color(.white.opacity(min(1, (1 - s.z) * 1.1))), style: .init(lineWidth: (1 - s.z) * 2 + 0.3, lineCap: .round))
        }
    }
}

/// Covers of the chosen year, drifting above and below the drum.
private struct FloatingCovers: View {
    let ids: [String]
    let calm: Bool
    @State private var up = false
    private static let places: [(x: Double, y: Double, turn: Double, size: Double)] = [(0.17, 0.15, -9, 0.22), (0.8, 0.19, 8, 0.2), (0.14, 0.9, 7, 0.18), (0.86, 0.88, -7, 0.21)]

    var body: some View {
        GeometryReader { geo in
            let side = min(geo.size.width, 520)
            ForEach(Array(ids.enumerated()), id: \.offset) { i, id in
                let p = Self.places[i]
                CoverView(id: id, corner: 10).frame(width: side * p.size, height: side * p.size)
                    .rotationEffect(.degrees(up ? p.turn * 0.5 : p.turn))
                    .shadow(color: .black.opacity(0.6), radius: 14, y: 10)
                    .position(x: geo.size.width * p.x, y: geo.size.height * p.y + (up ? 8 : -8))
                    .animation(calm ? nil : .easeInOut(duration: 3.5).repeatForever().delay(Double(i) * 0.6), value: up)
            }
        }
        .opacity(0.5)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .onAppear { if !calm { up = true } }
    }
}

/// Covers rushing past on the way.
private struct FlyingCovers: View {
    let ids: [String]
    let size: CGSize
    @State private var start = Date()

    var body: some View {
        TimelineView(.animation) { time in
            let t = time.date.timeIntervalSince(start)
            ZStack {
                ForEach(Array(ids.enumerated()), id: \.offset) { i, id in
                    let p = min(1, max(0, (t - Double(i) * 0.11) / 1.6)), way = p * p * p, angle = Double(i) * 2.4
                    CoverView(id: id, corner: 10).frame(width: 150, height: 150)
                        .scaleEffect(0.05 + way * 2).rotationEffect(.degrees(way * 18))
                        .offset(x: cos(angle) * size.width * 0.9 * way, y: sin(angle) * size.height * 0.62 * way)
                        .opacity(p <= 0 || p >= 1 ? 0 : min(1, p * 4) * (1 - way) * 0.9)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
