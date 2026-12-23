import AVFoundation
import ExpoModulesCore

/// Same SKLUBOT contract as Android; the WebSocket, authentication and transcript remain in src/voice/.
/// iOS is server-only and disabled unless the native non-store qualification build opts in.
public final class SklubotVoiceModule: Module {
  private lazy var audio = VoiceAudioEngine { [weak self] event, payload in self?.sendEvent(event, payload) }

  private func main<T>(_ action: () throws -> T) rethrows -> T {
    if Thread.isMainThread { return try action() }
    return try DispatchQueue.main.sync(execute: action)
  }

  public func definition() -> ModuleDefinition {
    Name("SklubotVoice")
    Events("onPcm", "onPlayed", "onPlaybackLevel", "onFocus", "onError", "onSpeech", "onTts", "onHangUp")
    Constants(["playbackLevelAvailable": true, "iosPreviewEnabled": Bundle.main.object(forInfoDictionaryKey: "SKLUBOTVoicePreview") as? Bool == true])

    AsyncFunction("requestMicrophonePermission") { (promise: Promise) in
      let reply: (Bool) -> Void = { promise.resolve($0 ? "granted" : "blocked") }
      if #available(iOS 17.0, *) { AVAudioApplication.requestRecordPermission(completionHandler: reply) }
      else { AVAudioSession.sharedInstance().requestRecordPermission(reply) }
    }.runOnQueue(.main)

    Function("begin") { (speaker: Bool, _: String, _: String, _: String) in
      try self.main { try self.audio.begin(speaker: speaker) }
    }
    Function("end") { self.main { self.audio.end() } }
    Function("setSpeaker") { (on: Bool) in try self.main { try self.audio.setSpeaker(on) } }
    Function("resumeAudio") { try self.main { try self.audio.resume() } }
    Function("startCapture") { self.main { self.audio.startCapture() } }
    Function("stopCapture") { self.main { self.audio.stopCapture() } }
    Function("play") { (id: Int, base64: String) in self.main { self.audio.play(id: id, base64: base64) } }
    Function("stopPlayback") { self.main { self.audio.stopPlayback() } }
    Function("setVolume") { (value: Double) in self.main { self.audio.setVolume(value) } }

    // A server voice failure must not silently open Apple's speech service or a different billable provider.
    Function("recognitionAvailable") { false }
    Function("listen") { (_: String) throws -> Void in throw VoiceAudioError.unavailable }
    Function("stopListening") { }
    Function("speak") { (_: String, _: String, _: String, _: Double) throws -> Void in throw VoiceAudioError.unavailable }
    Function("stopSpeaking") { }
    OnDestroy { self.main { self.audio.end() } }
  }
}
