import type { ExpoConfig } from 'expo/config';

const androidVersionCode = 145;

/**
 * Only build-time identifiers live here. Everything the user sees (site name,
 * colours, flags, announcement, force-update versions, map/google keys …) is
 * fetched at runtime from GET /api/public/config — managed in Super Admin.
 */
const config: ExpoConfig = {
  name: process.env.APP_NAME ?? 'BrokerIQ',
  slug: 'brokeriq',
  scheme: 'brokeriq',
  version: '2.3.104',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  ios: {
    supportsTablet: true,
    bundleIdentifier: process.env.IOS_BUNDLE_ID ?? 'com.brokeriq.app',
    infoPlist: {
      NSCameraUsageDescription: 'Property photos और listing-book scan करने के लिए camera चाहिए।',
      NSPhotoLibraryUsageDescription: 'Property photos चुनने के लिए gallery access चाहिए।',
      NSLocationWhenInUseUsageDescription: 'Punch-in verification, site visits aur properties check-in ke liye location chahiye.',
      NSLocationAlwaysAndWhenInUseUsageDescription: 'Active shift ke dauran 10-minute periodic location record karne ke liye location access chahiye.',
      NSLocationAlwaysUsageDescription: 'Shift tracking ke liye background location access chahiye.',
      UIBackgroundModes: ['location', 'fetch'],
      NSMicrophoneUsageDescription: 'AI assistant से बोलकर बात करने के लिए microphone चाहिए।',
      NSContactsUsageDescription: 'आपकी अनुमति से BrokerIQ admin आपके contacts तक rental services पहुँचा सके — कोई broker या user इन्हें नहीं देख सकता।',
    },
  },
  android: {
    package: process.env.ANDROID_PACKAGE ?? 'com.brokeriq.app',
    versionCode: androidVersionCode,
    googleServicesFile: process.env.GOOGLE_SERVICES_FILE ?? './google-services.json',
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#10043D' },
    permissions: [
      'CAMERA',
      'RECORD_AUDIO',
      'POST_NOTIFICATIONS',
      'ACCESS_FINE_LOCATION',
      'ACCESS_COARSE_LOCATION',
      'ACCESS_BACKGROUND_LOCATION',
      'FOREGROUND_SERVICE',
      'FOREGROUND_SERVICE_LOCATION',
    ],
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_CONTACTS',
      'android.permission.WRITE_CONTACTS',
      // Blocking capture needs no screenshot detection or media access permissions.
      'android.permission.DETECT_SCREEN_CAPTURE',
      'android.permission.READ_MEDIA_IMAGES',
    ],
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: process.env.WEB_HOST ? [{ scheme: 'https', host: process.env.WEB_HOST, pathPrefix: '/property' }] : [{ scheme: 'brokeriq' }],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  web: { favicon: './assets/favicon.png' },
  plugins: [
    ['expo-build-properties', { ios: { enableSceneSupport: true } }],
    ['expo-sqlite', { useSQLCipher: true }],
    [
      'expo-sharing',
      {
        android: { enabled: true, singleShareMimeTypes: ['text/plain', 'image/*'], multipleShareMimeTypes: ['image/*'] },
        ios: { enabled: false },
      },
    ],
    './plugins/with-release-signing',
    './plugins/with-screen-protection',
    './plugins/with-picker-configuration',
    'expo-router',
    'expo-secure-store',
    'expo-web-browser',
    [
      'expo-image-picker',
      { photosPermission: 'Property photos चुनने के लिए gallery access चाहिए।', cameraPermission: 'Photos और listing-book scan के लिए camera चाहिए।' },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission: 'Location is used for site visits, punch-in verification, and property pins you choose to save in Survey.',
        locationAlwaysAndWhenInUsePermission: 'Shift ke dauran 10-minute periodic location record karne ke liye location permission chahiye.',
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
      },
    ],
    // Only after the in-app disclosure + opt-in (Profile → Privacy). Visible to BrokerIQ admin only.
    [
      'expo-contacts',
      { contactsPermission: 'आपकी अनुमति से BrokerIQ admin आपके contacts तक rental services पहुँचा सके — कोई broker या user इन्हें नहीं देख सकता।' },
    ],
    ['./plugins/with-private-notification-sound', { color: '#4F46E5', icon: './assets/notification-icon.png' }],
    [
      'expo-splash-screen',
      { image: './assets/splash-logo.png', imageWidth: 112, resizeMode: 'contain', backgroundColor: '#10043D', dark: { backgroundColor: '#10043D' } },
    ],
    'expo-font',
    // Voice input for the in-app AI assistant.
    [
      'expo-audio',
      {
        microphonePermission: 'AI assistant से बोलकर बात करने के लिए microphone चाहिए।',
        recordAudioAndroid: true,
        enableBackgroundRecording: false,
        enableBackgroundPlayback: false,
      },
    ],
    // Google ML Kit document scanner (auto edge-detect, crop, clean-up, multi-page) for the broker listing-book scanner.
    'react-native-document-scanner-plugin',
  ],
  experiments: { typedRoutes: false },
  extra: {
    release: { commit: process.env.BROKERIQ_RELEASE_COMMIT || null, builtAt: process.env.BROKERIQ_RELEASE_BUILT_AT || null, versionCode: androidVersionCode },
    apiUrl: process.env.EXPO_PUBLIC_API_URL,
    eas: { projectId: process.env.EAS_PROJECT_ID ?? 'a92f8cc4-87c0-476c-aaae-513bfa29ad08' },
  },
  updates: { url: `https://u.expo.dev/${process.env.EAS_PROJECT_ID ?? 'a92f8cc4-87c0-476c-aaae-513bfa29ad08'}` },
  runtimeVersion: { policy: 'appVersion' },
};

export default config;
