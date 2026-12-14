Pod::Spec.new do |s|
  s.name = 'SklubotVoice'
  s.version = '1.1.0'
  s.summary = 'Native SKLUBOT server voice transport for iOS qualification builds.'
  s.description = s.summary
  s.license = 'MIT'
  s.author = 'SKLUBOT'
  s.homepage = 'https://github.com/smokersklubs-dot/grok-sklubs'
  s.source = { :git => s.homepage }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.0'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'UIKit'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '*.swift'
end
