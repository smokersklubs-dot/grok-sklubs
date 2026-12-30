import Foundation

/// Pure codec checks. Compile together with ios/VoiceWav.swift; no simulator, provider or audio recording is used.
@main
enum VoiceWavTests {
  static func main() {
    func little(_ value: Int, bytes: Int) -> [UInt8] {
      (0..<bytes).map { UInt8((value >> ($0 * 8)) & 255) }
    }
    func wave(rate: Int = 24_000, channels: Int = 1, samples: [Int16] = [0, -32_768, 32_767], junk: Bool = false) -> Data {
      let payload = samples.flatMap { little(Int(UInt16(bitPattern: $0)), bytes: 2) }
      var chunks = [UInt8]("fmt ".utf8) + little(16, bytes: 4)
      chunks += little(1, bytes: 2) + little(channels, bytes: 2) + little(rate, bytes: 4)
      chunks += little(rate * channels * 2, bytes: 4) + little(channels * 2, bytes: 2) + little(16, bytes: 2)
      if junk { chunks += [UInt8]("JUNK".utf8) + little(3, bytes: 4) + [1, 2, 3, 0] }
      chunks += [UInt8]("data".utf8) + little(payload.count, bytes: 4) + payload
      return Data([UInt8]("RIFF".utf8) + little(chunks.count + 4, bytes: 4) + [UInt8]("WAVE".utf8) + chunks)
    }
    let standard = wave()
    precondition(VoiceWav.parse(standard)?.sampleRate == 24_000)
    precondition(VoiceWav.parse(standard)?.samples == [0, -32_768, 32_767])
    precondition(VoiceWav.parse(wave(junk: true))?.samples == [0, -32_768, 32_767])
    precondition(VoiceWav.parse(wave(rate: 48_000, channels: 2, samples: [1, 2, 3, 4]))?.channels == 2)
    precondition(VoiceWav.parse(wave(samples: Array(repeating: 1, count: 4_800)))?.samples.count == 4_800)
    precondition(VoiceWav.parse(wave(rate: 7_999)) == nil)
    precondition(VoiceWav.parse(wave(channels: 3)) == nil)
    precondition(VoiceWav.parse(wave(channels: 2, samples: [1, 2, 3])) == nil)
    precondition(VoiceWav.parse(wave(samples: [])) == nil)
    precondition(VoiceWav.parse(wave(rate: 8_000, samples: Array(repeating: 1, count: 240_001))) == nil)
    for length in 0..<standard.count { precondition(VoiceWav.parse(standard.prefix(length)) == nil) }
    var ieeeFloat = standard
    ieeeFloat[20] = 3
    precondition(VoiceWav.parse(ieeeFloat) == nil)
    var badAlign = standard
    badAlign[32] = 4
    precondition(VoiceWav.parse(badAlign) == nil)
    var badRate = standard
    badRate[28] = 0
    precondition(VoiceWav.parse(badRate) == nil)
    var oversizedChunk = standard
    oversizedChunk.replaceSubrange(40..<44, with: [255, 255, 255, 255])
    precondition(VoiceWav.parse(oversizedChunk) == nil)
    let samples = [Float](repeating: 0, count: 1920) + [Float](repeating: -0.5, count: 1921)
    let envelope = samples.withUnsafeBufferPointer { VoicePlaybackEnvelope($0) }
    precondition(envelope.level(at: 0) == 0)
    precondition(envelope.level(at: 1919) == 0)
    precondition(envelope.level(at: 1920) == 0.5)
    precondition(envelope.level(at: 3840) == 0.5)
    precondition(envelope.level(at: 3841) == 0)
    precondition(envelope.level(at: -1) == 0)
    print("VoiceWav: valid PCM, metadata padding, stereo, 200 ms chunk and malformed/truncated limits passed")
  }
}
