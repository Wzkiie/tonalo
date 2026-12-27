import AVFoundation
import MediaPlayer
import Observation
import SwiftUI
import UIKit

/// Plays one audiobook or podcast episode from Audiobookshelf. While it plays, it owns the lock screen; the music queue
/// waits untouched in PlayerModel – nothing of this reaches Navidrome (no scrobbles, no saved queue).
@MainActor
@Observable
final class BookPlayer {
    static let rates: [Float] = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5]

    @ObservationIgnored weak var app: AppModel?
    private(set) var item: ABSItem?
    private(set) var episode: ABSEpisode?
    private(set) var session: ABSSession?
    private(set) var isPlaying = false
    private(set) var isLoading = false
    private(set) var position: Double = 0
    /// Decoded ahead of time, see `prepareCover`.
    private(set) var cover: UIImage?
    private(set) var coverTint: Color?
    @ObservationIgnored private var coverFor: String?
    var lastError: String?
    var rate = UserDefaults.standard.object(forKey: "book.rate") as? Float ?? 1 {
        didSet {
            if applyingRemote { return }
            // Playing on the TV: the speed is the TV's, and this phone's own stays as it was
            if tvName != nil { app?.tv.command("bookRate", ["rate": Double(rate)]); return }
            if ratePerBook, let id = item?.id { Self.keepRate(rate, for: id) } else { standardRate = rate }
            player.defaultRate = rate
            if isPlaying { player.rate = rate }
            updateNowPlaying()
        }
    }
    /// The speed of everything that has none of its own.
    var standardRate = BookPlayer.storedRate {
        didSet { UserDefaults.standard.set(standardRate, forKey: "book.rate") }
    }
    private static var storedRate: Float { UserDefaults.standard.object(forKey: "book.rate") as? Float ?? 1 }
    /// Every book and podcast remembers its own speed.
    var ratePerBook = UserDefaults.standard.bool(forKey: "book.ratePerBook") {
        didSet { UserDefaults.standard.set(ratePerBook, forKey: "book.ratePerBook"); applyRate() }
    }
    private static let ratesKey = "book.rates"
    private static func keepRate(_ rate: Float, for id: String) {
        var all = UserDefaults.standard.dictionary(forKey: ratesKey) ?? [:]
        all[id] = rate
        UserDefaults.standard.set(all, forKey: ratesKey)
    }
    /// The speed that belongs to what plays here now.
    private func applyRate() {
        guard tvName == nil else { return }
        let own = ratePerBook ? item.flatMap { UserDefaults.standard.dictionary(forKey: Self.ratesKey)?[$0.id] as? NSNumber }?.floatValue : nil
        applyingRemote = true // shown and used, not stored again
        rate = own ?? standardRate
        applyingRemote = false
        player.defaultRate = rate
        if isPlaying { player.rate = rate }
    }
    /// Seconds to go back when listening goes on after a break, 0 for none.
    var rewind = UserDefaults.standard.integer(forKey: "book.rewind") {
        didSet { UserDefaults.standard.set(rewind, forKey: "book.rewind") }
    }
    static let rewindChoices = [0, 5, 10, 15, 30]
    /// How long a break has to be for that.
    private static let longBreak: TimeInterval = 30
    /// The next episode of a podcast starts by itself.
    var playsNextEpisode = UserDefaults.standard.bool(forKey: "book.nextEpisode") {
        didSet { UserDefaults.standard.set(playsNextEpisode, forKey: "book.nextEpisode") }
    }
    /// Minutes one tap on the moon sets, 0: the tap opens the choices.
    var usualSleep = UserDefaults.standard.integer(forKey: "book.usualSleep") {
        didSet { UserDefaults.standard.set(usualSleep, forKey: "book.usualSleep") }
    }
    static let sleepChoices = [15, 30, 45, 60, 90]
    /// The sleep timer turns the sound down before it stops.
    var sleepFades = UserDefaults.standard.object(forKey: "book.sleepFades") as? Bool ?? true {
        didSet { UserDefaults.standard.set(sleepFades, forKey: "book.sleepFades"); if !sleepFades { player.volume = 1 } }
    }
    /// How far the skip buttons jump, in seconds.
    var skipBack = BookPlayer.storedSkip("book.skipBack", default: 15) {
        didSet { UserDefaults.standard.set(skipBack, forKey: "book.skipBack"); MPRemoteCommandCenter.shared().skipBackwardCommand.preferredIntervals = [NSNumber(value: skipBack)] }
    }
    var skipForward = BookPlayer.storedSkip("book.skipForward", default: 30) {
        didSet { UserDefaults.standard.set(skipForward, forKey: "book.skipForward"); MPRemoteCommandCenter.shared().skipForwardCommand.preferredIntervals = [NSNumber(value: skipForward)] }
    }
    /// Each of these has its own symbol with the number in it.
    static let skipChoices = [10, 15, 30, 45, 60]
    private static func storedSkip(_ key: String, default fallback: Int) -> Int {
        let saved = UserDefaults.standard.integer(forKey: key)
        return skipChoices.contains(saved) ? saved : fallback
    }
    /// Sleep timer: when it stops, or at the end of the chapter.
    private(set) var sleepAt: Date?
    private(set) var sleepAtChapterEnd = false
    /// Where the chapter ends that the sleep timer waits for. Fixed once known: right before its end the next one already counts as current.
    @ObservationIgnored private var sleepChapterEnd: Double?

    /// The TV that plays this book instead of this phone (its name): the player here shows and controls what plays there.
    private(set) var tvName: String?
    @ObservationIgnored private var tvBook: TVLink.Book?
    /// When the TV's last report counts from (ms since 1970, this phone's clock).
    @ObservationIgnored private var tvAt: Double = 0
    @ObservationIgnored private var tvClock: Timer?
    @ObservationIgnored private var tvLoad: Task<Void, Never>?
    @ObservationIgnored private var handoff: Task<Void, Never>?
    @ObservationIgnored private var applyingRemote = false

    @ObservationIgnored private let player = AVPlayer()
    @ObservationIgnored private var trackIndex = 0
    @ObservationIgnored private var timeObserver: Any?
    @ObservationIgnored private var statusObservation: NSKeyValueObservation?
    @ObservationIgnored private var itemObservation: NSKeyValueObservation?
    @ObservationIgnored private var listened: Double = 0
    /// Played or moved here since the last report. Without it there is nothing to say, and an old position
    /// would undo what was heard on another device meanwhile.
    @ObservationIgnored private var moved = false
    /// Where playback last went on after ending too early.
    @ObservationIgnored private var resumedAt: Double?
    @ObservationIgnored private var lastTick: Date?
    @ObservationIgnored private var lastSync = Date()
    @ObservationIgnored private var lastNowPlaying = Date.distantPast
    @ObservationIgnored private var artwork: UIImage?
    /// What was tried since the sound last ran cleanly, see `failed`.
    private struct Recovery {
        var tries = 0, skips = 0
        /// Where it first went wrong
        var spot: Double?
    }
    @ObservationIgnored private var recovery = Recovery()
    /// Seconds played without trouble since the last one.
    @ObservationIgnored private var clean: Double = 0
    /// The server converts what plays, because this iPhone couldn't read the files.
    @ObservationIgnored private var converting = false
    /// When it was paused; nil while it plays.
    @ObservationIgnored private var pausedAt: Date?
    /// Paused on purpose: a stream that breaks now must not start by itself.
    @ObservationIgnored private var wantsPause = false
    @ObservationIgnored private var starting: Task<Void, Never>?
    /// A downloaded book plays from its files. With a connection the server also gets a session, for its listening stats.
    @ObservationIgnored private var serverSession: String?

    private var library: AudiobookLibrary? { app?.books }
    var isActive: Bool { session != nil || isLoading }
    var duration: Double { session?.duration ?? 0 }
    var title: String { episode?.title ?? session?.displayTitle ?? item?.title ?? "" }
    var creator: String { item?.title != title ? (item?.title ?? "") : (session?.displayAuthor ?? item?.creator ?? "") }
    var chapters: [ABSChapter] { session?.chapters ?? [] }
    var chapterIndex: Int? { chapters.lastIndex { $0.start <= position + 0.5 } }
    var chapter: ABSChapter? { chapterIndex.map { chapters[$0] } }

    init() {
        #if DEBUG
        // Test hook: -demoSilent plays without sound
        if ProcessInfo.processInfo.arguments.contains("-demoSilent") { player.isMuted = true }
        #endif
        timeObserver = player.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 600), queue: .main) { [weak self] time in
            MainActor.assumeIsolated { self?.tick(time.seconds) }
        }
        statusObservation = player.observe(\.timeControlStatus) { [weak self] p, _ in
            let playing = p.timeControlStatus != .paused
            Task { @MainActor in self?.playStateChanged(playing) }
        }
        NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: nil, queue: .main) { [weak self] note in
            MainActor.assumeIsolated {
                guard let self, (note.object as? AVPlayerItem) === self.player.currentItem else { return }
                self.trackEnded()
            }
        }
        // A stream that ran out and then lost its connection says so only this way
        NotificationCenter.default.addObserver(forName: AVPlayerItem.failedToPlayToEndTimeNotification, object: nil, queue: .main) { [weak self] note in
            let error = note.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? Error
            MainActor.assumeIsolated {
                guard let self, let failed = note.object as? AVPlayerItem, failed === self.player.currentItem, failed.status != .failed else { return }
                self.failed(error)
            }
        }
        // The app may not get another chance to report where it stopped
        NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.sync() }
        }
        setupRemoteCommands()
    }

    // MARK: Start and stop

    /// Continues where the server says it stopped, or at `at` (a chapter).
    func play(_ item: ABSItem, episode: ABSEpisode? = nil, at: Double? = nil) {
        if app?.jukeboxHost.running == true {
            app?.notify(String(localized: "Stop the Jukebox to listen to an audiobook."))
            return
        }
        let episode = episode ?? item.recentEpisode
        // The TV is where books play right now: it gets this one, from the server's position unless a spot was given
        if tvName != nil, let tv = app?.tv {
            if self.item?.id == item.id, self.episode?.id == episode?.id {
                if let at { seek(to: at) }
                if !isPlaying { toggle() }
            } else {
                tv.playBook(item: item.id, episode: episode?.id, position: at)
            }
            return
        }
        if self.item?.id == item.id, self.episode?.id == episode?.id, session != nil {
            if let at { seek(to: at) }
            if !isPlaying { toggle() }
            return
        }
        close()
        app?.player.pauseForBook()
        self.item = item
        self.episode = episode
        isLoading = true
        lastError = nil
        recovery = Recovery()
        converting = false
        artwork = nil
        applyRate()
        starting = Task { [weak self] in await self?.open(item: item.id, episode: episode?.id, at: at, autoplay: true) }
    }

    private func open(item: String, episode: String?, at: Double?, autoplay: Bool, convert: Bool = false) async {
        guard let library else { return }
        let saved = library.progress[ABSProgress.key(item, episode)]?.currentTime ?? 0
        if !convert, let local = library.downloads.localSession(item: item, episode: episode, position: saved) {
            begin(local, itemId: item, at: at, autoplay: autoplay)
            attachServerSession(item: item, episode: episode, local: local.id)
            return
        }
        do {
            let new = try await library.startSession(item: item, episode: episode, convert: convert)
            guard !Task.isCancelled, self.item?.id == item else {
                try? await library.closeSession(new.id)
                return
            }
            converting = convert
            begin(new, itemId: item, at: at, autoplay: autoplay)
        } catch {
            guard !Task.isCancelled else { return }
            // The connection went away in the middle of a book: give it a moment
            if session != nil, recovery.tries > 0 {
                if Self.isNetwork(error), waitAndReopen() { return }
                giveUp(Self.isNetwork(error) ? Self.connectionLost : nil)
                return
            }
            isLoading = false
            lastError = error.userMessage
            if let message = error.userMessage { app?.notify(message) }
            // A book that was already playing stays, paused at its spot: play tries again
            if session != nil { player.pause(); return }
            self.item = nil
            self.episode = nil
        }
    }

    private func begin(_ new: ABSSession, itemId: String, at: Double?, autoplay: Bool) {
        session = new
        isLoading = false
        var start = at ?? new.currentTime
        // Finished earlier: starting it again means from the beginning
        if start >= new.duration - 5 { start = 0 }
        if at == nil { start = max(0, start - Double(rewind)) }
        position = start
        lastSync = Date()
        if let item, let library { library.noteListening(item, episode: episode, currentTime: start, duration: new.duration) } // shows up at once
        try? AVAudioSession.sharedInstance().setActive(true)
        configureCommands(active: true)
        loadArtwork(itemId)
        loadTrack(containing: start, autoplay: autoplay)
    }

    private func attachServerSession(item: String, episode: String?, local: String) {
        guard let library else { return }
        Task { [weak self] in
            guard let new = try? await library.startSession(item: item, episode: episode) else { return }
            if self?.session?.id == local { self?.serverSession = new.id }
            else { try? await library.closeSession(new.id) }
        }
    }

    /// Stops and reports the final position. Also when music starts playing.
    func close() {
        // The TV keeps playing; this phone only lets go of it (the stop button asks the TV to stop: see `stop`)
        if tvName != nil { endRemote(); return }
        starting?.cancel()
        starting = nil
        pausedAt = nil
        wantsPause = false
        let wasActive = session != nil
        if let s = session { report(s, close: true) }
        player.pause()
        player.replaceCurrentItem(with: nil)
        itemObservation = nil
        session = nil
        serverSession = nil
        item = nil
        episode = nil
        isLoading = false
        isPlaying = false
        position = 0
        lastTick = nil
        listened = 0
        cancelSleep()
        if wasActive {
            configureCommands(active: false)
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            app?.player.bookEnded()
        }
    }

    /// The stop button: ends the book wherever it plays.
    func stop() {
        if tvName != nil { app?.tv.command("bookStop") }
        close()
    }

    // MARK: Files

    /// A book can be many files; all times here count from the start of the whole book.
    private func loadTrack(containing time: Double, autoplay: Bool) {
        guard let s = session else { return }
        let tracks = s.audioTracks
        guard let i = tracks.lastIndex(where: { $0.startOffset <= time + 0.01 }) ?? tracks.indices.first else { return }
        let asset: AVURLAsset
        if s.isLocal {
            guard let file = library?.downloads.localFile(item: s.libraryItemId, episode: s.episodeId, index: tracks[i].index) else { return }
            asset = AVURLAsset(url: file)
        } else {
            // Converted: a stream under the session's own address, which needs no login either
            let path = converting ? tracks[i].contentUrl.flatMap { $0.hasPrefix("/hls/") ? $0 : nil } : nil
            guard let server = library?.server, let url = URL(string: server.url + (path ?? "/public/session/\(s.id)/track/\(tracks[i].index)")) else { return }
            // The session id in the address is the permission, so no login token ends up in it.
            // Custom headers (e.g. Cloudflare Access) also have to reach the audio itself.
            asset = AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": server.httpHeaders])
        }
        trackIndex = i
        let new = AVPlayerItem(asset: asset)
        new.audioTimePitchAlgorithm = .timeDomain // speech at another speed keeps its pitch
        itemObservation = new.observe(\.status) { [weak self] item, _ in
            guard item.status == .failed else { return }
            let error = item.error
            Task { @MainActor in
                guard let self, item === self.player.currentItem else { return } // replaced meanwhile
                self.failed(error)
            }
        }
        player.replaceCurrentItem(with: new)
        let offset = time - tracks[i].startOffset
        if offset > 0.5 { player.seek(to: CMTime(seconds: offset, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) }
        player.defaultRate = rate
        if autoplay { player.play() }
        updateNowPlaying()
    }

    /// Gets the big cover and its color ready while the small player is showing: decoding them only
    /// when the big player opens would make it stutter on the way up.
    func prepareCover() async {
        guard let id = item?.id, coverFor != id, let library else { return }
        coverFor = id
        cover = nil
        coverTint = nil
        guard let image = await library.coverImage(id, width: 900) else { coverFor = nil; return }
        let ready = await image.byPreparingForDisplay() ?? image
        let tint = await Task.detached { ready.averageColor }.value
        guard item?.id == id else { return }
        cover = ready
        coverTint = tint
    }

    /// The address of the server changed: go on from the new one. A book on this iPhone doesn't care.
    func addressChanged() {
        guard let s = session, !s.isLocal, player.currentItem != nil else { return }
        loadTrack(containing: position, autoplay: isPlaying)
    }

    // MARK: When something breaks

    /// The sound stopped with an error. In this order: the same spot again with a new session (the server forgets one after
    /// a while), a few more tries if it is the connection, past the spot if the file is damaged there, and at last the
    /// server's converted version. Twenty clean seconds later all of that is available again.
    private func failed(_ error: Error?) {
        guard session != nil, item != nil, tvName == nil, !isLoading else { return } // one broken stream can report twice
        // Paused by hand, or by iOS for a call or because the headphones went off: it must not start by itself.
        // The play button loads it again
        guard !wantsPause else { return }
        if recovery.spot == nil, let pausedAt, Date().timeIntervalSince(pausedAt) > 3 { return }
        #if DEBUG
        NSLog("Book: failed at %.1f, tries %d, skips %d, %@", position, recovery.tries, recovery.skips, String(describing: error))
        #endif
        clean = 0
        if recovery.spot == nil { recovery.spot = position }
        sync() // nothing heard gets lost if it doesn't go on
        if recovery.tries == 0 { reopen(at: position, after: 0); return }
        if Self.isNetwork(error) || converting {
            if !waitAndReopen() { giveUp(Self.isNetwork(error) ? Self.connectionLost : nil) }
            return
        }
        if !Self.isFormat(error), skipDamage() { return }
        if !converting, library?.server != nil {
            converting = true
            recovery.tries = 0
            // The server starts converting at the position it knows: tell it the spot first
            position = recovery.spot ?? position
            moved = true
            sync()
            reopen(at: position, after: 0.5)
            return
        }
        giveUp(nil)
    }

    private func reopen(at: Double, after seconds: Double) {
        guard let item, let s = session else { return }
        recovery.tries += 1
        isLoading = true
        let episodeId = s.episodeId, convert = converting
        // The converted stream needs a moment before its first pieces are there: load it again, a new one would start over
        let reload = convert && recovery.tries <= 3 && s.audioTracks.first?.contentUrl?.hasPrefix("/hls/") == true
        // Without sound the app would be put to sleep in the middle of waiting
        let background = UIApplication.shared.beginBackgroundTask(withName: "Audiobook")
        starting?.cancel()
        starting = Task { [weak self] in
            if seconds > 0 { try? await Task.sleep(for: .seconds(seconds)) }
            if !Task.isCancelled {
                if reload, let self { self.isLoading = false; self.loadTrack(containing: at, autoplay: true) }
                else { await self?.open(item: item.id, episode: episodeId, at: at, autoplay: true, convert: convert) }
            }
            if background != .invalid { UIApplication.shared.endBackgroundTask(background) }
        }
    }

    /// Two, five and ten seconds; false when that is used up.
    private func waitAndReopen() -> Bool {
        let waits = [2.0, 5, 10]
        guard recovery.tries >= 1, recovery.tries <= waits.count else { return false }
        reopen(at: position, after: waits[recovery.tries - 1])
        return true
    }

    /// On behind a damaged spot, a little further each time; false when that didn't help either.
    private func skipDamage() -> Bool {
        let steps = [5.0, 15, 30]
        guard let s = session, recovery.skips < steps.count else { return false }
        let target = position + steps[recovery.skips]
        guard target < s.duration - 5 else { return false }
        if recovery.skips == 0 { app?.notify(String(localized: "The file is damaged at \(Self.clock(recovery.spot ?? position)). Skipping that part.")) }
        recovery.skips += 1
        position = target
        moved = true
        loadTrack(containing: target, autoplay: true)
        return true
    }

    private func giveUp(_ message: String?) {
        player.pause()
        wantsPause = true
        isLoading = false
        let text = message ?? String(localized: "The file can't be played from \(Self.clock(recovery.spot ?? position)) on. It may be damaged.")
        if message == nil {
            // Back to where it went wrong, not behind it. The next try starts with the files themselves again
            if let spot = recovery.spot { position = spot; moved = true }
            converting = false
        }
        lastError = text
        app?.notify(text)
        updateNowPlaying()
    }

    private static var connectionLost: String { String(localized: "The connection to the server broke off. Tap play to go on.") }

    private static func clock(_ seconds: Double) -> String {
        Duration.seconds(seconds.rounded()).formatted(.time(pattern: seconds >= 3600 ? .hourMinuteSecond : .minuteSecond))
    }

    private static func chain(_ error: Error?) -> [NSError] {
        var all: [NSError] = [], next = error as NSError?
        while let e = next, all.count < 5 { all.append(e); next = e.userInfo[NSUnderlyingErrorKey] as? NSError }
        return all
    }
    private static func isNetwork(_ error: Error?) -> Bool {
        chain(error).contains { $0.domain == NSURLErrorDomain && ![NSURLErrorCancelled, NSURLErrorFileDoesNotExist].contains($0.code) }
    }
    /// Not one spot, but the whole file is something iOS doesn't know.
    private static func isFormat(_ error: Error?) -> Bool {
        let codes: [AVError.Code] = [.fileFormatNotRecognized, .fileFailedToParse, .decoderNotFound, .operationNotSupportedForAsset, .contentIsNotAuthorized]
        return chain(error).contains { e in e.domain == NSURLErrorDomain && e.code == NSURLErrorFileDoesNotExist || e.domain == AVFoundationErrorDomain && (codes.contains { $0.rawValue == e.code } || e.code == -11849) } // -11849: it is no sound at all, a web page for example
    }

    /// Whatever is being tried after an error stops: the listener wants something else.
    private func stopRecovering() {
        starting?.cancel()
        starting = nil
        isLoading = false
        recovery = Recovery()
    }

    private func trackEnded() {
        guard let s = session else { return }
        // Well before the end of the file: the stream broke off. Go on from there, once per spot (a length that is
        // simply wrong ends at the same spot again)
        let track = s.audioTracks[trackIndex]
        if !s.isLocal, track.startOffset + track.duration - position > 10, resumedAt.map({ position > $0 + 5 }) ?? true {
            resumedAt = position
            loadTrack(containing: position, autoplay: true)
            return
        }
        // Ended there twice, although the file itself says a good deal more follows: it is damaged. Without this a book would count
        // as finished. Less than a minute is left out: iOS drops damaged parts of an MP3 by itself, which then ends early.
        let nothingBehind = recovery.skips >= 3 && clean < 1 && trackIndex + 1 < s.audioTracks.count
        if !nothingBehind, let length = player.currentItem?.duration.seconds, length.isFinite, track.startOffset + min(length, track.duration) - position > 60 {
            recovery.tries = max(1, recovery.tries)
            failed(AVError(.decodeFailed))
            return
        }
        if trackIndex + 1 < s.audioTracks.count {
            let next = s.audioTracks[trackIndex + 1]
            // The chapter the sleep timer waits for ends with this file
            let sleep = sleepAtChapterEnd && sleepChapterEnd.map { abs($0 - next.startOffset) < 2 } == true
            position = next.startOffset
            moved = true
            loadTrack(containing: next.startOffset, autoplay: !sleep)
            if sleep { sleepFired() }
        } else {
            finished(s)
        }
    }

    /// The end of a book or episode.
    private func finished(_ s: ABSSession) {
        position = s.duration
        moved = true
        let podcast = playsNextEpisode && !sleepAtChapterEnd ? item : nil, last = episode, sleep = sleepAt
        let background = UIApplication.shared.beginBackgroundTask(withName: "Next episode")
        close()
        library?.downloads.removeFinished(item: s.libraryItemId, episode: s.episodeId)
        Task { [weak self] in
            await self?.library?.load(force: true)
            if let podcast, let last, let self, let next = await self.episode(after: last, of: podcast), !self.isActive,
               self.app?.player.isPlaying != true {
                self.play(next.item, episode: next.episode)
                self.sleepAt = sleep
            }
            if background != .invalid { UIApplication.shared.endBackgroundTask(background) }
        }
    }

    /// The one that came out next and isn't finished yet.
    private func episode(after last: ABSEpisode, of podcast: ABSItem) async -> (item: ABSItem, episode: ABSEpisode)? {
        guard let library else { return nil }
        let full = (try? await library.item(podcast.id)) ?? podcast // without a connection what is known, for downloads
        let later = (full.media.episodes ?? []).filter { ($0.publishedAt ?? 0) > (last.publishedAt ?? 0) && $0.id != last.id }
            .sorted { ($0.publishedAt ?? 0) < ($1.publishedAt ?? 0) }
        return later.first { library.progress[ABSProgress.key(podcast.id, $0.id)]?.isFinished != true }.map { (full, $0) }
    }

    // MARK: Controls

    func toggle() {
        guard session != nil else { return }
        if tvName != nil {
            // Shown at once, the TV's report follows
            let now = Date().timeIntervalSince1970 * 1000
            tvBook?.position = position
            tvAt = now
            tvBook?.playing = !isPlaying
            isPlaying.toggle()
            app?.tv.command("bookPlayPause", ["playing": isPlaying])
            return
        }
        if isLoading, recovery.tries > 0 { // still trying after an error: the button stops that
            stopRecovering()
            wantsPause = true
            player.pause()
            return
        }
        if isPlaying {
            wantsPause = true
            player.pause()
            sync()
        } else {
            wantsPause = false
            app?.player.pauseForBook()
            try? AVAudioSession.sharedInstance().setActive(true)
            if rewind > 0, let pausedAt, Date().timeIntervalSince(pausedAt) >= Self.longBreak { seek(to: position - Double(rewind)) }
            if lastError != nil { // given up on: start over with a new session, the old one may be gone or a converted one
                recovery = Recovery()
                lastError = nil
                reopen(at: position, after: 0)
            } else if player.currentItem == nil || player.currentItem?.status == .failed {
                recovery = Recovery()
                loadTrack(containing: position, autoplay: true)
            } else {
                player.play()
            }
        }
    }

    func seek(to time: Double) {
        guard let s = session else { return }
        let target = max(0, min(time, s.duration - 1))
        if tvName != nil {
            tvBook?.position = target
            tvAt = Date().timeIntervalSince1970 * 1000
            position = target
            app?.tv.command("bookSeek", ["position": target])
            return
        }
        position = target
        moved = true
        sleepChapterEnd = nil // the chapter it is now
        if isLoading, recovery.tries > 0 { // away from the spot that made trouble
            stopRecovering()
            loadTrack(containing: target, autoplay: true)
            return
        }
        let track = s.audioTracks[trackIndex]
        if target >= track.startOffset, target < track.startOffset + track.duration, player.currentItem != nil {
            player.seek(to: CMTime(seconds: target - track.startOffset, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
        } else {
            loadTrack(containing: target, autoplay: isPlaying)
        }
        updateNowPlaying()
    }

    func skip(_ seconds: Double) { seek(to: position + seconds) }

    func nextChapter() {
        guard let i = chapterIndex, i + 1 < chapters.count else { return }
        seek(to: chapters[i + 1].start)
    }

    /// Back to the start of this chapter; right after its start, to the one before.
    func previousChapter() {
        guard let i = chapterIndex else { return seek(to: 0) }
        seek(to: position - chapters[i].start > 5 || i == 0 ? chapters[i].start : chapters[i - 1].start)
    }

    func setSleep(minutes: Int) {
        if tvName != nil { app?.tv.command("bookSleep", ["minutes": minutes]) }
        sleepAt = Date().addingTimeInterval(Double(minutes) * 60); sleepAtChapterEnd = false
    }
    func setSleepAtChapterEnd() {
        if tvName != nil { app?.tv.command("bookSleep", ["mode": "chapter"]) }
        sleepAtChapterEnd = true; sleepChapterEnd = nil; sleepAt = nil
    }
    func cancelSleep() {
        if tvName != nil { app?.tv.command("bookSleep", ["minutes": 0]) }
        sleepAt = nil; sleepAtChapterEnd = false
        player.volume = 1
    }

    // MARK: Clock

    private func playStateChanged(_ playing: Bool) {
        guard playing != isPlaying else { return }
        isPlaying = playing
        lastTick = playing ? Date() : nil
        pausedAt = playing ? nil : Date()
        updateNowPlaying()
    }

    private func tick(_ seconds: Double) {
        guard let s = session, player.currentItem != nil, seconds.isFinite, !isLoading else { return }
        let now = Date()
        if player.timeControlStatus == .playing {
            if let lastTick {
                listened += now.timeIntervalSince(lastTick)
                clean += now.timeIntervalSince(lastTick)
                if clean >= 20, recovery.spot != nil { recovery = Recovery() }
            }
            lastTick = now
            moved = true
            position = s.audioTracks[trackIndex].startOffset + seconds
            if listened > 0, now.timeIntervalSince(lastSync) >= 15 { sync() }
            if now.timeIntervalSince(lastNowPlaying) >= 5 { updateNowPlaying() }
        } else {
            lastTick = nil
        }
        if let sleepAt, now >= sleepAt { sleepFired() }
        if sleepAtChapterEnd, isPlaying {
            if sleepChapterEnd == nil { sleepChapterEnd = chapter?.end }
            if let end = sleepChapterEnd, position >= end - 0.6 { sleepFired() }
        }
        fade(now)
    }

    /// Quieter during the last twenty seconds of the sleep timer; at the end of a chapter only the last five, it is still being told.
    private func fade(_ now: Date) {
        guard sleepFades, isPlaying else { return }
        var left = 1.0
        if let sleepAt { left = sleepAt.timeIntervalSince(now) / 20 }
        else if sleepAtChapterEnd, let end = sleepChapterEnd { left = (end - position) / Double(max(0.5, rate)) / 5 }
        let volume = Float(max(0.05, min(1, left)))
        if player.volume != volume { player.volume = volume }
    }

    private func sleepFired() {
        wantsPause = true
        player.pause()
        cancelSleep()
        sync()
    }

    func sync() {
        if tvName != nil { return } // the TV reports to the server
        if moved, let session { report(session, close: false) }
    }

    /// Sends the position; what couldn't be sent is added to the next report. Allowed to finish in the background.
    private func report(_ s: ABSSession, close: Bool) {
        guard let library else { return }
        // Both belong to the account it was heard with, which may no longer be the open one when the answer comes
        let server = library.server, account = app?.currentId
        guard moved else {
            // Not played since the last report: end the session, but don't send the old position again
            if close, let id = serverSession ?? (s.isLocal ? nil : s.id) {
                Task {
                    try? await library.closeSession(id, on: server)
                    // It may have gone on elsewhere meanwhile: show that position
                    if library.app?.currentId == account { await library.load(force: true) }
                }
            }
            return
        }
        moved = false
        let amount = listened
        let at = position
        listened = 0
        lastSync = Date()
        if let item { library.noteListening(item, episode: episode, currentTime: at, duration: s.duration) }
        if s.isLocal, serverSession == nil {
            library.saveProgress(item: s.libraryItemId, episode: s.episodeId, currentTime: at, duration: s.duration)
            return
        }
        let id = serverSession ?? s.id
        let background = UIApplication.shared.beginBackgroundTask(withName: "Audiobook progress")
        Task { [weak self] in
            do {
                try await library.syncSession(id, currentTime: at, timeListened: amount, duration: s.duration, close: close, on: server)
                if library.app?.currentId == account { library.reached(item: s.libraryItemId, episode: s.episodeId) }
            } catch {
                library.saveProgress(item: s.libraryItemId, episode: s.episodeId, currentTime: at, duration: s.duration, account: account)
                if !close { self?.listened += amount }
            }
            // "Continue listening" and the progress bars show the new position
            if close, library.app?.currentId == account { await library.load(force: true) }
            if background != .invalid { UIApplication.shared.endBackgroundTask(background) }
        }
    }

    // MARK: On the TV

    /// News from the TV about a book playing there. `started`: it just began – then it takes over and this phone goes quiet.
    func tvUpdate(_ s: TVLink.State, book b: TVLink.Book, name: String, started: Bool) {
        guard let id = b.id else { return }
        if tvName == nil {
            guard started else { return }
            // The TV has the sound now: a book here would only keep the lock screen, music here would play over it
            if session != nil { close() }
            app?.player.pauseForBook()
            handoff?.cancel()
            tvName = name
            lastError = nil
            tvClock = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
                MainActor.assumeIsolated { self?.tvTick() }
            }
            configureCommands(active: true)
        }
        tvBook = b
        // From here on the report is on this phone's clock: the TV's or computer's clock may be off
        let now = Date().timeIntervalSince1970 * 1000
        tvAt = now - (s.sent.flatMap { sent in s.at.map { max(0, sent - $0) } } ?? 0)
        if let r = b.rate, Float(r) != rate { applyingRemote = true; rate = Float(r); applyingRemote = false }
        if let left = b.sleep {
            sleepAtChapterEnd = left < 0
            sleepAt = left > 0 ? Date().addingTimeInterval(left / 1000) : nil
        }
        let different = item?.id != id || episode?.id != b.episode
        if different { showRemote(id: id, b) }
        else if let old = session, old.duration != (b.duration ?? old.duration) || old.displayTitle != b.title {
            session = Self.remoteSession(id: id, b, chapters: old.chapters ?? [])
        }
        tvTick()
        if let item { library?.noteListening(item, episode: episode, currentTime: position, duration: duration) }
    }

    /// A stand-in until the real item arrives from the server (with the chapters).
    private func showRemote(id: String, _ b: TVLink.Book) {
        let podcast = b.episode != nil
        let stub: [String: Any] = ["id": id, "mediaType": podcast ? "podcast" : "book",
                                   "media": ["metadata": ["title": podcast ? (b.author ?? "") : (b.title ?? ""), "authorName": podcast ? "" : (b.author ?? "")],
                                             "duration": b.duration ?? 0]]
        item = (try? JSONSerialization.data(withJSONObject: stub)).flatMap { try? JSONDecoder().decode(ABSItem.self, from: $0) }
        episode = nil
        session = Self.remoteSession(id: id, b, chapters: [])
        isLoading = false
        cover = nil
        coverTint = nil
        coverFor = nil
        artwork = nil
        loadArtwork(id)
        // The big player's .task doesn't fire again for the same book: fetch the cover right here
        Task { [weak self] in await self?.prepareCover() }
        tvLoad?.cancel()
        tvLoad = Task { [weak self] in
            guard let full = try? await self?.library?.item(id), !Task.isCancelled, let self, self.tvName != nil, self.item?.id == id,
                  let b = self.tvBook else { return }
            self.item = full
            self.episode = b.episode.flatMap { e in full.media.episodes?.first { $0.id == e } }
            self.session = Self.remoteSession(id: id, b, chapters: full.media.chapters ?? [])
            self.updateNowPlaying()
        }
    }

    private static func remoteSession(id: String, _ b: TVLink.Book, chapters: [ABSChapter]) -> ABSSession {
        ABSSession(id: "tv-" + id, libraryItemId: id, episodeId: b.episode, displayTitle: b.title, displayAuthor: b.author,
                   duration: b.duration ?? 0, currentTime: b.position ?? 0, chapters: chapters, audioTracks: [])
    }

    /// The position counts on from the TV's last report, like a clock – the TV only reports now and then.
    private func tvTick() {
        guard let b = tvBook else { return }
        let since = b.playing == true ? max(0, (Date().timeIntervalSince1970 * 1000 - tvAt) / 1000) * (b.rate ?? 1) : 0
        let p = (b.position ?? 0) + since
        let total = session?.duration ?? 0
        position = total > 0 ? min(p, total) : p
        isPlaying = b.playing == true
        isLoading = b.loading == true
        if Date().timeIntervalSince(lastNowPlaying) >= 5 { updateNowPlaying() }
    }

    /// The TV went away (switched off, app closed): nothing of the book is left here – the server has where it stopped.
    func tvGone() {
        guard tvName != nil else { return }
        endRemote()
    }

    private func endRemote() {
        tvClock?.invalidate()
        tvClock = nil
        tvLoad?.cancel()
        tvName = nil
        tvBook = nil
        applyingRemote = true
        rate = standardRate
        applyingRemote = false
        sleepAt = nil
        sleepAtChapterEnd = false
        session = nil
        item = nil
        episode = nil
        isPlaying = false
        isLoading = false
        position = 0
        configureCommands(active: false)
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        app?.player.bookEnded()
    }

    /// "Play on iPhone": the TV stops, the book goes on here from the same spot.
    func continueHere() {
        guard tvName != nil, let item else { return }
        let ep = episode, at = position
        app?.tv.command("bookStop")
        endRemote()
        play(item, episode: ep, at: at)
    }

    /// The other way round: the book playing here goes on on the own TV, from the same spot. The TV takes over once it
    /// reports playing; if it never does, this phone goes on by itself instead of sitting there silent.
    func playOnTV() {
        guard tvName == nil, let tv = app?.tv, let name = tv.ownBooks, let item, session != nil else { return }
        let at = position
        tv.playBook(item: item.id, episode: episode?.id, position: at)
        guard isPlaying else { return }
        player.pause()
        sync()
        handoff?.cancel()
        handoff = Task { [weak self] in
            try? await Task.sleep(for: .seconds(12))
            guard !Task.isCancelled, let self, self.tvName == nil, self.session != nil, !self.isPlaying else { return }
            self.app?.notify(String(localized: "\(name) didn't start the audiobook – playing here again."))
            self.toggle()
        }
    }

    // MARK: Lock screen

    private func loadArtwork(_ itemId: String) {
        guard let library, let url = library.coverURL(itemId, width: 600), let server = library.server else { return }
        let headers = server.authorized
        Task { [weak self] in
            let image = await ImageLoader.shared.image(url, headers: headers)
            guard let self, self.item?.id == itemId else { return }
            self.artwork = image
            self.updateNowPlaying()
        }
    }

    func updateNowPlaying() {
        guard session != nil else { return }
        lastNowPlaying = Date()
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: chapter?.title ?? title,
            MPMediaItemPropertyArtist: chapter != nil ? title : creator,
            MPMediaItemPropertyAlbumTitle: creator,
            MPMediaItemPropertyPlaybackDuration: duration,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: position,
            MPNowPlayingInfoPropertyPlaybackRate: (tvName != nil ? isPlaying : player.timeControlStatus == .playing) ? Double(rate) : 0.0,
            MPNowPlayingInfoPropertyDefaultPlaybackRate: Double(rate),
        ]
        if let artwork {
            info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: artwork.size) { _ in artwork }
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    /// Play, pause and the position bar come in through PlayerModel, which hands them over while a book runs.
    private func setupRemoteCommands() {
        let c = MPRemoteCommandCenter.shared()
        c.skipForwardCommand.preferredIntervals = [NSNumber(value: skipForward)]
        c.skipBackwardCommand.preferredIntervals = [NSNumber(value: skipBack)]
        c.skipForwardCommand.isEnabled = false
        c.skipBackwardCommand.isEnabled = false
        c.changePlaybackRateCommand.isEnabled = false
        c.changePlaybackRateCommand.supportedPlaybackRates = Self.rates.map { NSNumber(value: $0) }
        c.skipForwardCommand.addTarget { [weak self] _ in MainActor.assumeIsolated { if let self { self.skip(Double(self.skipForward)) } }; return .success }
        c.skipBackwardCommand.addTarget { [weak self] _ in MainActor.assumeIsolated { if let self { self.skip(-Double(self.skipBack)) } }; return .success }
        c.changePlaybackRateCommand.addTarget { [weak self] e in
            guard let e = e as? MPChangePlaybackRateCommandEvent else { return .commandFailed }
            MainActor.assumeIsolated { self?.rate = e.playbackRate }
            return .success
        }
    }

    /// A book has skip buttons and a speed; shuffle, repeat, the heart and next song only make sense for music.
    private func configureCommands(active: Bool) {
        let c = MPRemoteCommandCenter.shared()
        c.skipForwardCommand.isEnabled = active
        c.skipBackwardCommand.isEnabled = active
        c.changePlaybackRateCommand.isEnabled = active
        c.nextTrackCommand.isEnabled = !active
        c.previousTrackCommand.isEnabled = !active
        c.changeShuffleModeCommand.isEnabled = !active
        c.changeRepeatModeCommand.isEnabled = !active
        c.likeCommand.isEnabled = !active
    }
}
