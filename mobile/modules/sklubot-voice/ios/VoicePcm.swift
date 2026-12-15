import AVFoundation

enum VoiceAudioError: Error {
  case unavailable, invalidWav, conversion, playbackQueueFull, previewDisabled
}

/// One converter per continuous stream. .noDataNow preserves the resampler state between network/tap buffers.
/// Apple TN3136: sample-rate conversion requires convert(to:error:withInputFrom:), not convert(to:from:).
final class VoiceResampler {
  let converter: AVAudioConverter

  init(from: AVAudioFormat, to: AVAudioFormat) throws {
    guard let converter = AVAudioConverter(from: from, to: to) else { throw VoiceAudioError.conversion }
    converter.primeMethod = .none
    self.converter = converter
  }

  func convert(_ input: AVAudioPCMBuffer) throws -> AVAudioPCMBuffer {
    let capacity = AVAudioFrameCount(ceil(Double(input.frameLength) * converter.outputFormat.sampleRate / input.format.sampleRate)) + 512
    guard let output = AVAudioPCMBuffer(pcmFormat: converter.outputFormat, frameCapacity: capacity) else {
      throw VoiceAudioError.conversion
    }
    var supplied = false
    var error: NSError?
    let result = converter.convert(to: output, error: &error) { _, status in
      if supplied { status.pointee = .noDataNow; return nil }
      supplied = true
      status.pointee = .haveData
      return input
    }
    if let error { throw error }
    guard result != .error else { throw VoiceAudioError.conversion }
    return output
  }
}

/// Owns the converter and 20 ms remainder for exactly one capture tap; never shared with a replacement tap.
final class VoiceCapture {
  private let resampler: VoiceResampler
  private var frame = Data(capacity: 640)
  private var energy = 0.0
  private let lock = NSLock()

  init(format: AVAudioFormat) throws {
    guard let target = AVAudioFormat(standardFormatWithSampleRate: 16_000, channels: 1) else {
      throw VoiceAudioError.conversion
    }
    resampler = try VoiceResampler(from: format, to: target)
  }

  func consume(_ input: AVAudioPCMBuffer, emit: (Data, Double) -> Void) throws {
    lock.lock()
    defer { lock.unlock() }
    let output = try resampler.convert(input)
    guard let samples = output.floatChannelData?[0] else { throw VoiceAudioError.conversion }
    for at in 0..<Int(output.frameLength) {
      let value = samples[at].isFinite ? max(-1, min(1, samples[at])) : 0
      let sample = Int16(max(-32_768, min(32_767, Int((value * 32_768).rounded()))))
      let bits = UInt16(bitPattern: sample)
      frame.append(UInt8(bits & 255))
      frame.append(UInt8(bits >> 8))
      let normalized = Double(sample) / 32_768
      energy += normalized * normalized
      if frame.count == 640 {
        emit(frame, sqrt(energy / 320))
        frame = Data(capacity: 640)
        energy = 0
      }
    }
  }
}

extension VoiceWav {
  func buffer() throws -> AVAudioPCMBuffer {
    let frames = samples.count / channels
    guard let format = AVAudioFormat(standardFormatWithSampleRate: Double(sampleRate), channels: 1),
      let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames)),
      let out = buffer.floatChannelData?[0] else { throw VoiceAudioError.conversion }
    buffer.frameLength = AVAudioFrameCount(frames)
    for at in 0..<frames {
      var value: Float = 0
      for channel in 0..<channels { value += Float(samples[at * channels + channel]) / 32_768 }
      out[at] = value / Float(channels)
    }
    return buffer
  }
}
