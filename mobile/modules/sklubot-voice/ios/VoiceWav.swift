import Foundation

/// A complete WAV message from /api/voice/:botId. No files, network access or speech provider here.
/// Reject malformed/truncated/unsupported data; never acknowledge it as audio the user heard.
struct VoiceWav {
  let sampleRate: Int
  let channels: Int
  let samples: [Int16]

  static func parse(_ data: Data) -> VoiceWav? {
    let b = [UInt8](data)
    guard b.count >= 44, b.count <= 6_000_000 else { return nil }
    func tag(_ at: Int) -> String { String(bytes: b[at..<(at + 4)], encoding: .ascii) ?? "" }
    func u16(_ at: Int) -> Int { Int(b[at]) | (Int(b[at + 1]) << 8) }
    func u32(_ at: Int) -> Int { u16(at) | (u16(at + 2) << 16) }
    guard tag(0) == "RIFF", tag(8) == "WAVE" else { return nil }
    let end = u32(4) + 8
    guard end <= b.count, end >= 44 else { return nil }
    var rate = 0
    var channels = 0
    var offset = 12
    while offset + 8 <= end {
      let id = tag(offset)
      let size = u32(offset + 4)
      let body = offset + 8
      guard size <= end - body else { return nil }
      if id == "fmt " {
        guard rate == 0, size >= 16, u16(body) == 1, u16(body + 14) == 16 else { return nil }
        channels = u16(body + 2)
        rate = u32(body + 4)
        guard (channels == 1 || channels == 2), (8_000...48_000).contains(rate),
          u16(body + 12) == channels * 2, u32(body + 8) == rate * channels * 2 else { return nil }
      } else if id == "data" {
        guard rate > 0, size > 0, size % (channels * 2) == 0,
          size / (channels * 2) <= rate * 30 else { return nil }
        var samples = [Int16]()
        samples.reserveCapacity(size / 2)
        for at in stride(from: body, to: body + size, by: 2) {
          samples.append(Int16(bitPattern: UInt16(u16(at))))
        }
        return VoiceWav(sampleRate: rate, channels: channels, samples: samples)
      }
      offset = body + size + (size & 1)
    }
    return nil
  }
}

/// Compact output envelope indexed by rendered sample frame (not wall-clock time).
struct VoicePlaybackEnvelope {
  static let window = 1920 // 40ms at the engine's fixed 48 kHz mono format
  let frameCount: Int
  let levels: [Double]

  init(_ samples: UnsafeBufferPointer<Float>) {
    frameCount = samples.count
    var result = [Double]()
    for start in stride(from: 0, to: samples.count, by: Self.window) {
      let end = min(start + Self.window, samples.count)
      var energy = 0.0
      for i in start..<end {
        let v = samples[i].isFinite ? max(-1, min(1, Double(samples[i]))) : 0
        energy += v * v
      }
      result.append(sqrt(energy / Double(end - start)))
    }
    levels = result
  }

  func level(at frame: Int64) -> Double {
    guard frame >= 0, frame < Int64(frameCount) else { return 0 }
    return levels[Int(frame) / Self.window]
  }
}
