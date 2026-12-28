import AVFoundation
import MediaPlayer
import Observation
import UIKit

/// Playback, queue, lock screen controls and scrobbling. The queue is saved per account.
@MainActor
@Observable
final class PlayerModel {
    enum RepeatMode: String, Codable { case off, all, one }

    /// Where the queue came from, shown as "Playing from …" in the player.
    struct Context: Codable, Hashable {
        enum Kind: String, Codable { case album, playlist, artist, favorites, search, mix, downloads, radio, dj, history, timemachine }
        var kind: Kind
        var id: String?
        var name: String
    }

    @ObservationIgnored weak var app: AppModel?

    private(set) var queue: [Song] = []
    private(set) var index = -1
    /// The songs added with "play next", `queue[addedStart..<addedEnd]`: they line up behind each other, before the rest
    /// of the album or playlist. After going back to an earlier song they may lie further ahead.
    private var addedStart = 0
    private var addedEnd = 0
    private func inAdded(_ i: Int) -> Bool { i >= addedStart && i < addedEnd }
    /// How many songs added with "play next" are still ahead, right after the current one.
    var addedCount: Int { inAdded(index + 1) ? min(addedEnd, queue.count) - index - 1 : 0 }
    /// Goes up with every song or station that loads, so an answer that took long notices something else plays by now.
    @ObservationIgnored private var loads = 0
    /// Goes up when something new is started, not when a queue moves on.
    @ObservationIgnored private(set) var starts = 0
    private(set) var isPlaying = false
    private(set) var position: Double = 0
    private(set) var duration: Double = 0
    private(set) var shuffle = false
    private(set) var repeatMode: RepeatMode = .off
    private(set) var context: Context?
    var lastError: String?
    /// A radio station playing instead of the queue. The queue stays as it was and continues afterwards.
    private(set) var station: Station?
    /// What the station says it's playing, usually "Artist - Title". Not every station sends it.
    private(set) var stationTitle: String?

    var current: Song? { queue.indices.contains(index) ? queue[index] : nil }
    var upNext: [Song] { index + 1 < queue.count ? Array(queue[(index + 1)...]) : [] }

    @ObservationIgnored private var player = AVPlayer()
    /// ReplayGain volume of the current song and of the one fading out.
    @ObservationIgnored private var gain: Float = 1
    @ObservationIgnored private var fadingGain: Float = 1
    /// The previous song's player while it fades out during a crossfade.
    @ObservationIgnored private var fading: AVPlayer?
    @ObservationIgnored private var fadeTimer: Timer?
    @ObservationIgnored private var original: [Song]?
    @ObservationIgnored private var scrobbled = false
    /// Seconds really played of the current listen – a jump to the end of a song doesn't count as having heard it.
    @ObservationIgnored private var heard: Double = 0
    @ObservationIgnored private var lastClock: Double?
    @ObservationIgnored private var listenId: String?
    @ObservationIgnored private var artwork: UIImage?
    @ObservationIgnored private var timeObserver: Any?
    @ObservationIgnored private var statusObservation: NSKeyValueObservation?
    @ObservationIgnored private var itemObservation: NSKeyValueObservation?
    @ObservationIgnored private var errorStreak = 0
    /// Converted streams start at `timeOffset` when seeking (the server cuts them); the player's own clock starts at 0.
    @ObservationIgnored private var timeOffset: Double = 0
    @ObservationIgnored private var streamQuality: AudioQuality?
    /// What is playing, e.g. "FLAC" or "AAC 256" – shown small in the player.
    private(set) var qualityLabel: String?
    private(set) var playingDownload = false
    /// Playing a song that was loaded ahead: a file on the device, so a new server address doesn't matter.
    @ObservationIgnored private var playingPreloaded = false
    /// The TV that plays instead of this phone (its name): the player here shows and controls what plays there.
    private(set) var tvName: String?
    /// Joined someone's Jukebox as a guest: adding songs and skipping is all that goes there.
    private(set) var tvGuest = false
    @ObservationIgnored private var tvState: TVLink.State?
    /// Where the TV's queue window starts – song positions here count from it.
    @ObservationIgnored private var tvOffset = 0
    @ObservationIgnored private var tvClock: Timer?
    @ObservationIgnored private var tv: TVLink? { app?.tv }
    /// The song that already continued after its stream broke off, how often, and from where it last did (see `continueAfterBreak`).
    @ObservationIgnored private var resumedId: String?
    @ObservationIgnored private var resumeCount = 0
    @ObservationIgnored private var resumedFrom: Double = 0
    /// A song loaded part-way (not a converted stream): where it starts, until the player's clock got there.
    @ObservationIgnored private var startSeek: (to: Double, retried: Bool)?
    @ObservationIgnored private var stationArt: (name: String, image: UIImage)?
    @ObservationIgnored private let prefetcher = Prefetcher()
    /// Keeps a radio (and autoplay after the end of the queue) going with fitting songs.
    @ObservationIgnored let radio = SmartRadio()
    /// Picks sets with an AI model the listener set up – see `DJ`.
    let dj = DJ()
    /// The station list it was started from – next and previous switch stations.
    @ObservationIgnored private var stations: [Station] = []
    @ObservationIgnored private var stationLoad: Task<Void, Never>?
    @ObservationIgnored private var stationMetadata: StationMetadata?
    /// Where the queue's song was when the station started – `position` counts the station's time meanwhile.
    @ObservationIgnored private var queuePosition: Double = 0

    /// A queue another device (the TV, for example) left on the server, offered as "Continue listening".
    struct RemoteQueue: Equatable {
        var songs: [Song]
        var index: Int
        var position: Double
        var source: String
        var changed: String
        var changedDate: Date
        var song: Song { songs[index] }
    }
    private(set) var remoteOffer: RemoteQueue?

    /// Sleep timer: playback stops at this time, or at the end of the current song.
    private(set) var sleepAt: Date?
    private(set) var sleepAfterSong = false
    @ObservationIgnored private var sleepTask: Task<Void, Never>?
    /// The sleep timer is turning the volume down – no crossfade into the next song now.
    @ObservationIgnored private var fadingOut = false
    /// When this device last changed the queue or position – compared with the server's copy.
    @ObservationIgnored private var localChange = Date.distantPast
    @ObservationIgnored private var remoteSignature = ""
    @ObservationIgnored private var remoteSavedAt = Date.distantPast
    @ObservationIgnored private var remoteSave: Task<Void, Never>?
    /// A change (usually just the position) that was held back and hasn't reached the server yet.
    @ObservationIgnored private var unsynced = false

    init() {
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        observe(player)
        NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: nil, queue: .main) { [weak self] note in
            MainActor.assumeIsolated {
                guard let self, (note.object as? AVPlayerItem) === self.player.currentItem else { return }
                self.ended()
            }
        }
        // A stream that stalled and then lost its connection: the item stays "ready", only this tells (it'd sit there silently)
        NotificationCenter.default.addObserver(forName: AVPlayerItem.failedToPlayToEndTimeNotification, object: nil, queue: .main) { [weak self] note in
            MainActor.assumeIsolated {
                guard let self, (note.object as? AVPlayerItem) === self.player.currentItem else { return }
                self.handleFailure((note.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? Error)?.localizedDescription)
            }
        }
        NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            MainActor.assumeIsolated { self?.interruption(note) }
        }
        setupRemoteCommands()
        radio.player = self
        dj.player = self
    }

    /// A call, Siri or an alarm takes the audio: the system pauses by itself – and when it's over and iOS says playing may go on,
    /// the music (or the book) that was playing goes on. What the user paused before stays paused.
    @ObservationIgnored private var resumeAfterInterruption: (music: Bool, book: Bool) = (false, false)

    private func interruption(_ note: Notification) {
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt, let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        if type == .began {
            let book = app?.bookPlayer.isPlaying == true
            resumeAfterInterruption = (tvName == nil && !book && (isPlaying || player.timeControlStatus != .paused), book)
            return
        }
        let options = (note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt).map(AVAudioSession.InterruptionOptions.init(rawValue:))
        let resume = resumeAfterInterruption
        resumeAfterInterruption = (false, false)
        guard options?.contains(.shouldResume) == true else { return }
        if resume.book { if let b = app?.bookPlayer, !b.isPlaying { activateSession(); b.toggle() } }
        else if resume.music, tvName == nil, !isPlaying, player.currentItem != nil { activateSession(); player.play() }
    }

    /// Time and play state always come from the player of the current song.
    private func observe(_ p: AVPlayer) {
        timeObserver = p.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 600), queue: .main) { [weak self] t in
            MainActor.assumeIsolated { self?.tick(t.seconds) }
        }
        statusObservation = p.observe(\.timeControlStatus) { [weak self] p, _ in
            let playing = p.timeControlStatus != .paused
            Task { @MainActor in
                // While the TV plays, the state here is the TV's – the paused player here mustn't overwrite it
                guard let self, p === self.player, self.tvName == nil else { return }
                self.isPlaying = playing
                // Sound from the music wins: a book that is only paused must not keep the lock screen, the car or the watch
                if playing, let b = self.app?.bookPlayer, b.session != nil, !b.isPlaying { b.close() }
                self.updateNowPlaying()
            }
        }
    }

    // MARK: Queue

    func play(_ songs: [Song], from start: Int = 0, shuffled: Bool = false, context: Context? = nil) {
        guard !songs.isEmpty else { return }
        if tvGuest {
            // A guest adds to the Jukebox instead of replacing what plays: from the song tapped on, and no more
            // than 20 at once – a mix of 150 songs would bury what everyone else added
            let picked = shuffled ? songs.shuffled() : Array(songs[min(max(start, 0), songs.count - 1)...])
            tv?.add(Array(picked.prefix(20)), next: false)
            app?.notify(String(localized: "Added to the Jukebox"))
            return
        }
        starts += 1
        PlayHistory.note(context, account: app?.currentId)
        if tvName != nil { tv?.play(songs, from: start, shuffled: shuffled, context: context); return }
        self.context = context
        endSmart()
        if shuffled {
            original = songs
            addedEnd = 0; queue = songs.shuffled()
            index = 0
        } else {
            original = nil
            addedEnd = 0; queue = songs
            index = min(max(start, 0), songs.count - 1)
        }
        shuffle = shuffled
        errorStreak = 0
        load(autoplay: true)
    }

    /// Songs the server added between the playlist's own in a Smart Shuffle (shown with a mark in the queue).
    private(set) var smartIds: Set<String> = []
    /// Shuffle that lets a song from outside follow every two songs.
    private(set) var smart = false

    @ObservationIgnored private var smartTask: Task<Void, Never>?

    /// Asks the server for songs like a few from `songs`, all at once. Each answer is handed on as soon as it is in.
    private func similarStream(_ songs: [Song], known: Set<String>) -> AsyncStream<[Song]> {
        let client = app?.client
        let seeds = Array(songs.shuffled().prefix(6))
        return AsyncStream { out in
            let work = Task {
                guard let client else { out.finish(); return }
                var seen = known.union(songs.map(\.id))
                await withTaskGroup(of: [Song].self) { group in
                    for seed in seeds { group.addTask { await client.similarSongs(seed.id) } }
                    for await list in group {
                        let fresh = list.filter { seen.insert($0.id).inserted }
                        if !fresh.isEmpty { out.yield(fresh.shuffled()) }
                    }
                }
                out.finish()
            }
            out.onTermination = { _ in work.cancel() }
        }
    }

    @ObservationIgnored private var smartToken = UUID()

    /// Smart Shuffle is over: whatever queue replaces this one is not woven into any more.
    private func endSmart() {
        smartTask?.cancel(); smartTask = nil
        smartToken = UUID()
        smart = false
        smartIds = []
    }

    /// Smart Shuffle starts at once; the songs from outside are woven into what is still to come as the server answers.
    private func startSmart(from songs: [Song], known: Set<String>) {
        smartTask?.cancel()
        smartToken = UUID()
        let token = smartToken
        smart = true
        smartIds = []
        // The first answer alone could fill the whole queue with songs like one single song: each answer gets a share
        let share = max(2, (songs.count / 2 + 5) / 6)
        smartTask = Task { [weak self] in
            guard let self, !tvGuest else { return }
            var found = 0
            for await extra in similarStream(songs, known: known) {
                guard !Task.isCancelled, smart, smartToken == token, tvName == nil, !tvGuest else { return }
                found += extra.count
                weave(Array(extra.prefix(share)))
            }
            guard !Task.isCancelled, smart, smartToken == token else { return }
            if found < 2 {
                smart = false
                app?.notify(String(localized: "No similar songs found, plain shuffle"))
                persist()
            }
        }
    }

    /// Puts `extra` between the songs that are still to come: two of the list, then one from outside.
    private func weave(_ extra: [Song]) {
        guard tvName == nil, queue.indices.contains(index) else { return }
        let tail = Array(queue[(index + 1)...])
        let plain = tail.filter { !smartIds.contains($0.id) }
        let earlier = tail.filter { smartIds.contains($0.id) }
        smartIds.formUnion(extra.map(\.id))
        var more = (earlier + extra)[...]
        var rest = plain[...]
        var mixed: [Song] = []
        while !rest.isEmpty {
            for _ in 0..<2 { if let n = rest.popFirst() { mixed.append(n) } }
            if let e = more.popFirst() { mixed.append(e) }
        }
        // Songs from outside that found no place stay at the end rather than getting lost
        mixed.append(contentsOf: more.prefix(earlier.count))
        addedEnd = 0; queue = Array(queue[0...index]) + mixed
        persist()
        updateNowPlaying()
        if isPlaying { preload() }
    }

    /// Shuffle a playlist with Smart Shuffle: it plays at once, the songs from outside follow in the background.
    func smartShuffle(_ songs: [Song], context: Context? = nil) async {
        guard !songs.isEmpty else { return }
        play(songs, shuffled: true, context: context)
        guard tvName == nil, !tvGuest else { return }
        startSmart(from: songs, known: [])
    }

    /// The shuffle button in the player: off, shuffle, Smart Shuffle, off again.
    func cycleShuffle() async {
        if tvGuest || tvName != nil || station != nil { toggleShuffle(); return }
        guard current != nil else { return }
        if !shuffle || smart { toggleShuffle(); return }
        // Shuffle is on: from now on songs from outside come in between what is still to come
        startSmart(from: Array(queue[(index + 1)...]), known: Set(queue.map(\.id)))
    }

    /// Puts songs in the queue without starting playback.
    func cue(_ songs: [Song], context: Context? = nil) {
        guard !songs.isEmpty else { return }
        endSmart()
        addedEnd = 0; queue = songs; index = 0; position = 0; original = nil; shuffle = false
        self.context = context
        duration = Double(songs[0].duration ?? 0)
        persist()
    }

    /// True while this album/playlist/… is what the queue was started from.
    func isPlaying(from kind: Context.Kind, id: String?) -> Bool {
        isPlaying && isFrom(kind, id: id)
    }

    /// True while the queue (playing or paused) was started from this album/playlist/….
    func isFrom(_ kind: Context.Kind, id: String?) -> Bool {
        station == nil && !queue.isEmpty && context?.kind == kind && context?.id == id
    }

    func playNext(_ songs: [Song]) {
        if tvName != nil { addOnTV(songs, next: true); return }
        guard !queue.isEmpty else { return play(songs) }
        let at = min(inAdded(index + 1) ? addedEnd : index + 1, queue.count)
        if at == index + 1 { addedStart = at }
        queue.insert(contentsOf: songs, at: at)
        addedEnd = at + songs.count
        original?.append(contentsOf: songs)
        persist()
        if isPlaying { preload() }
    }

    func enqueue(_ songs: [Song]) {
        if tvName != nil { addOnTV(songs, next: false); return }
        guard !queue.isEmpty else { return play(songs) }
        queue.append(contentsOf: songs)
        original?.append(contentsOf: songs)
        persist()
        if isPlaying { preload() }
    }

    /// What a swipe to the right does, as set in Appearance: next in line or at the end. Says so when something plays.
    func swipeAdd(_ songs: [Song], app: AppModel) {
        let playing = current != nil
        let atEnd = Theme.shared.swipeAppends
        if atEnd { enqueue(songs) } else { playNext(songs) }
        // A Jukebox guest already got "Added to the Jukebox": the host decides where it goes
        if playing && !tvGuest { app.notify(atEnd ? String(localized: "Added to queue") : String(localized: "Plays next")) }
    }

    /// A guest adds no more than 20 songs at once, whichever way – the host and the TV hold to that too.
    private func addOnTV(_ songs: [Song], next: Bool) {
        tv?.add(tvGuest ? Array(songs.prefix(20)) : songs, next: next)
        if tvGuest { app?.notify(String(localized: "Added to the Jukebox")) }
    }

    /// Everything after the current song makes way for `songs` – the DJ changing its mind.
    func replaceUpNext(_ songs: [Song]) {
        // On the TV, the new set takes the place of what was queued there – not just added at the end
        if tvName != nil, !tvGuest, current != nil { return tv?.replaceUpNext(songs, dj: context?.kind == .dj) ?? () }
        guard tvName == nil, queue.indices.contains(index) else { return enqueue(songs) }
        // What the listener put in line with "Play Next" stays there, the DJ goes on after it
        let keep = index + 1 + addedCount
        if keep == index + 1 { addedEnd = 0 }
        queue.removeSubrange(keep...)
        queue.append(contentsOf: songs)
        original = nil
        shuffle = false
        endSmart()
        persist()
        if isPlaying { preload() }
    }

    /// The DJ takes over while a song plays: that song keeps playing, what came after it makes way for the DJ's set.
    func handToDJ(_ songs: [Song]) {
        if tvName != nil, !tvGuest, station == nil, current != nil { tv?.replaceUpNext(songs, dj: true); return }
        guard tvName == nil, station == nil, current != nil else { return }
        context = .init(kind: .dj, name: String(localized: "DJ"))
        replaceUpNext(songs)
    }

    /// The DJ's set stays in the queue as an ordinary mix – nothing is added to it any more.
    func releaseDJ(name: String) {
        guard context?.kind == .dj else { return }
        context = .init(kind: .mix, name: name)
        persist()
    }

    func jump(to i: Int) {
        guard queue.indices.contains(i) else { return }
        if tvGuest { return hostOnly() }
        if tvName != nil { tv?.command("jump", ["index": tvOffset + i]); return }
        index = i
        load(autoplay: true)
    }

    /// Drag and drop in the queue: positions count from the song after the current one.
    func moveUpNext(from source: IndexSet, to destination: Int) {
        guard tvName == nil else { return }
        let base = index + 1
        if !inAdded(base) { addedEnd = 0 } // added songs further ahead: they may be torn apart now
        queue.move(fromOffsets: IndexSet(source.map { $0 + base }), toOffset: destination + base)
        persist()
        if isPlaying { preload() }
    }

    func remove(at i: Int) {
        guard tvName == nil, queue.indices.contains(i), i != index else { return }
        let gone = queue.remove(at: i)
        if let k = original?.firstIndex(where: { $0.id == gone.id }) { original?.remove(at: k) } // or it would come back when shuffle goes off
        if i < index { index -= 1 }
        if i < addedEnd { addedEnd -= 1; if i < addedStart { addedStart -= 1 } }
        persist()
        if isPlaying { preload() }
    }

    func next(auto: Bool = false) {
        if tvName != nil { if !auto { tv?.command("next") }; return }
        if station != nil { if !auto { switchStation(by: 1) }; return }
        guard !queue.isEmpty else { return }
        if auto && sleepAfterSong { sleepAfterSong = false; player.pause(); persist(); syncToServer(force: true); return }
        if auto && repeatMode == .one {
            // Each round is a listen of its own
            scrobbled = false; heard = 0; lastClock = nil
            seek(to: 0); player.play(); return
        }
        // What the radio learns: played to the end, or skipped within the first 30 seconds
        if let cur = current {
            if auto { radio.listened(cur) } else if position < 30, context?.kind == .radio { radio.skipped(cur) }
            if context?.kind == .dj { if auto || position >= 30 { dj.listened(cur, liked: auto && position >= 30) } else { dj.skipped(cur) } }
        }
        if !auto, context?.kind == .dj, index == queue.count - 1, repeatMode != .all, dj.ready { dj.another(); return }
        guard let i = nextIndex(auto: auto) else {
            if auto, app?.autoplay == true { autoplay() } else { player.pause() }
            return
        }
        if i < index { addedEnd = 0 } // wrapped around with repeat: the added songs were all heard
        index = i
        load(autoplay: true)
    }

    /// The player reached the end of what it had. A stream that broke off, or a file loaded ahead that is
    /// incomplete, ends before the song does: continue from there instead of skipping (or, with
    /// repeat one, starting the song over).
    private func ended() {
        if continueAfterBreak() { return }
        next(auto: true)
    }

    /// Part-way through the song: not at its start, and more than a few seconds before its end.
    private var midSong: Bool { duration > 0 && position > 5 && duration - position > 10 }

    /// Continues the song at `position` after its stream ended early or failed (mobile data dropping out).
    /// As often as needed while it gets further each time – not when it's stuck at the same spot
    /// (no connection, or a file that really ends there), and at most 8 times per song.
    private func continueAfterBreak() -> Bool {
        guard let song = current, station == nil, !playingDownload, midSong, let client = app?.client else { return false }
        if resumedId != song.id { resumedId = song.id; resumeCount = 0 }
        guard resumeCount == 0 || (resumeCount < 8 && position > resumedFrom + 5) else { return false }
        resumeCount += 1
        resumedFrom = position
        if playingPreloaded {
            prefetcher.remove(account: client.account.id, song: song, quality: (app?.streamingQuality ?? .lossless).resolved(for: song))
        }
        load(autoplay: true, startAt: position) // the same listen: see load
        return true
    }

    /// The song that follows the current one, or nil at the end of the queue.
    private func nextIndex(auto: Bool) -> Int? {
        if index < queue.count - 1 { return index + 1 }
        return repeatMode == .all || !auto ? 0 : nil
    }

    func previous() {
        if tvGuest { return hostOnly() }
        if tvName != nil { tv?.command("prev"); return }
        if station != nil { switchStation(by: -1); return }
        guard !queue.isEmpty else { return }
        if position > 3 { seek(to: 0); return }
        index = index > 0 ? index - 1 : (repeatMode == .all ? queue.count - 1 : 0)
        load(autoplay: true)
    }

    func toggle() {
        if tvGuest { return hostOnly() }
        if tvName != nil {
            tv?.command("play-pause", ["playing": !isPlaying])
            isPlaying.toggle()
            tvState?.position = position
            tvState?.at = Date().timeIntervalSince1970 * 1000
            tvState?.playing = isPlaying
            return
        }
        if let station {
            // Live: after a pause it starts again from now, not from where it stopped
            if isPlaying { player.pause() } else { play(station, in: stations) }
            return
        }
        guard current != nil else { return }
        // Nothing loaded, or it failed to load (no connection): playing needs a fresh start
        if player.currentItem == nil || player.currentItem?.status == .failed { errorStreak = 0; load(autoplay: true, startAt: position); return }
        if isPlaying { endFade(); player.pause(); persist(); syncToServer(force: true) } else { app?.bookPlayer.close(); remoteOffer = nil; activateSession(); player.play(); preload() }
    }

    func seek(to seconds: Double) {
        guard station == nil else { return }
        if tvGuest { return hostOnly() }
        if tvName == nil, let b = app?.bookPlayer, b.session != nil, !b.isPlaying { b.close() } // a forgotten, paused book
        if tvName != nil {
            tv?.command("seek", ["position": seconds])
            position = max(0, seconds)
            tvState?.position = position
            tvState?.at = Date().timeIntervalSince1970 * 1000
            return
        }
        endFade()
        position = max(0, seconds)
        resumedId = nil // breaks are counted afresh from the new spot (also a new round with repeat one)
        startSeek = nil
        if streamQuality?.format != nil {
            // A converted stream has no file to jump around in: ask the server to start there instead
            load(autoplay: isPlaying, startAt: position)
            return
        }
        player.seek(to: CMTime(seconds: position, preferredTimescale: 600))
        updateNowPlaying()
    }

    func toggleShuffle() {
        if tvGuest { return hostOnly() }
        if tvName != nil { tv?.command("shuffle", ["on": !shuffle]); return }
        guard let cur = current else { return }
        if shuffle {
            // By id: the copy in the queue may have gotten a heart since, so it no longer equals the saved one.
            // After a restart the original order is gone (not saved): then shuffle just goes off and the queue stays as it is.
            if let original {
                addedEnd = 0; queue = original
                if let k = queue.firstIndex(where: { $0.id == cur.id }) {
                    index = k
                } else {
                    // A song from outside plays: it finishes first, then the list goes on from the start
                    queue.insert(cur, at: 0)
                    index = 0
                }
            }
            self.original = nil
            endSmart()
        } else {
            original = queue
            var rest = queue; rest.remove(at: index)
            addedEnd = 0; queue = [cur] + rest.shuffled()
            index = 0
        }
        shuffle.toggle()
        persist()
        updateNowPlaying()
    }

    func setShuffle(_ on: Bool) {
        if on != shuffle { toggleShuffle() }
    }

    func cycleRepeat() {
        setRepeat(repeatMode == .off ? .all : repeatMode == .all ? .one : .off)
    }

    func setRepeat(_ mode: RepeatMode) {
        if tvGuest { return hostOnly() }
        if tvName != nil { tv?.command("repeat", ["mode": mode.rawValue]); return }
        repeatMode = mode
        persist()
        updateNowPlaying()
    }

    func setStarred(_ song: Song, _ on: Bool) {
        if tvName != nil && !tvGuest { tv?.command("star", ["id": song.id, "on": on]) } // the heart on the TV
        if on { radio.liked(song) }
        for i in queue.indices where queue[i].id == song.id { queue[i].starred = on ? "1" : nil }
        if original != nil { for i in original!.indices where original![i].id == song.id { original![i].starred = on ? "1" : nil } }
        persist(sync: false) // not a change to the queue – mustn't replace what another device saved
        updateNowPlaying() // the heart on the lock screen
    }

    // MARK: Sleep timer

    func setSleepTimer(minutes: Int) {
        cancelSleepTimer()
        let end = Date().addingTimeInterval(TimeInterval(minutes * 60))
        sleepAt = end
        sleepTask = Task {
            try? await Task.sleep(until: .now + .seconds(end.timeIntervalSinceNow), clock: .continuous)
            guard !Task.isCancelled else { return }
            sleepAt = nil
            fadeOutAndPause()
        }
    }

    func sleepAtEndOfSong() {
        cancelSleepTimer()
        sleepAfterSong = true
    }

    func cancelSleepTimer() {
        sleepTask?.cancel()
        sleepTask = nil
        sleepAt = nil
        sleepAfterSong = false
    }

    /// Turns the volume down over a few seconds instead of stopping abruptly – nicer when falling asleep.
    private func fadeOutAndPause() {
        guard isPlaying else { return }
        if tvName != nil {
            // The phone is quiet anyway – it's the TV that should stop
            if !tvGuest { tv?.command("play-pause", ["playing": false]); isPlaying = false }
            return
        }
        endFade()
        fadingOut = true
        let start = Date(), from = gain
        fadeTimer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] timer in
            MainActor.assumeIsolated {
                guard let self else { return }
                let t = min(Date().timeIntervalSince(start) / 6, 1)
                self.player.volume = from * Float(1 - t)
                if t >= 1 {
                    timer.invalidate()
                    self.fadeTimer = nil
                    self.fadingOut = false
                    self.player.pause()
                    self.player.volume = self.gain
                    self.persist()
                    self.syncToServer(force: true)
                }
            }
        }
    }

    // MARK: Account switching

    /// Saves the current queue and empties the player, without touching the saved queue.
    func detach() {
        // While the TV played, the queue here is the TV's – this phone's own was saved when the TV took over
        let mirrored = tvName != nil
        endTV()
        if mirrored { queue = [] } else { persist() } // before the station is gone: its running time is not the song's position
        leaveStation()
        endFade()
        player.pause()
        player.replaceCurrentItem(with: nil)
        endSmart()
        addedEnd = 0; queue = []; index = -1; position = 0; duration = 0; original = nil; context = nil
        remoteOffer = nil; remoteSave?.cancel(); remoteSignature = ""; localChange = .distantPast; unsynced = false
        cancelSleepTimer()
        prefetcher.clear()
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }

    private struct Saved: Codable {
        var queue: [Song]; var index: Int; var position: Double; var repeatMode: RepeatMode; var shuffle: Bool; var context: Context?
        var changed: Date?
        /// When the position was saved – a song left half played days ago starts from the beginning.
        var savedAt: Date?
        /// Songs from outside of a Smart Shuffle, so they keep their mark after a restart.
        var smartIds: [String]?
    }

    /// When the position last really moved – adding songs to a paused queue doesn't make an old position fresh.
    @ObservationIgnored private var positionMovedAt: Date = .now
    @ObservationIgnored private var lastSavedPosition: Double = 0

    /// A song stopped in the middle goes on from there only for a while (a call, a short break), not after hours or days.
    static let resumeWindow: TimeInterval = 30 * 60

    private var storageKey: String? { app?.current.map { "queue." + $0.id.uuidString } }

    func restore() {
        guard let key = storageKey, let data = UserDefaults.standard.data(forKey: key),
              let s = try? JSONDecoder().decode(Saved.self, from: data) else { return }
        endSmart()
        addedEnd = 0; queue = s.queue
        smartIds = Set(s.smartIds ?? []) // the marks come back; whether it still weaves does not
        let known = queue.indices.contains(s.index)
        index = known ? s.index : (queue.isEmpty ? -1 : 0)
        let fresh = known && Date().timeIntervalSince(s.savedAt ?? .distantPast) < Self.resumeWindow
        position = fresh ? s.position : 0
        positionMovedAt = fresh ? (s.savedAt ?? .now) : .now
        lastSavedPosition = position
        repeatMode = s.repeatMode
        shuffle = s.shuffle
        context = s.context
        duration = Double(current?.duration ?? 0)
        localChange = s.changed ?? .distantPast
    }

    /// Saves the queue on the device, and on the server so other devices can continue from here.
    private func persist(sync: Bool = true) {
        guard tvName == nil, let key = storageKey else { return }
        if sync { localChange = .now }
        if position != lastSavedPosition { lastSavedPosition = position; positionMovedAt = .now }
        // At most 1000 songs, the ones around the current one
        let first = queue.count > 1000 ? max(0, min(index - 200, queue.count - 1000)) : 0
        let s = Saved(queue: Array(queue.dropFirst(first).prefix(1000)), index: index < 0 ? index : index - first, position: station == nil ? position : queuePosition, repeatMode: repeatMode, shuffle: shuffle,
                      context: context, changed: localChange, savedAt: positionMovedAt,
                      smartIds: smartIds.isEmpty ? nil : Array(smartIds))
        UserDefaults.standard.set(try? JSONEncoder().encode(s), forKey: key)
        if sync { syncToServer() }
    }

    // MARK: Continue on another device

    /// Sends the queue to the server: right away when the songs or the current song changed,
    /// otherwise (only the position moved) at most every 30 seconds.
    func syncToServer(force: Bool = false) {
        guard tvName == nil, station == nil, let song = current, let client = app?.client, app?.isOnline != false else { return }
        // A window around the current song keeps the request small for huge queues
        let start = max(0, index - 100)
        let ids = queue[start..<min(queue.count, start + 500)].map(\.id)
        let signature = ids.joined(separator: ",") + "|" + song.id
        guard force || signature != remoteSignature || Date().timeIntervalSince(remoteSavedAt) > 30 else { unsynced = true; return }
        unsynced = false
        remoteSignature = signature
        remoteSavedAt = .now
        let position = position
        remoteSave?.cancel()
        remoteSave = Task {
            if !force { try? await Task.sleep(for: .seconds(2)) } // several quick skips send only once
            guard !Task.isCancelled else { return }
            await client.savePlayQueue(ids, current: song.id, position: position)
        }
    }

    /// Going to the background: only send what hasn't reached the server yet (the position while playing).
    /// A device that just sat there must not overwrite what another one saved in the meantime.
    func syncBeforeLeaving() {
        if isPlaying || unsynced { syncToServer(force: true) }
    }

    private var dismissedKey: String? { app?.current.map { "queue.dismissed." + $0.id.uuidString } }

    /// Looks for a newer queue from another device. With nothing queued here it is taken over quietly
    /// (paused); otherwise it's offered, as long as nothing plays on this device.
    func checkServerQueue() async {
        guard tvName == nil, !isPlaying, let client = app?.client, let remote = await client.playQueue(), !isPlaying, tvName == nil,
              let by = remote.changedBy, by != SubsonicClient.clientName,
              let changed = remote.changedDate, changed > localChange.addingTimeInterval(10),
              let songs = remote.entry, !songs.isEmpty, let stamp = remote.changed,
              stamp != dismissedKey.flatMap({ UserDefaults.standard.string(forKey: $0) }) else { return }
        let i = songs.firstIndex { $0.id == remote.current } ?? 0
        let offer = RemoteQueue(songs: songs, index: i, position: Double(remote.position ?? 0) / 1000,
                                source: by == "Tonalo" ? String(localized: "your TV") : by == "Tonalo-Windows" ? String(localized: "your PC") : by,
                                changed: stamp, changedDate: changed)
        if queue.isEmpty {
            take(offer, play: false)
        } else if Date().timeIntervalSince(changed) < 3 * 3600, current?.id != offer.song.id || abs(position - offer.position) > 15 { // not an old queue from hours ago
            remoteOffer = offer
        }
    }

    func acceptRemoteOffer() {
        guard let offer = remoteOffer else { return }
        take(offer, play: true)
    }

    func dismissRemoteOffer() {
        if let key = dismissedKey, let offer = remoteOffer { UserDefaults.standard.set(offer.changed, forKey: key) }
        remoteOffer = nil
    }

    private func take(_ offer: RemoteQueue, play: Bool) {
        remoteOffer = nil
        endSmart()
        addedEnd = 0; queue = offer.songs; index = offer.index; original = nil; shuffle = false; context = nil
        errorStreak = 0
        if play {
            load(autoplay: true, startAt: offer.position) // chosen on purpose: from where the other device stopped
        } else {
            endFade(); player.pause(); player.replaceCurrentItem(with: nil)
            position = Date().timeIntervalSince(offer.changedDate) < Self.resumeWindow ? offer.position : 0
            duration = Double(offer.song.duration ?? 0)
            localChange = offer.changedDate
            persist(sync: false) // the server already has this queue
        }
    }

    // MARK: Loading

    private func load(autoplay: Bool, startAt: Double = 0, fadeIn: Double = 0) {
        guard tvName == nil, let song = current, let client = app?.client else { return }
        loads += 1
        if autoplay { app?.bookPlayer.close() }
        if resumedId != song.id || startAt <= 1 { resumedId = nil } // another song, or this one from the start
        leaveStation()
        endFade()
        let asset: AVURLAsset
        timeOffset = 0
        playingPreloaded = false
        let streaming = (app?.streamingQuality ?? .lossless).resolved(for: song)
        if let local = app?.downloads.localURL(song.id) {
            asset = AVURLAsset(url: local) // downloaded: plays without network
            streamQuality = nil
            qualityLabel = app?.downloads.qualityLabel(song)
            playingDownload = true
        } else if let file = prefetcher.localFile(account: client.account.id, song: song, quality: streaming) {
            asset = AVURLAsset(url: file) // loaded ahead: a whole file, so seeking works without asking the server
            streamQuality = nil
            qualityLabel = streaming.label(for: song)
            playingDownload = false
            playingPreloaded = true
        } else {
            let quality = (app?.streamingQuality ?? .lossless).resolved(for: song)
            let offset = quality.format != nil && startAt > 1 ? Int(startAt) : 0
            guard let url = client.streamURL(song, quality: quality, offset: offset) else { return }
            timeOffset = Double(offset)
            streamQuality = quality
            qualityLabel = quality.label(for: song)
            playingDownload = false
            // Custom headers (e.g. Cloudflare Access) also have to reach the audio stream itself
            asset = AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": client.headers])
        }
        remoteOffer = nil
        let item = AVPlayerItem(asset: asset)
        itemObservation = item.observe(\.status) { [weak self] item, _ in
            guard item.status == .failed else { return }
            let message = item.error?.localizedDescription
            Task { @MainActor in
                // Only the song playing now: a stream already replaced (e.g. continued elsewhere) mustn't skip anything
                guard let self, item === self.player.currentItem else { return }
                self.handleFailure(message)
            }
        }
        let newGain = app?.volumeLeveling.factor(for: song) ?? 1
        if fadeIn > 0 {
            // The old player keeps playing the end of the last song while the new one fades in
            if let timeObserver { player.removeTimeObserver(timeObserver) }
            fading = player
            fadingGain = gain
            player = AVPlayer()
            player.volume = 0
            observe(player)
        } else {
            player.volume = newGain
        }
        gain = newGain
        player.replaceCurrentItem(with: item)
        duration = Double(song.duration ?? 0)
        position = startAt
        startSeek = nil
        if startAt > 1 && timeOffset == 0 {
            startSeek = (startAt, false)
            player.seek(to: CMTime(seconds: startAt, preferredTimescale: 600))
        }
        // The same song loaded again part-way (a converted stream jumping, a new address, a stream that broke off)
        // is the same listen: not counted twice, not announced as "now playing" again
        let sameListen = listenId == song.id && startAt > 1
        if !sameListen { scrobbled = false; heard = 0; listenId = song.id }
        ListenLog.warm(app?.currentId)
        lastClock = nil
        if autoplay {
            activateSession()
            player.play()
            if app?.scrobble == true, !sameListen { Task { await client.scrobble(song.id, submission: false) } }
        }
        if fadeIn > 0 { startFade(over: fadeIn) }
        artwork = nil
        updateNowPlaying()
        loadArtwork(for: song, client: client)
        persist()
        if autoplay { preload() } // not for a queue restored on start that may never be played
        if autoplay, context?.kind == .radio { radio.refillIfNeeded() }
        if autoplay, context?.kind == .dj { dj.refillIfNeeded() }
        if autoplay, context?.kind == .timemachine { TimeMachine.refillIfNeeded(self) }
    }

    /// The queue played to its end: similar songs follow, as a radio – unless nothing fitting comes back.
    private func autoplay() {
        let played = queue, before = loads
        Task {
            let songs = await radio.continueAfter(played)
            // Something else was started or added while the server was asked: leave that alone
            guard loads == before, queue == played, station == nil, tvName == nil, app?.bookPlayer.isPlaying != true else { return }
            guard !songs.isEmpty else { player.pause(); return }
            context = .init(kind: .radio, name: String(localized: "Autoplay"))
            original = nil
            shuffle = false
            endSmart()
            queue.append(contentsOf: songs)
            index += 1
            load(autoplay: true)
        }
    }

    // MARK: Loading ahead

    /// Loads the next songs of the queue in the background (downloaded ones don't need it).
    private func preload() {
        guard tvName == nil, let app, let client = app.client else { return }
        let count = app.preloadCount
        let upcoming = count == 0 || index < 0 ? [] : queue.dropFirst(index + 1).prefix(count).filter { app.downloads.localURL($0.id) == nil }
        prefetcher.update(current: current, upcoming: Array(upcoming), client: client, quality: app.streamingQuality)
    }

    func preloadChanged() { if current != nil { preload() } }

    // MARK: Crossfade

    private func startCrossfade() {
        guard let i = nextIndex(auto: true) else { return }
        if let cur = current { radio.listened(cur) }
        if i < index { addedEnd = 0 }
        index = i
        errorStreak = 0
        load(autoplay: true, fadeIn: Double(app?.crossfade ?? 0))
    }

    private func startFade(over seconds: Double) {
        let start = Date()
        fadeTimer = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                let t = min(Date().timeIntervalSince(start) / seconds, 1)
                // Equal-power curve, so the volume doesn't dip in the middle
                self.player.volume = Float(sin(t * .pi / 2)) * self.gain
                self.fading?.volume = Float(cos(t * .pi / 2)) * self.fadingGain
                if t >= 1 { self.endFade() }
            }
        }
    }

    /// Stops a running crossfade at once: the old song stops, the new one plays at full volume.
    private func endFade() {
        fadeTimer?.invalidate()
        fadeTimer = nil
        fadingOut = false
        fading?.pause()
        fading?.replaceCurrentItem(with: nil)
        fading = nil
        player.volume = gain
    }

    /// The leveling setting changed: apply it to the song that's playing right away.
    func levelingChanged() {
        guard station == nil else { return }
        gain = app?.volumeLeveling.factor(for: current) ?? 1
        if fading == nil { player.volume = gain }
    }

    /// The server address changed (arriving home or leaving): a stream continues from the new one at the same spot.
    func addressChanged() {
        prefetcher.stop() // playing again below starts it anew, from the new address
        guard station == nil, current != nil, player.currentItem != nil, !playingDownload, !playingPreloaded else { return }
        if isPlaying {
            load(autoplay: true, startAt: position)
        } else {
            // Paused: just drop the old stream, Play loads it from the new address (no change to report to other devices)
            endFade()
            player.replaceCurrentItem(with: nil)
        }
    }

    private func handleFailure(_ message: String?) {
        if station != nil { lastError = String(localized: "This station can't be played right now."); return }
        // The connection dropped part-way through: go on at the same spot
        if continueAfterBreak() { return }
        errorStreak += 1
        lastError = message ?? String(localized: "This song can't be played.")
        if midSong {
            // Still no connection: stop here rather than skip the song or (repeat one) start it over.
            // Play loads it again from this spot.
            endFade()
            player.replaceCurrentItem(with: nil)
            persist()
            return
        }
        // Without a connection only a downloaded song further on is worth skipping to; otherwise stay here, play tries again
        if app?.isOnline == false, !queue.dropFirst(index + 1).contains(where: { app?.downloads.localURL($0.id) != nil }) { return }
        if errorStreak < 3 && queue.count > 1 { next(auto: true) }
    }

    private func activateSession() { try? AVAudioSession.sharedInstance().setActive(true) }

    private func tick(_ clock: Double) {
        guard clock.isFinite, player.currentItem != nil else { return }
        if station != nil { position = clock; return } // live: no scrobbles, crossfade or saving the position
        if let target = startSeek {
            // Until the jump to the start spot has happened, the clock still says 0: not shown, not saved, not counted.
            // Should the item have dropped the jump (asked for before it was ready) and play from the start, jump once more.
            if abs(clock - target.to) < 3 || (target.retried && clock > 8) { startSeek = nil } else {
                if clock > 1, !target.retried, player.currentItem?.status == .readyToPlay {
                    startSeek = (target.to, true)
                    player.seek(to: CMTime(seconds: target.to, preferredTimescale: 600))
                }
                lastClock = nil
                return
            }
        }
        let seconds = clock + timeOffset
        position = seconds
        if duration <= 0, let d = player.currentItem?.duration.seconds, d.isFinite { duration = d }
        if isPlaying { errorStreak = 0 }
        // Only time that really passed while playing counts, not a jump forward
        if let last = lastClock, isPlaying, clock - last > 0, clock - last < 2 { heard += clock - last }
        lastClock = clock
        // Counted once per listen: kept on this iPhone for "Recently played" and sent to the server if scrobbling is on
        if let song = current, !scrobbled, duration >= 30, heard >= min(duration / 2, 240) {
            scrobbled = true
            ListenLog.note(song, account: app?.currentId)
            app?.tv.syncYear()
            if app?.scrobble == true, let client = app?.client {
                let playedAt = Date(), key = scrobbleKey
                Task { if !(await client.scrobble(song.id, submission: true, time: playedAt)) { queueScrobble(song.id, at: playedAt, key: key) } }
            }
        }
        if Int(seconds) % 10 == 0 { persist() }
        let fade = Double(app?.crossfade ?? 0)
        if fade > 0, fading == nil, !sleepAfterSong, !fadingOut, isPlaying, repeatMode != .one, duration > fade * 2, seconds >= duration - fade {
            startCrossfade()
        }
    }

    // MARK: Offline scrobbles

    private struct PendingScrobble: Codable { var id: String; var time: Date }
    private var scrobbleKey: String? { app?.current.map { "scrobbles." + $0.id.uuidString } }

    /// `key`: the account it was heard with. Sending takes a while, and another one may be open by then.
    private func pendingScrobbles(_ key: String?) -> [PendingScrobble] {
        guard let key, let data = UserDefaults.standard.data(forKey: key) else { return [] }
        return (try? JSONDecoder().decode([PendingScrobble].self, from: data)) ?? []
    }

    private func savePending(_ list: [PendingScrobble], _ key: String?) {
        guard let key else { return }
        UserDefaults.standard.set(try? JSONEncoder().encode(Array(list.suffix(500))), forKey: key)
    }

    /// Played without network: remember it and send it with the original time once the server is reachable.
    private func queueScrobble(_ id: String, at time: Date, key: String?) {
        savePending(pendingScrobbles(key) + [PendingScrobble(id: id, time: time)], key)
    }

    @ObservationIgnored private var flushingScrobbles = false

    /// Sends what was played without a connection. One run at a time, and what was added while it ran is kept.
    func flushScrobbles() async {
        guard !flushingScrobbles, let client = app?.client else { return }
        let key = scrobbleKey
        let batch = pendingScrobbles(key)
        guard !batch.isEmpty else { return }
        flushingScrobbles = true
        defer { flushingScrobbles = false }
        var left: [PendingScrobble] = []
        for p in batch where !(await client.scrobble(p.id, submission: true, time: p.time)) { left.append(p) }
        let added = pendingScrobbles(key).filter { n in !batch.contains { $0.id == n.id && $0.time == n.time } }
        savePending(left + added, key)
    }

    // MARK: Radio stations

    func play(_ station: Station, in list: [Station]) {
        loads += 1; starts += 1
        if tvGuest { return hostOnly() }
        if tvName != nil { tv?.play(station, in: list); return }
        app?.bookPlayer.close()
        stationLoad?.cancel()
        if self.station == nil, current != nil {
            // Remember where the queue was, it continues there later
            queuePosition = position
            persist()
            syncToServer(force: true)
        }
        endFade()
        prefetcher.stop()
        player.pause()
        if self.station != station { stationTitle = nil }
        self.station = station
        stations = list
        remoteOffer = nil
        position = 0; duration = 0
        updateNowPlaying()
        stationLoad = Task {
            guard let url = await StationStream.resolve(station.streamUrl) else {
                lastError = String(localized: "This station can't be played right now.")
                return
            }
            guard !Task.isCancelled, self.station == station else { return }
            let item = AVPlayerItem(url: url)
            itemObservation = item.observe(\.status) { [weak self] item, _ in
                guard item.status == .failed else { return }
                Task { @MainActor in self?.handleFailure(nil) }
            }
            let metadata = StationMetadata { [weak self] title in
                guard let self, self.station == station, title != self.stationTitle else { return }
                self.stationTitle = title
                self.updateNowPlaying()
            }
            item.add(metadata.output)
            stationMetadata = metadata
            gain = 1
            player.volume = 1
            player.replaceCurrentItem(with: item)
            activateSession()
            player.play()
        }
    }

    /// Back to the queue, paused where it was.
    func stopStation() {
        guard station != nil else { return }
        if tvGuest { return hostOnly() }
        if tvName != nil { tv?.command("stopStation"); return }
        leaveStation()
        player.pause()
        player.replaceCurrentItem(with: nil)
        position = queuePosition
        duration = Double(current?.duration ?? 0)
        updateNowPlaying()
    }

    private func switchStation(by step: Int) {
        guard let station, let i = stations.firstIndex(of: station), stations.count > 1 else { return }
        play(stations[(i + step + stations.count) % stations.count], in: stations)
    }

    private func leaveStation() {
        stationLoad?.cancel()
        stationLoad = nil
        stationMetadata = nil
        station = nil
        stationTitle = nil
    }

    /// "Artist - Title" as most stations send it; otherwise all of it is the title.
    static func split(_ text: String) -> (artist: String?, title: String) {
        guard let r = text.range(of: " - ") else { return (nil, text) }
        let artist = text[..<r.lowerBound].trimmingCharacters(in: .whitespaces)
        let title = text[r.upperBound...].trimmingCharacters(in: .whitespaces)
        return artist.isEmpty || title.isEmpty ? (nil, text) : (artist, title)
    }

    // MARK: Playing on the TV

    /// News from the TV. `started`: it just began playing – then it takes over and this phone goes quiet.
    func tvUpdate(_ s: TVLink.State, name: String, guest: Bool, started: Bool) {
        if tvName == nil {
            guard started else { return }
            if current != nil || station != nil {
                if station == nil { persist() } // this phone's queue stays saved as it was
                endFade()
                player.pause()
                player.replaceCurrentItem(with: nil)
                leaveStation()
            }
            cancelSleepTimer()
            prefetcher.stop()
            handoff?.cancel()
            if let b = app?.bookPlayer, b.session != nil { b.close() } // the TV has the sound now – a book here would keep the lock screen
            remoteOffer = nil
            qualityLabel = nil
            playingDownload = false
            endSmart()
            tvName = name
            tvGuest = guest
            tvClock = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
                MainActor.assumeIsolated { self?.tvTick() }
            }
        }
        tvState = s
        // From here on `at` is on this phone's clock: the TV's or computer's clock may be off
        if let sent = s.sent, let at = s.at { tvState?.at = Date().timeIntervalSince1970 * 1000 - max(0, sent - at) }
        let songs = s.queue ?? []
        addedEnd = 0; queue = songs
        index = songs.indices.contains(s.index ?? -1) ? s.index ?? 0 : (songs.isEmpty ? -1 : 0)
        tvOffset = s.offset ?? 0
        original = nil
        station = s.station
        isPlaying = s.playing ?? false
        duration = s.duration ?? Double(current?.duration ?? 0)
        shuffle = s.shuffle ?? false
        repeatMode = RepeatMode(rawValue: s.repeat ?? "") ?? .off
        context = s.context.map { Context(kind: Context.Kind(rawValue: $0.kind ?? "") ?? .mix, id: $0.id, name: $0.name ?? "") }
        if context?.kind == .dj, let session = s.dj { dj.mirror(session) }
        tvTick()
        updateNowPlaying()
    }

    /// The position counts on from the TV's last report, like a clock – the TV only reports now and then.
    private func tvTick() {
        guard let s = tvState else { return }
        let since = s.playing == true ? max(0, Date().timeIntervalSince1970 - (s.at ?? 0) / 1000) : 0
        let p = (s.position ?? 0) + since
        position = duration > 0 ? min(p, duration) : p
    }

    /// The TV went away (switched off, app closed): this phone keeps what it played, paused, to go on here.
    func tvGone() {
        guard tvName != nil else { return }
        let st = station, guest = tvGuest
        endTV()
        station = nil
        isPlaying = false
        // A guest goes back to its own music (or none); the own TV's music stays here, paused, to go on with
        if !guest, st == nil, current != nil {
            persist(sync: false)
            context?.kind == .dj ? dj.save() : dj.reload()
            return
        }
        addedEnd = 0; queue = []; index = -1; position = 0; duration = 0; original = nil; context = nil; shuffle = false; repeatMode = .off
        restore()
        dj.reload()
    }

    /// The other way round: what plays here goes on on the own TV, from the same spot. The TV takes over
    /// as soon as it reports playing.
    func playOnTV() {
        guard tvName == nil, let tv, tv.ownTV != nil else { return }
        if let station { tv.play(station, in: stations) }
        else if current != nil { tv.play(queue, from: index, shuffled: false, context: context, at: position) }
        else { return }
        guard isPlaying else { return }
        endFade(); player.pause(); persist()
        // The TV takes over once it reports playing. If it never does (a song it can't play, the TV just went off),
        // the music goes on here from where it stopped instead of the phone sitting there silent.
        let name = tv.ownTV ?? "TV", at = position, st = station
        handoff?.cancel()
        handoff = Task { [weak self] in
            try? await Task.sleep(for: .seconds(12))
            guard !Task.isCancelled, let self, self.tvName == nil, !self.isPlaying else { return }
            self.lastError = String(localized: "\(name) didn't start the music – playing here again.")
            if let st { self.play(st, in: self.stations) } else { self.load(autoplay: true, startAt: at) }
        }
    }
    @ObservationIgnored private var handoff: Task<Void, Never>?

    /// "Play on iPhone": the TV pauses, the music goes on here from the same spot.
    func continueHere() {
        guard tvName != nil else { return }
        if tvGuest { app?.tv.leave(); return }
        tv?.command("play-pause", ["playing": false])
        let st = station, at = position
        endTV()
        station = nil
        context?.kind == .dj && st == nil ? dj.save() : dj.reload() // a DJ session goes on here with its wish
        // The station's time isn't a position in the queue – that one starts over when the station ends
        if let st { position = 0; play(st, in: [st]); return }
        guard current != nil else { restore(); return }
        errorStreak = 0
        load(autoplay: true, startAt: at)
    }

    private func endTV() {
        tvClock?.invalidate()
        tvClock = nil
        tvName = nil
        tvGuest = false
        tvState = nil
        tvOffset = 0
    }

    private func hostOnly() {
        app?.notify(String(localized: "Only the host can do that"))
    }

    // MARK: Lock screen / Control Center

    private func loadArtwork(for song: Song, client: SubsonicClient) {
        let coverId = song.coverArt ?? song.albumId
        let local = app?.downloads.localCover(coverId)
        guard local != nil || client.coverURL(coverId, size: 600) != nil else { return }
        Task {
            var img: UIImage?
            if let local { img = UIImage(contentsOfFile: local.path) }
            if img == nil, let url = client.coverURL(coverId, size: 600) {
                img = await ImageLoader.shared.image(url, headers: client.headers)
            }
            guard current?.id == song.id else { return }
            artwork = img
            updateNowPlaying()
        }
    }

    /// An audiobook starts: the music stops where it is, without being forgotten. A TV keeps playing, the sound isn't here.
    func pauseForBook() {
        guard tvName == nil, isPlaying else { return }
        if station != nil { player.pause(); return }
        endFade()
        player.pause()
        persist()
        syncToServer(force: true)
    }

    /// The audiobook is done: the lock screen is the music's again.
    func bookEnded() { updateNowPlaying() }

    /// The book that has the lock screen right now.
    var book: BookPlayer? {
        guard let b = app?.bookPlayer, b.session != nil else { return nil }
        return b.isPlaying || !isPlaying ? b : nil // whoever makes sound owns the controls
    }

    private func updateNowPlaying() {
        if book != nil { return }
        let commands = MPRemoteCommandCenter.shared()
        commands.changeShuffleModeCommand.currentShuffleType = shuffle ? .items : .off
        commands.changeRepeatModeCommand.currentRepeatType = repeatMode == .one ? .one : repeatMode == .all ? .all : .off
        // Only while sound comes out: waiting for a slow connection mustn't let the clock in the car run ahead
        let rate = tvName != nil ? (isPlaying ? 1.0 : 0.0) : player.timeControlStatus == .playing ? 1.0 : 0.0
        if let station {
            let parts = stationTitle.map(Self.split)
            if stationArt?.name != station.name {
                stationArt = (station.name, ArtTile.image(symbol: "dot.radiowaves.left.and.right", hue: stableHue(station.name), size: 600))
            }
            var info: [String: Any] = [
                MPMediaItemPropertyTitle: parts?.title ?? station.name,
                MPMediaItemPropertyArtist: parts?.artist ?? String(localized: "Radio"),
                MPMediaItemPropertyAlbumTitle: station.name,
                MPNowPlayingInfoPropertyIsLiveStream: true,
                MPNowPlayingInfoPropertyPlaybackRate: rate,
            ]
            if let art = stationArt?.image {
                info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: art.size) { _ in art }
            }
            MPNowPlayingInfoCenter.default().nowPlayingInfo = info
            commands.likeCommand.isActive = false
            return
        }
        guard let song = current else { MPNowPlayingInfoCenter.default().nowPlayingInfo = nil; return }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: song.title,
            MPMediaItemPropertyArtist: song.artist ?? "",
            MPMediaItemPropertyAlbumTitle: song.album ?? "",
            MPMediaItemPropertyPlaybackDuration: duration,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: position,
            MPNowPlayingInfoPropertyPlaybackRate: rate,
        ]
        if let artwork {
            info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: artwork.size) { _ in artwork }
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        commands.likeCommand.isActive = song.starred != nil
    }

    private func setupRemoteCommands() {
        let c = MPRemoteCommandCenter.shared()
        c.playCommand.addTarget { [weak self] _ in MainActor.assumeIsolated { if let b = self?.book { if !b.isPlaying { b.toggle() } } else if self?.isPlaying == false { self?.toggle() } }; return .success }
        c.pauseCommand.addTarget { [weak self] _ in MainActor.assumeIsolated { if let b = self?.book { if b.isPlaying { b.toggle() } } else if self?.isPlaying == true { self?.toggle() } }; return .success }
        c.togglePlayPauseCommand.addTarget { [weak self] _ in MainActor.assumeIsolated { if let b = self?.book { b.toggle() } else { self?.toggle() } }; return .success }
        c.nextTrackCommand.addTarget { [weak self] _ in MainActor.assumeIsolated { self?.next() }; return .success }
        c.previousTrackCommand.addTarget { [weak self] _ in MainActor.assumeIsolated { self?.previous() }; return .success }
        // Heart in the lock screen player and Control Center (where iOS shows it): adds to / removes from favorites
        c.likeCommand.localizedTitle = String(localized: "Add to favorites")
        c.likeCommand.localizedShortTitle = String(localized: "Favorite")
        c.likeCommand.isEnabled = true
        c.likeCommand.addTarget { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, self.station == nil, let song = self.current, let app = self.app else { return }
                Task { await app.setFavorite(song, song.starred == nil) }
            }
            return .success
        }
        // Siri and the car ask for a mode, not a toggle
        c.changeShuffleModeCommand.addTarget { [weak self] e in
            guard let e = e as? MPChangeShuffleModeCommandEvent else { return .commandFailed }
            MainActor.assumeIsolated { self?.setShuffle(e.shuffleType != .off) }
            return .success
        }
        c.changeRepeatModeCommand.addTarget { [weak self] e in
            guard let e = e as? MPChangeRepeatModeCommandEvent else { return .commandFailed }
            MainActor.assumeIsolated { self?.setRepeat(e.repeatType == .one ? .one : e.repeatType == .all ? .all : .off) }
            return .success
        }
        c.changePlaybackPositionCommand.addTarget { [weak self] e in
            guard let e = e as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            MainActor.assumeIsolated { if let b = self?.book { b.seek(to: e.positionTime) } else { self?.seek(to: e.positionTime) } }
            return .success
        }
    }
}

/// The title a station sends along with the stream (ICY metadata, or tags in HLS streams).
final class StationMetadata: NSObject, AVPlayerItemMetadataOutputPushDelegate {
    let output = AVPlayerItemMetadataOutput(identifiers: nil)
    private let changed: @MainActor (String) -> Void

    init(changed: @escaping @MainActor (String) -> Void) {
        self.changed = changed
        super.init()
        output.setDelegate(self, queue: .main)
    }

    func metadataOutput(_ output: AVPlayerItemMetadataOutput, didOutputTimedMetadataGroups groups: [AVTimedMetadataGroup], from track: AVPlayerItemTrack?) {
        let items = groups.flatMap(\.items)
        guard let item = items.first(where: { $0.commonKey == .commonKeyTitle || $0.identifier == .icyMetadataStreamTitle }) ?? items.first else { return }
        let changed = changed
        Task { @MainActor in
            guard let text = try? await item.load(.stringValue)?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return }
            changed(text)
        }
    }
}

/// Station addresses are often a small playlist file (.m3u, .pls) that names the actual stream.
enum StationStream {
    static func resolve(_ address: String) async -> URL? {
        guard let url = URL(string: address.trimmingCharacters(in: .whitespaces)), url.scheme?.hasPrefix("http") == true else { return nil }
        let ext = url.pathExtension.lowercased()
        guard ext == "m3u" || ext == "pls" else { return url }
        // Only the station's own address is asked, nothing from the server (no login or extra headers)
        var request = URLRequest(url: url, timeoutInterval: 10)
        request.setValue("Tonalo", forHTTPHeaderField: "User-Agent")
        guard let (data, _) = try? await URLSession.shared.data(for: request), data.count < 100_000,
              let text = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .isoLatin1) else { return url }
        for line in text.split(whereSeparator: \.isNewline) {
            var entry = line.trimmingCharacters(in: .whitespaces)
            if ext == "pls" {
                guard entry.lowercased().hasPrefix("file"), let eq = entry.firstIndex(of: "=") else { continue }
                entry = String(entry[entry.index(after: eq)...])
            }
            if entry.hasPrefix("http"), let stream = URL(string: entry) { return stream }
        }
        return url
    }
}
