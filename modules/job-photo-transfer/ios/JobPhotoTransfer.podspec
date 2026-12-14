Pod::Spec.new do |s|
  s.name = 'JobPhotoTransfer'
  s.version = '1.0.0'
  s.summary = 'Persistent LiveTakeoff job photo transfers'
  s.description = s.summary
  s.license = { :type => 'Private' }
  s.author = 'LiveTakeoff'
  s.homepage = 'https://livetakeoff.com'
  s.platform = :ios, '15.1'
  s.source = { :path => '.' }
  s.static_framework = true
  s.swift_version = '5.9'
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
