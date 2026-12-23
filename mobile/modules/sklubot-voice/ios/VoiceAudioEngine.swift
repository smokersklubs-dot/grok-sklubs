import AVFoundation
import UIKit

/// All lifecycle/playback state belongs to the main queue; only VoiceCapture runs on the input tap's thread.
/// The single engine carries microphone and playback through Apple's voice-processing I/O for echo cancellation.
final class VoiceAudioEngine {
  typealias Emit = (String, [String: Any]) -> Void
  private let emit: Emit
  private let session = AVAudioSession.sharedInstance()
  private let outputFormat = AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 1)!
  private var engine: AVAudioEngine?
  private var player: AVAudioPlayerNode?
  private var observers: [NSObjectProtocol] = []
  private var previousSession: (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?
  private var active = false
  private var suspended = false
  private var systemInterrupted = false
  private var speaker = true
  private var captureWanted = false
  private var tapped = false
  private var captureGeneration: UInt64 = 0
  private var playbackGeneration: UInt64 = 0
  private var pending: [Int: AVAudioFrameCount] = [:]
  private var pendingFrames = 0
  private struct Segment {
    let start: Int64
    let envelope: VoicePlaybackEnvelope
  }
  private var segments: [Int: Segment] = [:]
  private var scheduledFrames: Int64 = 0
  private var meter: Timer?

  private var resampler: VoiceResampler?
  private var volume: Float = 1

  init(emit: @escaping Emit) { self.emit = emit }

  func begin(speaker: Bool) throws {
    end()
    guard Bundle.main.object(forInfoDictionaryKey: "SKLUBOTVoicePreview") as? Bool == true else {
      throw VoiceAudioError.previewDisabled
    }
    previousSession = (session.category, session.mode, session.categoryOptions)
    do {
      try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth])
      try session.setPreferredIOBufferDuration(0.02)
      try session.setActive(true)
      active = true
      self.speaker = speaker
      try setSpeaker(speaker)
      try makeGraph()
      observeSession()
    } catch { end(); throw error }
  }

  private func makeGraph() throws {
    let graph = AVAudioEngine()
    // Voice processing must be enabled while the engine is stopped. Do not silently disable AEC on failure.
    try graph.inputNode.setVoiceProcessingEnabled(true)
    let node = AVAudioPlayerNode()
    graph.attach(node)
    graph.connect(node, to: graph.mainMixerNode, format: outputFormat)
    node.volume = volume
    engine = graph
    player = node
  }

  func setSpeaker(_ on: Bool) throws {
    guard active else { throw VoiceAudioError.unavailable }
    try session.overrideOutputAudioPort(on ? .speaker : .none)
    speaker = on // .none lets iOS select the connected headset or the receiver.
  }

  func startCapture() -> Bool {
    captureWanted = true
    guard active, !suspended, let engine else { return false }
    if tapped { return true }
    do {
      let input = engine.inputNode
      let format = input.outputFormat(forBus: 0)
      guard format.sampleRate > 0, format.channelCount > 0 else { throw VoiceAudioError.unavailable }
      let capture = try VoiceCapture(format: format)
      captureGeneration &+= 1
      let generation = captureGeneration
      input.installTap(onBus: 0, bufferSize: 512, format: format) { [weak self] buffer, _ in
        do {
          try capture.consume(buffer) { data, level in
            DispatchQueue.main.async { [weak self] in
              guard let self, self.active, !self.suspended, self.tapped,
                self.captureGeneration == generation else { return }
              self.emit("onPcm", ["data": data.base64EncodedString(), "level": level])
            }
          }
        } catch {
          DispatchQueue.main.async { [weak self] in
            guard let self, self.captureGeneration == generation, self.tapped else { return }
            self.stopCapture()
            self.emit("onError", ["where": "capture", "message": "Microphone conversion failed"])
          }
        }
      }
      tapped = true
      engine.prepare()
      try engine.start()
      return true
    } catch {
      haltCapture()
      emit("onError", ["where": "capture", "message": "Microphone unavailable"])
      return false
    }
  }

  private func haltCapture() {
    captureGeneration &+= 1 // Invalidates tap callbacks already waiting on the main queue.
    if tapped { engine?.inputNode.removeTap(onBus: 0) }
    tapped = false
  }

  func stopCapture() { captureWanted = false; haltCapture() }

  func play(id: Int, base64: String) {
    guard active, !suspended else { return }
    do {
      guard let engine, engine.isRunning, let player, pending[id] == nil,
        base64.utf8.count <= 8_000_000, let data = Data(base64Encoded: base64),
        let wav = VoiceWav.parse(data) else { throw VoiceAudioError.invalidWav }
      let input = try wav.buffer()
      if resampler?.converter.inputFormat != input.format {
        // Providers can change between replies; never reinterpret an already queued buffer at another sample rate.
        resampler = try VoiceResampler(from: input.format, to: outputFormat)
      }
      guard let buffer = try resampler?.convert(input), buffer.frameLength > 0 else {
        throw VoiceAudioError.conversion
      }
      guard pending.count < 128, pendingFrames + Int(buffer.frameLength) <= 48_000 * 20 else {
        throw VoiceAudioError.playbackQueueFull
      }
      guard let samples = buffer.floatChannelData?[0] else { throw VoiceAudioError.conversion }
      if pending.isEmpty {
        // Start a new explicit sample timeline after the previous device playback drained.
        player.stop()
        scheduledFrames = 0
      }
      let generation = playbackGeneration
      let envelope = VoicePlaybackEnvelope(UnsafeBufferPointer(start: samples, count: Int(buffer.frameLength)))
      segments[id] = Segment(start: scheduledFrames, envelope: envelope)
      scheduledFrames += Int64(buffer.frameLength)
      pending[id] = buffer.frameLength
      pendingFrames += Int(buffer.frameLength)
      // dataPlayedBack accounts for downstream/device latency. dataConsumed would acknowledge too early.
      player.scheduleBuffer(buffer, at: nil, options: [], completionCallbackType: .dataPlayedBack) { [weak self] _ in
        DispatchQueue.main.async { [weak self] in
          guard let self, self.active, !self.suspended, self.playbackGeneration == generation,
            let frames = self.pending.removeValue(forKey: id) else { return }
          self.pendingFrames -= Int(frames)
          self.segments.removeValue(forKey: id)
          if self.pending.isEmpty { self.stopMeter() }
          self.emit("onPlayed", ["id": id])
        }
      }
      if !player.isPlaying { player.play() }
      startMeter()
    } catch {
      stopPlayback()
      emit("onError", ["where": "playback", "message": "Invalid or unavailable voice playback"])
    }
  }

  private func startMeter() {
    guard meter == nil else { return }
    // Main-queue sampling; the player's rendered frame clock determines which PCM window is heard.
    let timer = Timer(timeInterval: 0.08, repeats: true) { [weak self] _ in self?.samplePlayback() }
    RunLoop.main.add(timer, forMode: .common)
    meter = timer
  }

  private func stopMeter() {
    meter?.invalidate()
    meter = nil
    segments.removeAll()
    scheduledFrames = 0
  }

  private func samplePlayback() {
    guard active, !suspended, let player, player.isPlaying,
      let time = player.lastRenderTime, let clock = player.playerTime(forNodeTime: time),
      clock.isSampleTimeValid else { return }
    for (id, segment) in segments {
      let frame = clock.sampleTime - segment.start
      if frame >= 0, frame < Int64(segment.envelope.frameCount) {
        emit("onPlaybackLevel", ["id": id, "level": segment.envelope.level(at: frame) * Double(volume), "positionMs": Double(frame) * 1000 / clock.sampleRate])
        return
      }
    }
    // No PCM is currently rendered (e.g. device tail latency). Keep the mouth neutral.
    if let id = pending.keys.first { emit("onPlaybackLevel", ["id": id, "level": 0.0]) }
  }

  func stopPlayback() {
    playbackGeneration &+= 1 // stop() can fire completion handlers: those must never emit a late played event.
    stopMeter()
    pending.removeAll()
    pendingFrames = 0
    resampler = nil
    player?.stop()
  }

  func setVolume(_ value: Double) {
    volume = Float(value.isFinite ? max(0, min(1, value)) : 1)
    player?.volume = volume
  }

  private func suspend() {
    guard active else { return }
    suspended = true
    haltCapture()
    stopPlayback()
    engine?.pause()
    emit("onFocus", ["state": "transient"])
  }

  /// Resume capture only. JS keeps the call muted after focus loss until the user explicitly unmutes.
  func resume() throws {
    guard active, !systemInterrupted else { throw VoiceAudioError.unavailable }
    guard suspended else { return }
    let wanted = captureWanted
    try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth])
    try session.setPreferredIOBufferDuration(0.02)
    try session.setActive(true)
    engine?.stop()
    try makeGraph() // Re-read hardware formats after Bluetooth/route changes and media services reset.
    try setSpeaker(speaker)
    suspended = false
    if wanted && !startCapture() { throw VoiceAudioError.unavailable }
    emit("onFocus", ["state": "gain"])
  }

  private func observeSession() {
    func observe(_ name: Notification.Name, _ action: @escaping (Notification) -> Void) {
      observers.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main, using: action))
    }
    observe(AVAudioSession.interruptionNotification) { [weak self] note in
      guard let self, self.active,
        let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
        let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
      if type == .began { self.systemInterrupted = true; self.suspend() }
      else {
        self.systemInterrupted = false
        let rawOptions = note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
        if AVAudioSession.InterruptionOptions(rawValue: rawOptions).contains(.shouldResume) {
          do { try self.resume() } catch { self.emit("onError", ["where": "capture", "message": "Audio session unavailable"]) }
        }
      }
    }
    observe(AVAudioSession.routeChangeNotification) { [weak self] note in
      guard let self, self.active, !self.systemInterrupted,
        let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
        let reason = AVAudioSession.RouteChangeReason(rawValue: raw),
        reason == .oldDeviceUnavailable || reason == .newDeviceAvailable || reason == .noSuitableRouteForCategory else { return }
      self.suspend()
      do { try self.resume() } catch { self.emit("onError", ["where": "capture", "message": "Audio route unavailable"]) }
    }
    observe(.AVAudioEngineConfigurationChange) { [weak self] note in
      guard let self, self.active, !self.suspended, self.tapped,
        let graph = note.object as? AVAudioEngine, graph === self.engine, !graph.isRunning else { return }
      self.suspend()
      do { try self.resume() } catch { self.emit("onError", ["where": "capture", "message": "Audio graph unavailable"]) }
    }
    observe(AVAudioSession.mediaServicesWereResetNotification) { [weak self] _ in
      guard let self, self.active else { return }
      self.suspend()
      do { try self.resume() } catch { self.emit("onError", ["where": "capture", "message": "Audio services unavailable"]) }
    }
    observe(UIApplication.didEnterBackgroundNotification) { [weak self] _ in
      guard let self, self.active else { return }
      // Qualification is foreground-only. No background entitlement or unqualified lock-screen promise.
      self.end()
      self.emit("onHangUp", [:])
    }
  }

  func end() {
    active = false
    for observer in observers { NotificationCenter.default.removeObserver(observer) }
    observers.removeAll()
    stopCapture()
    stopPlayback()
    engine?.stop()
    engine = nil
    player = nil
    suspended = false
    systemInterrupted = false
    volume = 1
    if let previous = previousSession {
      try? session.setActive(false, options: .notifyOthersOnDeactivation)
      try? session.setCategory(previous.0, mode: previous.1, options: previous.2)
    }
    previousSession = nil
  }
}

