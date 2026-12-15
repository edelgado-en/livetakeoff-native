const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

module.exports = config => withAndroidManifest(config, config => {
  const mainActivity = AndroidConfig.Manifest.getMainActivityOrThrow(config.modResults);
  const changes = mainActivity.$['android:configChanges']?.split('|') ?? [];
  // React Native updates the font multiplier when the Android configuration changes.
  if (!changes.includes('fontScale')) mainActivity.$['android:configChanges'] = [...changes, 'fontScale'].join('|');
  return config;
});
