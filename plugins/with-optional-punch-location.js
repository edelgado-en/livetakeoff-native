const { withAndroidManifest } = require('expo/config-plugins');

const locationFeatures = ['android.hardware.location', 'android.hardware.location.gps', 'android.hardware.location.network'];

module.exports = config => withAndroidManifest(config, config => {
  const manifest = config.modResults.manifest;
  const features = manifest['uses-feature'] ?? [];
  // Punches support missing GPS, and the rest of the app works without location hardware.
  manifest['uses-feature'] = features.filter(feature => !locationFeatures.includes(feature.$['android:name']));
  manifest['uses-feature'].push(...locationFeatures.map(name => ({
    $: { 'android:name': name, 'android:required': 'false' },
  })));
  return config;
});
